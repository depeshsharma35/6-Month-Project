import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { User } from "../../drizzle/schema";
import * as db from "../db";
import { COOKIE_NAME, ONE_YEAR_MS } from "../shared/const";
import { ForbiddenError } from "../shared/errors";
import { ENV } from "./env";

const scrypt = promisify(scryptCb);

export type SessionPayload = {
  openId: string;
  name: string;
};

function getSecretKey(): Uint8Array {
  const secret = ENV.jwtSecret;
  if (!secret) {
    throw new Error("JWT_SECRET environment variable is required in production.");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  return `${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const derived = (await scrypt(password, salt, 64)) as Buffer;
  if (expected.length !== derived.length) return false;
  return timingSafeEqual(expected, derived);
}

export async function signSessionToken(
  payload: SessionPayload,
  expiresInMs: number = ONE_YEAR_MS,
): Promise<string> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiresAt = Math.floor((Date.now() + expiresInMs) / 1000);
  return new SignJWT({
    openId: payload.openId,
    name: payload.name,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuedAt(nowSeconds)
    .setExpirationTime(expiresAt)
    .sign(getSecretKey());
}

export async function verifySessionToken(
  token: string | undefined | null,
): Promise<SessionPayload | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
    });
    const openId = payload.openId;
    const name = payload.name;
    if (typeof openId !== "string" || !openId) return null;
    return {
      openId,
      name: typeof name === "string" ? name : "",
    };
  } catch {
    return null;
  }
}

export function extractSessionToken(req: Request): string | undefined {
  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const parsed = parseCookieHeader(cookieHeader);
    if (parsed[COOKIE_NAME]) return parsed[COOKIE_NAME];
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
    return authHeader.slice(7).trim();
  }
  return undefined;
}

export async function authenticateRequest(req: Request): Promise<User> {
  const token = extractSessionToken(req);
  const session = await verifySessionToken(token);
  if (!session) {
    throw ForbiddenError("Invalid or missing session");
  }

  const user = await db.getUserByOpenId(session.openId);
  if (!user) {
    throw ForbiddenError("User not found");
  }

  await db.upsertUser({
    openId: user.openId,
    lastSignedIn: new Date(),
  });

  return user;
}

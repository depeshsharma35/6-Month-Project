import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import {
  InsertUser,
  userCredentials,
  userProgress,
  users,
  waitlistSignups,
} from "../drizzle/schema";
import { ENV } from "./core/env";

const IDLE_TIMEOUT_MS = 240_000;
const CONNECTION_LOST_CODES = new Set(["PROTOCOL_CONNECTION_LOST", "ECONNRESET", "EPIPE"]);

function isConnectionLost(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && CONNECTION_LOST_CODES.has(code);
}

function isReadStatement(query: unknown): boolean {
  const sql = typeof query === "string" ? query : (query as { sql?: unknown } | null)?.sql;
  return typeof sql === "string" && /^\s*(select|show)\b/i.test(sql);
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * MySQL 8+ authenticates with caching_sha2_password. Without TLS, mysql2 must fetch the server's RSA key,
 * which it refuses unless allowPublicKeyRetrieval is set. On a loopback host nothing crosses a network,
 * so it is enabled automatically there. Elsewhere, add ?allowPublicKeyRetrieval=true or use TLS explicitly.
 */
function authOptions(uri: string): { allowPublicKeyRetrieval?: boolean } {
  try {
    const url = new URL(uri);
    if (url.searchParams.has("allowPublicKeyRetrieval")) return {}; // the URL decides
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return LOOPBACK_HOSTS.has(host) || host.startsWith("127.") ? { allowPublicKeyRetrieval: true } : {};
  } catch {
    return {};
  }
}

function createDb(uri: string) {
  const pool = mysql.createPool({
    uri,
    ...authOptions(uri),
    connectionLimit: 10,
    maxIdle: 5,
    idleTimeout: IDLE_TIMEOUT_MS,
  });

  for (const method of ["query", "execute"] as const) {
    const run = pool[method].bind(pool) as (...args: unknown[]) => Promise<unknown>;
    const runWithRetry = async (...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (error) {
        if (!isReadStatement(args[0]) || !isConnectionLost(error)) throw error;
        return run(...args);
      }
    };
    Object.assign(pool, { [method]: runWithRetry });
  }

  _pool = pool;
  return drizzle(pool);
}

let _pool: mysql.Pool | null = null;
let _db: ReturnType<typeof createDb> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = createDb(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export const REQUIRED_TABLES = ["users", "user_credentials", "waitlist_signups", "user_progress"] as const;

function findDriverError(error: unknown): { code: string; message?: string } | null {
  let current = error as { code?: unknown; message?: unknown; cause?: unknown } | null;
  for (let depth = 0; current && depth < 5; depth++) {
    if (typeof current.code === "string") return current as { code: string; message?: string };
    current = current.cause as typeof current;
  }
  return null;
}

/** Turns a mysql2/drizzle error into a plain explanation of what to fix, or null if it isn't a DB error. */
export function describeDatabaseError(error: unknown): string | null {
  const driver = findDriverError(error);
  const message = error instanceof Error ? error.message : "";
  if (!driver) {
    return message === "Database is not available" || message.startsWith("Failed query")
      ? "The database query failed. See the server log for details."
      : null;
  }
  switch (driver.code) {
    case "ECONNREFUSED":
      return "Cannot reach the MySQL server. Make sure MySQL is running and that the host/port in DATABASE_URL are correct.";
    case "ENOTFOUND":
    case "ETIMEDOUT":
      return "Cannot reach the MySQL host in DATABASE_URL. Check the host name and port.";
    case "PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED":
      return "MySQL requires caching_sha2_password key exchange. Add ?allowPublicKeyRetrieval=true to DATABASE_URL (safe for a local MySQL) or connect over TLS.";
    case "ER_ACCESS_DENIED_ERROR":
      return "MySQL rejected the user name or password in DATABASE_URL. Special characters in the password (such as @) must be URL-encoded (@ becomes %40).";
    case "ER_BAD_DB_ERROR":
      return "The database named in DATABASE_URL does not exist. Create it (CREATE DATABASE demandiq;) and run `npm run db:migrate` in server/.";
    case "ER_NO_SUCH_TABLE":
      return "A required table is missing. Run `npm run db:migrate` in server/ to create the DemandIQ tables.";
    case "ER_BAD_FIELD_ERROR":
      return "The database tables do not match the app schema. Run `npm run db:migrate` in server/.";
    default:
      return driver.code.startsWith("ER_") || driver.code.startsWith("PROTOCOL_")
        ? `MySQL error ${driver.code}: ${driver.message ?? "see the server log"}`
        : null;
  }
}

/** Verifies the connection and that the migrated tables exist. Used at startup and by /api/health. */
export async function checkDatabase(): Promise<{ ok: boolean; message: string }> {
  if (!process.env.DATABASE_URL) {
    return { ok: false, message: "DATABASE_URL is not set in server/.env." };
  }
  await getDb();
  if (!_pool) {
    return { ok: false, message: "Could not create the MySQL connection pool. Check the DATABASE_URL format." };
  }
  try {
    const [rows] = await _pool.query(
      "SELECT DATABASE() AS db, (SELECT GROUP_CONCAT(TABLE_NAME) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()) AS tables",
    );
    const row = (rows as Array<{ db: string | null; tables: string | null }>)[0];
    if (!row?.db) {
      return { ok: false, message: "DATABASE_URL does not name a database (expected .../demandiq)." };
    }
    const present = new Set((row.tables ?? "").split(",").filter(Boolean));
    const missing = REQUIRED_TABLES.filter(table => !present.has(table));
    if (missing.length) {
      return {
        ok: false,
        message: `Connected to "${row.db}", but these tables are missing: ${missing.join(", ")}. Run \`npm run db:migrate\` in server/.`,
      };
    }
    return { ok: true, message: `Connected to MySQL database "${row.db}".` };
  } catch (error) {
    return { ok: false, message: describeDatabaseError(error) ?? String(error) };
  }
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    throw new Error("Database is not available");
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else if (ENV.adminEmail && user.email?.trim().toLowerCase() === ENV.adminEmail) {
      values.role = "admin";
      updateSet.role = "admin";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    // Update existing users with a plain UPDATE. INSERT ... ON DUPLICATE KEY UPDATE consumes an
    // AUTO_INCREMENT value in InnoDB even when it only updates, and this runs on every login and
    // authenticated request, which left large gaps between the ids of newly registered users.
    const updateExisting = () => db.update(users).set(updateSet).where(eq(users.openId, values.openId));
    const existing = await db.select({ id: users.id }).from(users).where(eq(users.openId, values.openId)).limit(1);
    if (existing.length > 0) {
      await updateExisting();
      return;
    }

    try {
      await db.insert(users).values(values);
    } catch (error) {
      // Another request created this user at the same moment: update it instead.
      if (findDriverError(error)?.code !== "ER_DUP_ENTRY") throw error;
      await updateExisting();
    }
  } catch (error) {
    console.error("[Database] Failed to upsert user:", error);
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function getLocalCredentialsByEmail(email: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db
    .select({
      user: users,
      passwordHash: userCredentials.passwordHash,
    })
    .from(userCredentials)
    .innerJoin(users, eq(userCredentials.userId, users.id))
    .where(eq(userCredentials.email, normalizedEmail))
    .limit(1);

  return rows[0] ?? null;
}

export async function createLocalUser(input: {
  email: string;
  name?: string;
  passwordHash: string;
}) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");

  const normalizedEmail = input.email.trim().toLowerCase();
  const openId = `local_${randomUUID()}`;
  const isAdmin = Boolean(ENV.adminEmail && normalizedEmail === ENV.adminEmail);

  await db.insert(users).values({
    openId,
    email: normalizedEmail,
    name: input.name?.trim() || normalizedEmail.split("@")[0],
    loginMethod: "local",
    role: isAdmin ? "admin" : "user",
    lastSignedIn: new Date(),
  });

  const user = await getUserByOpenId(openId);
  if (!user) throw new Error("Failed to load created user");

  await db.insert(userCredentials).values({
    userId: user.id,
    email: normalizedEmail,
    passwordHash: input.passwordHash,
  });

  return user;
}

export async function addWaitlistSignup(email: string, name?: string) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  await db.insert(waitlistSignups).values({
    email: email.trim().toLowerCase(),
    name: name?.trim() || null,
    source: "website",
  });
}

export async function listWaitlistSignups() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db.select().from(waitlistSignups).orderBy(waitlistSignups.createdAt);
}

export async function getProgress(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const rows = await db.select().from(userProgress).where(eq(userProgress.userId, userId)).limit(1);
  if (!rows[0]) return null;
  try {
    return JSON.parse(rows[0].data) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function saveProgress(userId: number, data: Record<string, unknown>) {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  const serialized = JSON.stringify(data);
  await db
    .insert(userProgress)
    .values({ userId, data: serialized })
    .onDuplicateKeyUpdate({
      set: { data: serialized, updatedAt: new Date() },
    });
}
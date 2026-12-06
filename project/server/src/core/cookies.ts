import type { CookieOptions, Request } from "express";

export function getSessionCookieOptions(req: Request): CookieOptions {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const isSecure =
    req.protocol === "https" ||
    (typeof forwardedProto === "string" && forwardedProto.split(",")[0]?.trim() === "https");

  return {
    httpOnly: true,
    path: "/",
    sameSite: isSecure ? "none" : "lax",
    secure: isSecure,
  };
}

import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { hashPassword, signSessionToken, verifyPassword } from "./core/auth";
import { getSessionCookieOptions } from "./core/cookies";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "./core/trpc";
import {
  addWaitlistSignup,
  createLocalUser,
  getLocalCredentialsByEmail,
  getProgress,
  getUserByOpenId,
  listWaitlistSignups,
  saveProgress,
  upsertUser,
} from "./db";
import { COOKIE_NAME, ONE_YEAR_MS } from "./shared/const";

const progressSchema = z
  .record(z.string(), z.unknown())
  .refine(value => JSON.stringify(value).length <= 12_000, "Workspace settings are too large to save");

const credentialsSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(6, "Password must be at least 6 characters").max(128),
  name: z.string().trim().max(120).optional(),
});

export const appRouter = router({
  system: router({
    health: publicProcedure
      .input(z.object({ timestamp: z.number().min(0, "timestamp cannot be negative") }))
      .query(() => ({ ok: true })),
  }),
  auth: router({
    me: publicProcedure.query(async ({ ctx }) => {
      if (!ctx.user) return null;
      await upsertUser({
        openId: ctx.user.openId,
        name: ctx.user.name,
        email: ctx.user.email,
        loginMethod: ctx.user.loginMethod,
      });
      return (await getUserByOpenId(ctx.user.openId)) ?? ctx.user;
    }),
    register: publicProcedure.input(credentialsSchema).mutation(async ({ ctx, input }) => {
      const existing = await getLocalCredentialsByEmail(input.email);
      if (existing) {
        throw new TRPCError({ code: "CONFLICT", message: "An account with this email already exists." });
      }
      const passwordHash = await hashPassword(input.password);
      const user = await createLocalUser({
        email: input.email,
        name: input.name,
        passwordHash,
      });
      const token = await signSessionToken(
        { openId: user.openId, name: user.name || "" },
        ONE_YEAR_MS,
      );
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      return user;
    }),
    login: publicProcedure
      .input(
        z.object({
          email: z.string().trim().email().max(320),
          password: z.string().min(1).max(128),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        const record = await getLocalCredentialsByEmail(input.email);
        if (!record || !(await verifyPassword(input.password, record.passwordHash))) {
          throw new TRPCError({ code: "UNAUTHORIZED", message: "Invalid email or password." });
        }
        await upsertUser({
          openId: record.user.openId,
          email: record.user.email,
          lastSignedIn: new Date(),
        });
        const user = (await getUserByOpenId(record.user.openId)) ?? record.user;
        const token = await signSessionToken(
          { openId: user.openId, name: user.name || "" },
          ONE_YEAR_MS,
        );
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: ONE_YEAR_MS });
        return user;
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  waitlist: router({
    join: publicProcedure
      .input(z.object({ email: z.string().trim().email().max(320), name: z.string().trim().max(120).optional() }))
      .mutation(async ({ input }) => {
        try {
          await addWaitlistSignup(input.email, input.name);
          return { success: true } as const;
        } catch (error) {
          console.error("[Waitlist] Could not save signup", error);
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "We couldn't save your signup right now. Please try again.",
          });
        }
      }),
  }),
  progress: router({
    get: protectedProcedure.query(({ ctx }) => getProgress(ctx.user.id)),
    save: protectedProcedure.input(progressSchema).mutation(({ ctx, input }) => saveProgress(ctx.user.id, input)),
  }),
  admin: router({
    waitlist: adminProcedure.query(async () => {
      try {
        return await listWaitlistSignups();
      } catch (error) {
        console.error("[Admin] Could not load waitlist", error);
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Waitlist records are unavailable." });
      }
    }),
  }),
});

export type AppRouter = typeof appRouter;

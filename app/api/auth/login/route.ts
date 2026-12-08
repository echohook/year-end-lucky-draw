import { eq, lt, or, sql } from "drizzle-orm";
import { getDb } from "../../../../db";
import { loginAttempts, users } from "../../../../db/schema";
import {
  createSession,
  DUMMY_SALT,
  isSameOrigin,
  passwordHash,
  PBKDF2_ITERATIONS,
  readJsonBody,
  safeEqualHex,
  sessionCookie,
} from "../../../lib/auth";

const ATTEMPT_WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function resolveClientIp(request: Request) {
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  return "local";
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的登入請求" }, { status: 400 });
  }
  const parsed = await readJsonBody<{ username?: string; password?: string }>(request, 4096);
  if (!parsed.ok) {
    return Response.json({ error: "登入資料格式錯誤" }, { status: parsed.status });
  }

  const { username = "", password = "" } = parsed.data;
  const normalizedUsername = username.trim().toLowerCase();
  if (!normalizedUsername || !password || normalizedUsername.length > 80 || password.length > 256) {
    return Response.json({ error: "請輸入有效的帳號與密碼" }, { status: 400 });
  }

  const db = getDb();
  const clientKey = `${resolveClientIp(request)}:${normalizedUsername}`;
  const now = Date.now();

  const attempt = await db
    .select()
    .from(loginAttempts)
    .where(eq(loginAttempts.clientKey, clientKey))
    .get();

  if (attempt && now - attempt.windowStartedAt < ATTEMPT_WINDOW && attempt.attempts >= MAX_ATTEMPTS) {
    return Response.json(
      { error: "登入失敗次數過多，請 15 分鐘後再試" },
      { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } },
    );
  }

  const user = await db.select().from(users).where(eq(users.username, normalizedUsername)).get();

  // Always run PBKDF2 to eliminate timing-based username enumeration.
  const computed = await passwordHash(
    password,
    user ? user.passwordSalt : DUMMY_SALT,
    user ? user.iterations : PBKDF2_ITERATIONS,
  );
  const valid = Boolean(user && safeEqualHex(computed, user.passwordHash));

  if (!valid || !user) {
    if (!attempt || now - attempt.windowStartedAt >= ATTEMPT_WINDOW) {
      await db
        .insert(loginAttempts)
        .values({ clientKey, attempts: 1, windowStartedAt: now })
        .onConflictDoUpdate({
          target: loginAttempts.clientKey,
          set: { attempts: 1, windowStartedAt: now },
        });
    } else {
      await db
        .update(loginAttempts)
        .set({ attempts: sql`${loginAttempts.attempts} + 1` })
        .where(eq(loginAttempts.clientKey, clientKey));
    }
    return Response.json(
      { error: "帳號或密碼錯誤" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  await db
    .delete(loginAttempts)
    .where(or(eq(loginAttempts.clientKey, clientKey), lt(loginAttempts.windowStartedAt, now - ATTEMPT_WINDOW)));

  const session = await createSession(user.id);
  return Response.json(
    { username: user.username },
    { headers: { "Set-Cookie": sessionCookie(session.raw, session.maxAge), "Cache-Control": "no-store" } },
  );
}

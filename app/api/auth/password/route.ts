import { eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { users } from "../../../../db/schema";
import {
  createSession,
  deleteUserSessions,
  generateSaltHex,
  isSameOrigin,
  passwordHash,
  PBKDF2_ITERATIONS,
  readJsonBody,
  requireSession,
  safeEqualHex,
  sessionCookie,
} from "../../../lib/auth";

export async function POST(request: Request) {
  const sessionUser = await requireSession(request);
  if (!sessionUser) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的密碼變更請求" }, { status: 400 });
  }
  const parsed = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(request, 4096);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status });
  }

  const currentPassword = parsed.data.currentPassword || "";
  const newPassword = parsed.data.newPassword || "";
  if (!currentPassword || !newPassword) {
    return Response.json({ error: "請填寫目前密碼與新密碼" }, { status: 400 });
  }
  if (newPassword.length < 8 || newPassword.length > 256) {
    return Response.json({ error: "新密碼長度須介於 8 至 256 個字元" }, { status: 400 });
  }
  if (currentPassword === newPassword) {
    return Response.json({ error: "新密碼不可與目前密碼相同" }, { status: 400 });
  }

  const db = getDb();
  const user = await db.select().from(users).where(eq(users.id, sessionUser.id)).get();
  if (!user) {
    return Response.json({ error: "找不到帳號資料" }, { status: 404 });
  }

  const verified = safeEqualHex(
    await passwordHash(currentPassword, user.passwordSalt, user.iterations),
    user.passwordHash,
  );
  if (!verified) {
    return Response.json({ error: "目前密碼不正確" }, { status: 401 });
  }

  const nextSalt = generateSaltHex();
  const nextHash = await passwordHash(newPassword, nextSalt, PBKDF2_ITERATIONS);

  await db
    .update(users)
    .set({ passwordHash: nextHash, passwordSalt: nextSalt, iterations: PBKDF2_ITERATIONS })
    .where(eq(users.id, user.id));

  // Revoke all old sessions and issue a fresh session cookie.
  await deleteUserSessions(user.id);
  const nextSession = await createSession(user.id);
  return Response.json(
    { ok: true },
    {
      headers: {
        "Set-Cookie": sessionCookie(nextSession.raw, nextSession.maxAge),
        "Cache-Control": "no-store",
      },
    },
  );
}

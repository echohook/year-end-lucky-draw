import { createSession, isJsonRequest, isSameOrigin, passwordHash, safeEqualHex, sessionCookie } from "../../../lib/auth";

const ATTEMPT_WINDOW = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

export async function POST(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!isSameOrigin(request) || !isJsonRequest(request, 4096)) return Response.json({ error: "無效的登入請求" }, { status: 400 });
  let body: { username?: string; password?: string };
  try { body = await request.json() as { username?: string; password?: string }; } catch { return Response.json({ error: "登入資料格式錯誤" }, { status: 400 }); }
  const { username = "", password = "" } = body;
  const normalizedUsername = username.trim().toLowerCase();
  if (!normalizedUsername || !password || normalizedUsername.length > 80 || password.length > 256) return Response.json({ error: "請輸入有效的帳號與密碼" }, { status: 400 });
  const clientKey = `${request.headers.get("cf-connecting-ip") || "unknown"}:${normalizedUsername}`;
  const now = Date.now();
  const attempt = await env.DB.prepare("SELECT attempts, window_started_at FROM login_attempts WHERE client_key = ?").bind(clientKey).first<{ attempts: number; window_started_at: number }>();
  if (attempt && now - attempt.window_started_at < ATTEMPT_WINDOW && attempt.attempts >= MAX_ATTEMPTS) return Response.json({ error: "登入失敗次數過多，請 15 分鐘後再試" }, { status: 429, headers: { "Retry-After": "900", "Cache-Control": "no-store" } });
  const user = await env.DB.prepare("SELECT id, username, password_hash, password_salt, iterations FROM users WHERE username = ?")
    .bind(normalizedUsername).first<{ id: number; username: string; password_hash: string; password_salt: string; iterations: number }>();
  const valid = user ? safeEqualHex(await passwordHash(password, user.password_salt, user.iterations), user.password_hash) : false;
  if (!valid) {
    if (!attempt || now - attempt.window_started_at >= ATTEMPT_WINDOW) await env.DB.prepare("INSERT INTO login_attempts (client_key, attempts, window_started_at) VALUES (?, 1, ?) ON CONFLICT(client_key) DO UPDATE SET attempts = 1, window_started_at = excluded.window_started_at").bind(clientKey, now).run();
    else await env.DB.prepare("UPDATE login_attempts SET attempts = attempts + 1 WHERE client_key = ?").bind(clientKey).run();
    return Response.json({ error: "帳號或密碼錯誤" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (!user) return Response.json({ error: "帳號或密碼錯誤" }, { status: 401 });
  await env.DB.prepare("DELETE FROM login_attempts WHERE client_key = ? OR window_started_at < ?").bind(clientKey, now - ATTEMPT_WINDOW).run();
  const session = await createSession(user.id);
  return Response.json({ username: user.username }, { headers: { "Set-Cookie": sessionCookie(session.raw, session.maxAge), "Cache-Control": "no-store" } });
}

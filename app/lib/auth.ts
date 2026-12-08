import { and, eq, gt, lte } from "drizzle-orm";
import { getDb } from "../../db";
import { sessions, users } from "../../db/schema";
import { bytesToHex, sha256 } from "./security";

export {
  bytesToHex,
  detectImageMime,
  DUMMY_HASH,
  DUMMY_SALT,
  generateSaltHex,
  isValidUuid,
  passwordHash,
  PBKDF2_ITERATIONS,
  safeEqualHex,
  sha256,
} from "./security";

const COOKIE_NAME = "lucky_admin_session";
const SESSION_SECONDS = 60 * 60 * 8;
const MAX_JSON_BYTES = 2 * 1024 * 1024;

function cookieValue(request: Request) {
  const cookie = request.headers.get("cookie") || "";
  return (
    cookie
      .split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith(`${COOKIE_NAME}=`))
      ?.slice(COOKIE_NAME.length + 1) || ""
  );
}

export async function createSession(userId: number) {
  const db = getDb();
  const raw = bytesToHex(crypto.getRandomValues(new Uint8Array(32)));
  const now = Date.now();
  await db.delete(sessions).where(lte(sessions.expiresAt, now));
  await db.insert(sessions).values({
    tokenHash: await sha256(raw),
    userId,
    expiresAt: now + SESSION_SECONDS * 1000,
    createdAt: now,
  });
  return { raw, maxAge: SESSION_SECONDS };
}

export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function isJsonRequest(request: Request, maxBytes = MAX_JSON_BYTES) {
  const type = request.headers.get("content-type") || "";
  const length = Number(request.headers.get("content-length") || 0);
  return type.toLowerCase().startsWith("application/json") && Number.isFinite(length) && length <= maxBytes;
}

export async function readJsonBody<T>(
  request: Request,
  maxBytes = MAX_JSON_BYTES,
): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  const type = request.headers.get("content-type") || "";
  if (!type.toLowerCase().startsWith("application/json")) {
    return { ok: false, status: 400, error: "請求格式須為 JSON" };
  }
  const declaredLength = request.headers.get("content-length");
  if (
    declaredLength !== null &&
    (!Number.isFinite(Number(declaredLength)) || Number(declaredLength) > maxBytes)
  ) {
    return { ok: false, status: 413, error: "請求資料過大" };
  }
  let text: string;
  try {
    text = await request.text();
  } catch {
    return { ok: false, status: 400, error: "無法讀取請求內容" };
  }
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    return { ok: false, status: 413, error: "請求資料過大" };
  }
  try {
    return { ok: true, data: JSON.parse(text) as T };
  } catch {
    return { ok: false, status: 400, error: "JSON 格式錯誤" };
  }
}

export async function requireSession(request: Request) {
  const raw = cookieValue(request);
  if (!raw) return null;
  const db = getDb();
  const row = await db
    .select({ id: users.id, username: users.username })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, await sha256(raw)), gt(sessions.expiresAt, Date.now())))
    .get();
  return row || null;
}

export async function deleteSession(request: Request) {
  const raw = cookieValue(request);
  if (!raw) return;
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, await sha256(raw)));
}

export async function deleteUserSessions(userId: number) {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.userId, userId));
}

export function sessionCookie(raw: string, maxAge: number) {
  return `${COOKIE_NAME}=${raw}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

import { clearSessionCookie, deleteSession, isSameOrigin } from "../../../lib/auth";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return Response.json({ error: "無效的登出請求" }, { status: 400 });
  await deleteSession(request);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie(), "Cache-Control": "no-store" } });
}

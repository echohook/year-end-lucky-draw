import { requireSession } from "../../../lib/auth";

export async function GET(request: Request) {
  const user = await requireSession(request);
  return user ? Response.json({ authenticated: true, username: user.username }, { headers: { "Cache-Control": "no-store" } }) : Response.json({ authenticated: false }, { status: 401, headers: { "Cache-Control": "no-store" } });
}

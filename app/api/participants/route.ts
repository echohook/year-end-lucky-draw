import { asc } from "drizzle-orm";
import { getDb } from "../../../db";
import { participants } from "../../../db/schema";
import { isSameOrigin, requireSession } from "../../lib/auth";

export async function GET() {
  const db = getDb();
  const rows = await db
    .select({
      number: participants.number,
      department: participants.department,
      name: participants.name,
    })
    .from(participants)
    .orderBy(asc(participants.number))
    .all();

  return Response.json(
    { participants: rows },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function DELETE(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的清除請求" }, { status: 400 });
  }

  const db = getDb();
  await db.delete(participants);
  return Response.json({ cleared: true }, { headers: { "Cache-Control": "no-store" } });
}

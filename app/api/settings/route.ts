import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { appSettings } from "../../../db/schema";
import { isSameOrigin, readJsonBody, requireSession } from "../../lib/auth";
import { DEFAULTS, normalizeSettings, type Settings } from "../../lib/types";

export async function GET() {
  const db = getDb();
  const row = await db.select().from(appSettings).where(eq(appSettings.id, 1)).get();
  if (!row) {
    return Response.json(
      { settings: DEFAULTS, initialized: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  try {
    const settings = normalizeSettings({
      theme: row.theme,
      logo: row.logo,
      background: row.background,
      participantCount: row.participantCount,
      prizes: JSON.parse(row.prizesJson),
    });
    return Response.json(
      { settings, initialized: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { settings: DEFAULTS, initialized: false },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function PUT(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的設定請求" }, { status: 400 });
  }
  const parsed = await readJsonBody<Partial<Settings> & Record<string, unknown>>(request);
  if (!parsed.ok) {
    return Response.json({ error: "設定資料格式錯誤" }, { status: parsed.status });
  }

  const settings = normalizeSettings(parsed.data);
  if (!settings.prizes.length || settings.prizes.some((prize) => !prize.name)) {
    return Response.json({ error: "請完整填寫獎項名稱" }, { status: 400 });
  }
  if (settings.prizes.some((prize) => prize.count > settings.participantCount)) {
    return Response.json({ error: "單一獎項數量不可超過參加抽獎人數" }, { status: 400 });
  }
  if (settings.theme.split("\n").filter((line) => line.trim()).length > 2) {
    return Response.json({ error: "活動主題最多輸入兩行" }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  await db
    .insert(appSettings)
    .values({
      id: 1,
      theme: settings.theme,
      logo: settings.logo,
      background: settings.background,
      participantCount: settings.participantCount,
      prizesJson: JSON.stringify(settings.prizes),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: appSettings.id,
      set: {
        theme: settings.theme,
        logo: settings.logo,
        background: settings.background,
        participantCount: settings.participantCount,
        prizesJson: JSON.stringify(settings.prizes),
        updatedAt: now,
      },
    });

  return Response.json({ settings }, { headers: { "Cache-Control": "no-store" } });
}

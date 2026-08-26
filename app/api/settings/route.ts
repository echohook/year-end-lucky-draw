import { isJsonRequest, isSameOrigin, requireSession } from "../../lib/auth";

type Prize = { id: string; name: string; count: number; provider: string };
type Settings = { theme: string; prizes: Prize[]; logo: string; background: string; participantCount: number };
const DEFAULTS: Settings = { theme: "璀璨之夜\n年度感恩尾牙", prizes: [{ id: "prize-1", name: "幸運大獎", count: 3, provider: "" }], logo: "", background: "", participantCount: 100 };

function normalize(payload: Settings): Settings {
  const usedIds = new Set<string>();
  const logo = String(payload.logo || "");
  const background = String(payload.background || "");
  return {
    theme: String(payload.theme || DEFAULTS.theme).slice(0, 60),
    logo: (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(logo) && logo.length <= 1_500_000) || /^\/api\/assets\/file\/[a-f0-9-]+$/i.test(logo) ? logo : "",
    background: (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(background) && background.length <= 1_500_000) || /^\/api\/assets\/file\/[a-f0-9-]+$/i.test(background) ? background : "",
    participantCount: Math.min(999, Math.max(1, Number(payload.participantCount) || DEFAULTS.participantCount)),
    prizes: Array.isArray(payload.prizes) ? payload.prizes.slice(0, 100).map((prize, index) => ({
      id: (() => { const base = String(prize.id || `prize-${index + 1}`).slice(0, 70); let id = base || `prize-${index + 1}`; let suffix = 1; while (usedIds.has(id)) id = `${base}-${suffix++}`.slice(0, 80); usedIds.add(id); return id; })(),
      name: String(prize.name || "").trim().slice(0, 40),
      provider: String(prize.provider || "").trim().slice(0, 60),
      count: Math.min(20, Math.max(1, Number(prize.count) || 1)),
    })) : DEFAULTS.prizes,
  };
}

export async function GET() {
  const { env } = await import("cloudflare:workers");
  const row = await env.DB.prepare("SELECT theme, logo, background, participant_count, prizes_json FROM app_settings WHERE id = 1").first<{ theme: string; logo: string; background: string; participant_count: number; prizes_json: string }>();
  if (!row) return Response.json({ settings: DEFAULTS, initialized: false }, { headers: { "Cache-Control": "no-store" } });
  try { return Response.json({ settings: normalize({ theme: row.theme, logo: row.logo, background: row.background, participantCount: row.participant_count, prizes: JSON.parse(row.prizes_json) }), initialized: true }, { headers: { "Cache-Control": "no-store" } }); }
  catch { return Response.json({ settings: DEFAULTS, initialized: false }, { headers: { "Cache-Control": "no-store" } }); }
}

export async function PUT(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) return Response.json({ error: "請先登入後台" }, { status: 401 });
  if (!isSameOrigin(request) || !isJsonRequest(request)) return Response.json({ error: "無效的設定請求" }, { status: 400 });
  let payload: Settings;
  try { payload = await request.json() as Settings; } catch { return Response.json({ error: "設定資料格式錯誤" }, { status: 400 }); }
  const settings = normalize(payload);
  if (!settings.prizes.length || settings.prizes.some((prize) => !prize.name)) return Response.json({ error: "請完整填寫獎項名稱" }, { status: 400 });
  if (settings.prizes.some((prize) => prize.count > settings.participantCount)) return Response.json({ error: "單一獎項數量不可超過參加抽獎人數" }, { status: 400 });
  if (settings.theme.split("\n").filter((line) => line.trim()).length > 2) return Response.json({ error: "活動主題最多輸入兩行" }, { status: 400 });
  await env.DB.prepare("INSERT INTO app_settings (id, theme, logo, background, participant_count, prizes_json, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET theme = excluded.theme, logo = excluded.logo, background = excluded.background, participant_count = excluded.participant_count, prizes_json = excluded.prizes_json, updated_at = excluded.updated_at")
    .bind(settings.theme, settings.logo, settings.background, settings.participantCount, JSON.stringify(settings.prizes), Date.now()).run();
  return Response.json({ settings });
}

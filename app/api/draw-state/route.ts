import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { appSettings, drawState } from "../../../db/schema";
import { isSameOrigin, readJsonBody, requireSession } from "../../lib/auth";
import { DEFAULTS, EMPTY_DRAW_STATE, normalizeDrawState, normalizeSettings, type DrawState } from "../../lib/types";

async function loadActiveSettingsMeta() {
  const db = getDb();
  const row = await db.select().from(appSettings).where(eq(appSettings.id, 1)).get();
  if (!row) {
    return {
      participantCount: DEFAULTS.participantCount,
      prizeIds: new Set(DEFAULTS.prizes.map((p) => p.id)),
    };
  }
  try {
    const parsed = normalizeSettings({
      theme: row.theme,
      logo: row.logo,
      background: row.background,
      participantCount: row.participantCount,
      prizes: JSON.parse(row.prizesJson),
    });
    return {
      participantCount: parsed.participantCount,
      prizeIds: new Set(parsed.prizes.map((p) => p.id)),
    };
  } catch {
    return {
      participantCount: DEFAULTS.participantCount,
      prizeIds: new Set(DEFAULTS.prizes.map((p) => p.id)),
    };
  }
}

export async function GET() {
  const db = getDb();
  const [meta, row] = await Promise.all([
    loadActiveSettingsMeta(),
    db.select().from(drawState).where(eq(drawState.id, 1)).get(),
  ]);

  if (!row) {
    return Response.json(
      { state: EMPTY_DRAW_STATE, initialized: false, updatedAt: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    const state = normalizeDrawState(
      {
        round: row.round,
        drawn: JSON.parse(row.drawnJson),
        disqualified: JSON.parse(row.disqualifiedJson),
        completedPrizeIds: JSON.parse(row.completedPrizeIdsJson),
        drawResults: JSON.parse(row.resultsJson),
      },
      meta.participantCount,
      meta.prizeIds,
    );
    return Response.json(
      { state, initialized: true, updatedAt: row.updatedAt },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json(
      { state: EMPTY_DRAW_STATE, initialized: false, updatedAt: 0 },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的同步請求" }, { status: 400 });
  }
  const parsedBody = await readJsonBody<Partial<DrawState>>(request, 256 * 1024);
  if (!parsedBody.ok) {
    return Response.json({ error: parsedBody.error }, { status: parsedBody.status });
  }

  const db = getDb();
  const meta = await loadActiveSettingsMeta();
  const state = normalizeDrawState(parsedBody.data, meta.participantCount, meta.prizeIds);
  const now = Date.now();

  await db
    .insert(drawState)
    .values({
      id: 1,
      round: state.round,
      drawnJson: JSON.stringify(state.drawn),
      disqualifiedJson: JSON.stringify(state.disqualified),
      completedPrizeIdsJson: JSON.stringify(state.completedPrizeIds),
      resultsJson: JSON.stringify(state.drawResults),
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: drawState.id,
      set: {
        round: state.round,
        drawnJson: JSON.stringify(state.drawn),
        disqualifiedJson: JSON.stringify(state.disqualified),
        completedPrizeIdsJson: JSON.stringify(state.completedPrizeIds),
        resultsJson: JSON.stringify(state.drawResults),
        updatedAt: now,
      },
    });

  return Response.json({ state, updatedAt: now }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的重設請求" }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  await db
    .insert(drawState)
    .values({
      id: 1,
      round: 1,
      drawnJson: "[]",
      disqualifiedJson: "[]",
      completedPrizeIdsJson: "[]",
      resultsJson: "{}",
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: drawState.id,
      set: {
        round: 1,
        drawnJson: "[]",
        disqualifiedJson: "[]",
        completedPrizeIdsJson: "[]",
        resultsJson: "{}",
        updatedAt: now,
      },
    });

  return Response.json(
    { state: EMPTY_DRAW_STATE, updatedAt: now },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export type Prize = {
  id: string;
  name: string;
  count: number;
  provider: string;
};

export type Settings = {
  theme: string;
  prizes: Prize[];
  logo: string;
  background: string;
  participantCount: number;
};

export type DrawResults = Record<string, number[]>;

export type DrawState = {
  round: number;
  drawn: number[];
  disqualified: number[];
  completedPrizeIds: string[];
  drawResults: DrawResults;
};

export type MediaAsset = {
  id: string;
  kind: "logo" | "background";
  name: string;
  size: number;
  url: string;
};

export const DEFAULTS: Settings = {
  theme: "璀璨之夜\n年度感恩尾牙",
  prizes: [{ id: "prize-1", name: "幸運大獎", count: 3, provider: "" }],
  logo: "",
  background: "",
  participantCount: 100,
};

export const EMPTY_DRAW_STATE: DrawState = {
  round: 1,
  drawn: [],
  disqualified: [],
  completedPrizeIds: [],
  drawResults: {},
};

export const STORAGE_KEYS = {
  settings: "lucky-draw-settings",
  drawn: "year-end-draw-numbers",
  disqualified: "year-end-disqualified-numbers",
  completedPrizes: "year-end-completed-prizes",
  drawResults: "year-end-draw-results",
  round: "year-end-draw-round",
  muted: "year-end-draw-muted",
  drawMode: "year-end-draw-mode",
} as const;

export const MAX_PARTICIPANTS = 999;
export const MAX_PRIZE_COUNT = 20;
export const MAX_PRIZES = 100;

export function validNumbers(value: unknown, total: number): number[] {
  if (!Array.isArray(value)) return [];
  const cap = Math.min(MAX_PARTICIPANTS, Math.max(1, Math.floor(total) || DEFAULTS.participantCount));
  return [
    ...new Set(
      value.filter(
        (num): num is number =>
          typeof num === "number" && Number.isInteger(num) && num >= 1 && num <= cap,
      ),
    ),
  ];
}

export function normalizeSettings(payload: Partial<Settings> & Record<string, unknown>): Settings {
  const usedIds = new Set<string>();
  const logo = typeof payload.logo === "string" ? payload.logo : "";
  const background = typeof payload.background === "string" ? payload.background : "";
  const rawPrizes =
    Array.isArray(payload.prizes) && payload.prizes.length
      ? payload.prizes
      : [
          {
            id: "prize-1",
            name: typeof payload.prize === "string" ? payload.prize : DEFAULTS.prizes[0].name,
            count: typeof payload.count === "number" ? payload.count : DEFAULTS.prizes[0].count,
            provider: "",
          },
        ];

  const participantCount = Math.min(
    MAX_PARTICIPANTS,
    Math.max(1, Math.floor(Number(payload.participantCount)) || DEFAULTS.participantCount),
  );

  return {
    theme: String(payload.theme || DEFAULTS.theme).slice(0, 60),
    logo:
      (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(logo) && logo.length <= 1_500_000) ||
      /^\/api\/assets\/file\/[a-f0-9-]+$/i.test(logo)
        ? logo
        : "",
    background:
      (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(background) && background.length <= 1_500_000) ||
      /^\/api\/assets\/file\/[a-f0-9-]+$/i.test(background)
        ? background
        : "",
    participantCount,
    prizes: rawPrizes.slice(0, MAX_PRIZES).map((prize, index) => {
      const item = (prize ?? {}) as Partial<Prize>;
      const base = String(item.id || `prize-${index + 1}`).slice(0, 70) || `prize-${index + 1}`;
      let id = base;
      let suffix = 1;
      while (usedIds.has(id)) {
        id = `${base}-${suffix++}`.slice(0, 80);
      }
      usedIds.add(id);
      return {
        id,
        name: String(item.name || "").trim().slice(0, 40),
        provider: String(item.provider || "").trim().slice(0, 60),
        count: Math.min(MAX_PRIZE_COUNT, Math.max(1, Math.floor(Number(item.count)) || 1)),
      };
    }),
  };
}

export function normalizeDrawState(
  raw: Partial<DrawState> | null | undefined,
  participantCount: number,
  validPrizeIds?: Set<string>,
): DrawState {
  if (!raw || typeof raw !== "object") return { ...EMPTY_DRAW_STATE };
  const round = Math.max(1, Math.min(999, Math.floor(Number(raw.round)) || 1));
  const drawn = validNumbers(raw.drawn, participantCount);
  const disqualified = validNumbers(raw.disqualified, participantCount);

  const rawCompleted = Array.isArray(raw.completedPrizeIds) ? raw.completedPrizeIds : [];
  const filteredCompleted = [
    ...new Set(
      rawCompleted.filter(
        (id): id is string =>
          typeof id === "string" && id.length > 0 && (!validPrizeIds || validPrizeIds.has(id)),
      ),
    ),
  ];

  const rawResults = raw.drawResults && typeof raw.drawResults === "object" ? raw.drawResults : {};
  const drawResults: DrawResults = {};
  for (const id of filteredCompleted) {
    const nums = validNumbers((rawResults as Record<string, unknown>)[id], participantCount);
    if (nums.length > 0) {
      drawResults[id] = nums;
    }
  }
  const completedPrizeIds = filteredCompleted.filter((id) => Boolean(drawResults[id]?.length));

  return {
    round,
    drawn,
    disqualified,
    completedPrizeIds,
    drawResults,
  };
}

export function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const sanitized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(sanitized)) {
    return `"${sanitized.replace(/"/g, '""')}"`;
  }
  return sanitized;
}

export function buildDrawResultsCsv(
  theme: string,
  prizes: Prize[],
  completedPrizeIds: string[],
  drawResults: DrawResults,
): string {
  const completedPrizes = completedPrizeIds
    .map((id) => prizes.find((prize) => prize.id === id))
    .filter((prize): prize is Prize => Boolean(prize));

  const headers = ["活動主題", "獎項名稱", "獎項提供單位／人", "獎品數量", "得獎順序", "中獎號碼"];
  const cleanTheme = theme.replace(/\n/g, " ");
  const lines = [headers.map(escapeCsvCell).join(",")];

  for (const prize of completedPrizes) {
    const winners = drawResults[prize.id] || [];
    winners.forEach((number, index) => {
      lines.push(
        [
          cleanTheme,
          prize.name,
          prize.provider,
          prize.count,
          index + 1,
          String(number).padStart(3, "0"),
        ]
          .map(escapeCsvCell)
          .join(","),
      );
    });
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

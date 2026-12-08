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

export type Participant = {
  number: number;
  department: string;
  name: string;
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

export function validNumberSequence(value: unknown, total: number): number[] {
  if (!Array.isArray(value)) return [];
  const cap = Math.min(MAX_PARTICIPANTS, Math.max(1, Math.floor(total) || DEFAULTS.participantCount));
  return value.filter(
    (num): num is number =>
      typeof num === "number" && Number.isInteger(num) && num >= 1 && num <= cap,
  );
}

export function validNumbers(value: unknown, total: number): number[] {
  return [...new Set(validNumberSequence(value, total))];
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
    const nums = validNumberSequence((rawResults as Record<string, unknown>)[id], participantCount);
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
  participants: readonly Participant[] = [],
): string {
  const completedPrizes = completedPrizeIds
    .map((id) => prizes.find((prize) => prize.id === id))
    .filter((prize): prize is Prize => Boolean(prize));

  const participantMap = new Map(participants.map((item) => [item.number, item]));
  const hasParticipants = participantMap.size > 0;

  const headers = hasParticipants
    ? ["活動主題", "獎項名稱", "獎項提供單位／人", "獎品數量", "得獎順序", "中獎號碼", "得獎科室", "得獎姓名"]
    : ["活動主題", "獎項名稱", "獎項提供單位／人", "獎品數量", "得獎順序", "中獎號碼"];
  const cleanTheme = theme.replace(/\n/g, " ");
  const lines = [headers.map(escapeCsvCell).join(",")];

  for (const prize of completedPrizes) {
    const winners = drawResults[prize.id] || [];
    winners.forEach((number, index) => {
      const person = participantMap.get(number);
      const cols: (string | number)[] = [
        cleanTheme,
        prize.name,
        prize.provider,
        prize.count,
        index + 1,
        String(number).padStart(3, "0"),
      ];
      if (hasParticipants) {
        cols.push(person?.department ?? "", person?.name ?? "");
      }
      lines.push(cols.map(escapeCsvCell).join(","));
    });
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

export function parseParticipantRows(
  rows: readonly (readonly unknown[])[],
): { ok: true; participants: Participant[] } | { ok: false; error: string } {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { ok: false, error: "表格內容為空，請至少填寫一位參加人員" };
  }

  let headerRowIndex = -1;
  let numCol = 0;
  let deptCol = 1;
  let nameCol = 2;

  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const cells = (rows[i] || []).map((cell) => String(cell ?? "").trim());
    const foundNum = cells.findIndex((c) => /^(序號|編號|號碼|抽獎號碼|no\.?|id)$/i.test(c));
    const foundName = cells.findIndex((c) => /^(姓名|名字|人員姓名|name)$/i.test(c));
    if (foundNum !== -1 && foundName !== -1) {
      headerRowIndex = i;
      numCol = foundNum;
      nameCol = foundName;
      deptCol = cells.findIndex((c) => /^(科室|部門|單位|組別|department|dept)$/i.test(c));
      break;
    }
  }

  const startIndex = headerRowIndex !== -1 ? headerRowIndex + 1 : 0;
  const seenNumbers = new Set<number>();
  const participants: Participant[] = [];

  for (let i = startIndex; i < rows.length; i++) {
    const row = rows[i] || [];
    const rawNum = String(row[numCol] ?? "").trim();
    const rawDept = deptCol >= 0 ? String(row[deptCol] ?? "").trim() : "";
    const rawName = String(row[nameCol] ?? "").trim();

    if (!rawNum && !rawDept && !rawName) continue;

    // Skip title row when no explicit header row was detected.
    if (headerRowIndex === -1 && participants.length === 0 && !/^\d+$/.test(rawNum)) {
      continue;
    }

    const parsedNum = Number(rawNum);
    if (!/^\d+$/.test(rawNum) || !Number.isInteger(parsedNum) || parsedNum < 1 || parsedNum > MAX_PARTICIPANTS) {
      return {
        ok: false,
        error: `第 ${i + 1} 列的序號「${rawNum}」無效，須為 1 至 ${MAX_PARTICIPANTS} 的整數`,
      };
    }
    if (!rawName) {
      return {
        ok: false,
        error: `第 ${i + 1} 列（序號 ${parsedNum}）缺少姓名，請補齊後重新匯入`,
      };
    }
    if (seenNumbers.has(parsedNum)) {
      return {
        ok: false,
        error: `第 ${i + 1} 列的序號「${parsedNum}」重複，請確認每位人員序號皆不重複`,
      };
    }

    seenNumbers.add(parsedNum);
    participants.push({
      number: parsedNum,
      department: rawDept.slice(0, 40),
      name: rawName.slice(0, 40),
    });
  }

  if (participants.length === 0) {
    return {
      ok: false,
      error: "未讀取到有效的人員資料，請確認欄位包含「序號」、「科室」、「姓名」",
    };
  }

  participants.sort((a, b) => a.number - b.number);
  return { ok: true, participants };
}

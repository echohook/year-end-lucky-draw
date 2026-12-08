import { eq } from "drizzle-orm";
import * as XLSX from "xlsx";
import { getDb } from "../../../../db";
import { appSettings, participants } from "../../../../db/schema";
import { isSameOrigin, requireSession } from "../../../lib/auth";
import { parseParticipantRows } from "../../../lib/types";

const MAX_SPREADSHEET_BYTES = 2 * 1024 * 1024;
const ALLOWED_EXT = /\.(xlsx|xls|csv)$/i;
const INSERT_CHUNK_SIZE = 20;

export async function POST(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的匯入請求" }, { status: 400 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ error: "上傳資料格式錯誤" }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: "請選擇要匯入的 Excel 檔案" }, { status: 400 });
  }
  if (!ALLOWED_EXT.test(file.name)) {
    return Response.json({ error: "僅支援 .xlsx、.xls 或 .csv 檔案" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_SPREADSHEET_BYTES) {
    return Response.json({ error: "檔案不可為空或超過 2MB" }, { status: 400 });
  }

  let rows: unknown[][];
  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_SPREADSHEET_BYTES) {
      return Response.json({ error: "檔案不可為空或超過 2MB" }, { status: 400 });
    }
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return Response.json({ error: "Excel 檔案內找不到工作表" }, { status: 400 });
    }
    const sheet = workbook.Sheets[firstSheetName];
    rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as unknown[][];
  } catch {
    return Response.json({ error: "Excel 檔案解析失敗，請確認檔案未損毀或加密" }, { status: 400 });
  }

  const parsed = parseParticipantRows(rows);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  const db = getDb();
  const now = Date.now();
  await db.delete(participants);

  for (let i = 0; i < parsed.participants.length; i += INSERT_CHUNK_SIZE) {
    const chunk = parsed.participants.slice(i, i + INSERT_CHUNK_SIZE);
    await db.insert(participants).values(
      chunk.map((item) => ({
        number: item.number,
        department: item.department,
        name: item.name,
        updatedAt: now,
      })),
    );
  }

  const maxNumber = parsed.participants.reduce((max, item) => Math.max(max, item.number), 1);

  // Sync participantCount in app_settings to the last sequence number in the imported list.
  const currentSettings = await db.select().from(appSettings).where(eq(appSettings.id, 1)).get();
  if (currentSettings) {
    await db
      .update(appSettings)
      .set({ participantCount: maxNumber, updatedAt: now })
      .where(eq(appSettings.id, 1));
  }

  return Response.json(
    {
      participants: parsed.participants,
      count: parsed.participants.length,
      participantCount: maxNumber,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

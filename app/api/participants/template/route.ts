import * as XLSX from "xlsx";
import { requireSession } from "../../../lib/auth";

export async function GET(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }

  const sheetData = [
    ["參加抽獎人員名單"],
    ["序號", "科室", "姓名"],
  ];

  const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
  worksheet["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 2 } }];
  worksheet["!cols"] = [{ wch: 10 }, { wch: 22 }, { wch: 18 }];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "參加抽獎人員名單");

  const buffer = XLSX.write(workbook, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  const encodedName = encodeURIComponent("參加抽獎人員空白名單.xlsx");

  return new Response(buffer, {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="participants-template.xlsx"; filename*=UTF-8''${encodedName}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

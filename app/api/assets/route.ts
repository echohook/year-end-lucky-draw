import { desc, eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { appSettings, mediaAssets } from "../../../db/schema";
import { detectImageMime, isSameOrigin, isValidUuid, readJsonBody, requireSession } from "../../lib/auth";

const validKinds = new Set(["logo", "background"]);
const MAX_UPLOAD_BYTES = 1024 * 1024;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function GET(request: Request) {
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  const db = getDb();
  const rows = await db
    .select({
      id: mediaAssets.id,
      kind: mediaAssets.kind,
      name: mediaAssets.name,
      size: mediaAssets.size,
      created_at: mediaAssets.createdAt,
    })
    .from(mediaAssets)
    .orderBy(desc(mediaAssets.createdAt))
    .all();

  return Response.json(
    { assets: rows.map((item) => ({ ...item, url: `/api/assets/file/${item.id}` })) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的上傳請求" }, { status: 400 });
  }
  let data: FormData;
  try {
    data = await request.formData();
  } catch {
    return Response.json({ error: "上傳資料格式錯誤" }, { status: 400 });
  }
  const file = data.get("file");
  const kind = String(data.get("kind") || "");
  if (!(file instanceof File) || !validKinds.has(kind)) {
    return Response.json({ error: "上傳資料不完整" }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "圖片檔案不可為空或超過 1MB" }, { status: 400 });
  }

  const buffer = await file.arrayBuffer();
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "圖片檔案不可為空或超過 1MB" }, { status: 400 });
  }

  const bytes = new Uint8Array(buffer);
  const detectedMime = detectImageMime(bytes);
  const allowed =
    kind === "logo"
      ? ["image/png", "image/jpeg", "image/webp", "image/gif"]
      : ["image/png", "image/jpeg", "image/webp"];
  if (!detectedMime || !allowed.includes(detectedMime)) {
    return Response.json({ error: "檔案內容不符合支援的圖片格式" }, { status: 400 });
  }

  const id = crypto.randomUUID();
  const safeName = file.name.slice(0, 120) || `${kind}.${detectedMime.split("/")[1]}`;
  let dataBase64 = "";

  if (env.BUCKET) {
    await env.BUCKET.put(`media/${id}`, buffer, { httpMetadata: { contentType: detectedMime } });
  } else {
    dataBase64 = bytesToBase64(bytes);
  }

  const db = getDb();
  await db.insert(mediaAssets).values({
    id,
    kind,
    name: safeName,
    contentType: detectedMime,
    size: buffer.byteLength,
    dataBase64,
    createdAt: Date.now(),
  });

  return Response.json({
    asset: { id, kind, name: safeName, size: buffer.byteLength, url: `/api/assets/file/${id}` },
  });
}

export async function DELETE(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) {
    return Response.json({ error: "請先登入後台" }, { status: 401 });
  }
  if (!isSameOrigin(request)) {
    return Response.json({ error: "無效的刪除請求" }, { status: 400 });
  }
  const parsed = await readJsonBody<{ id?: string }>(request, 4096);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: parsed.status });
  }
  const id = parsed.data.id || "";
  if (!isValidUuid(id)) {
    return Response.json({ error: "無效的素材編號" }, { status: 400 });
  }

  const db = getDb();
  const assetUrl = `/api/assets/file/${id}`;
  if (env.BUCKET) {
    await env.BUCKET.delete(`media/${id}`);
  }
  await db.delete(mediaAssets).where(eq(mediaAssets.id, id));

  const currentSettings = await db.select().from(appSettings).where(eq(appSettings.id, 1)).get();
  if (currentSettings && (currentSettings.logo === assetUrl || currentSettings.background === assetUrl)) {
    await db
      .update(appSettings)
      .set({
        logo: currentSettings.logo === assetUrl ? "" : currentSettings.logo,
        background: currentSettings.background === assetUrl ? "" : currentSettings.background,
        updatedAt: Date.now(),
      })
      .where(eq(appSettings.id, 1));
  }

  return Response.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
}

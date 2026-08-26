import { isSameOrigin, requireSession } from "../../lib/auth";

const validKinds = new Set(["logo", "background"]);

export async function GET(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) return Response.json({ error: "請先登入後台" }, { status: 401 });
  const result = await env.DB.prepare("SELECT id, kind, name, size, created_at FROM media_assets ORDER BY created_at DESC").all<{ id: string; kind: string; name: string; size: number; created_at: number }>();
  return Response.json({ assets: result.results.map((item) => ({ ...item, url: `/api/assets/file/${item.id}` })) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) return Response.json({ error: "請先登入後台" }, { status: 401 });
  if (!isSameOrigin(request)) return Response.json({ error: "無效的上傳請求" }, { status: 400 });
  const data = await request.formData();
  const file = data.get("file");
  const kind = String(data.get("kind") || "");
  if (!(file instanceof File) || !validKinds.has(kind)) return Response.json({ error: "上傳資料不完整" }, { status: 400 });
  const allowed = kind === "logo" ? ["image/png", "image/jpeg", "image/webp", "image/gif"] : ["image/png", "image/jpeg", "image/webp"];
  if (!allowed.includes(file.type)) return Response.json({ error: "不支援此圖片格式" }, { status: 400 });
  if (file.size > 1024 * 1024) return Response.json({ error: "圖片檔案不可超過 1MB" }, { status: 400 });
  const id = crypto.randomUUID();
  await env.BUCKET.put(`media/${id}`, file.stream(), { httpMetadata: { contentType: file.type } });
  await env.DB.prepare("INSERT INTO media_assets (id, kind, name, content_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, kind, file.name.slice(0, 120), file.type, file.size, Date.now()).run();
  return Response.json({ asset: { id, kind, name: file.name, size: file.size, url: `/api/assets/file/${id}` } });
}

export async function DELETE(request: Request) {
  const { env } = await import("cloudflare:workers");
  if (!await requireSession(request)) return Response.json({ error: "請先登入後台" }, { status: 401 });
  if (!isSameOrigin(request)) return Response.json({ error: "無效的刪除請求" }, { status: 400 });
  const { id } = await request.json() as { id?: string };
  if (!id) return Response.json({ error: "缺少素材編號" }, { status: 400 });
  await env.BUCKET.delete(`media/${id}`);
  await env.DB.prepare("DELETE FROM media_assets WHERE id = ?").bind(id).run();
  return Response.json({ deleted: true });
}

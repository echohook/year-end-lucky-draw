import { eq } from "drizzle-orm";
import { getDb } from "../../../../../db";
import { mediaAssets } from "../../../../../db/schema";
import { isValidUuid } from "../../../../lib/auth";

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { env } = await import("cloudflare:workers");
  const { id } = await context.params;
  if (!isValidUuid(id)) {
    return new Response("Invalid asset id", { status: 400 });
  }

  if (env.BUCKET) {
    const object = await env.BUCKET.get(`media/${id}`);
    if (object) {
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      headers.set("Cache-Control", "public, max-age=31536000, immutable");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("Content-Security-Policy", "sandbox");
      return new Response(object.body, { headers });
    }
  }

  const db = getDb();
  const row = await db
    .select({ contentType: mediaAssets.contentType, dataBase64: mediaAssets.dataBase64 })
    .from(mediaAssets)
    .where(eq(mediaAssets.id, id))
    .get();

  if (!row || !row.dataBase64) {
    return new Response("Not found", { status: 404 });
  }

  const bytes = base64ToBytes(row.dataBase64);
  const body = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new Response(body, {
    headers: {
      "Content-Type": row.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
    },
  });
}

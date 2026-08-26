export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { env } = await import("cloudflare:workers");
  const { id } = await context.params;
  const object = await env.BUCKET.get(`media/${id}`);
  if (!object) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return new Response(object.body, { headers });
}

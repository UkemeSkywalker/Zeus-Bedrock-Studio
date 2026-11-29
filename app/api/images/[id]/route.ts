import { imageUrl, isValidId, readImage } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isValidId(id)) return new Response("Bad id", { status: 400 });

  // In the cloud, send the browser straight to S3 with a short-lived signed link.
  // Generated images can be several MB, larger than Amplify allows in a response.
  if (imageUrl) {
    return new Response(null, {
      status: 302,
      headers: { Location: await imageUrl(id), "Cache-Control": "private, max-age=300" },
    });
  }

  const image = await readImage(id);
  if (!image) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(image.bytes), {
    headers: { "Content-Type": image.contentType, "Cache-Control": "private, max-age=31536000, immutable" },
  });
}

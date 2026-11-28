import { promises as fs } from "fs";
import path from "path";
import { IMAGE_DIR, isValidId } from "@/lib/store";

export const runtime = "nodejs";

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isValidId(id)) return new Response("Bad id", { status: 400 });
  try {
    const file = await fs.readFile(path.join(IMAGE_DIR, `${id}.png`));
    return new Response(new Uint8Array(file), {
      headers: { "Content-Type": file[0] === 0xff && file[1] === 0xd8 ? "image/jpeg" : "image/png", "Cache-Control": "private, max-age=31536000, immutable" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}

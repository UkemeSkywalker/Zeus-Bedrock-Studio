import { ASPECT_RATIOS, HiggsfieldError, generateImage } from "@/lib/higgsfield";
import { friendlyError } from "@/lib/bedrock";
import { addMessage, isValidId, saveImage } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: Request) {
  const { chatId, prompt, aspectRatio } = (await req.json()) as { chatId?: string; prompt?: string; aspectRatio?: string };
  if (!chatId || !isValidId(chatId) || !prompt?.trim()) return new Response("chatId and prompt are required", { status: 400 });
  if (prompt.length > 10000) return new Response("Prompt too long", { status: 413 });
  const ratio = (ASPECT_RATIOS as readonly string[]).includes(aspectRatio ?? "") ? aspectRatio! : "1:1";

  await addMessage(chatId, { role: "user", kind: "image", content: prompt.trim() });
  try {
    const base64 = await generateImage(prompt.trim(), ratio);
    const imageId = await saveImage(base64);
    const message = await addMessage(chatId, { role: "assistant", kind: "image", content: prompt.trim(), imageId });
    return Response.json(message);
  } catch (err) {
    console.error("[image]", err);
    const message = await addMessage(chatId, { role: "assistant", kind: "text", content: err instanceof HiggsfieldError ? err.message : friendlyError(err), error: true });
    return Response.json(message);
  }
}

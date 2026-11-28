import { ASPECT_RATIOS, HiggsfieldError, checkImage, submitImage } from "@/lib/higgsfield";
import { friendlyError } from "@/lib/bedrock";
import { addMessage, getChat, isValidId, replaceMessage, saveImage } from "@/lib/store";
import type { Message } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Give up on a generation that hasn't finished after this long.
const GIVE_UP_MS = 10 * 60 * 1000;

const errorText = (err: unknown) => (err instanceof HiggsfieldError ? err.message : friendlyError(err));

/** Starts a generation. Returns the assistant message, marked pending. */
export async function POST(req: Request) {
  const { chatId, prompt, aspectRatio } = (await req.json()) as { chatId?: string; prompt?: string; aspectRatio?: string };
  if (!chatId || !isValidId(chatId) || !prompt?.trim()) return new Response("chatId and prompt are required", { status: 400 });
  if (prompt.length > 10000) return new Response("Prompt too long", { status: 413 });
  const ratio = (ASPECT_RATIOS as readonly string[]).includes(aspectRatio ?? "") ? aspectRatio! : "1:1";

  await addMessage(chatId, { role: "user", kind: "image", content: prompt.trim() });
  try {
    const jobId = await submitImage(prompt.trim(), ratio);
    const message = await addMessage(chatId, { role: "assistant", kind: "image", content: prompt.trim(), pending: true, jobId });
    return Response.json(message);
  } catch (err) {
    console.error("[image]", err);
    const message = await addMessage(chatId, { role: "assistant", kind: "text", content: errorText(err), error: true });
    return Response.json(message);
  }
}

/** Checks a pending generation once: GET /api/image?chatId=…&messageId=… */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const chatId = url.searchParams.get("chatId") ?? "";
  const messageId = url.searchParams.get("messageId") ?? "";
  if (!isValidId(chatId) || !isValidId(messageId)) return new Response("chatId and messageId are required", { status: 400 });

  const chat = await getChat(chatId);
  const msg = chat?.messages.find((m) => m.id === messageId);
  if (!msg) return new Response("Not found", { status: 404 });
  if (!msg.pending || !msg.jobId) return Response.json(msg);

  const finish = async (next: Message) => {
    await replaceMessage(chatId, next);
    return Response.json(next);
  };
  const { pending, jobId, ...rest } = msg;

  try {
    const status = await checkImage(jobId);
    if (status.state === "done") {
      const imageId = await saveImage(status.base64);
      return finish({ ...rest, imageId });
    }
    if (Date.now() - msg.createdAt > GIVE_UP_MS)
      return finish({ ...rest, kind: "text", content: "Higgsfield took too long to generate the image. Try again.", error: true });
    return Response.json(msg);
  } catch (err) {
    console.error("[image]", err);
    return finish({ ...rest, kind: "text", content: errorText(err), error: true });
  }
}

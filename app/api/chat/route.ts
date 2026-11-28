import { friendlyError, streamChat } from "@/lib/bedrock";
import { addMessage, getChat, isValidId } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { chatId, text } = (await req.json()) as { chatId?: string; text?: string };
  if (!chatId || !isValidId(chatId) || !text?.trim()) return new Response("chatId and text are required", { status: 400 });
  if (text.length > 20000) return new Response("Message too long", { status: 413 });

  await addMessage(chatId, { role: "user", kind: "text", content: text.trim() });
  const chat = await getChat(chatId);
  if (!chat) return new Response("Chat not found", { status: 404 });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let answer = "";
      try {
        for await (const chunk of streamChat(chat.messages)) {
          answer += chunk;
          controller.enqueue(encoder.encode(chunk));
        }
        await addMessage(chatId, { role: "assistant", kind: "text", content: answer || "(no response)" });
      } catch (err) {
        console.error("[chat]", err);
        const msg = friendlyError(err);
        // \u0000 tells the client the rest of the stream is an error message.
        controller.enqueue(encoder.encode(`\u0000${msg}`));
        await addMessage(chatId, { role: "assistant", kind: "text", content: answer ? `${answer}\n\n⚠️ ${msg}` : msg, error: !answer });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache, no-transform" },
  });
}

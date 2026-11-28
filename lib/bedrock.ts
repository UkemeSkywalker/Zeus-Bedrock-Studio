import {
  BedrockRuntimeClient,
  ConverseStreamCommand,
  type Message as BedrockMessage,
} from "@aws-sdk/client-bedrock-runtime";
import type { Message } from "./types";

export const REGION = process.env.AWS_REGION || "us-west-2";
export const CHAT_MODEL_ID = process.env.CHAT_MODEL_ID || "us.moonshotai.kimi-k3";

const client = new BedrockRuntimeClient({ region: REGION });

const SYSTEM_PROMPT =
  "You are Bedrock Studio, a friendly, concise assistant. Format answers with Markdown when it helps. " +
  "This app can also generate images: if the user wants a picture, tell them to switch the composer to Image mode.";

// Converse needs strictly alternating user/assistant turns that start with a user turn.
export function toConverseMessages(history: Message[]): BedrockMessage[] {
  const out: BedrockMessage[] = [];
  for (const m of history) {
    if (m.error) continue;
    const text =
      m.kind === "image"
        ? m.role === "user"
          ? `Generate an image: ${m.content}`
          : `[I generated an image for the prompt: "${m.content}"]`
        : m.content;
    if (!text.trim()) continue;
    const last = out[out.length - 1];
    if (last && last.role === m.role) {
      last.content = [...(last.content ?? []), { text }];
    } else {
      out.push({ role: m.role, content: [{ text }] });
    }
  }
  while (out.length && out[0].role !== "user") out.shift();
  return out;
}

export async function* streamChat(history: Message[]): AsyncGenerator<string> {
  const res = await client.send(
    new ConverseStreamCommand({
      modelId: CHAT_MODEL_ID,
      system: [{ text: SYSTEM_PROMPT }],
      messages: toConverseMessages(history),
      inferenceConfig: { maxTokens: 4096 },
    }),
  );
  if (!res.stream) return;
  for await (const event of res.stream) {
    const text = event.contentBlockDelta?.delta?.text;
    if (text) yield text;
  }
}

export function friendlyError(err: unknown): string {
  const e = err as { name?: string; message?: string };
  const name = e?.name ?? "Error";
  const msg = e?.message ?? String(err);
  if (name === "CredentialsProviderError" || /credential/i.test(msg))
    return "No AWS credentials found. Run `aws configure` (or set AWS_PROFILE / AWS_BEARER_TOKEN_BEDROCK) and restart the app.";
  if (name === "AccessDeniedException")
    return `Access denied by AWS. Check your IAM user or role can call Bedrock in ${REGION}. (${msg})`;
  if (name === "ResourceNotFoundException" || /not.*(found|available)/i.test(msg))
    return `That model isn't available in ${REGION}. (${msg})`;
  if (name === "ThrottlingException") return "Bedrock is throttling requests. Wait a few seconds and try again.";
  return `${name}: ${msg}`;
}

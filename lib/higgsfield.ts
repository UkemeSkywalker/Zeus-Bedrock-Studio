// Image generation with Higgsfield SOUL V2 (https://docs.higgsfield.ai/docs/models/soul-2/generate.md).
// Generation takes about a minute, longer than Amplify lets one request run (~30 s),
// so it is split in two: submitImage starts it, and the browser polls checkImage until it is done.

const API_BASE = "https://api.higgsfield.ai";
export const IMAGE_MODEL = process.env.HIGGSFIELD_IMAGE_MODEL || "higgsfield-ai/soul/v2/standard";
export const IMAGE_RESOLUTION = process.env.HIGGSFIELD_RESOLUTION || "1080p";

export const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"] as const;

export class HiggsfieldError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
    this.name = "HiggsfieldError";
  }
}

function authHeader(): string {
  const key = process.env.HIGGSFIELD_API_KEY?.trim();
  if (!key) throw new HiggsfieldError("Higgsfield API key is missing. Set HIGGSFIELD_API_KEY in .env.local and restart the app.");
  return `Key ${key}`;
}

async function hfFetch(url: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: authHeader(), "Content-Type": "application/json", ...(init.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!res.ok) {
    const detail = typeof body?.detail === "string" ? body.detail : body?.detail?.message ?? JSON.stringify(body?.detail ?? body);
    throw new HiggsfieldError(describeStatus(res.status, detail), res.status);
  }
  return body;
}

function describeStatus(status: number, detail: string): string {
  switch (status) {
    case 401:
      return "Higgsfield rejected the API key. Check HIGGSFIELD_API_KEY.";
    case 403:
      return `Higgsfield says the account has insufficient balance. (${detail})`;
    case 429:
      return "Higgsfield's queue is full for this account. Wait a moment and try again.";
    default:
      return `Higgsfield error ${status}: ${detail}`;
  }
}

const REQUEST_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const isValidRequestId = (id: string) => REQUEST_ID.test(id);

/** Starts a generation and returns Higgsfield's request id. Returns in a second or two. */
export async function submitImage(prompt: string, aspectRatio: string): Promise<string> {
  const submitted = await hfFetch(`${API_BASE}/${IMAGE_MODEL}`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ prompt, aspect_ratio: aspectRatio, resolution: IMAGE_RESOLUTION, batch_size: 1 }),
  });
  const id = String(submitted?.request_id ?? "");
  if (!isValidRequestId(id)) throw new HiggsfieldError("Higgsfield didn't return a request id.");
  return id;
}

export type ImageStatus = { state: "pending" } | { state: "done"; base64: string };

/**
 * Checks a generation once. Returns pending, or the finished image as base64.
 * Throws HiggsfieldError if the generation failed.
 */
export async function checkImage(requestId: string): Promise<ImageStatus> {
  if (!isValidRequestId(requestId)) throw new HiggsfieldError("Invalid Higgsfield request id.");
  let result: any;
  try {
    result = await hfFetch(`${API_BASE}/requests/${encodeURIComponent(requestId)}/status`);
  } catch (err) {
    // A transient server error just means "ask again later".
    if (err instanceof HiggsfieldError && err.status && err.status >= 500) return { state: "pending" };
    throw err;
  }

  if (result?.status === "queued" || result?.status === "in_progress") return { state: "pending" };
  if (result?.status === "nsfw") throw new HiggsfieldError("Image was not generated: the prompt or result was flagged as NSFW.");
  if (result?.status !== "completed")
    throw new HiggsfieldError(`Image was not generated: ${result?.error ?? result?.status ?? "unknown status"}`);

  const url: string | undefined = result.images?.[0]?.url;
  if (!url) throw new HiggsfieldError("Higgsfield returned no image.");
  const img = await fetch(url, { cache: "no-store" });
  if (!img.ok) throw new HiggsfieldError(`Couldn't download the generated image (HTTP ${img.status}).`);
  return { state: "done", base64: Buffer.from(await img.arrayBuffer()).toString("base64") };
}

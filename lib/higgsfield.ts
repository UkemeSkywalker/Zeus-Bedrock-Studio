// Image generation with Higgsfield SOUL V2 (https://docs.higgsfield.ai/docs/models/soul-2/generate.md).
// Submit a request, poll its status URL until it finishes, then download the image.

const API_BASE = "https://api.higgsfield.ai";
export const IMAGE_MODEL = process.env.HIGGSFIELD_IMAGE_MODEL || "higgsfield-ai/soul/v2/standard";
export const IMAGE_RESOLUTION = process.env.HIGGSFIELD_RESOLUTION || "1080p";

export const ASPECT_RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"] as const;

const TIMEOUT_MS = 110_000;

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Generates one image and returns it as base64. */
export async function generateImage(prompt: string, aspectRatio: string): Promise<string> {
  const submitted = await hfFetch(`${API_BASE}/${IMAGE_MODEL}`, {
    method: "POST",
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({ prompt, aspect_ratio: aspectRatio, resolution: IMAGE_RESOLUTION, batch_size: 1 }),
  });
  const statusUrl: string = submitted?.status_url ?? `${API_BASE}/requests/${submitted?.request_id}/status`;

  const deadline = Date.now() + TIMEOUT_MS;
  let delay = 2000;
  let result: any = submitted;
  while (result?.status === "queued" || result?.status === "in_progress") {
    if (Date.now() > deadline) throw new HiggsfieldError("Higgsfield took too long to generate the image. Try again.");
    await sleep(delay + Math.random() * 300);
    delay = Math.min(delay * 1.5, 10_000);
    try {
      result = await hfFetch(statusUrl);
    } catch (err) {
      // Retry transient server errors; give up on anything else.
      if (err instanceof HiggsfieldError && err.status && err.status >= 500) continue;
      throw err;
    }
  }

  if (result?.status === "nsfw") throw new HiggsfieldError("Image was not generated: the prompt or result was flagged as NSFW.");
  if (result?.status !== "completed")
    throw new HiggsfieldError(`Image was not generated: ${result?.error ?? result?.status ?? "unknown status"}`);

  const url: string | undefined = result.images?.[0]?.url;
  if (!url) throw new HiggsfieldError("Higgsfield returned no image.");
  const img = await fetch(url, { cache: "no-store" });
  if (!img.ok) throw new HiggsfieldError(`Couldn't download the generated image (HTTP ${img.status}).`);
  return Buffer.from(await img.arrayBuffer()).toString("base64");
}

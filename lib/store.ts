import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import type { Chat, ChatSummary, Message } from "./types";

// Chat history lives in ./data on the machine running the app.
const DATA_DIR = path.join(process.cwd(), "data");
const STORE_FILE = path.join(DATA_DIR, "chats.json");
export const IMAGE_DIR = path.join(DATA_DIR, "images");

type Store = Record<string, Chat>;

let queue: Promise<unknown> = Promise.resolve();
// Serialise writes so two requests never clobber the file.
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

async function readStore(): Promise<Store> {
  try {
    return JSON.parse(await fs.readFile(STORE_FILE, "utf8")) as Store;
  } catch {
    return {};
  }
}

async function writeStore(store: Store) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2));
  await fs.rename(tmp, STORE_FILE);
}

export const newId = () => crypto.randomUUID();

export async function listChats(): Promise<ChatSummary[]> {
  const store = await readStore();
  return Object.values(store)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
}

export async function getChat(id: string): Promise<Chat | null> {
  const store = await readStore();
  return store[id] ?? null;
}

export function createChat(): Promise<Chat> {
  return withLock(async () => {
    const store = await readStore();
    const now = Date.now();
    const chat: Chat = { id: newId(), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
    store[chat.id] = chat;
    await writeStore(store);
    return chat;
  });
}

export function deleteChat(id: string): Promise<void> {
  return withLock(async () => {
    const store = await readStore();
    const chat = store[id];
    if (!chat) return;
    for (const m of chat.messages) {
      if (m.imageId) await fs.rm(path.join(IMAGE_DIR, `${m.imageId}.png`), { force: true });
    }
    delete store[id];
    await writeStore(store);
  });
}

export function addMessage(chatId: string, msg: Omit<Message, "id" | "createdAt">): Promise<Message> {
  return withLock(async () => {
    const store = await readStore();
    const chat = store[chatId];
    if (!chat) throw new Error("Chat not found");
    const full: Message = { ...msg, id: newId(), createdAt: Date.now() };
    chat.messages.push(full);
    if (chat.title === "New chat" && msg.role === "user") {
      const t = msg.content.trim().replace(/\s+/g, " ");
      chat.title = (msg.kind === "image" ? "🎨 " : "") + (t.length > 40 ? `${t.slice(0, 40)}…` : t);
    }
    chat.updatedAt = full.createdAt;
    await writeStore(store);
    return full;
  });
}

export async function saveImage(base64: string): Promise<string> {
  await fs.mkdir(IMAGE_DIR, { recursive: true });
  const id = newId();
  await fs.writeFile(path.join(IMAGE_DIR, `${id}.png`), Buffer.from(base64, "base64"));
  return id;
}

export const isValidId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

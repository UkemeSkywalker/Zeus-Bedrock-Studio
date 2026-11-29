import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  BatchWriteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { DeleteObjectsCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { Chat, ChatSummary, Message } from "./types";

// Two storage backends with the same API:
// - Cloud (Amplify): set CHATS_TABLE and IMAGES_BUCKET. Chats go to DynamoDB, images to S3.
// - Local (npm run dev): leave them unset. Everything lives in ./data on this machine.
const CHATS_TABLE = process.env.CHATS_TABLE;
const IMAGES_BUCKET = process.env.IMAGES_BUCKET;
const STORAGE_REGION = process.env.STORAGE_REGION || process.env.AWS_REGION || "us-west-2";
const useCloud = Boolean(CHATS_TABLE && IMAGES_BUCKET);

export const newId = () => crypto.randomUUID();
export const isValidId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

const NEW_TITLE = "New chat";

function titleFrom(msg: Omit<Message, "id" | "createdAt">): string {
  const t = msg.content.trim().replace(/\s+/g, " ");
  return (msg.kind === "image" ? "🎨 " : "") + (t.length > 40 ? `${t.slice(0, 40)}…` : t);
}

function imageContentType(bytes: Uint8Array): string {
  return bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : "image/png";
}

interface Backend {
  listChats(): Promise<ChatSummary[]>;
  getChat(id: string): Promise<Chat | null>;
  createChat(): Promise<Chat>;
  deleteChat(id: string): Promise<void>;
  addMessage(chatId: string, msg: Omit<Message, "id" | "createdAt">): Promise<Message>;
  /** Replaces a stored message (same id and createdAt) with a new version. */
  replaceMessage(chatId: string, msg: Message): Promise<void>;
  saveImage(base64: string): Promise<string>;
  readImage(id: string): Promise<{ bytes: Uint8Array; contentType: string } | null>;
  /** A short-lived direct link to the image, when the backend has one (S3). */
  imageUrl?(id: string): Promise<string>;
}

/* ---------------- local files ---------------- */

function fileBackend(): Backend {
  const DATA_DIR = path.join(process.cwd(), "data");
  const STORE_FILE = path.join(DATA_DIR, "chats.json");
  const IMAGE_DIR = path.join(DATA_DIR, "images");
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

  return {
    async listChats() {
      const store = await readStore();
      return Object.values(store)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .map(({ id, title, updatedAt }) => ({ id, title, updatedAt }));
    },
    async getChat(id) {
      return (await readStore())[id] ?? null;
    },
    createChat() {
      return withLock(async () => {
        const store = await readStore();
        const now = Date.now();
        const chat: Chat = { id: newId(), title: NEW_TITLE, createdAt: now, updatedAt: now, messages: [] };
        store[chat.id] = chat;
        await writeStore(store);
        return chat;
      });
    },
    deleteChat(id) {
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
    },
    addMessage(chatId, msg) {
      return withLock(async () => {
        const store = await readStore();
        const chat = store[chatId];
        if (!chat) throw new Error("Chat not found");
        const full: Message = { ...msg, id: newId(), createdAt: Date.now() };
        chat.messages.push(full);
        if (chat.title === NEW_TITLE && msg.role === "user") chat.title = titleFrom(msg);
        chat.updatedAt = full.createdAt;
        await writeStore(store);
        return full;
      });
    },
    replaceMessage(chatId, msg) {
      return withLock(async () => {
        const store = await readStore();
        const chat = store[chatId];
        const i = chat?.messages.findIndex((m) => m.id === msg.id) ?? -1;
        if (!chat || i < 0) throw new Error("Message not found");
        chat.messages[i] = msg;
        chat.updatedAt = Date.now();
        await writeStore(store);
      });
    },
    async saveImage(base64) {
      await fs.mkdir(IMAGE_DIR, { recursive: true });
      const id = newId();
      await fs.writeFile(path.join(IMAGE_DIR, `${id}.png`), Buffer.from(base64, "base64"));
      return id;
    },
    async readImage(id) {
      try {
        const bytes = new Uint8Array(await fs.readFile(path.join(IMAGE_DIR, `${id}.png`)));
        return { bytes, contentType: imageContentType(bytes) };
      } catch {
        return null;
      }
    },
  };
}

/* ---------------- DynamoDB + S3 ---------------- */
// Table layout (partition key "pk", sort key "sk", both strings):
//   pk = chat id, sk = "META"                      -> id, title, createdAt, updatedAt
//   pk = chat id, sk = "MSG#<13-digit ms>#<uuid>"  -> one message
// Images are stored in S3 at images/<uuid>.

function cloudBackend(table: string, bucket: string): Backend {
  const db = DynamoDBDocumentClient.from(new DynamoDBClient({ region: STORAGE_REGION }), {
    marshallOptions: { removeUndefinedValues: true },
  });
  const s3 = new S3Client({ region: STORAGE_REGION });
  const META = "META";
  const msgKey = (m: Message) => `MSG#${String(m.createdAt).padStart(13, "0")}#${m.id}`;
  const imageKey = (id: string) => `images/${id}`;

  async function queryAll(chatId: string) {
    const items: Record<string, any>[] = [];
    let start: Record<string, any> | undefined;
    do {
      const res = await db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: "pk = :pk",
          ExpressionAttributeValues: { ":pk": chatId },
          ExclusiveStartKey: start,
        }),
      );
      items.push(...(res.Items ?? []));
      start = res.LastEvaluatedKey;
    } while (start);
    return items;
  }

  return {
    async listChats() {
      const out: ChatSummary[] = [];
      let start: Record<string, any> | undefined;
      do {
        const res = await db.send(
          new ScanCommand({
            TableName: table,
            FilterExpression: "sk = :meta",
            ProjectionExpression: "id, title, updatedAt",
            ExpressionAttributeValues: { ":meta": META },
            ExclusiveStartKey: start,
          }),
        );
        for (const i of res.Items ?? []) out.push({ id: i.id, title: i.title, updatedAt: i.updatedAt });
        start = res.LastEvaluatedKey;
      } while (start);
      return out.sort((a, b) => b.updatedAt - a.updatedAt);
    },

    async getChat(id) {
      const items = await queryAll(id);
      const meta = items.find((i) => i.sk === META);
      if (!meta) return null;
      const messages = items
        .filter((i) => typeof i.sk === "string" && i.sk.startsWith("MSG#"))
        .sort((a, b) => (a.sk < b.sk ? -1 : 1))
        .map(({ pk, sk, ...m }) => m as Message);
      return { id: meta.id, title: meta.title, createdAt: meta.createdAt, updatedAt: meta.updatedAt, messages };
    },

    async createChat() {
      const now = Date.now();
      const chat: Chat = { id: newId(), title: NEW_TITLE, createdAt: now, updatedAt: now, messages: [] };
      await db.send(
        new PutCommand({
          TableName: table,
          Item: { pk: chat.id, sk: META, id: chat.id, title: chat.title, createdAt: now, updatedAt: now },
        }),
      );
      return chat;
    },

    async deleteChat(id) {
      const items = await queryAll(id);
      const imageIds = items.map((i) => i.imageId).filter((v): v is string => typeof v === "string" && isValidId(v));
      for (let i = 0; i < imageIds.length; i += 1000) {
        await s3.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: { Objects: imageIds.slice(i, i + 1000).map((k) => ({ Key: imageKey(k) })), Quiet: true },
          }),
        );
      }
      for (let i = 0; i < items.length; i += 25) {
        let req: Record<string, any> | undefined = {
          [table]: items.slice(i, i + 25).map((it) => ({ DeleteRequest: { Key: { pk: it.pk, sk: it.sk } } })),
        };
        // Retry anything DynamoDB couldn't process on the first pass.
        for (let attempt = 0; req && Object.keys(req).length && attempt < 5; attempt++) {
          const res: { UnprocessedItems?: Record<string, any> } = await db.send(new BatchWriteCommand({ RequestItems: req }));
          req = res.UnprocessedItems && Object.keys(res.UnprocessedItems).length ? res.UnprocessedItems : undefined;
        }
      }
    },

    async addMessage(chatId, msg) {
      const meta = (await db.send(new GetCommand({ TableName: table, Key: { pk: chatId, sk: META } }))).Item;
      if (!meta) throw new Error("Chat not found");
      const full: Message = { ...msg, id: newId(), createdAt: Date.now() };
      await db.send(new PutCommand({ TableName: table, Item: { pk: chatId, sk: msgKey(full), ...full } }));
      const retitle = meta.title === NEW_TITLE && msg.role === "user";
      await db.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk: chatId, sk: META },
          UpdateExpression: retitle ? "SET updatedAt = :u, title = :t" : "SET updatedAt = :u",
          ExpressionAttributeValues: retitle ? { ":u": full.createdAt, ":t": titleFrom(msg) } : { ":u": full.createdAt },
        }),
      );
      return full;
    },

    async replaceMessage(chatId, msg) {
      await db.send(
        new PutCommand({
          TableName: table,
          Item: { pk: chatId, sk: msgKey(msg), ...msg },
          ConditionExpression: "attribute_exists(pk)",
        }),
      );
    },

    async saveImage(base64) {
      const id = newId();
      const bytes = Buffer.from(base64, "base64");
      await s3.send(
        new PutObjectCommand({ Bucket: bucket, Key: imageKey(id), Body: bytes, ContentType: imageContentType(bytes) }),
      );
      return id;
    },

    async readImage(id) {
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: imageKey(id) }));
        if (!res.Body) return null;
        const bytes = await res.Body.transformToByteArray();
        return { bytes, contentType: res.ContentType || imageContentType(bytes) };
      } catch (err) {
        if ((err as { name?: string }).name === "NoSuchKey") return null;
        throw err;
      }
    },

    imageUrl(id) {
      return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: imageKey(id) }), { expiresIn: 3600 });
    },
  };
}

const backend: Backend = useCloud ? cloudBackend(CHATS_TABLE!, IMAGES_BUCKET!) : fileBackend();

export const listChats = () => backend.listChats();
export const getChat = (id: string) => backend.getChat(id);
export const createChat = () => backend.createChat();
export const deleteChat = (id: string) => backend.deleteChat(id);
export const addMessage = (chatId: string, msg: Omit<Message, "id" | "createdAt">) => backend.addMessage(chatId, msg);
export const replaceMessage = (chatId: string, msg: Message) => backend.replaceMessage(chatId, msg);
export const saveImage = (base64: string) => backend.saveImage(base64);
export const readImage = (id: string) => backend.readImage(id);
export const imageUrl = backend.imageUrl ? (id: string) => backend.imageUrl!(id) : undefined;

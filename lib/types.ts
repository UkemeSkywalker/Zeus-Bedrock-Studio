export type Role = "user" | "assistant";

export interface Message {
  id: string;
  role: Role;
  kind: "text" | "image";
  content: string; // text, or the image prompt for image messages
  imageId?: string; // set on assistant image messages
  error?: boolean;
  pending?: boolean; // image still being generated
  jobId?: string; // Higgsfield request id while pending
  createdAt: number;
}

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}

export type ChatSummary = Pick<Chat, "id" | "title" | "updatedAt">;

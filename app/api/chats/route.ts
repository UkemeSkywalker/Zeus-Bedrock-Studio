import { createChat, listChats } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await listChats());
}

export async function POST() {
  return Response.json(await createChat());
}

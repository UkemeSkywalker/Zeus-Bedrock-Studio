"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Chat, ChatSummary, Message } from "@/lib/types";
import { Arrow, ChatIcon, Download, ImageIcon, Menu, PlusCircle, SendIcon, Sparkle, Trash } from "./Icons";

type Mode = "chat" | "image";
const RATIOS = ["1:1", "16:9", "9:16", "4:3", "3:4", "3:2", "2:3"];

const tempMsg = (m: Omit<Message, "id" | "createdAt">): Message => ({
  ...m,
  id: `tmp-${Math.random().toString(36).slice(2)}`,
  createdAt: Date.now(),
});

const POLL_MS = 3000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export default function ChatApp() {
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [mode, setMode] = useState<Mode>("chat");
  const [ratio, setRatio] = useState("1:1");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const refreshChats = useCallback(async () => {
    const res = await fetch("/api/chats", { cache: "no-store" });
    if (res.ok) setChats(await res.json());
  }, []);

  useEffect(() => {
    refreshChats();
  }, [refreshChats]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  // Images take about a minute. The server only starts the job, so ask it every few
  // seconds until the message is no longer pending.
  const polling = useRef(new Set<string>());
  const pollImage = useCallback(async (cid: string, mid: string) => {
    if (polling.current.has(mid)) return;
    polling.current.add(mid);
    try {
      for (let tries = 0; tries < 300; tries++) {
        await sleep(POLL_MS);
        let msg: Message;
        try {
          const res = await fetch(`/api/image?chatId=${cid}&messageId=${mid}`, { cache: "no-store" });
          if (res.status === 404) return;
          if (!res.ok) continue;
          msg = await res.json();
        } catch {
          continue; // network blip: try again
        }
        setMessages((m) => m.map((x) => (x.id === mid ? msg : x)));
        if (!msg.pending) return;
      }
    } finally {
      polling.current.delete(mid);
    }
  }, []);

  const openChat = async (id: string) => {
    if (busy) return;
    setSidebarOpen(false);
    const res = await fetch(`/api/chats/${id}`, { cache: "no-store" });
    if (!res.ok) return refreshChats();
    const chat: Chat = await res.json();
    setChatId(chat.id);
    setMessages(chat.messages);
    for (const m of chat.messages) if (m.pending) pollImage(chat.id, m.id);
  };

  const newChat = () => {
    if (busy) return;
    setChatId(null);
    setMessages([]);
    setInput("");
    setSidebarOpen(false);
    inputRef.current?.focus();
  };

  const removeChat = async (id: string) => {
    if (busy) return;
    if (!confirm("Delete this chat and its images?")) return;
    await fetch(`/api/chats/${id}`, { method: "DELETE" });
    if (id === chatId) newChat();
    refreshChats();
  };

  const pickMode = (m: Mode) => {
    setMode(m);
    setSidebarOpen(false);
    inputRef.current?.focus();
  };

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    setBusy(true);
    setInput("");

    try {
      let id = chatId;
      if (!id) {
        const res = await fetch("/api/chats", { method: "POST" });
        const chat: Chat = await res.json();
        id = chat.id;
        setChatId(id);
      }

      if (mode === "image") {
        const pending = tempMsg({ role: "assistant", kind: "text", content: "" });
        setMessages((m) => [...m, tempMsg({ role: "user", kind: "image", content: text }), pending]);
        const res = await fetch("/api/image", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chatId: id, prompt: text, aspectRatio: ratio }),
        });
        const msg: Message = res.ok
          ? await res.json()
          : { ...pending, content: `Request failed (${res.status}): ${await res.text()}`, error: true };
        setMessages((m) => m.map((x) => (x.id === pending.id ? msg : x)));
        if (msg.pending) await pollImage(id, msg.id);
      } else {
        const pending = tempMsg({ role: "assistant", kind: "text", content: "" });
        setMessages((m) => [...m, tempMsg({ role: "user", kind: "text", content: text }), pending]);
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chatId: id, text }),
        });
        if (!res.ok || !res.body) {
          const err = `Request failed (${res.status}): ${await res.text()}`;
          setMessages((m) => m.map((x) => (x.id === pending.id ? { ...x, content: err, error: true } : x)));
        } else {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let full = "";
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            full += decoder.decode(value, { stream: true });
            const [answer, err] = full.split("\u0000");
            setMessages((m) =>
              m.map((x) =>
                x.id === pending.id
                  ? err !== undefined
                    ? { ...x, content: answer ? `${answer}\n\n⚠️ ${err}` : err, error: !answer }
                    : { ...x, content: answer }
                  : x,
              ),
            );
          }
        }
      }
    } catch (e) {
      setMessages((m) => [...m, tempMsg({ role: "assistant", kind: "text", content: `Network error: ${String(e)}`, error: true })]);
    } finally {
      setBusy(false);
      refreshChats();
      inputRef.current?.focus();
    }
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const empty = messages.length === 0;
  const activeTitle = chats.find((c) => c.id === chatId)?.title;

  const composer = (
    <div className="composer">
      <div className="composer-top">
        <span className="composer-spark"><Sparkle size={18} /></span>
        <textarea
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKey}
          rows={empty ? 2 : 1}
          placeholder={mode === "image" ? "Describe the image you want…" : "Ask me anything…"}
          disabled={busy}
          autoFocus
        />
      </div>
      <div className="composer-bar">
        <div className="seg">
          <button className={mode === "chat" ? "on" : ""} onClick={() => setMode("chat")} type="button">
            <ChatIcon size={15} /> Chat
          </button>
          <button className={mode === "image" ? "on" : ""} onClick={() => setMode("image")} type="button">
            <ImageIcon size={15} /> Image
          </button>
        </div>
        {mode === "image" && (
          <select className="pill" value={ratio} onChange={(e) => setRatio(e.target.value)} aria-label="Aspect ratio">
            {RATIOS.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        )}
        <div className="grow" />
        <span className="model-hint">{mode === "image" ? "Higgsfield Soul" : "Kimi K3"}</span>
        <button className="send" onClick={send} disabled={busy || !input.trim()} aria-label="Send" type="button">
          {busy ? <span className="spinner" /> : <SendIcon size={17} />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="shell">
      <div className={`frame ${sidebarOpen ? "sb-open" : ""}`}>
        <aside className="sidebar">
          <div className="brand">
            <span className="orb sm" />
            <span>Bedrock Studio</span>
          </div>

          <button className="new-chat" onClick={newChat} type="button">
            <PlusCircle size={17} /> New Chat
          </button>

          <p className="sb-label">Features</p>
          <nav className="sb-nav">
            <button className={mode === "chat" ? "active" : ""} onClick={() => pickMode("chat")} type="button">
              <ChatIcon size={17} /> Chat
            </button>
            <button className={mode === "image" ? "active" : ""} onClick={() => pickMode("image")} type="button">
              <ImageIcon size={17} /> Images
            </button>
          </nav>

          <div className="sb-divider" />
          <p className="sb-label">Your chats</p>
          <div className="history">
            {chats.length === 0 && <p className="muted small">No chats yet. Say hello!</p>}
            {chats.map((c) => (
              <div key={c.id} className={`h-item ${c.id === chatId ? "active" : ""}`}>
                <button className="h-title" onClick={() => openChat(c.id)} title={c.title} type="button">
                  {c.title}
                </button>
                <button className="h-del" onClick={() => removeChat(c.id)} aria-label="Delete chat" type="button">
                  <Trash size={14} />
                </button>
              </div>
            ))}
          </div>

          <div className="sb-card">
            <span className="orb xs" />
            <p className="sb-card-title">Powered by Amazon Bedrock</p>
            <p className="muted small">Kimi K3 for chat, Higgsfield Soul for images.</p>
          </div>
        </aside>
        {sidebarOpen && <div className="scrim" onClick={() => setSidebarOpen(false)} />}

        <main className="main">
          <header className="topbar">
            <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Open menu" type="button">
              <Menu />
            </button>
            <span className="pill static">
              {mode === "image" ? <ImageIcon size={14} /> : <ChatIcon size={14} />}
              {mode === "image" ? "Higgsfield Soul" : "Kimi K3"}
            </span>
            <span className="topbar-title">{!empty && activeTitle}</span>
            <span className="region">Amazon Bedrock</span>
          </header>

          {empty ? (
            <section className="welcome">
              <span className="orb lg" />
              <p className="eyebrow">Welcome back</p>
              <h1>Bring your ideas to life today</h1>
              {composer}
              <div className="cards">
                <button className="feature" onClick={() => pickMode("image")} type="button">
                  <span className="f-icon"><ImageIcon size={17} /></span>
                  <span className="f-arrow"><Arrow size={18} /></span>
                  <span className="f-title">Image Generator</span>
                  <span className="f-text">Turn ideas into stunning visuals in seconds.</span>
                </button>
                <button className="feature" onClick={() => pickMode("chat")} type="button">
                  <span className="f-icon"><ChatIcon size={17} /></span>
                  <span className="f-arrow"><Arrow size={18} /></span>
                  <span className="f-title">Chat Assistant</span>
                  <span className="f-text">Ask questions, write, plan and code with Kimi K3.</span>
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="thread">
                {messages.map((m) => (
                  <MessageView key={m.id} m={m} />
                ))}
                <div ref={endRef} />
              </section>
              <div className="dock">{composer}</div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function MessageView({ m }: { m: Message }) {
  if (m.role === "user") {
    return (
      <div className="row user">
        <div className="bubble user">
          {m.kind === "image" && <span className="tag"><ImageIcon size={13} /> Image prompt</span>}
          {m.content}
        </div>
      </div>
    );
  }

  const pending = m.pending || (!m.content && !m.imageId);
  return (
    <div className="row bot">
      <span className="orb xs avatar" />
      <div className={`bubble bot ${m.error ? "error" : ""}`}>
        {pending ? (
          <span className="typing"><i /><i /><i /></span>
        ) : m.kind === "image" && m.imageId ? (
          <figure className="gen">
            {/* Plain <img>: we deliberately don't use next/image */}
            <img src={`/api/images/${m.imageId}`} alt={m.content} />
            <figcaption>
              <span>{m.content}</span>
              <a href={`/api/images/${m.imageId}`} download={`bedrock-${m.imageId.slice(0, 8)}.png`} aria-label="Download image">
                <Download size={16} />
              </a>
            </figcaption>
          </figure>
        ) : (
          <div className="md">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{m.content}</ReactMarkdown>
          </div>
        )}
      </div>
    </div>
  );
}

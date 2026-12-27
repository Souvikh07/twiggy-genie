"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flame,
  Mic,
  MicOff,
  Minus,
  Plus,
  RotateCcw,
  Send,
  ShoppingBag,
  Sparkles,
  Sun,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { NavBar } from "@/components/NavBar";

interface ToolTraceItem {
  name: string;
  args: Record<string, unknown>;
  result?: unknown;
  isError?: boolean;
  durationMs?: number;
}

interface PreviewCardData {
  confirmation_id: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  lines: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  address: {
    city: string;
    text: string;
  };
  warnings: string[];
  requires_high_value_confirmation?: boolean;
  requires_over_budget_confirmation?: boolean;
  high_value_second_prompt_shown?: boolean;
  over_budget_second_prompt_shown?: boolean;
  placed_order_id?: string;
}

interface CartState {
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    spice_level: number;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number | null;
  constraints: Record<string, unknown>;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  trace?: ToolTraceItem[];
  preview?: PreviewCardData | null;
  order?: Record<string, unknown> | null;
}

interface LiveOrderStatus {
  order_id: string;
  status: string;
  eta_minutes: number;
  total: number;
}

interface ContextSuggestion {
  suggestion_text: string;
  suggested_prompt: string;
  weather: { temperature_c: number | null; condition: string; source: string };
}

interface UsualItem {
  dish_id: string;
  name: string;
  restaurant_name: string;
  order_count: number;
}

interface SpeechRecInstance {
  lang: string;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SAMPLE_PROMPTS = [
  "Order something spicy under ₹300 that arrives in 30 minutes, no peanuts",
  "Kuch teekha 300 ke andar bhej do, bina peanut",
  "Order my usual",
  "Make it two",
];

export default function ChatPage() {
  const router = useRouter();
  const [unauth, setUnauth] = useState(false);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [threadId, setThreadId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [cart, setCart] = useState<CartState | null>(null);
  const [activePreview, setActivePreview] = useState<PreviewCardData | null>(null);
  const [liveOrder, setLiveOrder] = useState<LiveOrderStatus | null>(null);
  const [suggestion, setSuggestion] = useState<ContextSuggestion | null>(null);
  const [usuals, setUsuals] = useState<UsualItem[]>([]);
  const [voiceOut, setVoiceOut] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const msgSeqRef = useRef(0);
  const sseRef = useRef<EventSource | null>(null);

  const fetchCart = useCallback(async () => {
    const res = await fetch("/api/cart", { cache: "no-store" });
    if (res.status === 401) {
      setUnauth(true);
      return;
    }
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
    }
  }, []);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => {
        if (res.status === 401) {
          setUnauth(true);
          return;
        }
        void fetch("/api/suggestions", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.suggestion) setSuggestion(d.suggestion);
          })
          .catch(() => {});
        void fetch("/api/orders/usual", { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (d?.usuals) setUsuals(d.usuals);
          })
          .catch(() => {});
      })
      .finally(() => {
        setLoadingAuth(false);
        void fetchCart();
      });

    return () => {
      sseRef.current?.close();
    };
  }, [fetchCart]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, liveOrder]);

  function startOrderSse(orderId: string) {
    sseRef.current?.close();
    const es = new EventSource(`/api/orders/${orderId}/stream`);
    sseRef.current = es;
    es.addEventListener("status", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent<string>).data) as LiveOrderStatus;
        setLiveOrder(data);
        if (data.status === "DELIVERED" || data.status === "CANCELLED") {
          es.close();
        }
      } catch {
        // ignore parse errors
      }
    });
  }

  function speakText(text: string) {
    if (!voiceOut || typeof window === "undefined" || !("speechSynthesis" in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = "en-IN";
      window.speechSynthesis.speak(utter);
    } catch {
      // text fallback already visible
    }
  }

  function handleVoiceInput() {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecInstance;
      webkitSpeechRecognition?: new () => SpeechRecInstance;
    };
    const Rec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!Rec) {
      setVoiceNotice("Browser SpeechRecognition unavailable — please type your request below.");
      return;
    }
    setVoiceNotice(null);
    const rec = new Rec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      setVoiceNotice("Voice capture error — using text fallback.");
    };
    rec.onend = () => {
      setListening(false);
    };
    rec.start();
  }

  async function handleStartGroupOrder() {
    const res = await fetch("/api/group", { method: "POST" });
    if (res.ok) {
      const data = (await res.json()) as { group: { share_code: string } };
      router.push(`/group/${data.group.share_code}`);
    }
  }

  async function sendTurn(text: string, opts?: { confirmOrder?: boolean }) {
    if (sending) return;
    const trimmed = text.trim();
    if (!trimmed && !opts?.confirmOrder) return;

    setErrorBanner(null);
    setSending(true);

    const userDisplay = trimmed || "Confirm order";
    msgSeqRef.current += 1;
    const seq = msgSeqRef.current;
    const userIdMsg = `usr-${seq}`;
    const assistantId = `ast-${seq}`;

    setMessages((prev) => [
      ...prev,
      { id: userIdMsg, role: "user", content: userDisplay },
      { id: assistantId, role: "assistant", content: "", trace: [] },
    ]);
    if (!opts?.confirmOrder) setInput("");

    let fullAssistantText = "";

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: userDisplay,
          thread_id: threadId,
          confirm_order: opts?.confirmOrder,
          stream: true,
        }),
      });

      if (res.status === 401) {
        setUnauth(true);
        return;
      }
      if (!res.ok || !res.body) {
        const errText = await res.text();
        setErrorBanner(errText || "Failed to send message");
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          if (!line.trim()) continue;
          const ev = JSON.parse(line) as Record<string, unknown>;

          if (ev.type === "thread" && typeof ev.thread_id === "string") {
            setThreadId(ev.thread_id);
          } else if (ev.type === "tool_start") {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      trace: [
                        ...(m.trace ?? []),
                        {
                          name: String(ev.name),
                          args: (ev.args as Record<string, unknown>) ?? {},
                        },
                      ],
                    }
                  : m
              )
            );
          } else if (ev.type === "tool_result") {
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantId) return m;
                const list = [...(m.trace ?? [])];
                for (let i = list.length - 1; i >= 0; i--) {
                  if (list[i].name === ev.name && list[i].result === undefined) {
                    list[i] = {
                      ...list[i],
                      result: ev.result,
                      isError: Boolean(ev.isError),
                      durationMs: Number(ev.durationMs ?? 0),
                    };
                    break;
                  }
                }
                return { ...m, trace: list };
              })
            );
          } else if (ev.type === "text_delta" && typeof ev.delta === "string") {
            fullAssistantText += ev.delta;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: m.content + ev.delta }
                  : m
              )
            );
          } else if (ev.type === "preview") {
            const prevObj = ev.preview as PreviewCardData;
            setActivePreview(prevObj);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, preview: prevObj } : m
              )
            );
          } else if (ev.type === "order") {
            setActivePreview(null);
            const ord = ev.order as LiveOrderStatus;
            setLiveOrder(ord);
            if (ord?.order_id) {
              startOrderSse(ord.order_id);
            }
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, order: ev.order as Record<string, unknown> }
                  : m
              )
            );
          } else if (ev.type === "cart") {
            setCart(ev.cart as CartState);
          } else if (ev.type === "error" && typeof ev.message === "string") {
            setErrorBanner(ev.message);
          }
        }
      }
      if (fullAssistantText) {
        speakText(fullAssistantText);
      }
      await fetchCart();
    } catch {
      setErrorBanner("Connection interrupted while streaming response.");
    } finally {
      setSending(false);
    }
  }

  async function updateCartQty(dishId: string, quantity: number) {
    const res = await fetch(`/api/cart/items/${dishId}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quantity }),
    });
    if (res.ok) {
      const data = await res.json();
      setCart(data.cart);
      setActivePreview(null);
    }
  }

  return (
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        {loadingAuth ? (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-[75vh] animate-pulse rounded-3xl border border-stone-200 bg-white/80 lg:col-span-8" />
            <div className="h-[45vh] animate-pulse rounded-3xl border border-stone-200 bg-white/80 lg:col-span-4" />
          </div>
        ) : unauth ? (
          <div className="mx-auto max-w-md rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-lg">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
              <Bot className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-xl font-bold text-stone-900">
              Sign in to use Genie
            </h1>
            <p className="mt-2 text-sm text-stone-600">
              Try one of the 4 instant demo accounts or create your own profile to start
              ordering safely.
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-orange-700"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-xl border border-stone-300 px-5 py-2.5 text-sm font-semibold text-stone-800 hover:bg-stone-50"
              >
                Sign up
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            {/* Chat Column */}
            <section className="flex h-[calc(100vh-7.5rem)] flex-col overflow-hidden rounded-3xl border border-stone-200/90 bg-white shadow-lg shadow-stone-900/5 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200/80 bg-stone-50/60 px-5 py-3.5">
                <div className="flex items-center gap-2.5">
                  <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-xs">
                    <Bot className="h-4 w-4" />
                  </div>
                  <div>
                    <h1 className="text-sm font-bold text-stone-900">Genie Assistant</h1>
                    <p className="text-[11px] text-stone-500">
                      MCP client on <code className="rounded bg-stone-200/70 px-1">/mcp</code> • English &amp; Hinglish
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVoiceOut((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                      voiceOut
                        ? "border-orange-400 bg-orange-50 text-orange-800"
                        : "border-stone-200 bg-white text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    {voiceOut ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" />
                    )}
                    <span className="hidden sm:inline">
                      {voiceOut ? "Voice On" : "Voice Off"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleStartGroupOrder}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50"
                  >
                    <Users className="h-3.5 w-3.5 text-orange-600" />
                    <span className="hidden sm:inline">Group Order</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setThreadId(undefined);
                      setMessages([]);
                      setActivePreview(null);
                      setLiveOrder(null);
                      sseRef.current?.close();
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    New
                  </button>
                </div>
              </div>

              {suggestion && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-100 bg-gradient-to-r from-sky-50 to-indigo-50/40 px-5 py-2 text-xs text-sky-950">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Sun className="h-3.5 w-3.5 text-amber-500" />
                    {suggestion.suggestion_text}
                  </span>
                  <button
                    type="button"
                    onClick={() => sendTurn(suggestion.suggested_prompt)}
                    className="inline-flex items-center gap-1 rounded-lg bg-sky-700 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-sky-800"
                  >
                    Try this <ChevronRight className="h-3 w-3" />
                  </button>
                </div>
              )}

              {errorBanner && (
                <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs font-medium text-amber-900">
                  {errorBanner}
                </div>
              )}
              {voiceNotice && (
                <div className="border-b border-stone-200 bg-stone-50 px-5 py-1.5 text-xs text-stone-600">
                  {voiceNotice}
                </div>
              )}

              <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
                {messages.length === 0 && (
                  <div className="animate-fade-up rounded-2xl border border-dashed border-stone-300 bg-stone-50/70 p-6">
                    <div className="flex items-center gap-2 text-sm font-bold text-stone-900">
                      <Sparkles className="h-4 w-4 text-orange-600" />
                      Ask Genie in English or Hinglish
                    </div>
                    <p className="mt-1 text-xs text-stone-600">
                      Your diet, allergies, city, and budget limits are enforced on every tool call.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {SAMPLE_PROMPTS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => sendTurn(p)}
                          className="rounded-full border border-stone-300 bg-white px-3.5 py-1.5 text-xs font-medium text-stone-700 shadow-2xs transition hover:border-orange-400 hover:bg-orange-50/50 hover:text-orange-800"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    {usuals.length > 0 && (
                      <div className="mt-5 border-t border-stone-200 pt-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-stone-500">
                          Your Usuals
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {usuals.map((u) => (
                            <button
                              key={u.dish_id}
                              type="button"
                              onClick={() => sendTurn(`Order my usual ${u.name}`)}
                              className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-900 transition hover:bg-orange-100"
                            >
                              {u.name} • {u.restaurant_name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`animate-fade-up flex flex-col ${
                      m.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    {m.role === "assistant" && m.trace && m.trace.length > 0 && (
                      <details className="mb-2 w-full max-w-2xl rounded-2xl border border-stone-200 bg-stone-50/80 px-3.5 py-2 text-xs">
                        <summary className="flex cursor-pointer items-center gap-1.5 font-semibold text-stone-700">
                          <Wrench className="h-3.5 w-3.5 text-orange-600" />
                          MCP Tool Trace ({m.trace.length} call
                          {m.trace.length === 1 ? "" : "s"})
                        </summary>
                        <div className="mt-2.5 space-y-2">
                          {m.trace.map((t, idx) => (
                            <div
                              key={`${t.name}-${idx}`}
                              className="rounded-xl border border-stone-200 bg-white p-2.5"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-bold text-stone-900">
                                  {t.name}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                    t.isError
                                      ? "bg-rose-100 text-rose-700"
                                      : "bg-emerald-100 text-emerald-700"
                                  }`}
                                >
                                  {t.durationMs !== undefined ? `${t.durationMs}ms` : "running..."}
                                  {t.isError ? " • ERROR" : ""}
                                </span>
                              </div>
                              <pre className="mt-1.5 overflow-x-auto text-[11px] text-stone-600">
                                {JSON.stringify(t.args)}
                              </pre>
                              {t.result !== undefined && (
                                <pre className="mt-1.5 max-h-28 overflow-auto rounded-lg bg-stone-50 p-2 text-[10px] text-stone-600">
                                  {JSON.stringify(t.result, null, 2)}
                                </pre>
                              )}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    <div
                      className={`max-w-2xl whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-2xs ${
                        m.role === "user"
                          ? "bg-stone-900 text-white"
                          : "border border-stone-200 bg-white text-stone-900"
                      }`}
                    >
                      {m.content || (
                        <span className="animate-pulse-soft inline-flex items-center gap-1.5 text-stone-500">
                          Thinking &amp; checking safe options...
                        </span>
                      )}
                    </div>

                    {m.preview && (
                      <div className="mt-2.5 w-full max-w-md rounded-2xl border border-orange-200 bg-gradient-to-br from-orange-50 to-amber-50/60 p-4 text-xs shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-orange-950">
                            Order Preview • {m.preview.restaurant.name}
                          </span>
                          <span className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[10px] text-orange-800">
                            {m.preview.confirmation_id.slice(0, 14)}…
                          </span>
                        </div>
                        <ul className="mt-2.5 space-y-1 text-stone-800">
                          {m.preview.lines.map((l) => (
                            <li key={l.dish_id} className="flex justify-between">
                              <span>
                                <strong>{l.quantity}×</strong> {l.name}
                              </span>
                              <span className="font-semibold">₹{l.line_total}</span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2.5 flex justify-between border-t border-orange-200/80 pt-2 text-sm font-extrabold text-stone-900">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-600">
                            <Clock className="h-3.5 w-3.5 text-orange-600" />
                            ETA {m.preview.eta_minutes} min
                          </span>
                          <span>₹{m.preview.total}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-stone-600">
                          Deliver to: {m.preview.address.text} ({m.preview.address.city})
                        </p>
                        {m.preview.warnings.length > 0 && (
                          <div className="mt-2 rounded-xl bg-amber-100/90 px-2.5 py-1.5 text-[11px] font-medium text-amber-950">
                            {m.preview.warnings.join(" ")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {liveOrder && (
                  <div className="animate-fade-up rounded-2xl border border-emerald-200 bg-emerald-50/90 p-3.5 text-xs text-emerald-950 shadow-xs">
                    <div className="flex items-center justify-between font-bold">
                      <span className="inline-flex items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        Live SSE Order Tracker: <span className="font-mono">{liveOrder.order_id}</span>
                      </span>
                      <span className="rounded-full bg-emerald-700 px-2.5 py-0.5 text-[10px] font-bold text-white">
                        {liveOrder.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-emerald-900">
                      Total ₹{liveOrder.total} • ETA {liveOrder.eta_minutes} min •{" "}
                      <Link href="/orders" className="font-semibold underline">
                        View / Cancel in Orders →
                      </Link>
                    </p>
                  </div>
                )}

                <div ref={endRef} />
              </div>

              {activePreview && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-orange-200 bg-orange-50/90 px-5 py-3">
                  <span className="text-xs font-semibold text-orange-950">
                    {activePreview.requires_high_value_confirmation &&
                    !activePreview.high_value_second_prompt_shown
                      ? `Preview ₹${activePreview.total} (>₹2,000) — click Confirm to verify high-value order`
                      : `Ready to place ₹${activePreview.total} order from ${activePreview.restaurant.name}?`}
                  </span>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => sendTurn("yes", { confirmOrder: true })}
                    className="rounded-xl bg-orange-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
                  >
                    Confirm Order
                  </button>
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendTurn(input);
                }}
                className="flex gap-2 border-t border-stone-200 bg-white p-4"
              >
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  title="Voice input (Web Speech API)"
                  className={`inline-flex items-center justify-center rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                    listening
                      ? "border-rose-500 bg-rose-50 text-rose-700"
                      : "border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  {listening ? (
                    <MicOff className="h-4 w-4 animate-pulse" />
                  ) : (
                    <Mic className="h-4 w-4" />
                  )}
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Genie in English or Hinglish..."
                  className="flex-1 rounded-xl border border-stone-300 px-4 py-2.5 text-sm transition focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/15"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">{sending ? "Sending" : "Send"}</span>
                </button>
              </form>
            </section>

            {/* Live Cart Sidebar */}
            <aside className="flex flex-col rounded-3xl border border-stone-200/90 bg-white p-5 shadow-lg shadow-stone-900/5 lg:col-span-4">
              <div className="flex items-center justify-between border-b border-stone-100 pb-3.5">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="h-4 w-4 text-orange-600" />
                  <h2 className="text-base font-bold text-stone-900">Live Cart</h2>
                </div>
                {cart && (
                  <span className="rounded-full bg-stone-100 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-stone-600">
                    v{cart.version}
                  </span>
                )}
              </div>

              {!cart || cart.items.length === 0 ? (
                <div className="my-auto py-12 text-center">
                  <div className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-stone-100 text-stone-400">
                    <ShoppingBag className="h-5 w-5" />
                  </div>
                  <p className="mt-3 text-sm font-medium text-stone-700">
                    Your cart is empty
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    Ask Genie to find safe dishes in your city.
                  </p>
                </div>
              ) : (
                <div className="mt-4 flex flex-1 flex-col space-y-4">
                  {cart.restaurant && (
                    <div className="rounded-2xl border border-stone-200 bg-stone-50/80 p-3.5 text-xs">
                      <div className="font-bold text-stone-900">
                        {cart.restaurant.name}
                      </div>
                      <div className="mt-0.5 text-stone-500">
                        {cart.restaurant.cuisine} • {cart.restaurant.city}
                      </div>
                    </div>
                  )}

                  <ul className="divide-y divide-stone-100 text-sm">
                    {cart.items.map((item) => (
                      <li key={item.dish_id} className="py-3">
                        <div className="flex justify-between font-semibold text-stone-900">
                          <span>{item.name}</span>
                          <span>₹{item.line_total}</span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between text-xs text-stone-500">
                          <span className="inline-flex items-center gap-1.5">
                            <span>₹{item.unit_price}</span>
                            <span>•</span>
                            <span className="inline-flex items-center gap-0.5 text-orange-700">
                              <Flame className="h-3 w-3" />
                              {item.spice_level}/5
                            </span>
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label="Decrease quantity"
                              onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 text-stone-700 transition hover:bg-stone-100"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="w-5 text-center font-bold text-stone-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="Increase quantity"
                              onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-stone-300 text-stone-700 transition hover:bg-stone-100"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="mt-auto border-t border-stone-200 pt-3.5 text-sm">
                    <div className="flex justify-between text-base font-extrabold text-stone-900">
                      <span>Total</span>
                      <span>₹{cart.total}</span>
                    </div>
                    {cart.eta_minutes !== null && (
                      <div className="mt-1 flex justify-between text-xs text-stone-600">
                        <span>Estimated ETA</span>
                        <span className="font-semibold">{cart.eta_minutes} min</span>
                      </div>
                    )}
                  </div>

                  {Object.keys(cart.constraints ?? {}).length > 0 && (() => {
                    const c = cart.constraints as {
                      maxTotal?: number;
                      maxEtaMinutes?: number;
                      minSpice?: number;
                      maxSpice?: number;
                      vegOnly?: boolean;
                      jainOnly?: boolean;
                      excludedAllergens?: string[];
                    };
                    const pills: string[] = [];
                    if (c.maxTotal !== undefined) pills.push(`Max ₹${c.maxTotal}`);
                    if (c.maxEtaMinutes !== undefined) pills.push(`ETA ≤ ${c.maxEtaMinutes} min`);
                    if (c.minSpice !== undefined) pills.push(`Spice ≥ ${c.minSpice}`);
                    if (c.maxSpice !== undefined) pills.push(`Spice ≤ ${c.maxSpice}`);
                    if (c.vegOnly) pills.push("Veg only");
                    if (c.jainOnly) pills.push("Jain only");
                    if (c.excludedAllergens?.length) {
                      for (const a of c.excludedAllergens) pills.push(`No ${a}`);
                    }
                    if (pills.length === 0) return null;
                    return (
                      <div className="rounded-xl border border-stone-200 bg-stone-50 p-3 text-[11px] text-stone-600">
                        <div className="font-semibold text-stone-800">Active guardrails</div>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {pills.map((pill) => (
                            <span
                              key={pill}
                              className="rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-stone-700"
                            >
                              {pill}
                            </span>
                          ))}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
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
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {loadingAuth ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-sm text-zinc-600">
            Loading Genie...
          </div>
        ) : unauth ? (
          <div className="mx-auto max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
            <h1 className="text-xl font-bold text-zinc-900">Sign in to use Genie</h1>
            <p className="mt-2 text-sm text-zinc-600">
              Use one of the 4 demo logins or create your own account to start ordering.
            </p>
            <div className="mt-5 flex justify-center gap-3">
              <Link
                href="/login"
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-semibold text-zinc-800"
              >
                Sign up
              </Link>
            </div>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <section className="flex h-[calc(100vh-8.5rem)] flex-col rounded-2xl border border-zinc-200 bg-white shadow-sm lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-5 py-3">
                <div>
                  <h1 className="text-base font-bold text-zinc-900">Genie Assistant</h1>
                  <p className="text-xs text-zinc-500">
                    Connected to <code className="rounded bg-zinc-100 px-1">/mcp</code> • English &amp; Hinglish
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setVoiceOut((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                      voiceOut
                        ? "border-orange-500 bg-orange-50 text-orange-800"
                        : "border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                    }`}
                  >
                    {voiceOut ? "Voice Out: ON" : "Voice Out: OFF"}
                  </button>
                  <button
                    type="button"
                    onClick={handleStartGroupOrder}
                    className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                  >
                    Group Order Link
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
                    className="rounded-lg border border-zinc-200 px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-50"
                  >
                    New Chat
                  </button>
                </div>
              </div>

              {suggestion && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 bg-sky-50/70 px-5 py-2 text-xs text-sky-950">
                  <span>{suggestion.suggestion_text}</span>
                  <button
                    type="button"
                    onClick={() => sendTurn(suggestion.suggested_prompt)}
                    className="rounded-md bg-sky-700 px-2.5 py-1 font-medium text-white hover:bg-sky-800"
                  >
                    Try suggestion
                  </button>
                </div>
              )}

              {errorBanner && (
                <div className="border-b border-amber-200 bg-amber-50 px-5 py-2 text-xs text-amber-900">
                  {errorBanner}
                </div>
              )}
              {voiceNotice && (
                <div className="border-b border-zinc-200 bg-zinc-50 px-5 py-1.5 text-xs text-zinc-600">
                  {voiceNotice}
                </div>
              )}

              <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
                {messages.length === 0 && (
                  <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50 p-5">
                    <p className="text-sm font-medium text-zinc-800">
                      Try asking Genie naturally (English or Hinglish):
                    </p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {SAMPLE_PROMPTS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => sendTurn(p)}
                          className="rounded-full border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-700 hover:border-orange-400 hover:text-orange-700"
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                    {usuals.length > 0 && (
                      <div className="mt-4 border-t border-zinc-200 pt-3">
                        <p className="text-xs font-semibold text-zinc-600">
                          Your usuals:
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-2">
                          {usuals.map((u) => (
                            <button
                              key={u.dish_id}
                              type="button"
                              onClick={() => sendTurn(`Order my usual ${u.name}`)}
                              className="rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-medium text-orange-900 hover:bg-orange-100"
                            >
                              {u.name} ({u.restaurant_name})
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
                    className={`flex flex-col ${
                      m.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    {m.role === "assistant" && m.trace && m.trace.length > 0 && (
                      <details className="mb-1.5 w-full max-w-2xl rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs">
                        <summary className="cursor-pointer font-medium text-zinc-700">
                          MCP Tool Trace ({m.trace.length} call
                          {m.trace.length === 1 ? "" : "s"})
                        </summary>
                        <div className="mt-2 space-y-2">
                          {m.trace.map((t, idx) => (
                            <div
                              key={`${t.name}-${idx}`}
                              className="rounded border border-zinc-200 bg-white p-2"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-mono font-semibold text-zinc-900">
                                  {t.name}
                                </span>
                                <span
                                  className={`text-[11px] ${
                                    t.isError ? "text-red-600" : "text-emerald-700"
                                  }`}
                                >
                                  {t.durationMs !== undefined ? `${t.durationMs}ms` : "running..."}
                                  {t.isError ? " • ERROR" : ""}
                                </span>
                              </div>
                              <pre className="mt-1 overflow-x-auto text-[11px] text-zinc-600">
                                {JSON.stringify(t.args)}
                              </pre>
                              {t.result !== undefined && (
                                <pre className="mt-1 max-h-28 overflow-auto rounded bg-zinc-50 p-1.5 text-[10px] text-zinc-600">
                                  {JSON.stringify(t.result, null, 2)}
                                </pre>
                              )}
                            </div>
                          ))}
                        </div>
                      </details>
                    )}

                    <div
                      className={`max-w-2xl whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        m.role === "user"
                          ? "bg-zinc-900 text-white"
                          : "border border-zinc-200 bg-white text-zinc-900"
                      }`}
                    >
                      {m.content || (sending ? "Thinking..." : "")}
                    </div>

                    {m.preview && (
                      <div className="mt-2 w-full max-w-md rounded-xl border border-orange-200 bg-orange-50/70 p-4 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-orange-950">
                            Order Preview • {m.preview.restaurant.name}
                          </span>
                          <span className="font-mono text-[10px] text-orange-800">
                            {m.preview.confirmation_id.slice(0, 14)}…
                          </span>
                        </div>
                        <ul className="mt-2 space-y-1 text-zinc-800">
                          {m.preview.lines.map((l) => (
                            <li key={l.dish_id} className="flex justify-between">
                              <span>
                                {l.quantity}× {l.name}
                              </span>
                              <span>₹{l.line_total}</span>
                            </li>
                          ))}
                        </ul>
                        <div className="mt-2 flex justify-between border-t border-orange-200 pt-2 font-bold text-zinc-900">
                          <span>Total (ETA {m.preview.eta_minutes} min)</span>
                          <span>₹{m.preview.total}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-zinc-600">
                          To: {m.preview.address.text} ({m.preview.address.city})
                        </p>
                        {m.preview.warnings.length > 0 && (
                          <div className="mt-2 rounded bg-amber-100 px-2 py-1 text-[11px] text-amber-900">
                            {m.preview.warnings.join(" ")}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {liveOrder && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-950">
                    <div className="flex items-center justify-between font-semibold">
                      <span>
                        Live Order Tracker (SSE): {liveOrder.order_id}
                      </span>
                      <span className="rounded bg-emerald-700 px-2 py-0.5 text-[10px] text-white">
                        {liveOrder.status}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px]">
                      Total ₹{liveOrder.total} • ETA {liveOrder.eta_minutes} min •{" "}
                      <Link href="/orders" className="underline">
                        Manage / Cancel in Orders
                      </Link>
                    </p>
                  </div>
                )}

                <div ref={endRef} />
              </div>

              {activePreview && (
                <div className="flex items-center justify-between border-t border-orange-200 bg-orange-50 px-5 py-2.5">
                  <span className="text-xs font-medium text-orange-950">
                    {activePreview.requires_high_value_confirmation &&
                    !activePreview.high_value_second_prompt_shown
                      ? `Preview ₹${activePreview.total} (>₹2,000) — click Confirm to verify high-value order`
                      : `Ready to place ₹${activePreview.total} order from ${activePreview.restaurant.name}?`}
                  </span>
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => sendTurn("yes", { confirmOrder: true })}
                    className="rounded-lg bg-orange-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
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
                className="flex gap-2 border-t border-zinc-200 p-4"
              >
                <button
                  type="button"
                  onClick={handleVoiceInput}
                  title="Voice input (Web Speech API)"
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                    listening
                      ? "border-red-500 bg-red-50 text-red-700"
                      : "border-zinc-300 text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  {listening ? "Listening..." : "Mic"}
                </button>
                <input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Ask Genie (English or Hinglish)..."
                  className="flex-1 rounded-xl border border-zinc-300 px-4 py-2.5 text-sm focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  className="rounded-xl bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  {sending ? "..." : "Send"}
                </button>
              </form>
            </section>

            {/* Live Cart Sidebar */}
            <aside className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm lg:col-span-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-zinc-900">Live Cart</h2>
                {cart && (
                  <span className="rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-600">
                    v{cart.version}
                  </span>
                )}
              </div>

              {!cart || cart.items.length === 0 ? (
                <p className="mt-4 text-sm text-zinc-500">
                  Your cart is empty. Ask Genie to search and add a safe dish.
                </p>
              ) : (
                <div className="mt-4 space-y-4">
                  {cart.restaurant && (
                    <div className="rounded-xl bg-zinc-50 p-3 text-xs">
                      <div className="font-semibold text-zinc-900">
                        {cart.restaurant.name}
                      </div>
                      <div className="text-zinc-500">
                        {cart.restaurant.cuisine} • {cart.restaurant.city}
                      </div>
                    </div>
                  )}

                  <ul className="divide-y divide-zinc-100 text-sm">
                    {cart.items.map((item) => (
                      <li key={item.dish_id} className="py-2.5">
                        <div className="flex justify-between font-medium text-zinc-900">
                          <span>{item.name}</span>
                          <span>₹{item.line_total}</span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-xs text-zinc-500">
                          <span>
                            ₹{item.unit_price} • spice {item.spice_level}/5
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.dish_id, item.quantity - 1)}
                              className="h-6 w-6 rounded border border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                            >
                              -
                            </button>
                            <span className="w-4 text-center font-semibold text-zinc-900">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.dish_id, item.quantity + 1)}
                              className="h-6 w-6 rounded border border-zinc-300 text-zinc-700 hover:bg-zinc-100"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>

                  <div className="border-t border-zinc-200 pt-3 text-sm">
                    <div className="flex justify-between font-bold text-zinc-900">
                      <span>Total</span>
                      <span>₹{cart.total}</span>
                    </div>
                    {cart.eta_minutes !== null && (
                      <div className="mt-1 flex justify-between text-xs text-zinc-600">
                        <span>Estimated ETA</span>
                        <span>{cart.eta_minutes} min</span>
                      </div>
                    )}
                  </div>

                  {Object.keys(cart.constraints ?? {}).length > 0 && (
                    <div className="rounded-lg bg-zinc-50 p-2.5 text-[11px] text-zinc-600">
                      <span className="font-semibold">Active constraints:</span>{" "}
                      {JSON.stringify(cart.constraints)}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}

import Link from "next/link";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Cpu,
  MapPin,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
} from "lucide-react";
import { NavBar } from "@/components/NavBar";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];

export default function HomePage() {
  return (
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-16">
        <section className="animate-fade-up relative overflow-hidden rounded-3xl border border-stone-200/80 bg-white p-8 shadow-xl shadow-stone-900/5 sm:p-14">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-orange-100/70 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-24 -left-16 h-64 w-64 rounded-full bg-amber-100/60 blur-3xl" />

          <div className="relative">
            <div className="inline-flex items-center gap-2 rounded-full border border-orange-200 bg-orange-50 px-3.5 py-1 text-xs font-semibold text-orange-800">
              <Sparkles className="h-3.5 w-3.5 text-orange-600" />
              <span>6 Indian Cities • 120 Restaurants • 3,000 Dishes • 40/40 Eval Pass</span>
            </div>

            <h1 className="mt-5 max-w-3xl text-4xl font-extrabold tracking-tight text-stone-900 sm:text-5xl lg:text-6xl">
              Safe AI food ordering over{" "}
              <span className="bg-gradient-to-r from-orange-600 to-amber-600 bg-clip-text text-transparent">
                MCP &amp; Genie chat
              </span>
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-stone-600 sm:text-lg">
              Say what you crave in English or Hinglish. Genie filters your city&apos;s
              menus through code-enforced allergen, diet, budget, ETA, and
              prompt-injection guardrails—backed by a stateless Streamable HTTP MCP server
              at <code className="rounded-md bg-stone-100 px-1.5 py-0.5 text-sm font-semibold text-stone-800">/mcp</code>.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/chat"
                className="inline-flex items-center gap-2 rounded-xl bg-orange-600 px-6 py-3.5 text-sm font-semibold text-white shadow-md shadow-orange-600/20 transition hover:bg-orange-700 active:scale-[0.99]"
              >
                Open Genie Chat
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-xl border border-stone-300 bg-white px-5 py-3.5 text-sm font-semibold text-stone-800 transition hover:border-stone-400 hover:bg-stone-50"
              >
                Try 4 Demo Logins
              </Link>
              <Link
                href="/profile"
                className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-5 py-3.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
              >
                <Terminal className="h-4 w-4 text-stone-500" />
                MCP Tokens
              </Link>
              <Link
                href="/orders"
                className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-stone-50 px-5 py-3.5 text-sm font-semibold text-stone-700 transition hover:bg-stone-100"
              >
                Track Orders
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-2 text-xs text-stone-500">
              <MapPin className="h-3.5 w-3.5 text-orange-600" />
              <span className="font-medium text-stone-700">Live delivery hubs:</span>
              {CITIES.map((city) => (
                <span
                  key={city}
                  className="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 font-medium text-stone-700"
                >
                  {city}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-stone-900">
              Code-Enforced Safety
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
              One <code>checkCart</code> gate blocks diet &amp; allergen conflicts, closed
              restaurants, cross-city dishes, prompt injections, and orders above ₹2,000
              without explicit second confirmation.
            </p>
          </div>

          <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-700">
              <Cpu className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-stone-900">
              Remote MCP Server at <code>/mcp</code>
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
              Stateless Streamable HTTP powered by <code>mcp-handler</code> 2.6 &amp; MCP
              SDK v2 with Bearer auth, Zod input/output schemas, and 9 commerce tools ready
              for Cursor, Claude Desktop, and MCP Inspector.
            </p>
          </div>

          <div className="rounded-2xl border border-stone-200/80 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:col-span-2 lg:col-span-1">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Bot className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-base font-bold text-stone-900">
              Genie Streaming Agent
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-stone-600">
              Talks directly to <code>/mcp</code> as an MCP client with live tool traces,
              SSE order updates, Hinglish, voice input/output, weather suggestions, and
              shared group carts.
            </p>
          </div>
        </section>

        <section className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-stone-200/80 bg-white/90 px-6 py-4 text-xs text-stone-600">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              0 constraint violations across 40 eval intents
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-stone-800">
              <Users className="h-4 w-4 text-orange-600" />
              Group ordering with dual host + friend safety checks
            </span>
          </div>
          <Link
            href="/api/health"
            className="font-mono font-medium text-stone-500 underline-offset-4 hover:text-stone-900 hover:underline"
          >
            /api/health
          </Link>
        </section>
      </main>
    </div>
  );
}

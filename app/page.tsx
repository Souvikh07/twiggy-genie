import Link from "next/link";
import { NavBar } from "@/components/NavBar";

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-5xl px-6 py-16">
        <div className="rounded-3xl border border-zinc-200 bg-white p-8 shadow-sm sm:p-12">
          <span className="inline-flex items-center rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
            Twiggy Genie • 6 Indian Cities • 120 Restaurants • 3,000 Dishes
          </span>
          <h1 className="mt-4 text-3xl font-bold tracking-tight text-zinc-900 sm:text-5xl">
            Safe AI food ordering over MCP &amp; web chat
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-zinc-600">
            Order across Bengaluru, Mumbai, Delhi, Hyderabad, Pune, and Chennai with
            code-enforced allergen, diet, budget, confirmation, and prompt-injection
            guardrails — exposed both through our stateless Streamable HTTP MCP server at{" "}
            <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-sm">/mcp</code> and
            through the Genie chat interface.
          </p>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/chat"
              className="rounded-xl bg-orange-600 px-5 py-3 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Open Genie Chat
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-zinc-300 bg-white px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              Demo Logins (4 Diets)
            </Link>
            <Link
              href="/profile"
              className="rounded-xl border border-zinc-300 bg-white px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              Profile &amp; MCP Tokens
            </Link>
            <Link
              href="/orders"
              className="rounded-xl border border-zinc-300 bg-white px-5 py-3 text-sm font-semibold text-zinc-800 hover:bg-zinc-50"
            >
              Track Orders
            </Link>
          </div>

          <div className="mt-10 grid gap-4 border-t border-zinc-100 pt-8 sm:grid-cols-3">
            <div className="rounded-xl bg-zinc-50 p-4">
              <div className="text-sm font-bold text-zinc-900">Code-Enforced Safety</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                Single <code>checkCart</code> gate blocks diet &amp; allergen conflicts,
                closed restaurants, cross-city orders, and unconfirmed checkouts.
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-4">
              <div className="text-sm font-bold text-zinc-900">Remote MCP at /mcp</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                Stateless Streamable HTTP with Bearer auth, Zod schemas,{" "}
                <code>structuredContent</code>, and 9 commerce tools.
              </p>
            </div>
            <div className="rounded-xl bg-zinc-50 p-4">
              <div className="text-sm font-bold text-zinc-900">Genie Web Agent</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                Talks directly to <code>/mcp</code> as an MCP client with streaming tool
                traces, live cart panel, and two-step confirmation above ₹2,000.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

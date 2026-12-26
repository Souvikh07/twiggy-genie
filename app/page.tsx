import Link from "next/link";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-4xl flex-col justify-center px-6 py-16">
      <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-800">
          Twiggy Genie • 6 Indian Cities
        </span>
        <h1 className="mt-4 text-3xl font-bold tracking-tight text-zinc-900 sm:text-4xl">
          Safe AI food ordering over MCP &amp; web chat
        </h1>
        <p className="mt-3 text-base leading-relaxed text-zinc-600">
          Commerce API, stateless Streamable HTTP MCP server at{" "}
          <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-sm">/mcp</code>, and
          the Genie ordering assistant with code-enforced allergen, diet, budget, and
          confirmation guardrails.
        </p>
        <div className="mt-6 flex flex-wrap gap-3 text-sm">
          <Link
            href="/api/health"
            className="rounded-lg bg-zinc-900 px-4 py-2 font-medium text-white hover:bg-zinc-800"
          >
            API Health
          </Link>
        </div>
      </div>
    </main>
  );
}

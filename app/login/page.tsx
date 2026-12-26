"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Lock, Mail, Sparkles } from "lucide-react";
import { NavBar } from "@/components/NavBar";

const DEMO_ACCOUNTS = [
  {
    label: "Veg • Bengaluru",
    sub: "No peanut • ₹500 budget",
    badge: "bg-emerald-100 text-emerald-800",
    email: "veg@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Jain • Mumbai",
    sub: "No gluten • ₹500 budget",
    badge: "bg-teal-100 text-teal-800",
    email: "jain@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Eggetarian • Chennai",
    sub: "₹600 budget",
    badge: "bg-amber-100 text-amber-800",
    email: "egg@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Non-veg • Hyderabad",
    sub: "₹800 budget",
    badge: "bg-rose-100 text-rose-800",
    email: "nonveg@twiggy.demo",
    password: "DemoUser123!",
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function doLogin(targetEmail: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password: targetPassword }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Invalid credentials");
        return;
      }
      router.push("/chat");
      router.refresh();
    } catch {
      setError("Network error while logging in.");
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await doLogin(email, password);
  }

  return (
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="animate-fade-up rounded-3xl border border-stone-200/90 bg-white p-8 shadow-xl shadow-stone-900/5">
          <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
            <Sparkles className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-stone-900">
            Welcome back
          </h1>
          <p className="mt-1 text-sm text-stone-600">
            Sign in to chat with Genie, manage your diet profile, or mint MCP tokens.
          </p>

          {error && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Email
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-stone-300 py-2 pl-9 pr-3 text-sm transition focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-stone-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-xl border border-stone-300 py-2 pl-9 pr-3 text-sm transition focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500/15"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-orange-700 disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Log in"}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-7 border-t border-stone-200 pt-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-stone-500">
              1-Click Demo Accounts (all 4 diets)
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => doLogin(acc.email, acc.password)}
                  className="group flex items-center justify-between rounded-xl border border-stone-200 bg-stone-50/70 px-3.5 py-2.5 text-left transition hover:border-orange-300 hover:bg-orange-50/40 disabled:opacity-50"
                >
                  <div>
                    <div className="text-xs font-bold text-stone-900">{acc.label}</div>
                    <div className="text-[11px] text-stone-500">{acc.sub}</div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${acc.badge}`}
                  >
                    Demo →
                  </span>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-5 text-center text-sm text-stone-600">
            New here?{" "}
            <Link
              href="/signup"
              className="font-semibold text-orange-600 hover:text-orange-700 hover:underline"
            >
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

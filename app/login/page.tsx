"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { NavBar } from "@/components/NavBar";

const DEMO_ACCOUNTS = [
  {
    label: "Veg (Bengaluru, no peanut)",
    email: "veg@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Jain (Mumbai, no gluten)",
    email: "jain@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Eggetarian (Chennai)",
    email: "egg@twiggy.demo",
    password: "DemoUser123!",
  },
  {
    label: "Non-veg (Hyderabad)",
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
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-md px-4 py-12">
        <div className="rounded-2xl border border-zinc-200 bg-white p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-zinc-900">Log in to Twiggy Genie</h1>
          <p className="mt-1 text-sm text-zinc-600">
            Sign in to chat with Genie, manage your profile, or mint MCP tokens.
          </p>

          {error && (
            <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-zinc-700">Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {loading ? "Signing in..." : "Log in"}
            </button>
          </form>

          <div className="mt-6 border-t border-zinc-200 pt-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Quick demo logins (all 4 diets)
            </p>
            <div className="mt-3 grid grid-cols-1 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={loading}
                  onClick={() => doLogin(acc.email, acc.password)}
                  className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  <span>{acc.label}</span>
                  <span className="text-zinc-400">{acc.email}</span>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-5 text-center text-sm text-zinc-600">
            New here?{" "}
            <Link href="/signup" className="font-medium text-orange-600 hover:underline">
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

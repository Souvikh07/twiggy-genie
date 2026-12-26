"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

export interface NavUser {
  user_id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  default_budget: number | null;
}

export function NavBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<NavUser | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active) {
          setUser(data?.user ?? null);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [pathname]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
    router.push("/login");
    router.refresh();
  }

  const linkClass = (href: string) =>
    `rounded-lg px-3 py-1.5 text-sm font-medium transition ${
      pathname === href
        ? "bg-orange-600 text-white"
        : "text-zinc-700 hover:bg-zinc-100"
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-4">
          <Link href="/" className="flex items-center gap-2 font-bold text-zinc-900">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-orange-600 text-sm font-bold text-white">
              TG
            </span>
            <span>Twiggy Genie</span>
          </Link>
          <nav className="hidden items-center gap-1 sm:flex">
            <Link href="/chat" className={linkClass("/chat")}>
              Genie Chat
            </Link>
            <Link href="/orders" className={linkClass("/orders")}>
              Orders
            </Link>
            <Link href="/profile" className={linkClass("/profile")}>
              Profile &amp; MCP
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {loaded && user ? (
            <>
              <div className="hidden items-center gap-2 rounded-full bg-zinc-100 px-3 py-1 text-xs text-zinc-700 md:flex">
                <span className="font-semibold text-zinc-900">{user.city}</span>
                <span>•</span>
                <span className="uppercase">{user.diet}</span>
                {user.allergens.length > 0 && (
                  <>
                    <span>•</span>
                    <span className="text-red-700">
                      No {user.allergens.join(", ")}
                    </span>
                  </>
                )}
              </div>
              <button
                onClick={handleLogout}
                className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100"
              >
                Log out
              </button>
            </>
          ) : loaded ? (
            <div className="flex items-center gap-2">
              <Link href="/login" className={linkClass("/login")}>
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-lg bg-zinc-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-zinc-800"
              >
                Sign up
              </Link>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Package,
  ShieldAlert,
  Sparkles,
  User,
  X,
} from "lucide-react";

export interface NavUser {
  user_id: string;
  email: string;
  name: string;
  city: string;
  diet: string;
  allergens: string[];
  default_budget: number | null;
}

const DIET_BADGE: Record<string, string> = {
  veg: "bg-emerald-50 text-emerald-800 border-emerald-200",
  jain: "bg-teal-50 text-teal-800 border-teal-200",
  eggetarian: "bg-amber-50 text-amber-800 border-amber-200",
  nonveg: "bg-rose-50 text-rose-800 border-rose-200",
};

export function NavBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<NavUser | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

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
    setMobileOpen(false);
    router.push("/login");
    router.refresh();
  }

  const navLinks = [
    { href: "/chat", label: "Genie Chat", icon: MessageSquare },
    { href: "/orders", label: "Orders", icon: Package },
    { href: "/profile", label: "Profile & MCP", icon: User },
  ];

  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/80 bg-white/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6">
          <Link
            href="/"
            className="group flex items-center gap-2.5 font-bold tracking-tight text-stone-900"
          >
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-sm shadow-orange-600/25 transition-transform duration-200 group-hover:scale-105">
              <Sparkles className="h-4 w-4" />
            </span>
            <span className="text-base">
              Twiggy <span className="text-orange-600">Genie</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-medium transition-all duration-150 ${
                    active
                      ? "bg-orange-600 text-white shadow-sm shadow-orange-600/20"
                      : "text-stone-600 hover:bg-stone-100 hover:text-stone-900"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {loaded && user ? (
            <>
              <div className="hidden items-center gap-2 rounded-full border border-stone-200 bg-stone-50/80 px-3 py-1.5 text-xs lg:flex">
                <span className="inline-flex items-center gap-1 font-semibold text-stone-800">
                  <MapPin className="h-3.5 w-3.5 text-orange-600" />
                  {user.city}
                </span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                    DIET_BADGE[user.diet] ?? "bg-stone-100 text-stone-700"
                  }`}
                >
                  {user.diet}
                </span>
                {user.allergens.length > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700">
                    <ShieldAlert className="h-3 w-3" />
                    No {user.allergens.join(", ")}
                  </span>
                )}
              </div>
              <button
                onClick={handleLogout}
                className="hidden items-center gap-1.5 rounded-xl border border-stone-200 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 sm:inline-flex"
              >
                <LogOut className="h-3.5 w-3.5" />
                Log out
              </button>
            </>
          ) : loaded ? (
            <div className="hidden items-center gap-2 sm:flex">
              <Link
                href="/login"
                className="rounded-xl px-3.5 py-2 text-sm font-medium text-stone-700 transition hover:bg-stone-100"
              >
                Log in
              </Link>
              <Link
                href="/signup"
                className="rounded-xl bg-stone-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-stone-800"
              >
                Sign up
              </Link>
            </div>
          ) : (
            <div className="h-8 w-24 animate-pulse rounded-xl bg-stone-100" />
          )}

          <button
            type="button"
            aria-label="Toggle navigation"
            onClick={() => setMobileOpen((v) => !v)}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-stone-200 text-stone-700 hover:bg-stone-100 md:hidden"
          >
            {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="animate-fade-up border-t border-stone-200 bg-white px-4 py-3 md:hidden">
          <div className="flex flex-col gap-1">
            {navLinks.map(({ href, label, icon: Icon }) => {
              const active = pathname === href;
              return (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setMobileOpen(false)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ${
                    active
                      ? "bg-orange-600 text-white"
                      : "text-stone-700 hover:bg-stone-100"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Link>
              );
            })}
            {loaded && user ? (
              <button
                onClick={handleLogout}
                className="mt-2 inline-flex items-center gap-2 rounded-xl border border-stone-200 px-3 py-2 text-sm font-medium text-stone-700"
              >
                <LogOut className="h-4 w-4" />
                Log out ({user.city} • {user.diet})
              </button>
            ) : (
              <div className="mt-2 flex gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 rounded-xl border border-stone-200 py-2 text-center text-sm font-medium text-stone-700"
                >
                  Log in
                </Link>
                <Link
                  href="/signup"
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 rounded-xl bg-stone-900 py-2 text-center text-sm font-semibold text-white"
                >
                  Sign up
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}

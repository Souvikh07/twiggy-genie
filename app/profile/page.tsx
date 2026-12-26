"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Copy, KeyRound, MapPin, ShieldCheck, Trash2 } from "lucide-react";
import { NavBar } from "@/components/NavBar";

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"];
const DIETS = ["veg", "jain", "eggetarian", "nonveg"];
const COMMON_ALLERGENS = [
  "peanut",
  "tree_nut",
  "dairy",
  "gluten",
  "soy",
  "egg",
  "shellfish",
  "fish",
  "sesame",
];

interface ApiTokenItem {
  id: string;
  label: string;
  prefix: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
  active: boolean;
}

export default function ProfilePage() {
  const [loading, setLoading] = useState(true);
  const [unauth, setUnauth] = useState(false);
  const [name, setName] = useState("");
  const [city, setCity] = useState("Bengaluru");
  const [addressText, setAddressText] = useState("");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [diet, setDiet] = useState("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [tokenLabel, setTokenLabel] = useState("Cursor / MCP Inspector");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);

  async function loadAll() {
    try {
      const [pRes, tRes] = await Promise.all([
        fetch("/api/profile", { cache: "no-store" }),
        fetch("/api/tokens", { cache: "no-store" }),
      ]);
      if (pRes.status === 401) {
        setUnauth(true);
        return;
      }
      if (pRes.ok) {
        const pData = await pRes.json();
        const p = pData.profile;
        setName(p.name ?? "");
        setCity(p.city);
        setAddressText(p.address.text);
        setLat(String(p.address.lat));
        setLng(String(p.address.lng));
        setDiet(p.diet);
        setAllergens(p.allergens ?? []);
        setBudget(p.default_budget ? String(p.default_budget) : "");
      }
      if (tRes.ok) {
        const tData = await tRes.json();
        setTokens(tData.tokens ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((a) => a !== item) : [...prev, item]
    );
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name,
          city,
          address_text: addressText,
          lat: Number(lat),
          lng: Number(lng),
          diet,
          allergens,
          default_budget: budget.trim() ? Number(budget) : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to update profile");
        return;
      }
      const p = data.profile;
      setAddressText(p.address.text);
      setLat(String(p.address.lat));
      setLng(String(p.address.lng));
      setMessage("Profile saved! Pending order confirmations were safely refreshed.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateToken() {
    setTokenBusy(true);
    setCreatedSecret(null);
    setCopied(false);
    try {
      const res = await fetch("/api/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ label: tokenLabel }),
      });
      const data = await res.json();
      if (res.ok) {
        setCreatedSecret(data.token.token);
        await loadAll();
      }
    } finally {
      setTokenBusy(false);
    }
  }

  async function handleCopyToken() {
    if (!createdSecret) return;
    await navigator.clipboard.writeText(createdSecret);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handleRevokeToken(id: string) {
    setTokenBusy(true);
    try {
      const res = await fetch(`/api/tokens/${id}`, { method: "DELETE" });
      if (res.ok) {
        await loadAll();
      }
    } finally {
      setTokenBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        {loading ? (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="h-96 animate-pulse rounded-3xl border border-stone-200 bg-white/80" />
            <div className="h-96 animate-pulse rounded-3xl border border-stone-200 bg-white/80" />
          </div>
        ) : unauth ? (
          <div className="mx-auto max-w-md rounded-3xl border border-stone-200 bg-white p-8 text-center shadow-sm">
            <h1 className="text-xl font-bold text-stone-900">Sign in required</h1>
            <p className="mt-2 text-sm text-stone-600">
              Please log in to configure your delivery profile and MCP Bearer tokens.
            </p>
            <Link
              href="/login"
              className="mt-5 inline-block rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-orange-700"
            >
              Go to Login
            </Link>
          </div>
        ) : (
          <div className="animate-fade-up grid gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-center gap-2.5">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-orange-50 text-orange-600">
                  <MapPin className="h-4 w-4" />
                </div>
                <div>
                  <h1 className="text-lg font-bold text-stone-900">
                    Delivery &amp; Dietary Profile
                  </h1>
                  <p className="text-xs text-stone-500">
                    Switching city resets coordinates to the city&apos;s restaurant centroid.
                  </p>
                </div>
              </div>

              {message && (
                <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  {message}
                </div>
              )}
              {error && (
                <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                  {error}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                    Name
                  </label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                      City
                    </label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                      Diet
                    </label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    >
                      {DIETS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                    Address
                  </label>
                  <input
                    value={addressText}
                    onChange={(e) => setAddressText(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                      Latitude
                    </label>
                    <input
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-xs focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                      Longitude
                    </label>
                    <input
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-xs focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                    Allergens (including untracked fish/sesame guard)
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((a) => {
                      const active = allergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() => toggleAllergen(a)}
                          className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                            active
                              ? "border-rose-600 bg-rose-600 text-white"
                              : "border-stone-300 bg-stone-50 text-stone-700 hover:bg-stone-100"
                          }`}
                        >
                          {active ? `✕ ${a}` : a}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                    Default soft budget (₹)
                  </label>
                  <input
                    type="number"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="Optional"
                    className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-xl bg-stone-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  {saving ? "Saving changes..." : "Save Profile"}
                </button>
              </form>
            </section>

            <section className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex items-center gap-2.5">
                <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-stone-900">MCP Bearer Tokens</h2>
                  <p className="text-xs text-stone-500">
                    Shown once on creation; only SHA-256 hashes are stored in Postgres.
                  </p>
                </div>
              </div>

              <div className="mt-5 flex gap-2">
                <input
                  value={tokenLabel}
                  onChange={(e) => setTokenLabel(e.target.value)}
                  placeholder="Token label"
                  className="flex-1 rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={tokenBusy}
                  onClick={handleCreateToken}
                  className="rounded-xl bg-orange-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
                >
                  Create Token
                </button>
              </div>

              {createdSecret && (
                <div className="animate-fade-up mt-4 rounded-2xl border border-amber-300 bg-amber-50/80 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-amber-950">
                      Copy your token now (shown once):
                    </span>
                    <button
                      type="button"
                      onClick={handleCopyToken}
                      className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 font-semibold text-stone-800 shadow-xs hover:bg-stone-50"
                    >
                      {copied ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                  <code className="mt-2 block break-all rounded-xl border border-amber-200 bg-white p-2.5 font-mono text-[11px] text-stone-900">
                    {createdSecret}
                  </code>
                </div>
              )}

              <div className="mt-5 space-y-2.5">
                {tokens.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-stone-200 bg-stone-50/60 p-6 text-center text-xs text-stone-500">
                    No MCP tokens created yet. Mint one to connect Cursor, Claude Desktop, or
                    MCP Inspector.
                  </p>
                ) : (
                  tokens.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded-2xl border border-stone-200 bg-stone-50/50 px-4 py-3 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2 font-semibold text-stone-900">
                          <span>{t.label}</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              t.active
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-stone-200 text-stone-600"
                            }`}
                          >
                            {t.active ? "ACTIVE" : "REVOKED"}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-stone-500">
                          {t.prefix}••••••••
                        </div>
                      </div>
                      {t.active && (
                        <button
                          type="button"
                          disabled={tokenBusy}
                          onClick={() => handleRevokeToken(t.id)}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Revoke
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}

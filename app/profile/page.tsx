"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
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
      setMessage("Profile saved! Any pending order confirmations were refreshed.");
    } catch {
      setError("Network error while saving profile.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateToken() {
    setTokenBusy(true);
    setCreatedSecret(null);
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
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {loading ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-sm text-zinc-600">
            Loading profile...
          </div>
        ) : unauth ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-center">
            <h1 className="text-xl font-bold text-zinc-900">Sign in required</h1>
            <p className="mt-2 text-sm text-zinc-600">
              Please log in to configure your delivery profile and MCP Bearer tokens.
            </p>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Go to Login
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
              <h1 className="text-xl font-bold text-zinc-900">
                Delivery &amp; Dietary Profile
              </h1>
              <p className="mt-1 text-xs text-zinc-500">
                Changing city resets coordinates to the city centroid unless custom lat/lng are set.
              </p>

              {message && (
                <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                  {message}
                </div>
              )}
              {error && (
                <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                  {error}
                </div>
              )}

              <form onSubmit={handleSaveProfile} className="mt-4 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-zinc-700">Name</label>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700">City</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                    >
                      {CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700">Diet</label>
                    <select
                      value={diet}
                      onChange={(e) => setDiet(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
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
                  <label className="block text-xs font-medium text-zinc-700">
                    Address
                  </label>
                  <input
                    value={addressText}
                    onChange={(e) => setAddressText(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700">Lat</label>
                    <input
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-zinc-700">Lng</label>
                    <input
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700">
                    Allergens (including untracked fish/sesame name-guard)
                  </label>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {COMMON_ALLERGENS.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                          allergens.includes(a)
                            ? "border-red-600 bg-red-600 text-white"
                            : "border-zinc-300 bg-white text-zinc-700"
                        }`}
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-700">
                    Default soft budget (₹)
                  </label>
                  <input
                    type="number"
                    value={budget}
                    onChange={(e) => setBudget(e.target.value)}
                    placeholder="Optional"
                    className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                >
                  {saving ? "Saving..." : "Save Profile"}
                </button>
              </form>
            </section>

            <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-bold text-zinc-900">MCP Bearer Tokens</h2>
              <p className="mt-1 text-xs text-zinc-500">
                Tokens are shown once on creation; only SHA-256 hashes are stored in Postgres.
              </p>

              <div className="mt-4 flex gap-2">
                <input
                  value={tokenLabel}
                  onChange={(e) => setTokenLabel(e.target.value)}
                  placeholder="Token label"
                  className="flex-1 rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={tokenBusy}
                  onClick={handleCreateToken}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  Create Token
                </button>
              </div>

              {createdSecret && (
                <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs">
                  <p className="font-semibold text-amber-900">
                    Copy your MCP token now — it will not be shown again:
                  </p>
                  <code className="mt-1 block break-all rounded bg-white p-2 font-mono text-zinc-900">
                    {createdSecret}
                  </code>
                </div>
              )}

              <div className="mt-5 space-y-2">
                {tokens.length === 0 ? (
                  <p className="text-xs text-zinc-500">No MCP tokens created yet.</p>
                ) : (
                  tokens.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between rounded-lg border border-zinc-200 px-3 py-2.5 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-zinc-900">
                          {t.label}{" "}
                          <span
                            className={`ml-1 rounded px-1.5 py-0.5 text-[10px] ${
                              t.active
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-zinc-200 text-zinc-600"
                            }`}
                          >
                            {t.active ? "ACTIVE" : "REVOKED"}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-zinc-500">
                          {t.prefix}••••••••
                        </div>
                      </div>
                      {t.active && (
                        <button
                          type="button"
                          disabled={tokenBusy}
                          onClick={() => handleRevokeToken(t.id)}
                          className="rounded border border-red-200 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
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

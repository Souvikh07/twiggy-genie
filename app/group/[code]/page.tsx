"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Plus, ShieldCheck, Users } from "lucide-react";
import { NavBar } from "@/components/NavBar";

interface GroupView {
  share_code: string;
  status: string;
  host_city: string;
  host_diet: string;
  host_allergens: string[];
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  } | null;
  items: Array<{
    id: string;
    participant_name: string;
    participant_diet: string;
    participant_allergens: string[];
    dish_id: string;
    dish_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number | null;
  placed_order_id: string | null;
}

export default function GroupOrderPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;

  const [group, setGroup] = useState<GroupView | null>(null);
  const [loading, setLoading] = useState(true);
  const [participantName, setParticipantName] = useState("");
  const [friendDiet, setFriendDiet] = useState("nonveg");
  const [friendAllergens, setFriendAllergens] = useState("");
  const [dishId, setDishId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadGroup = useCallback(async () => {
    try {
      const res = await fetch(`/api/group/${code}`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setGroup(data.group);
      } else {
        setError("Group order link not found.");
      }
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    void loadGroup();
  }, [loadGroup]);

  async function copyShareLink() {
    await navigator.clipboard.writeText(window.location.href);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const allergens = friendAllergens
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await fetch(`/api/group/${code}/items`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          participant_name: participantName,
          dish_id: dishId.trim().toUpperCase(),
          quantity,
          diet: friendDiet,
          allergens,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not add dish");
        return;
      }
      setGroup(data.group);
      setDishId("");
      setMessage("Item added safely (passed both host and your restrictions)!");
    } finally {
      setBusy(false);
    }
  }

  async function handlePlaceGroup(confirmHighValue = false, confirmOverBudget = false) {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/group/${code}/place`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          confirm_high_value: confirmHighValue,
          confirm_over_budget: confirmOverBudget,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "HIGH_VALUE_CONFIRMATION_REQUIRED") {
          setError("Total exceeds ₹2,000. Click Place again to confirm high-value order.");
        } else {
          setError(data.error ?? "Could not place group order");
        }
        return;
      }
      setMessage(`Group order placed! Order ID: ${data.order.order_id}`);
      await loadGroup();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {loading ? (
          <div className="h-64 animate-pulse rounded-3xl border border-stone-200 bg-white/80" />
        ) : !group ? (
          <div className="rounded-3xl border border-rose-200 bg-white p-8 text-sm font-medium text-rose-700 shadow-sm">
            {error ?? "Group order not found."}
          </div>
        ) : (
          <div className="animate-fade-up space-y-6">
            <div className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-3 py-0.5 text-xs font-bold text-orange-800">
                      <Users className="h-3.5 w-3.5" />
                      Group Order • {group.status}
                    </span>
                    <button
                      type="button"
                      onClick={copyShareLink}
                      className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2.5 py-0.5 text-[11px] font-semibold text-stone-700 hover:bg-stone-100"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-600" /> Link copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" /> Copy share link
                        </>
                      )}
                    </button>
                  </div>
                  <h1 className="mt-3 text-2xl font-bold tracking-tight text-stone-900">
                    {group.restaurant
                      ? `${group.restaurant.name} (${group.host_city})`
                      : `Open Group Order in ${group.host_city}`}
                  </h1>
                  <p className="mt-1.5 flex items-center gap-1.5 text-xs text-stone-600">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    Host guardrails: diet={group.host_diet}
                    {group.host_allergens.length > 0
                      ? `, blocked allergens=[${group.host_allergens.join(", ")}]`
                      : ""}
                    . Every dish must pass both host and participant rules.
                  </p>
                </div>
                {group.placed_order_id && (
                  <Link
                    href="/orders"
                    className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                  >
                    Track {group.placed_order_id}
                  </Link>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}
            {message && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                {message}
              </div>
            )}

            <div className="grid gap-6 md:grid-cols-2">
              <section className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-stone-900">Add Your Dish</h2>
                <form onSubmit={handleAddItem} className="mt-4 space-y-3.5 text-sm">
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                      Your Name
                    </label>
                    <input
                      required
                      value={participantName}
                      onChange={(e) => setParticipantName(e.target.value)}
                      placeholder="Riya"
                      className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                        Your Diet
                      </label>
                      <select
                        value={friendDiet}
                        onChange={(e) => setFriendDiet(e.target.value)}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 bg-white px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                      >
                        <option value="veg">veg</option>
                        <option value="jain">jain</option>
                        <option value="eggetarian">eggetarian</option>
                        <option value="nonveg">nonveg</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                        Your Allergens
                      </label>
                      <input
                        value={friendAllergens}
                        onChange={(e) => setFriendAllergens(e.target.value)}
                        placeholder="peanut, dairy"
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                        Dish ID (e.g. D0001)
                      </label>
                      <input
                        required
                        value={dishId}
                        onChange={(e) => setDishId(e.target.value)}
                        placeholder="D0001"
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 font-mono text-sm focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-stone-600">
                        Qty
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={quantity}
                        onChange={(e) => setQuantity(Number(e.target.value))}
                        className="mt-1.5 w-full rounded-xl border border-stone-300 px-3 py-2 text-sm focus:border-orange-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || group.status !== "OPEN"}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-stone-900 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    Add Item to Group Cart
                  </button>
                </form>
              </section>

              <section className="rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-stone-900">
                  Group Cart ({group.items.length} items)
                </h2>
                {group.items.length === 0 ? (
                  <p className="mt-4 rounded-2xl border border-dashed border-stone-200 bg-stone-50/70 p-6 text-center text-xs text-stone-500">
                    No dishes added yet. Share this link with friends in {group.host_city}!
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-stone-100 text-xs">
                    {group.items.map((item) => (
                      <li key={item.id} className="flex justify-between py-2.5">
                        <div>
                          <span className="font-semibold text-stone-900">
                            {item.quantity}× {item.dish_name}
                          </span>
                          <div className="text-stone-500">
                            For {item.participant_name} ({item.participant_diet})
                          </div>
                        </div>
                        <span className="font-bold text-stone-900">
                          ₹{item.line_total}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-4 flex justify-between border-t border-stone-200 pt-3 text-sm font-extrabold text-stone-900">
                  <span>
                    Total {group.eta_minutes ? `(ETA ${group.eta_minutes}m)` : ""}
                  </span>
                  <span>₹{group.total}</span>
                </div>

                {group.status === "OPEN" && group.items.length > 0 && (
                  <div className="mt-4 space-y-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handlePlaceGroup(group.total > 2000, true)}
                      className="w-full rounded-xl bg-orange-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:opacity-50"
                    >
                      Host: Place Group Order
                    </button>
                    <p className="text-[11px] text-stone-500">
                      Only the signed-in host can place this order (friends receive 403).
                    </p>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

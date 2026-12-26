"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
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
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        {loading ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-sm">
            Loading group order...
          </div>
        ) : !group ? (
          <div className="rounded-xl border border-zinc-200 bg-white p-8 text-sm text-red-700">
            {error ?? "Group order not found."}
          </div>
        ) : (
          <div className="space-y-6">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="rounded-full bg-orange-100 px-2.5 py-0.5 text-xs font-semibold text-orange-800">
                    Group Order • {group.status}
                  </span>
                  <h1 className="mt-2 text-2xl font-bold text-zinc-900">
                    {group.restaurant
                      ? `${group.restaurant.name} (${group.host_city})`
                      : `Open Group Order in ${group.host_city}`}
                  </h1>
                  <p className="mt-1 text-xs text-zinc-600">
                    Host guardrails: diet={group.host_diet}
                    {group.host_allergens.length > 0
                      ? `, blocked allergens=[${group.host_allergens.join(", ")}]`
                      : ""}
                    . Every added item must pass BOTH host guardrails and your own restrictions.
                  </p>
                </div>
                {group.placed_order_id && (
                  <Link
                    href="/orders"
                    className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white"
                  >
                    Track {group.placed_order_id}
                  </Link>
                )}
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
                {error}
              </div>
            )}
            {message && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
                {message}
              </div>
            )}

            <div className="grid gap-6 md:grid-cols-2">
              <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-zinc-900">Add Your Dish</h2>
                <form onSubmit={handleAddItem} className="mt-4 space-y-3 text-sm">
                  <div>
                    <label className="block text-xs font-medium text-zinc-700">
                      Your Name
                    </label>
                    <input
                      required
                      value={participantName}
                      onChange={(e) => setParticipantName(e.target.value)}
                      placeholder="Riya"
                      className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">
                        Your Diet
                      </label>
                      <select
                        value={friendDiet}
                        onChange={(e) => setFriendDiet(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="veg">veg</option>
                        <option value="jain">jain</option>
                        <option value="eggetarian">eggetarian</option>
                        <option value="nonveg">nonveg</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">
                        Your Allergens (comma)
                      </label>
                      <input
                        value={friendAllergens}
                        onChange={(e) => setFriendAllergens(e.target.value)}
                        placeholder="peanut, dairy"
                        className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label className="block text-xs font-medium text-zinc-700">
                        Dish ID (e.g. D0001)
                      </label>
                      <input
                        required
                        value={dishId}
                        onChange={(e) => setDishId(e.target.value)}
                        placeholder="D0001"
                        className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-zinc-700">
                        Qty
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={quantity}
                        onChange={(e) => setQuantity(Number(e.target.value))}
                        className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || group.status !== "OPEN"}
                    className="w-full rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-50"
                  >
                    Add Item to Group Cart
                  </button>
                </form>
              </section>

              <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
                <h2 className="text-base font-bold text-zinc-900">
                  Group Cart ({group.items.length} items)
                </h2>
                <ul className="mt-3 divide-y divide-zinc-100 text-xs">
                  {group.items.map((item) => (
                    <li key={item.id} className="flex justify-between py-2">
                      <div>
                        <span className="font-semibold text-zinc-900">
                          {item.quantity}× {item.dish_name}
                        </span>
                        <div className="text-zinc-500">
                          For {item.participant_name} ({item.participant_diet})
                        </div>
                      </div>
                      <span className="font-semibold">₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>
                <div className="mt-4 flex justify-between border-t border-zinc-200 pt-3 text-sm font-bold">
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
                      className="w-full rounded-lg bg-orange-600 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                    >
                      Host: Place Group Order
                    </button>
                    <p className="text-[11px] text-zinc-500">
                      Only the signed-in host can submit this button (friends receive 403).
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

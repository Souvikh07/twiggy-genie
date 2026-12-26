"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NavBar } from "@/components/NavBar";

interface OrderItem {
  dish_id: string;
  name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}

interface OrderRecord {
  order_id: string;
  status: string;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  items: OrderItem[];
  total: number;
  eta_minutes: number;
  address: {
    city: string;
    text: string;
  };
  placed_at: string;
  cancelled_at: string | null;
  can_cancel: boolean;
}

const STEPS = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export default function OrdersPage() {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauth, setUnauth] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadOrders() {
    try {
      const res = await fetch("/api/orders", { cache: "no-store" });
      if (res.status === 401) {
        setUnauth(true);
        return;
      }
      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders ?? []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 5000);
    return () => clearInterval(timer);
  }, []);

  async function handleCancel(orderId: string) {
    setBusyId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Could not cancel order.");
        return;
      }
      await loadOrders();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#faf8f5]">
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-zinc-900">Your Orders</h1>
            <p className="text-sm text-zinc-600">
              Live status refreshes automatically (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
            </p>
          </div>
          <Link
            href="/chat"
            className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700"
          >
            New Order in Genie
          </Link>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-8 text-sm text-zinc-600">
            Loading orders...
          </div>
        ) : unauth ? (
          <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-8 text-center">
            <p className="text-sm text-zinc-600">Sign in to view your orders.</p>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white"
            >
              Log in
            </Link>
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-6 rounded-xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-600">
            No orders placed yet. Ask Genie to order something!
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {orders.map((order) => {
              const stepIdx = STEPS.indexOf(order.status);
              return (
                <div
                  key={order.order_id}
                  className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-bold text-zinc-900">
                          {order.order_id}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            order.status === "CANCELLED"
                              ? "bg-red-100 text-red-700"
                              : order.status === "DELIVERED"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-orange-100 text-orange-800"
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-zinc-800">
                        {order.restaurant.name} • {order.restaurant.cuisine} ({order.restaurant.city})
                      </p>
                      <p className="text-xs text-zinc-500">
                        Delivering to {order.address.text} • ETA {order.eta_minutes} min
                      </p>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-bold text-zinc-900">₹{order.total}</div>
                      {order.can_cancel && (
                        <button
                          type="button"
                          disabled={busyId === order.order_id}
                          onClick={() => handleCancel(order.order_id)}
                          className="mt-2 rounded-lg border border-red-300 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                        >
                          {busyId === order.order_id ? "Cancelling..." : "Cancel Order"}
                        </button>
                      )}
                    </div>
                  </div>

                  {order.status !== "CANCELLED" && (
                    <div className="mt-4 grid grid-cols-5 gap-1.5">
                      {STEPS.map((step, idx) => (
                        <div key={step} className="text-center">
                          <div
                            className={`h-1.5 rounded-full ${
                              idx <= stepIdx ? "bg-orange-600" : "bg-zinc-200"
                            }`}
                          />
                          <div className="mt-1 text-[10px] font-medium text-zinc-500">
                            {step.replace(/_/g, " ")}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <ul className="mt-4 divide-y divide-zinc-100 border-t border-zinc-100 pt-2 text-xs text-zinc-700">
                    {order.items.map((item) => (
                      <li key={item.dish_id} className="flex justify-between py-1.5">
                        <span>
                          {item.quantity}× {item.name}
                        </span>
                        <span className="font-medium">₹{item.line_total}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}

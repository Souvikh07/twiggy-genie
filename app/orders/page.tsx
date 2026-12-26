"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock, MapPin, Package, Plus, XCircle } from "lucide-react";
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
    void loadOrders();
    const timer = setInterval(() => {
      void loadOrders();
    }, 5000);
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
    <div className="min-h-screen">
      <NavBar />
      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-orange-50 text-orange-600">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-stone-900">
                Your Orders
              </h1>
              <p className="text-xs text-stone-500">
                Auto-refreshing every 5s (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
              </p>
            </div>
          </div>
          <Link
            href="/chat"
            className="inline-flex items-center gap-1.5 rounded-xl bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-orange-600/20 transition hover:bg-orange-700"
          >
            <Plus className="h-4 w-4" />
            New Order in Genie
          </Link>
        </div>

        {error && (
          <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        {loading ? (
          <div className="mt-6 space-y-4">
            <div className="h-44 animate-pulse rounded-3xl border border-stone-200 bg-white/80" />
            <div className="h-44 animate-pulse rounded-3xl border border-stone-200 bg-white/80" />
          </div>
        ) : unauth ? (
          <div className="mt-6 rounded-3xl border border-stone-200 bg-white p-10 text-center shadow-sm">
            <p className="text-sm text-stone-600">Sign in to view and track your orders.</p>
            <Link
              href="/login"
              className="mt-4 inline-block rounded-xl bg-orange-600 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Log in
            </Link>
          </div>
        ) : orders.length === 0 ? (
          <div className="mt-6 rounded-3xl border border-dashed border-stone-300 bg-white/70 p-10 text-center text-sm text-stone-600">
            No orders placed yet. Open Genie Chat to place your first safe order!
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            {orders.map((order) => {
              const stepIdx = STEPS.indexOf(order.status);
              return (
                <div
                  key={order.order_id}
                  className="animate-fade-up rounded-3xl border border-stone-200/90 bg-white p-6 shadow-sm transition hover:shadow-md"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-stone-900">
                          {order.order_id}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                            order.status === "CANCELLED"
                              ? "bg-rose-100 text-rose-700"
                              : order.status === "DELIVERED"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-orange-100 text-orange-800"
                          }`}
                        >
                          {order.status.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm font-semibold text-stone-900">
                        {order.restaurant.name}{" "}
                        <span className="font-normal text-stone-500">
                          • {order.restaurant.cuisine} ({order.restaurant.city})
                        </span>
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-stone-500">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-orange-600" />
                          {order.address.text}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-stone-400" />
                          ETA {order.eta_minutes} min
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="text-xl font-extrabold text-stone-900">
                        ₹{order.total}
                      </div>
                      {order.can_cancel && (
                        <button
                          type="button"
                          disabled={busyId === order.order_id}
                          onClick={() => handleCancel(order.order_id)}
                          className="mt-2 inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          {busyId === order.order_id ? "Cancelling..." : "Cancel Order"}
                        </button>
                      )}
                    </div>
                  </div>

                  {order.status !== "CANCELLED" && (
                    <div className="mt-5 grid grid-cols-5 gap-2">
                      {STEPS.map((step, idx) => (
                        <div key={step} className="text-center">
                          <div
                            className={`h-2 rounded-full transition-all duration-300 ${
                              idx <= stepIdx ? "bg-orange-600" : "bg-stone-200"
                            }`}
                          />
                          <div
                            className={`mt-1.5 text-[10px] font-semibold ${
                              idx <= stepIdx ? "text-stone-800" : "text-stone-400"
                            }`}
                          >
                            {step.replace(/_/g, " ")}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <ul className="mt-4 divide-y divide-stone-100 border-t border-stone-100 pt-2.5 text-xs text-stone-700">
                    {order.items.map((item) => (
                      <li key={item.dish_id} className="flex justify-between py-1.5">
                        <span>
                          <span className="font-semibold text-stone-900">
                            {item.quantity}×
                          </span>{" "}
                          {item.name}
                        </span>
                        <span className="font-semibold text-stone-900">
                          ₹{item.line_total}
                        </span>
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

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface LifecycleThresholds {
  acceptedSeconds: number;
  preparingSeconds: number;
  outForDeliverySeconds: number;
  deliveredSeconds: number;
}

export function getLifecycleThresholds(): LifecycleThresholds {
  const num = (v: string | undefined, fallback: number) => {
    const parsed = Number(v);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };
  return {
    acceptedSeconds: num(process.env.ORDER_ACCEPTED_SECONDS, 60),
    preparingSeconds: num(process.env.ORDER_PREPARING_SECONDS, 180),
    outForDeliverySeconds: num(process.env.ORDER_OUT_FOR_DELIVERY_SECONDS, 300),
    deliveredSeconds: num(process.env.ORDER_DELIVERED_SECONDS, 480),
  };
}

export function computeOrderStatus(params: {
  placedAt: Date;
  statusOverride?: string | null;
  now?: Date;
  thresholds?: LifecycleThresholds;
}): OrderStatus {
  if (params.statusOverride === "CANCELLED") {
    return "CANCELLED";
  }
  const now = params.now ?? new Date();
  const elapsedSeconds = Math.max(
    0,
    (now.getTime() - params.placedAt.getTime()) / 1000
  );
  const t = params.thresholds ?? getLifecycleThresholds();

  if (elapsedSeconds >= t.deliveredSeconds) return "DELIVERED";
  if (elapsedSeconds >= t.outForDeliverySeconds) return "OUT_FOR_DELIVERY";
  if (elapsedSeconds >= t.preparingSeconds) return "PREPARING";
  if (elapsedSeconds >= t.acceptedSeconds) return "ACCEPTED";
  return "PLACED";
}

export function canCancelOrder(status: OrderStatus): boolean {
  return status === "PLACED" || status === "ACCEPTED";
}

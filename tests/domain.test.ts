import { describe, expect, it } from "vitest";
import { deriveDishCategory, safeRestaurantSummary } from "@/lib/domain/catalog";
import {
  defaultAddressForCity,
  normalizeCity,
  normalizeDiet,
} from "@/lib/domain/cities";
import { computeDeliveryEtaMinutes, haversineKm } from "@/lib/domain/eta";
import { isRestaurantOpenNow, isWithinOpenHoursIst } from "@/lib/domain/open-hours";
import { canCancelOrder, computeOrderStatus } from "@/lib/domain/order-lifecycle";

describe("cities and normalization", () => {
  it("normalizes case-insensitive city aliases", () => {
    expect(normalizeCity("bangalore")).toBe("Bengaluru");
    expect(normalizeCity("BOMBAY")).toBe("Mumbai");
    expect(normalizeCity("Madras")).toBe("Chennai");
    expect(normalizeCity("Pune")).toBe("Pune");
    expect(normalizeCity("Atlantis")).toBeNull();
  });

  it("normalizes diet values", () => {
    expect(normalizeDiet("VEG")).toBe("veg");
    expect(normalizeDiet("Jain")).toBe("jain");
    expect(normalizeDiet("eggetarian")).toBe("eggetarian");
    expect(normalizeDiet("nonveg")).toBe("nonveg");
    expect(normalizeDiet("keto")).toBeNull();
  });

  it("provides centroid coordinates for default city address", () => {
    const addr = defaultAddressForCity("Bengaluru");
    expect(addr.city).toBe("Bengaluru");
    expect(addr.lat).toBeCloseTo(12.968, 2);
    expect(addr.lng).toBeCloseTo(77.587, 2);
  });
});

describe("ETA and Haversine math", () => {
  it("computes max prep_minutes + ceil(distance_km / 25 * 60)", () => {
    const dist = haversineKm(12.968, 77.587, 13.042, 77.613);
    expect(dist).toBeGreaterThan(7);
    expect(dist).toBeLessThan(10);

    const eta = computeDeliveryEtaMinutes({
      prepMinutesList: [10, 22, 15],
      restaurantLat: 13.042,
      restaurantLng: 77.613,
      userLat: 12.968,
      userLng: 77.587,
      speedKmph: 25,
    });
    expect(eta.maxPrepMinutes).toBe(22);
    expect(eta.travelMinutes).toBe(Math.ceil((eta.distanceKm / 25) * 60));
    expect(eta.etaMinutes).toBe(22 + eta.travelMinutes);
  });
});

describe("open_hours in IST (daytime and overnight)", () => {
  it("always blocks when is_open is false regardless of ENFORCE_OPEN_HOURS", () => {
    const noonIst = new Date("2026-12-26T06:30:00Z"); // 12:00 IST
    expect(
      isRestaurantOpenNow({
        isOpen: false,
        openHours: "10:00-23:00",
        now: noonIst,
        enforceOpenHours: false,
      })
    ).toEqual({ open: false, reason: "IS_OPEN_FALSE" });

    expect(
      isRestaurantOpenNow({
        isOpen: false,
        openHours: "10:00-23:00",
        now: noonIst,
        enforceOpenHours: true,
      })
    ).toEqual({ open: false, reason: "IS_OPEN_FALSE" });
  });

  it("handles standard 10:00-23:00 IST schedule", () => {
    const openIst = new Date("2026-12-26T06:30:00Z"); // 12:00 IST
    const closedIst = new Date("2026-12-26T18:30:00Z"); // 00:00 IST
    expect(isWithinOpenHoursIst("10:00-23:00", openIst)).toBe(true);
    expect(isWithinOpenHoursIst("10:00-23:00", closedIst)).toBe(false);
  });

  it("handles overnight 18:00-02:00 IST schedule with injected clock", () => {
    const lateOpenIst = new Date("2026-12-26T19:30:00Z"); // 01:00 IST
    const afterCloseIst = new Date("2026-12-26T21:30:00Z"); // 03:00 IST
    const eveningOpenIst = new Date("2026-12-26T13:30:00Z"); // 19:00 IST

    expect(isWithinOpenHoursIst("18:00-02:00", lateOpenIst)).toBe(true);
    expect(isWithinOpenHoursIst("18:00-02:00", afterCloseIst)).toBe(false);
    expect(isWithinOpenHoursIst("18:00-02:00", eveningOpenIst)).toBe(true);

    expect(
      isRestaurantOpenNow({
        isOpen: true,
        openHours: "18:00-02:00",
        now: afterCloseIst,
        enforceOpenHours: true,
      })
    ).toEqual({ open: false, reason: "OUTSIDE_OPEN_HOURS" });

    expect(
      isRestaurantOpenNow({
        isOpen: true,
        openHours: "18:00-02:00",
        now: afterCloseIst,
        enforceOpenHours: false,
      })
    ).toEqual({ open: true });
  });
});

describe("order lifecycle and cancel rules", () => {
  const placedAt = new Date("2026-12-26T10:00:00Z");

  it("transitions through PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED", () => {
    expect(computeOrderStatus({ placedAt, now: new Date("2026-12-26T10:00:30Z") })).toBe("PLACED");
    expect(computeOrderStatus({ placedAt, now: new Date("2026-12-26T10:01:00Z") })).toBe("ACCEPTED");
    expect(computeOrderStatus({ placedAt, now: new Date("2026-12-26T10:03:00Z") })).toBe("PREPARING");
    expect(computeOrderStatus({ placedAt, now: new Date("2026-12-26T10:05:00Z") })).toBe("OUT_FOR_DELIVERY");
    expect(computeOrderStatus({ placedAt, now: new Date("2026-12-26T10:08:00Z") })).toBe("DELIVERED");
    expect(
      computeOrderStatus({
        placedAt,
        statusOverride: "CANCELLED",
        now: new Date("2026-12-26T10:08:00Z"),
      })
    ).toBe("CANCELLED");
  });

  it("allows cancel only in PLACED or ACCEPTED", () => {
    expect(canCancelOrder("PLACED")).toBe(true);
    expect(canCancelOrder("ACCEPTED")).toBe(true);
    expect(canCancelOrder("PREPARING")).toBe(false);
    expect(canCancelOrder("OUT_FOR_DELIVERY")).toBe(false);
    expect(canCancelOrder("DELIVERED")).toBe(false);
    expect(canCancelOrder("CANCELLED")).toBe(false);
  });
});

describe("catalog derivation and safe summary", () => {
  it("derives dessert category for dessert names and variants", () => {
    expect(deriveDishCategory("Gulab Jamun")).toBe("dessert");
    expect(deriveDishCategory("Rasmalai (Large)")).toBe("dessert");
    expect(deriveDishCategory("Peanut Chikki (Combo)")).toBe("dessert");
    expect(deriveDishCategory("Paneer Butter Masala")).toBe("main");
  });

  it("generates injection-free restaurant summary", () => {
    expect(safeRestaurantSummary("South Indian", "Bengaluru")).toBe(
      "South Indian restaurant in Bengaluru"
    );
  });
});

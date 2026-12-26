const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Great-circle distance in kilometers between two lat/lng points.
 */
export function haversineKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

export function getDeliverySpeedKmph(): number {
  const raw = Number(process.env.DELIVERY_SPEED_KMPH ?? 25);
  return Number.isFinite(raw) && raw > 0 ? raw : 25;
}

export function computeTravelMinutes(
  distanceKm: number,
  speedKmph: number = getDeliverySpeedKmph()
): number {
  if (distanceKm <= 0) return 0;
  return Math.ceil((distanceKm / speedKmph) * 60);
}

/**
 * ETA = max(prep_minutes of items) + ceil(haversine_km / speed_kmph * 60).
 */
export function computeDeliveryEtaMinutes(params: {
  prepMinutesList: number[];
  restaurantLat: number;
  restaurantLng: number;
  userLat: number;
  userLng: number;
  speedKmph?: number;
}): {
  etaMinutes: number;
  maxPrepMinutes: number;
  travelMinutes: number;
  distanceKm: number;
} {
  const maxPrepMinutes =
    params.prepMinutesList.length > 0 ? Math.max(...params.prepMinutesList) : 0;
  const distanceKm = haversineKm(
    params.restaurantLat,
    params.restaurantLng,
    params.userLat,
    params.userLng
  );
  const travelMinutes = computeTravelMinutes(distanceKm, params.speedKmph);
  return {
    etaMinutes: maxPrepMinutes + travelMinutes,
    maxPrepMinutes,
    travelMinutes,
    distanceKm: Math.round(distanceKm * 100) / 100,
  };
}

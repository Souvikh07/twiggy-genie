export const VALID_CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Pune",
  "Chennai",
] as const;

export type ValidCity = (typeof VALID_CITIES)[number];

export const VALID_DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type ValidDiet = (typeof VALID_DIETS)[number];

const CITY_ALIASES: Record<string, ValidCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  bom: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  del: "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  pune: "Pune",
  pnq: "Pune",
  chennai: "Chennai",
  madras: "Chennai",
  maa: "Chennai",
};

/**
 * Mean coordinates (centroids) of the 20 restaurants in each city.
 */
export const CITY_CENTROIDS: Record<ValidCity, { lat: number; lng: number }> = {
  Bengaluru: { lat: 12.968013, lng: 77.587095 },
  Mumbai: { lat: 19.058968, lng: 72.878222 },
  Delhi: { lat: 28.622484, lng: 77.214566 },
  Hyderabad: { lat: 17.389228, lng: 78.48036 },
  Pune: { lat: 18.51159, lng: 73.874473 },
  Chennai: { lat: 13.06893, lng: 80.274672 },
};

export function normalizeCity(input: string): ValidCity | null {
  const key = input.trim().toLowerCase();
  return CITY_ALIASES[key] ?? null;
}

export function normalizeDiet(input: string): ValidDiet | null {
  const key = input.trim().toLowerCase();
  if ((VALID_DIETS as readonly string[]).includes(key)) {
    return key as ValidDiet;
  }
  return null;
}

export function defaultAddressForCity(city: ValidCity): {
  city: ValidCity;
  text: string;
  lat: number;
  lng: number;
} {
  const coords = CITY_CENTROIDS[city];
  return {
    city,
    text: `Central ${city}`,
    lat: coords.lat,
    lng: coords.lng,
  };
}

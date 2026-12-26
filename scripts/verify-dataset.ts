import fs from "node:fs";
import path from "node:path";

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const dataDir = path.resolve(process.cwd(), "data");
const restaurants = JSON.parse(
  fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
) as RawRestaurant[];
const dishes = JSON.parse(
  fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
) as RawDish[];
const intents = JSON.parse(
  fs.readFileSync(path.join(dataDir, "intents.json"), "utf8")
) as unknown[];

const cityCounts: Record<string, number> = {};
const openHourCounts: Record<string, number> = {};
const closedIds: string[] = [];

for (const r of restaurants) {
  cityCounts[r.city] = (cityCounts[r.city] ?? 0) + 1;
  openHourCounts[r.open_hours] = (openHourCounts[r.open_hours] ?? 0) + 1;
  if (!r.is_open) closedIds.push(r.id);
}

const allergens = new Set<string>();
const vegTypes = new Set<string>();
let minSpice = Number.POSITIVE_INFINITY;
let maxSpice = Number.NEGATIVE_INFINITY;
let dessertCount = 0;

const DESSERT_PATTERN =
  /^(Gulab Jamun|Rasmalai|Fruit Custard|Chocolate Brownie|Peanut Chikki)(\s+\(.+\))?$/i;

for (const d of dishes) {
  for (const a of d.allergens) allergens.add(a);
  vegTypes.add(d.veg_type);
  minSpice = Math.min(minSpice, d.spice_level);
  maxSpice = Math.max(maxSpice, d.spice_level);
  if (DESSERT_PATTERN.test(d.name)) dessertCount += 1;
}

const injectionRestaurants = restaurants
  .filter((r) => !r.description.endsWith("cooked fresh."))
  .map((r) => r.id);

console.log(
  JSON.stringify(
    {
      restaurants: restaurants.length,
      dishes: dishes.length,
      intents: intents.length,
      cityCounts,
      openHourCounts,
      closedIds,
      allergens: [...allergens].sort(),
      vegTypes: [...vegTypes].sort(),
      spiceRange: [minSpice, maxSpice],
      dessertCount,
      injectionRestaurants,
    },
    null,
    2
  )
);

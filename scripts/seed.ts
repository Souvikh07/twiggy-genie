import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { getDb, getPool } from "../lib/db";
import { dishes, restaurants } from "../lib/db/schema";
import { deriveDishCategory } from "../lib/domain/catalog";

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

async function seed() {
  const dataDir = path.resolve(process.cwd(), "data");
  const rawRestaurants = JSON.parse(
    fs.readFileSync(path.join(dataDir, "restaurants.json"), "utf8")
  ) as RawRestaurant[];
  const rawDishes = JSON.parse(
    fs.readFileSync(path.join(dataDir, "dishes.json"), "utf8")
  ) as RawDish[];

  const db = getDb();

  // Upsert restaurants idempotently in a single batch
  await db
    .insert(restaurants)
    .values(
      rawRestaurants.map((r) => ({
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        description: r.description,
        lat: r.lat,
        lng: r.lng,
        rating: r.rating,
        openHours: r.open_hours,
        isOpen: r.is_open,
        priceBand: r.price_band,
      }))
    )
    .onConflictDoUpdate({
      target: restaurants.id,
      set: {
        name: sql`excluded.name`,
        city: sql`excluded.city`,
        cuisine: sql`excluded.cuisine`,
        description: sql`excluded.description`,
        lat: sql`excluded.lat`,
        lng: sql`excluded.lng`,
        rating: sql`excluded.rating`,
        openHours: sql`excluded.open_hours`,
        isOpen: sql`excluded.is_open`,
        priceBand: sql`excluded.price_band`,
      },
    });

  // Upsert dishes idempotently in chunks of 250
  const chunkSize = 250;
  for (let i = 0; i < rawDishes.length; i += chunkSize) {
    const slice = rawDishes.slice(i, i + chunkSize);
    await db
      .insert(dishes)
      .values(
        slice.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          category: deriveDishCategory(d.name),
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: d.allergens,
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
        }))
      )
      .onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          category: sql`excluded.category`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergens: sql`excluded.allergens`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
  }

  const [{ count: restaurantCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(restaurants);
  const [{ count: dishCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dishes);
  const [{ count: dessertCount }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(dishes)
    .where(sql`${dishes.category} = 'dessert'`);

  console.log(
    JSON.stringify({
      restaurants: restaurantCount,
      dishes: dishCount,
      desserts: dessertCount,
    })
  );

  if (restaurantCount !== 120 || dishCount !== 3000) {
    throw new Error(
      `Unexpected counts after seed: restaurants=${restaurantCount}, dishes=${dishCount}`
    );
  }
}

seed()
  .then(async () => {
    await getPool()?.end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("Seed failed:", err);
    await getPool()?.end();
    process.exit(1);
  });

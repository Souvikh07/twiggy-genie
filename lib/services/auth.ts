import crypto from "node:crypto";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { apiTokens, carts, profiles, users } from "@/lib/db/schema";
import {
  generateOpaqueToken,
  hashPassword,
  sha256Hex,
  verifyPassword,
} from "@/lib/auth/crypto";
import {
  defaultAddressForCity,
  normalizeCity,
  normalizeDiet,
  VALID_CITIES,
  VALID_DIETS,
  type ValidCity,
  type ValidDiet,
} from "@/lib/domain/cities";
import { CommerceError } from "@/lib/domain/errors";

const EVAL_TOKEN_EXPIRY = new Date("2027-06-01T00:00:00.000Z");
const USER_TOKEN_EXPIRY = new Date("2027-06-01T00:00:00.000Z");

export interface UserProfileView {
  user_id: string;
  email: string;
  name: string;
  city: ValidCity;
  address: {
    city: ValidCity;
    text: string;
    lat: number;
    lng: number;
  };
  diet: ValidDiet;
  allergens: string[];
  default_budget: number | null;
}

function toProfileView(
  user: { id: string; email: string; name: string },
  profile: typeof profiles.$inferSelect
): UserProfileView {
  return {
    user_id: user.id,
    email: user.email,
    name: user.name,
    city: profile.city as ValidCity,
    address: {
      city: profile.city as ValidCity,
      text: profile.addressText,
      lat: profile.addressLat,
      lng: profile.addressLng,
    },
    diet: profile.diet as ValidDiet,
    allergens: profile.allergens ?? [],
    default_budget: profile.defaultBudget ?? null,
  };
}

export async function signupUser(input: {
  email: string;
  password: string;
  name?: string;
  city?: string;
  addressText?: string;
  diet?: string;
  allergens?: string[];
  defaultBudget?: number | null;
}): Promise<UserProfileView> {
  const db = getDb();
  const email = input.email.trim().toLowerCase();
  const city = normalizeCity(input.city ?? "Bengaluru");
  if (!city) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: `Unknown city '${input.city}'. Valid cities: ${VALID_CITIES.join(", ")}.`,
      nextStep: "Choose one of the 6 supported cities.",
      httpStatus: 400,
    });
  }
  const diet = normalizeDiet(input.diet ?? "veg");
  if (!diet) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: `Unknown diet '${input.diet}'. Valid diets: ${VALID_DIETS.join(", ")}.`,
      nextStep: "Choose a valid diet.",
      httpStatus: 400,
    });
  }

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (existing) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: "An account with this email already exists.",
      nextStep: "Log in with your email and password.",
      httpStatus: 409,
    });
  }

  const passwordHash = await hashPassword(input.password);
  const addr = defaultAddressForCity(city);

  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email,
        passwordHash,
        name: input.name?.trim() || email.split("@")[0] || "Twiggy User",
        isEval: false,
      })
      .returning();

    const [profile] = await tx
      .insert(profiles)
      .values({
        userId: user.id,
        city,
        addressText: input.addressText?.trim() || addr.text,
        addressLat: addr.lat,
        addressLng: addr.lng,
        diet,
        allergens: (input.allergens ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean),
        defaultBudget: input.defaultBudget ?? null,
      })
      .returning();

    await tx.insert(carts).values({
      userId: user.id,
      version: 1,
      constraints: {},
    });

    return toProfileView(user, profile);
  });
}

export async function loginUser(input: {
  email: string;
  password: string;
}): Promise<UserProfileView | null> {
  const db = getDb();
  const email = input.email.trim().toLowerCase();

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);

  if (!user) return null;

  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) return null;

  const [profile] = await db
    .select()
    .from(profiles)
    .where(eq(profiles.userId, user.id))
    .limit(1);

  if (!profile) return null;
  return toProfileView(user, profile);
}

export async function getUserProfile(userId: string): Promise<UserProfileView> {
  const db = getDb();
  const [row] = await db
    .select({ user: users, profile: profiles })
    .from(users)
    .innerJoin(profiles, eq(users.id, profiles.userId))
    .where(eq(users.id, userId))
    .limit(1);

  if (!row) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "User profile not found.",
      nextStep: "Sign up or log in again.",
      httpStatus: 404,
    });
  }

  return toProfileView(row.user, row.profile);
}

export async function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    city?: string;
    addressText?: string;
    lat?: number;
    lng?: number;
    diet?: string;
    allergens?: string[];
    defaultBudget?: number | null;
  }
): Promise<UserProfileView> {
  const db = getDb();
  const current = await getUserProfile(userId);

  let nextCity: ValidCity = current.city;
  let nextLat = current.address.lat;
  let nextLng = current.address.lng;
  let nextAddressText = current.address.text;

  if (patch.city !== undefined) {
    const normalized = normalizeCity(patch.city);
    if (!normalized) {
      throw new CommerceError({
        code: "INVALID_INPUT",
        message: `Unknown city '${patch.city}'. Valid cities: ${VALID_CITIES.join(", ")}.`,
        nextStep: "Provide one of the 6 valid cities.",
        httpStatus: 400,
      });
    }
    if (normalized !== current.city) {
      const centroid = defaultAddressForCity(normalized);
      nextCity = normalized;
      nextLat = centroid.lat;
      nextLng = centroid.lng;
      nextAddressText = patch.addressText?.trim() || centroid.text;
    }
  }

  if (patch.addressText !== undefined) {
    nextAddressText = patch.addressText.trim() || nextAddressText;
  }
  if (patch.lat !== undefined) nextLat = patch.lat;
  if (patch.lng !== undefined) nextLng = patch.lng;

  let nextDiet: ValidDiet = current.diet;
  if (patch.diet !== undefined) {
    const normalized = normalizeDiet(patch.diet);
    if (!normalized) {
      throw new CommerceError({
        code: "INVALID_INPUT",
        message: `Unknown diet '${patch.diet}'. Valid diets: ${VALID_DIETS.join(", ")}.`,
        nextStep: "Choose veg, jain, eggetarian, or nonveg.",
        httpStatus: 400,
      });
    }
    nextDiet = normalized;
  }

  const nextAllergens =
    patch.allergens !== undefined
      ? patch.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean)
      : current.allergens;

  const nextBudget =
    patch.defaultBudget !== undefined ? patch.defaultBudget : current.default_budget;

  await db.transaction(async (tx) => {
    if (patch.name !== undefined && patch.name.trim()) {
      await tx
        .update(users)
        .set({ name: patch.name.trim() })
        .where(eq(users.id, userId));
    }

    await tx
      .update(profiles)
      .set({
        city: nextCity,
        addressText: nextAddressText,
        addressLat: nextLat,
        addressLng: nextLng,
        diet: nextDiet,
        allergens: nextAllergens,
        defaultBudget: nextBudget,
        updatedAt: new Date(),
      })
      .where(eq(profiles.userId, userId));

    // Bump cart version so any pending preview confirmation_id is invalidated on profile change
    await tx
      .update(carts)
      .set({
        version: sql`${carts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(carts.userId, userId));
  });

  return getUserProfile(userId);
}

export async function createApiTokenForUser(
  userId: string,
  label = "MCP Token",
  expiresAt: Date = USER_TOKEN_EXPIRY
): Promise<{
  id: string;
  label: string;
  token: string;
  prefix: string;
  expires_at: string;
  created_at: string;
}> {
  const db = getDb();
  const rawToken = generateOpaqueToken("tg_mcp");
  const tokenHash = sha256Hex(rawToken);
  const tokenPrefix = rawToken.slice(0, 14);

  const [created] = await db
    .insert(apiTokens)
    .values({
      userId,
      label: label.trim() || "MCP Token",
      tokenHash,
      tokenPrefix,
      expiresAt,
    })
    .returning();

  return {
    id: created.id,
    label: created.label,
    token: rawToken,
    prefix: created.tokenPrefix,
    expires_at: created.expiresAt.toISOString(),
    created_at: created.createdAt.toISOString(),
  };
}

export async function listApiTokensForUser(userId: string) {
  const db = getDb();
  const rows = await db
    .select({
      id: apiTokens.id,
      label: apiTokens.label,
      prefix: apiTokens.tokenPrefix,
      expiresAt: apiTokens.expiresAt,
      revokedAt: apiTokens.revokedAt,
      lastUsedAt: apiTokens.lastUsedAt,
      createdAt: apiTokens.createdAt,
    })
    .from(apiTokens)
    .where(eq(apiTokens.userId, userId))
    .orderBy(desc(apiTokens.createdAt));

  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    prefix: r.prefix,
    expires_at: r.expiresAt.toISOString(),
    revoked_at: r.revokedAt ? r.revokedAt.toISOString() : null,
    last_used_at: r.lastUsedAt ? r.lastUsedAt.toISOString() : null,
    created_at: r.createdAt.toISOString(),
    active: r.revokedAt === null && r.expiresAt.getTime() > Date.now(),
  }));
}

export async function revokeApiTokenForUser(
  userId: string,
  tokenId: string
): Promise<void> {
  const db = getDb();
  const updated = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiTokens.id, tokenId),
        eq(apiTokens.userId, userId),
        isNull(apiTokens.revokedAt)
      )
    )
    .returning({ id: apiTokens.id });

  if (updated.length === 0) {
    throw new CommerceError({
      code: "NOT_FOUND",
      message: "API token not found.",
      nextStep: "Verify the token ID on your profile page.",
      httpStatus: 404,
    });
  }
}

export async function createEvalUserAndToken(input: {
  diet: string;
  allergens?: string[];
  city: string;
  budget?: number | null;
}): Promise<{ token: string; userId: string }> {
  const city = normalizeCity(input.city);
  if (!city) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: `Invalid city '${input.city}'. Valid cities: ${VALID_CITIES.join(", ")}.`,
      nextStep: "Provide a valid city name.",
      httpStatus: 400,
      details: { valid_cities: VALID_CITIES, valid_diets: VALID_DIETS },
    });
  }

  const diet = normalizeDiet(input.diet);
  if (!diet) {
    throw new CommerceError({
      code: "INVALID_INPUT",
      message: `Invalid diet '${input.diet}'. Valid diets: ${VALID_DIETS.join(", ")}.`,
      nextStep: "Provide a valid diet.",
      httpStatus: 400,
      details: { valid_cities: VALID_CITIES, valid_diets: VALID_DIETS },
    });
  }

  const db = getDb();
  const addr = defaultAddressForCity(city);
  const evalEmail = `eval-${crypto.randomUUID()}@eval.twiggy.local`;
  const passwordHash = await hashPassword(crypto.randomBytes(16).toString("hex"));
  const rawToken = generateOpaqueToken("tg_eval");
  const tokenHash = sha256Hex(rawToken);

  const userId = await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({
        email: evalEmail,
        passwordHash,
        name: `Eval (${diet}, ${city})`,
        isEval: true,
      })
      .returning({ id: users.id });

    await tx.insert(profiles).values({
      userId: user.id,
      city,
      addressText: addr.text,
      addressLat: addr.lat,
      addressLng: addr.lng,
      diet,
      allergens: (input.allergens ?? [])
        .map((a) => a.trim().toLowerCase())
        .filter(Boolean),
      defaultBudget: input.budget ?? null,
    });

    await tx.insert(carts).values({
      userId: user.id,
      version: 1,
      constraints: {},
    });

    await tx.insert(apiTokens).values({
      userId: user.id,
      label: "Eval Bearer Token",
      tokenHash,
      tokenPrefix: rawToken.slice(0, 14),
      expiresAt: EVAL_TOKEN_EXPIRY,
    });

    return user.id;
  });

  return { token: rawToken, userId };
}

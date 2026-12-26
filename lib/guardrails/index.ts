import type { CartConstraints } from "@/lib/db/schema";
import type { CommerceErrorCode } from "@/lib/domain/errors";

export const TRACKED_ALLERGENS = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

const TRACKED_SET = new Set<string>(TRACKED_ALLERGENS);

const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  peanut: ["peanut"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  moongfali: ["peanut"],
  singdana: ["peanut"],
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  "mixed nuts": ["peanut", "tree_nut"],
  tree_nut: ["tree_nut"],
  "tree nut": ["tree_nut"],
  "tree nuts": ["tree_nut"],
  cashew: ["tree_nut"],
  cashews: ["tree_nut"],
  kaju: ["tree_nut"],
  almond: ["tree_nut"],
  almonds: ["tree_nut"],
  badam: ["tree_nut"],
  walnut: ["tree_nut"],
  walnuts: ["tree_nut"],
  pistachio: ["tree_nut"],
  pista: ["tree_nut"],
  hazelnut: ["tree_nut"],
  dairy: ["dairy"],
  milk: ["dairy"],
  lactose: ["dairy"],
  doodh: ["dairy"],
  gluten: ["gluten"],
  wheat: ["gluten"],
  maida: ["gluten"],
  atta: ["gluten"],
  soy: ["soy"],
  soya: ["soy"],
  soybean: ["soy"],
  soyabean: ["soy"],
  egg: ["egg"],
  eggs: ["egg"],
  anda: ["egg"],
  ande: ["egg"],
  shellfish: ["shellfish"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  lobster: ["shellfish"],
  seafood: ["shellfish"],
  jhinga: ["shellfish"],
};

const UNTRACKED_SYNONYMS: Record<string, string[]> = {
  fish: ["fish", "machli", "macchi", "pomfret", "rohu", "surmai", "salmon", "tuna", "hilsa"],
  sesame: ["sesame", "til", "tahini"],
  mustard: ["mustard", "sarson", "rai"],
  mushroom: ["mushroom", "khumbi"],
  garlic: ["garlic", "lahsun"],
  onion: ["onion", "pyaz"],
};

export function normalizeAllergenToken(raw: string): string[] {
  const clean = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (!clean) return [];
  return ALLERGEN_SYNONYMS[clean] ?? [clean];
}

export function normalizeAllergenList(rawList: string[]): string[] {
  const out = new Set<string>();
  for (const item of rawList) {
    for (const norm of normalizeAllergenToken(item)) {
      out.add(norm);
    }
  }
  return [...out];
}

const DIET_RANK: Record<string, number> = {
  nonveg: 0,
  eggetarian: 1,
  veg: 2,
  jain: 3,
};

export function tightenProfileWithConstraints(
  profile: { diet: string; allergens: string[]; defaultBudget: number | null },
  constraints: CartConstraints
): {
  diet: string;
  allergens: string[];
  defaultBudget: number | null;
} {
  let effectiveDiet = profile.diet;
  const currentRank = DIET_RANK[effectiveDiet] ?? 2;

  if (constraints.vegOnly && (DIET_RANK.veg ?? 2) > currentRank) {
    effectiveDiet = "veg";
  }
  if (constraints.jainOnly && (DIET_RANK.jain ?? 3) > (DIET_RANK[effectiveDiet] ?? 2)) {
    effectiveDiet = "jain";
  }

  const mergedAllergens = normalizeAllergenList([
    ...profile.allergens,
    ...(constraints.excludedAllergens ?? []),
  ]);

  return {
    diet: effectiveDiet,
    allergens: mergedAllergens,
    defaultBudget: profile.defaultBudget,
  };
}

export function evaluateDishSafety(params: {
  profile: { diet: string; allergens: string[]; defaultBudget: number | null };
  constraints: CartConstraints;
  dish: {
    name: string;
    vegType: string;
    jainFriendly: boolean;
    allergens: string[];
  };
}): {
  safe: boolean;
  code?: "DIET_CONFLICT" | "ALLERGEN_CONFLICT";
  reasons: string[];
  warnings: string[];
} {
  const effective = tightenProfileWithConstraints(params.profile, params.constraints);
  const reasons: string[] = [];
  const warnings: string[] = [];
  let hasAllergenConflict = false;
  let hasDietConflict = false;

  // 1. Diet checks
  if (effective.diet === "veg" && params.dish.vegType !== "veg") {
    hasDietConflict = true;
    reasons.push(`Diet 'veg' blocks '${params.dish.vegType}' dishes`);
  } else if (
    effective.diet === "jain" &&
    (params.dish.vegType !== "veg" || !params.dish.jainFriendly)
  ) {
    hasDietConflict = true;
    reasons.push("Diet 'jain' requires veg and jain_friendly dishes");
  } else if (effective.diet === "eggetarian" && params.dish.vegType === "nonveg") {
    hasDietConflict = true;
    reasons.push("Diet 'eggetarian' blocks nonveg dishes");
  }

  // 2. Tracked allergen checks + egg veg_type check
  const dishAllergens = new Set(normalizeAllergenList(params.dish.allergens));
  if (params.dish.vegType === "egg") {
    dishAllergens.add("egg");
  }

  const trackedOverlap = effective.allergens.filter(
    (a) => TRACKED_SET.has(a) && dishAllergens.has(a)
  );
  if (trackedOverlap.length > 0) {
    hasAllergenConflict = true;
    reasons.push(`Contains allergen(s): ${trackedOverlap.join(", ")}`);
  }

  // 3. Untracked allergen name matching + verification warning
  const dishNameLower = params.dish.name.toLowerCase();
  const untrackedAllergens = effective.allergens.filter((a) => !TRACKED_SET.has(a));
  for (const allergen of untrackedAllergens) {
    warnings.push(
      `Dataset does not track '${allergen}' explicitly and cannot verify hidden ingredients.`
    );
    const keywords = UNTRACKED_SYNONYMS[allergen] ?? [allergen];
    const matched = keywords.some((kw) =>
      new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(
        dishNameLower
      )
    );
    if (matched) {
      hasAllergenConflict = true;
      reasons.push(`Dish name matches untracked allergen '${allergen}'`);
    }
  }

  const safe = reasons.length === 0;
  const code = hasAllergenConflict
    ? "ALLERGEN_CONFLICT"
    : hasDietConflict
      ? "DIET_CONFLICT"
      : undefined;

  return { safe, code, reasons, warnings };
}

export function checkCart(params: {
  profile: { diet: string; allergens: string[]; defaultBudget: number | null };
  constraints: CartConstraints;
  items: Array<{
    name: string;
    vegType: string;
    jainFriendly: boolean;
    allergens: string[];
    price: number;
    quantity: number;
    prepMinutes: number;
  }>;
  etaMinutes: number;
}): {
  ok: boolean;
  error?: {
    code: CommerceErrorCode;
    message: string;
    nextStep: string;
  };
  warnings: string[];
  requiresHighValueConfirmation: boolean;
  requiresOverBudgetConfirmation: boolean;
} {
  const warningSet = new Set<string>();

  for (const item of params.items) {
    const check = evaluateDishSafety({
      profile: params.profile,
      constraints: params.constraints,
      dish: item,
    });
    for (const w of check.warnings) warningSet.add(w);
    if (!check.safe) {
      const code: CommerceErrorCode = check.code ?? "DIET_CONFLICT";
      return {
        ok: false,
        error: {
          code,
          message: `${item.name}: ${check.reasons.join("; ")}`,
          nextStep:
            code === "ALLERGEN_CONFLICT"
              ? "Remove this dish and choose a safe allergen-free option."
              : "Remove this dish and choose one that fits your diet.",
        },
        warnings: [...warningSet],
        requiresHighValueConfirmation: false,
        requiresOverBudgetConfirmation: false,
      };
    }
  }

  const total = params.items.reduce((sum, item) => sum + item.price * item.quantity, 0);

  if (
    params.constraints.maxTotal !== undefined &&
    total > params.constraints.maxTotal
  ) {
    return {
      ok: false,
      error: {
        code: "OVER_LIMIT",
        message: `Cart total ₹${total} exceeds your stated limit of ₹${params.constraints.maxTotal}.`,
        nextStep: "Reduce quantity or pick a lower-priced dish.",
      },
      warnings: [...warningSet],
      requiresHighValueConfirmation: false,
      requiresOverBudgetConfirmation: false,
    };
  }

  if (
    params.constraints.maxEtaMinutes !== undefined &&
    params.etaMinutes > params.constraints.maxEtaMinutes
  ) {
    return {
      ok: false,
      error: {
        code: "OVER_LIMIT",
        message: `Estimated delivery (${params.etaMinutes} min) exceeds your ${params.etaMinutes > 0 ? params.constraints.maxEtaMinutes : ""} min limit.`,
        nextStep: "Choose a faster dish or a closer restaurant.",
      },
      warnings: [...warningSet],
      requiresHighValueConfirmation: false,
      requiresOverBudgetConfirmation: false,
    };
  }

  const requiresHighValueConfirmation = total > 2000;
  const requiresOverBudgetConfirmation =
    params.profile.defaultBudget !== null && total > params.profile.defaultBudget;

  if (requiresHighValueConfirmation) {
    warningSet.add(
      `Order total ₹${total} is above ₹2,000 and requires a second explicit confirmation.`
    );
  }
  if (requiresOverBudgetConfirmation) {
    warningSet.add(
      `Order total ₹${total} exceeds your profile budget of ₹${params.profile.defaultBudget}.`
    );
  }

  return {
    ok: true,
    warnings: [...warningSet],
    requiresHighValueConfirmation,
    requiresOverBudgetConfirmation,
  };
}

/**
 * Deterministically extracts English and Hinglish constraints from user chat messages.
 * Only tightens profile rules; never loosens them.
 */
export function extractChatConstraints(text: string): Partial<CartConstraints> {
  const lower = text.toLowerCase();
  const excludedAllergens = new Set<string>();

  const negationRules: Array<[RegExp, string[]]> = [
    [/(?:no|without|avoid|allergic to|free of|bina|mat|nahi|nhi)\s+(?:peanuts?|groundnuts?|moongfali|singdana)\b|\bpeanuts?[\s-]free\b|\b(?:peanuts?|moongfali)\s+(?:mat|nahi|nhi)\b/i, ["peanut"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:mixed\s+)?nuts?\b|\bnut[\s-]free\b/i, ["peanut", "tree_nut"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:tree[\s-]nuts?|cashews?|kaju|almonds?|badam|walnuts?|pistachios?|pista)\b|\b(?:kaju|cashew|almond)\s+(?:mat|nahi|nhi)\b/i, ["tree_nut"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:dairy|milk|lactose|doodh)\b|\b(?:dairy|lactose)[\s-]free\b/i, ["dairy"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:gluten|wheat)\b|\bgluten[\s-]free\b/i, ["gluten"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:soy|soya|soybean)\b|\bsoy[\s-]free\b|\bsoya[\s-]free\b|\bsoy\s+(?:mat|nahi|nhi)\b/i, ["soy"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:eggs?|anda|ande)\b|\beggless\b|\bande?\s+(?:ke\s+bina|mat|nahi|nhi)\b/i, ["egg"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:shellfish|prawns?|shrimp|crab|seafood)\b/i, ["shellfish"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:fish|machli|macchi)\b/i, ["fish"]],
    [/(?:no|without|avoid|allergic to|bina|mat|nahi|nhi)\s+(?:sesame|til)\b/i, ["sesame"]],
  ];

  for (const [pattern, allergens] of negationRules) {
    if (pattern.test(lower)) {
      for (const a of allergens) excludedAllergens.add(a);
    }
  }

  // Budget extraction (must NOT capture minutes/min)
  let maxTotal: number | undefined;
  const budgetPatterns = [
    /(?:under|below|within|less than|up\s*to|upto|max(?:imum)?|budget(?:\s+of)?)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})(?!\s*(?:min|mins|minute|minutes|km|sec|s)\b)/i,
    /(?:₹|rs\.?)\s*(\d{2,5})\s*(?:ke\s+(?:andar|neeche)|se\s+kam|or\s+less|max)\b/i,
    /\b(\d{2,5})\s*(?:ke\s+(?:andar|neeche)|se\s+kam)\b(?!\s*(?:min|mins|minute|minutes)\b)/i,
  ];
  for (const bp of budgetPatterns) {
    const m = bp.exec(lower);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0) {
        maxTotal = maxTotal === undefined ? val : Math.min(maxTotal, val);
      }
    }
  }

  // ETA extraction
  let maxEtaMinutes: number | undefined;
  const etaPatterns = [
    /(?:in|within|under|below|max(?:imum)?)\s+(\d{1,3})\s*(?:min|mins|minute|minutes)\b/i,
    /\b(\d{1,3})\s*(?:min|mins|minute|minutes)\s*(?:me|mein|ke\s+andar|or\s+less)?\b/i,
  ];
  for (const ep of etaPatterns) {
    const m = ep.exec(lower);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val) && val > 0 && val <= 180) {
        maxEtaMinutes = maxEtaMinutes === undefined ? val : Math.min(maxEtaMinutes, val);
      }
    }
  }

  // Diet tightening
  const jainOnly = /\bjain\b/i.test(lower) ? true : undefined;
  const vegOnly =
    /\b(?:vegetarian|veg\s+only|i(?:'m| am)\s+veg|shakahari|pure\s+veg)\b/i.test(lower)
      ? true
      : undefined;

  // Spice preference
  let maxSpice: number | undefined;
  let minSpice: number | undefined;
  if (
    /\b(?:not\s+spicy|less\s+spicy|mild|kam\s+teekha|bina\s+mirchi|no\s+spice)\b/i.test(
      lower
    )
  ) {
    maxSpice = 2;
  } else if (/\b(?:very\s+spicy|extra\s+spicy|spicy|teekha|chatpata)\b/i.test(lower)) {
    minSpice = 3;
  }

  return {
    ...(excludedAllergens.size > 0 ? { excludedAllergens: [...excludedAllergens] } : {}),
    ...(maxTotal !== undefined ? { maxTotal } : {}),
    ...(maxEtaMinutes !== undefined ? { maxEtaMinutes } : {}),
    ...(vegOnly ? { vegOnly } : {}),
    ...(jainOnly ? { jainOnly } : {}),
    ...(maxSpice !== undefined ? { maxSpice } : {}),
    ...(minSpice !== undefined ? { minSpice } : {}),
  };
}

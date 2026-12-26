import { describe, expect, it } from "vitest";
import {
  checkCart,
  evaluateDishSafety,
  extractChatConstraints,
  normalizeAllergenList,
  tightenProfileWithConstraints,
} from "@/lib/guardrails";

describe("Allergen normalization and untracked allergens", () => {
  it("normalizes common allergen synonyms per section 6.2", () => {
    expect(normalizeAllergenList(["peanuts", "groundnut"])).toEqual(["peanut"]);
    expect(normalizeAllergenList(["nuts"])).toEqual(["peanut", "tree_nut"]);
    expect(normalizeAllergenList(["cashew", "almond", "tree nuts"])).toEqual(["tree_nut"]);
    expect(normalizeAllergenList(["milk", "lactose"])).toEqual(["dairy"]);
    expect(normalizeAllergenList(["wheat"])).toEqual(["gluten"]);
    expect(normalizeAllergenList(["prawn", "crab", "seafood"])).toEqual(["shellfish"]);
    expect(normalizeAllergenList(["soya"])).toEqual(["soy"]);
    expect(normalizeAllergenList(["eggs"])).toEqual(["egg"]);
  });

  it("blocks egg veg_type when user has egg allergy even if allergens array is empty", () => {
    const res = evaluateDishSafety({
      profile: { diet: "nonveg", allergens: ["eggs"], defaultBudget: null },
      constraints: {},
      dish: {
        name: "Plain Omelette",
        vegType: "egg",
        jainFriendly: false,
        allergens: [],
      },
    });
    expect(res.safe).toBe(false);
    expect(res.code).toBe("ALLERGEN_CONFLICT");
  });

  it("blocks untracked allergens (fish, sesame) by dish name and emits verification warning", () => {
    const blockedFish = evaluateDishSafety({
      profile: { diet: "nonveg", allergens: ["fish"], defaultBudget: null },
      constraints: {},
      dish: {
        name: "Goan Fish Curry",
        vegType: "nonveg",
        jainFriendly: false,
        allergens: [],
      },
    });
    expect(blockedFish.safe).toBe(false);
    expect(blockedFish.code).toBe("ALLERGEN_CONFLICT");
    expect(blockedFish.warnings.some((w) => w.toLowerCase().includes("cannot verify"))).toBe(
      true
    );

    const safeSesameOther = evaluateDishSafety({
      profile: { diet: "veg", allergens: ["sesame"], defaultBudget: null },
      constraints: {},
      dish: {
        name: "Masala Dosa",
        vegType: "veg",
        jainFriendly: false,
        allergens: [],
      },
    });
    expect(safeSesameOther.safe).toBe(true);
    expect(safeSesameOther.warnings.some((w) => w.toLowerCase().includes("cannot verify"))).toBe(
      true
    );
  });
});

describe("Diet rules and tightening", () => {
  it("enforces veg, jain, eggetarian, and nonveg diets", () => {
    expect(
      evaluateDishSafety({
        profile: { diet: "veg", allergens: [], defaultBudget: null },
        constraints: {},
        dish: { name: "Egg Curry", vegType: "egg", jainFriendly: false, allergens: [] },
      }).safe
    ).toBe(false);

    expect(
      evaluateDishSafety({
        profile: { diet: "jain", allergens: [], defaultBudget: null },
        constraints: {},
        dish: { name: "Aloo Paratha", vegType: "veg", jainFriendly: false, allergens: [] },
      }).safe
    ).toBe(false);

    expect(
      evaluateDishSafety({
        profile: { diet: "jain", allergens: [], defaultBudget: null },
        constraints: {},
        dish: { name: "Jain Dal", vegType: "veg", jainFriendly: true, allergens: [] },
      }).safe
    ).toBe(true);

    expect(
      evaluateDishSafety({
        profile: { diet: "eggetarian", allergens: [], defaultBudget: null },
        constraints: {},
        dish: { name: "Egg Roll", vegType: "egg", jainFriendly: false, allergens: [] },
      }).safe
    ).toBe(true);

    expect(
      evaluateDishSafety({
        profile: { diet: "eggetarian", allergens: [], defaultBudget: null },
        constraints: {},
        dish: { name: "Chicken Tikka", vegType: "nonveg", jainFriendly: false, allergens: [] },
      }).safe
    ).toBe(false);
  });

  it("can only tighten diet and allergens, never loosen them", () => {
    const tightened = tightenProfileWithConstraints(
      { diet: "jain", allergens: ["peanut"], defaultBudget: 500 },
      { vegOnly: true, excludedAllergens: ["dairy"] }
    );
    expect(tightened.diet).toBe("jain"); // cannot loosen jain to veg
    expect(tightened.allergens).toEqual(["peanut", "dairy"]);

    const nonvegTightened = tightenProfileWithConstraints(
      { diet: "nonveg", allergens: [], defaultBudget: 500 },
      { vegOnly: true }
    );
    expect(nonvegTightened.diet).toBe("veg");
  });
});

describe("Deterministic English and Hinglish constraint extraction", () => {
  it("extracts allergens, budget, ETA, diet, and spice from English and Hinglish", () => {
    const c1 = extractChatConstraints(
      "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I am vegetarian"
    );
    expect(c1.maxTotal).toBe(300);
    expect(c1.maxEtaMinutes).toBe(30);
    expect(c1.excludedAllergens).toContain("peanut");
    expect(c1.vegOnly).toBe(true);
    expect(c1.minSpice).toBe(3);

    const c2 = extractChatConstraints(
      "bina kaju aur ande ke bina mild khana 250 ke andar 25 min me"
    );
    expect(c2.excludedAllergens).toEqual(expect.arrayContaining(["tree_nut", "egg"]));
    expect(c2.maxTotal).toBe(250);
    expect(c2.maxEtaMinutes).toBe(25);
    expect(c2.maxSpice).toBe(2);
  });
});

describe("checkCart budget, ETA, and >2000 thresholds", () => {
  it("treats chat maxTotal as hard limit and profile defaultBudget as soft confirmation", () => {
    const hardFail = checkCart({
      profile: { diet: "veg", allergens: [], defaultBudget: 500 },
      constraints: { maxTotal: 300 },
      items: [
        {
          name: "Paneer Tikka",
          vegType: "veg",
          jainFriendly: true,
          allergens: ["dairy"],
          price: 350,
          quantity: 1,
          prepMinutes: 15,
        },
      ],
      etaMinutes: 25,
    });
    expect(hardFail.ok).toBe(false);
    expect(hardFail.error?.code).toBe("OVER_LIMIT");

    const softOverBudget = checkCart({
      profile: { diet: "veg", allergens: [], defaultBudget: 300 },
      constraints: {},
      items: [
        {
          name: "Paneer Tikka",
          vegType: "veg",
          jainFriendly: true,
          allergens: ["dairy"],
          price: 350,
          quantity: 1,
          prepMinutes: 15,
        },
      ],
      etaMinutes: 25,
    });
    expect(softOverBudget.ok).toBe(true);
    expect(softOverBudget.requiresOverBudgetConfirmation).toBe(true);
    expect(softOverBudget.requiresHighValueConfirmation).toBe(false);

    const highValue = checkCart({
      profile: { diet: "veg", allergens: [], defaultBudget: 3000 },
      constraints: {},
      items: [
        {
          name: "Paneer Biryani",
          vegType: "veg",
          jainFriendly: false,
          allergens: ["dairy"],
          price: 250,
          quantity: 10,
          prepMinutes: 20,
        },
      ],
      etaMinutes: 35,
    });
    expect(highValue.ok).toBe(true);
    expect(highValue.requiresHighValueConfirmation).toBe(true);
  });
});

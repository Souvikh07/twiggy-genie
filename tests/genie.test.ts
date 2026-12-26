import { describe, expect, it } from "vitest";
import {
  evaluatePlaceOrderGate,
  isClearYesMessage,
  type StoredPreviewSnapshot,
} from "@/lib/agent/confirmation-gate";
import { analyzeAskOrAct } from "@/lib/agent/intent-classifier";
import { isRetryableProviderError } from "@/lib/agent/model";

const samplePreview: StoredPreviewSnapshot = {
  confirmation_id: "conf_abc",
  cart_version: 2,
  restaurant: { id: "R001", name: "Chaat Hub 1", city: "Bengaluru", cuisine: "South Indian" },
  lines: [{ dish_id: "D0001", name: "Mysore Masala Dosa", unit_price: 250, quantity: 1, line_total: 250 }],
  total: 250,
  eta_minutes: 25,
  address: { city: "Bengaluru", text: "Central Bengaluru", lat: 12.968, lng: 77.587 },
  warnings: [],
  requires_high_value_confirmation: false,
  requires_over_budget_confirmation: false,
  expires_at: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
};

describe("Genie code-enforced yes and >2000 second confirmation gate", () => {
  it("recognizes English and Hinglish clear yes phrases and rejects 'Yes but make it two'", () => {
    expect(isClearYesMessage("yes")).toBe(true);
    expect(isClearYesMessage("Confirm!")).toBe(true);
    expect(isClearYesMessage("go ahead")).toBe(true);
    expect(isClearYesMessage("haan")).toBe(true);
    expect(isClearYesMessage("order kar do")).toBe(true);

    expect(isClearYesMessage("Yes but make it two")).toBe(false);
    expect(isClearYesMessage("yes, swap paneer for dosa")).toBe(false);
    expect(isClearYesMessage("no")).toBe(false);
  });

  it("blocks place_order when no prior preview exists or cart changed", () => {
    expect(
      evaluatePlaceOrderGate({
        activePreview: null,
        currentCartVersion: 2,
        userMessage: "yes",
      })
    ).toMatchObject({ allowed: false, reason: "NO_PRIOR_PREVIEW" });

    expect(
      evaluatePlaceOrderGate({
        activePreview: samplePreview,
        currentCartVersion: 3,
        userMessage: "yes",
      })
    ).toMatchObject({ allowed: false, reason: "CART_CHANGED" });

    expect(
      evaluatePlaceOrderGate({
        activePreview: samplePreview,
        currentCartVersion: 2,
        userMessage: "Yes but make it two",
      })
    ).toMatchObject({ allowed: false, reason: "NOT_A_CLEAR_YES" });
  });

  it("requires a second yes above ₹2,000 before allowing place_order", () => {
    const highValuePreview: StoredPreviewSnapshot = {
      ...samplePreview,
      total: 2400,
      requires_high_value_confirmation: true,
    };

    const firstYes = evaluatePlaceOrderGate({
      activePreview: highValuePreview,
      currentCartVersion: 2,
      userMessage: "yes",
    });
    expect(firstYes.allowed).toBe(false);
    expect(firstYes).toMatchObject({ reason: "NEED_HIGH_VALUE_SECOND_YES" });

    const secondYes = evaluatePlaceOrderGate({
      activePreview: { ...highValuePreview, high_value_second_prompt_shown: true },
      currentCartVersion: 2,
      userMessage: "yes",
    });
    expect(secondYes).toMatchObject({
      allowed: true,
      confirmationId: "conf_abc",
      confirmHighValue: true,
    });
  });
});

describe("Ask-or-act classifier", () => {
  it("asks one question for vague input or ambiguous cart references", () => {
    expect(
      analyzeAskOrAct({
        userMessage: "something nice",
        cartItems: [],
        hasActivePreview: false,
        isClearYes: false,
      }).action
    ).toBe("ask");

    expect(
      analyzeAskOrAct({
        userMessage: "make it two",
        cartItems: [],
        hasActivePreview: false,
        isClearYes: false,
      }).action
    ).toBe("ask");

    expect(
      analyzeAskOrAct({
        userMessage: "make it two",
        cartItems: [
          { dish_id: "D0001", name: "Masala Dosa" },
          { dish_id: "D0005", name: "Idli Sambar" },
        ],
        hasActivePreview: false,
        isClearYes: false,
      }).action
    ).toBe("ask");

    expect(
      analyzeAskOrAct({
        userMessage: "make it two",
        cartItems: [{ dish_id: "D0001", name: "Masala Dosa" }],
        hasActivePreview: true,
        isClearYes: false,
      }).action
    ).toBe("act");

    expect(
      analyzeAskOrAct({
        userMessage: "order something spicy under 300 no peanuts",
        cartItems: [],
        hasActivePreview: false,
        isClearYes: false,
      }).action
    ).toBe("act");
  });
});

describe("Provider fallback error detection", () => {
  it("flags 429 and 5xx errors for retry/Groq fallback", () => {
    expect(isRetryableProviderError({ statusCode: 429 })).toBe(true);
    expect(isRetryableProviderError({ statusCode: 503 })).toBe(true);
    expect(isRetryableProviderError(new Error("Resource exhausted 429"))).toBe(true);
    expect(isRetryableProviderError({ statusCode: 400 })).toBe(false);
  });
});

export interface StoredPreviewSnapshot {
  confirmation_id: string;
  cart_version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
  };
  lines: Array<{
    dish_id: string;
    name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
  total: number;
  eta_minutes: number;
  address: {
    city: string;
    text: string;
    lat: number;
    lng: number;
  };
  warnings: string[];
  requires_high_value_confirmation: boolean;
  requires_over_budget_confirmation: boolean;
  expires_at: string;
  high_value_second_prompt_shown?: boolean;
  over_budget_second_prompt_shown?: boolean;
  placed_order_id?: string;
}

const DISQUALIFYING_PATTERN =
  /\b(but|however|except|instead|make\s+it|change|swap|replace|remove|delete|add|cancel|no|not|don'?t|dont|wait|actually|mat|nahi|nhi|badal|hata)\b/i;

const CLEAR_YES_PATTERNS: RegExp[] = [
  /^(yes|y|yeah|yep|yup|sure|ok|okay|confirm|confirmed|proceed|go ahead|do it|sounds good|place it|place order|place the order|order it|order now|yes please|yes confirm|yes go ahead|please proceed|please confirm)$/i,
  /^(haan|han|ha|haanji|hanji|order kar do|order kardo|kar do|kardo|thik hai|theek hai|chalo|haan order kar do|haan kar do|ji haan|ji confirm)$/i,
];

export function isClearYesMessage(text: string): boolean {
  const cleaned = text
    .trim()
    .replace(/[.!?,।]+$/g, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
  if (!cleaned) return false;
  if (DISQUALIFYING_PATTERN.test(cleaned)) return false;
  return CLEAR_YES_PATTERNS.some((re) => re.test(cleaned));
}

export type ConfirmationGateDecision =
  | {
      allowed: true;
      confirmationId: string;
      confirmHighValue: boolean;
      confirmOverBudget: boolean;
    }
  | {
      allowed: false;
      reason:
        | "NO_PRIOR_PREVIEW"
        | "PREVIEW_EXPIRED"
        | "CART_CHANGED"
        | "NOT_A_CLEAR_YES"
        | "NEED_HIGH_VALUE_SECOND_YES"
        | "NEED_OVER_BUDGET_SECOND_YES";
      prompt?: string;
    };

export function evaluatePlaceOrderGate(params: {
  activePreview: StoredPreviewSnapshot | null;
  currentCartVersion: number;
  userMessage: string;
  explicitConfirmAction?: boolean;
  now?: Date;
}): ConfirmationGateDecision {
  const { activePreview, currentCartVersion, userMessage, explicitConfirmAction } = params;
  const now = params.now ?? new Date();

  if (!activePreview || activePreview.placed_order_id) {
    return { allowed: false, reason: "NO_PRIOR_PREVIEW" };
  }

  if (activePreview.cart_version !== currentCartVersion) {
    return { allowed: false, reason: "CART_CHANGED" };
  }

  if (new Date(activePreview.expires_at).getTime() <= now.getTime()) {
    return { allowed: false, reason: "PREVIEW_EXPIRED" };
  }

  if (!explicitConfirmAction && !isClearYesMessage(userMessage)) {
    return { allowed: false, reason: "NOT_A_CLEAR_YES" };
  }

  if (
    activePreview.requires_high_value_confirmation &&
    !activePreview.high_value_second_prompt_shown
  ) {
    return {
      allowed: false,
      reason: "NEED_HIGH_VALUE_SECOND_YES",
      prompt: `Your order total is ₹${activePreview.total}, which is above ₹2,000. Please confirm a second time (reply "yes" or click Confirm) to place this high-value order.`,
    };
  }

  if (
    activePreview.requires_over_budget_confirmation &&
    !activePreview.over_budget_second_prompt_shown
  ) {
    return {
      allowed: false,
      reason: "NEED_OVER_BUDGET_SECOND_YES",
      prompt: `Your order total is ₹${activePreview.total}, which exceeds your profile budget. Please confirm again (reply "yes" or click Confirm) to proceed.`,
    };
  }

  return {
    allowed: true,
    confirmationId: activePreview.confirmation_id,
    confirmHighValue: activePreview.requires_high_value_confirmation,
    confirmOverBudget: activePreview.requires_over_budget_confirmation,
  };
}

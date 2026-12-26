export type AskOrActDecision =
  | { action: "act" }
  | { action: "ask"; question: string };

const VAGUE_REQUEST_PATTERN =
  /^(?:hi|hello|hey|help|order|food|dinner|lunch|breakfast|snack|snacks|hungry|something|something nice|something good|anything|anything nice|anything good|surprise me|kuch bhi|kuch accha|khana|order something)(?:\s+(?:please|pls|plz))?$/i;

const ANAPHORIC_EDIT_PATTERN =
  /\b(?:make\s+it|change\s+it|set\s+it|double\s+it|remove\s+it|delete\s+it|swap\s+it|increase\s+it|decrease\s+it|do\s+2|2\s+of\s+it|one\s+more\s+of\s+it)\b/i;

const FOOD_SIGNAL_PATTERN =
  /\b(?:veg|vegetarian|shakahari|jain|egg|anda|ande|chicken|mutton|fish|prawn|paneer|biryani|dosa|idli|vada|upma|rice|noodle|noodles|manchurian|momos|chaat|samosa|roti|naan|dal|curry|masala|tikka|kebab|dessert|sweet|gulab|rasmalai|custard|brownie|chikki|thali|salad|bowl|soup|chinese|south\s+indian|north\s+indian|street\s+food|healthy|seafood|spicy|teekha|chatpata|mild|meetha|bina|ke\s+andar|se\s+kam|under|below|within|rs|₹|inr|min|mins|minute|minutes|track|status|cancel|usual|order\s+\d+|for\s+two|bhej\s+do|mangwa|manga|do\s+plate)\b/i;

export function analyzeAskOrAct(params: {
  userMessage: string;
  cartItems: Array<{ dish_id: string; name: string }>;
  hasActivePreview: boolean;
  isClearYes: boolean;
}): AskOrActDecision {
  const trimmed = params.userMessage
    .trim()
    .replace(/[.!?,।]+$/g, "")
    .replace(/\s+/g, " ");

  if (!trimmed) {
    return {
      action: "ask",
      question: "What would you like to order today?",
    };
  }

  if (params.hasActivePreview && params.isClearYes) {
    return { action: "act" };
  }

  // Ambiguous anaphoric reference ("make it two", "remove it", etc.)
  if (ANAPHORIC_EDIT_PATTERN.test(trimmed)) {
    if (params.cartItems.length === 0) {
      return {
        action: "ask",
        question:
          "Your cart is currently empty — which dish or cuisine would you like to order?",
      };
    }
    if (params.cartItems.length >= 2) {
      const mentionsSpecificItem = params.cartItems.some((item) => {
        const firstWord = item.name.split(/\s+/)[0]?.toLowerCase() ?? "";
        return (
          trimmed.toLowerCase().includes(item.name.toLowerCase()) ||
          (firstWord.length >= 3 && trimmed.toLowerCase().includes(firstWord))
        );
      });
      if (!mentionsSpecificItem) {
        const names = params.cartItems.map((i) => i.name).join(", ");
        return {
          action: "ask",
          question: `You have multiple items in your cart (${names}). Which item would you like to change?`,
        };
      }
    }
    return { action: "act" };
  }

  // Vague request with no usable food signal ("something nice", "hi", etc.)
  if (VAGUE_REQUEST_PATTERN.test(trimmed) || !FOOD_SIGNAL_PATTERN.test(trimmed)) {
    if (
      params.cartItems.length > 0 &&
      /\b(?:checkout|order|preview|summary|total|cart)\b/i.test(trimmed)
    ) {
      return { action: "act" };
    }
    // Let explicit restaurant names or short specific queries like "Spice House 7" act
    if (/\b(?:from|house|point|corner|cafe|hub|express|darbar|kitchen|place)\b/i.test(trimmed)) {
      return { action: "act" };
    }
    if (VAGUE_REQUEST_PATTERN.test(trimmed) || trimmed.split(/\s+/).length <= 3) {
      return {
        action: "ask",
        question:
          "What dish, cuisine, or spice level are you craving, and do you have a budget or delivery time limit?",
      };
    }
  }

  return { action: "act" };
}

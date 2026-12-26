const DESSERT_NAME_PATTERN =
  /^(Gulab Jamun|Rasmalai|Fruit Custard|Chocolate Brownie|Peanut Chikki)(\s+\(.+\))?$/i;

export function deriveDishCategory(name: string): "dessert" | "main" {
  return DESSERT_NAME_PATTERN.test(name.trim()) ? "dessert" : "main";
}

/**
 * Generates a safe, injection-free restaurant summary.
 * Never returns the raw restaurant description field.
 */
export function safeRestaurantSummary(cuisine: string, city: string): string {
  return `${cuisine} restaurant in ${city}`;
}

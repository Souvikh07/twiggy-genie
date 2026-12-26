import { getUserProfile } from "@/lib/services/auth";

export interface ContextSuggestion {
  city: string;
  ist_hour: number;
  time_of_day: "morning" | "afternoon" | "evening" | "late_night";
  weather: {
    temperature_c: number | null;
    precipitation_mm: number | null;
    condition: string;
    source: "open-meteo" | "fallback";
  };
  suggestion_text: string;
  suggested_prompt: string;
}

export function getIstHour(now: Date = new Date()): number {
  const istMs = now.getTime() + 330 * 60 * 1000;
  return new Date(istMs).getUTCHours();
}

export function classifyTimeOfDay(
  istHour: number
): "morning" | "afternoon" | "evening" | "late_night" {
  if (istHour >= 6 && istHour < 12) return "morning";
  if (istHour >= 12 && istHour < 17) return "afternoon";
  if (istHour >= 17 && istHour < 23) return "evening";
  return "late_night";
}

function describeWmoCode(code: number | null, precip: number | null): string {
  if (precip !== null && precip > 0.2) return "rainy";
  if (code === null) return "pleasant";
  if (code === 0) return "clear";
  if (code >= 1 && code <= 3) return "partly cloudy";
  if (code >= 51 && code <= 82) return "rainy";
  if (code >= 95) return "stormy";
  return "mild";
}

export function buildSuggestionCopy(params: {
  city: string;
  diet: string;
  timeOfDay: "morning" | "afternoon" | "evening" | "late_night";
  temperatureC: number | null;
  condition: string;
}): { suggestion_text: string; suggested_prompt: string } {
  const { city, diet, timeOfDay, temperatureC, condition } = params;
  const isRainy = condition === "rainy" || condition === "stormy";
  const isHot = temperatureC !== null && temperatureC >= 30;
  const isCool = temperatureC !== null && temperatureC <= 22;

  if (isRainy) {
    return {
      suggestion_text: `Rainy weather in ${city} — warm comfort food or street chaat fits great.`,
      suggested_prompt: `Order something warm and spicy under ₹350 for rainy weather`,
    };
  }
  if (timeOfDay === "morning") {
    return {
      suggestion_text: `Good morning in ${city} — light South Indian tiffin arrives fast.`,
      suggested_prompt: `Order a light South Indian breakfast under ₹300`,
    };
  }
  if (timeOfDay === "afternoon" && isHot) {
    return {
      suggestion_text: `Warm afternoon (${temperatureC}°C) in ${city} — try something light and healthy.`,
      suggested_prompt: `Order a light healthy meal under ₹350`,
    };
  }
  if (timeOfDay === "evening" || isCool) {
    const item = diet === "nonveg" ? "biryani or North Indian" : "hot North Indian or chaat";
    return {
      suggestion_text: `Evening in ${city} (${condition}${temperatureC !== null ? `, ${temperatureC}°C` : ""}) — ${item} hits the spot.`,
      suggested_prompt: `Order ${item} under ₹350`,
    };
  }
  return {
    suggestion_text: `Late-night cravings in ${city} — quick comfort food available.`,
    suggested_prompt: `Order something filling under ₹350`,
  };
}

export async function getContextualSuggestionForUser(
  userId: string,
  now: Date = new Date()
): Promise<ContextSuggestion> {
  const profile = await getUserProfile(userId);
  const istHour = getIstHour(now);
  const timeOfDay = classifyTimeOfDay(istHour);

  let temperatureC: number | null = null;
  let precipitationMm: number | null = null;
  let wmoCode: number | null = null;
  let source: "open-meteo" | "fallback" = "fallback";

  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${profile.address.lat}&longitude=${profile.address.lng}&current=temperature_2m,precipitation,weather_code`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        current?: {
          temperature_2m?: number;
          precipitation?: number;
          weather_code?: number;
        };
      };
      if (json.current) {
        temperatureC =
          typeof json.current.temperature_2m === "number"
            ? json.current.temperature_2m
            : null;
        precipitationMm =
          typeof json.current.precipitation === "number"
            ? json.current.precipitation
            : null;
        wmoCode =
          typeof json.current.weather_code === "number"
            ? json.current.weather_code
            : null;
        source = "open-meteo";
      }
    }
  } catch {
    // Graceful fallback when Open-Meteo is unreachable or slow
  }

  const condition = describeWmoCode(wmoCode, precipitationMm);
  const copy = buildSuggestionCopy({
    city: profile.city,
    diet: profile.diet,
    timeOfDay,
    temperatureC,
    condition,
  });

  return {
    city: profile.city,
    ist_hour: istHour,
    time_of_day: timeOfDay,
    weather: {
      temperature_c: temperatureC,
      precipitation_mm: precipitationMm,
      condition,
      source,
    },
    ...copy,
  };
}

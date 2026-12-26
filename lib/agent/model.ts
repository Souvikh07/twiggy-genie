import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import type { LanguageModel } from "ai";

export interface ModelChoice {
  provider: "google" | "groq";
  modelId: string;
  model: LanguageModel;
}

export class LlmQuotaOrConfigError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 503) {
    super(message);
    this.name = "LlmQuotaOrConfigError";
    this.statusCode = statusCode;
  }
}

export function getPrimaryModel(): ModelChoice {
  const providerPref = (process.env.LLM_PROVIDER ?? "google").toLowerCase();
  const googleKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;

  if (providerPref === "groq" && groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    const modelId = process.env.GROQ_FALLBACK_MODEL ?? "llama-3.3-70b-versatile";
    return { provider: "groq", modelId, model: groq(modelId) };
  }

  if (googleKey) {
    const google = createGoogleGenerativeAI({ apiKey: googleKey });
    const modelId = process.env.LLM_MODEL ?? "gemini-3.5-flash-lite";
    return { provider: "google", modelId, model: google(modelId) };
  }

  if (groqKey) {
    const groq = createGroq({ apiKey: groqKey });
    const modelId = process.env.GROQ_FALLBACK_MODEL ?? "llama-3.3-70b-versatile";
    return { provider: "groq", modelId, model: groq(modelId) };
  }

  throw new LlmQuotaOrConfigError(
    "No LLM API key is configured (set GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY). The /mcp server continues working without an LLM.",
    503
  );
}

export function getFallbackModel(): ModelChoice | null {
  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return null;
  const groq = createGroq({ apiKey: groqKey });
  const modelId = process.env.GROQ_FALLBACK_MODEL ?? "llama-3.3-70b-versatile";
  return { provider: "groq", modelId, model: groq(modelId) };
}

export function isRetryableProviderError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status =
    (err as { statusCode?: number; status?: number }).statusCode ??
    (err as { status?: number }).status;
  if (status === 429 || (typeof status === "number" && status >= 500)) {
    return true;
  }
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes("429") ||
    msg.includes("rate limit") ||
    msg.includes("quota") ||
    msg.includes("resource exhausted") ||
    msg.includes("503") ||
    msg.includes("502") ||
    msg.includes("500") ||
    msg.includes("overloaded")
  );
}

export async function runWithModelFallback<T>(
  runner: (choice: ModelChoice) => Promise<T>
): Promise<{ result: T; choice: ModelChoice }> {
  const primary = getPrimaryModel();
  const maxAttempts = 2;

  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const result = await runner(primary);
      return { result, choice: primary };
    } catch (err) {
      lastErr = err;
      if (!isRetryableProviderError(err) || attempt === maxAttempts) {
        break;
      }
      await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }

  if (isRetryableProviderError(lastErr) && primary.provider !== "groq") {
    const fallback = getFallbackModel();
    if (fallback) {
      try {
        const result = await runner(fallback);
        return { result, choice: fallback };
      } catch (fbErr) {
        lastErr = fbErr;
      }
    }
  }

  if (isRetryableProviderError(lastErr)) {
    throw new LlmQuotaOrConfigError(
      "The AI model is temporarily rate-limited or out of quota. Please retry shortly — your cart and the /mcp endpoint remain available.",
      429
    );
  }
  throw lastErr;
}

/**
 * Estimates USD cost from official token pricing:
 * - Gemini Flash-Lite: $0.10 / 1M input, $0.40 / 1M output
 * - Groq Llama-3.3-70B: $0.59 / 1M input, $0.79 / 1M output
 */
export function estimateCostUsd(
  modelId: string,
  inputTokens: number,
  outputTokens: number
): number {
  const lower = modelId.toLowerCase();
  if (lower.includes("llama") || lower.includes("groq")) {
    return (inputTokens * 0.59 + outputTokens * 0.79) / 1_000_000;
  }
  return (inputTokens * 0.1 + outputTokens * 0.4) / 1_000_000;
}

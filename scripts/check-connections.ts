import "dotenv/config";
import { checkDbHealth } from "../lib/db";
import { generateText } from "ai";
import { google } from "@ai-sdk/google";

async function main() {
  const db = await checkDbHealth();
  console.log("DB:", JSON.stringify(db));

  try {
    const res = await generateText({
      model: google(process.env.LLM_MODEL || "gemini-3.5-flash-lite"),
      prompt: "Reply with just OK",
    });
    console.log("Gemini:", res.text.trim());
  } catch (err) {
    console.error("Gemini error:", err instanceof Error ? err.message : String(err));
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });

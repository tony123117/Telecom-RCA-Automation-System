import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const GEMINI_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent";

export const geminiProxy = createServerFn({ method: "POST" })
  .inputValidator(z.object({ body: z.string() }))
  .handler(async ({ data }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return { error: "GEMINI_API_KEY not configured on server" };
    }

    try {
      const res = await fetch(`${GEMINI_API_URL}?key=${apiKey}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: data.body,
      });

      if (!res.ok) {
        return { error: `Gemini returned ${res.status}: ${await res.text()}` };
      }

      const json = await res.json();
      return { data: json };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  });

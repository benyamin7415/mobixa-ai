import { getCloudflareContext } from "@opennextjs/cloudflare";

/*
 * MOBIXA IMAGE API — shared helpers for image generation and image editing.
 * Persian and mixed Persian/English prompts are translated on the server.
 * Translation uses multiple providers so one provider's quota/outage does not
 * stop image generation or editing.
 */

export const MAX_PROMPT = 2048;
export const MAX_EDIT_BYTES = 5 * 1024 * 1024;

// Active Workers AI model according to Cloudflare's current model catalog.
export const TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export const EDIT_MODEL = "@cf/runwayml/stable-diffusion-v1-5-img2img";

export const STYLE_PHRASES: Record<string, string> = {
  none: "",
  cinematic: "cinematic film still, dramatic lighting, shallow depth of field, ultra detailed",
  anime: "anime style, vibrant colors, clean line art, studio quality illustration",
  "3d": "3D render, soft studio lighting, smooth materials, highly detailed",
  fantasy: "epic fantasy art, magical atmosphere, intricate details, painterly",
  photo: "photorealistic, DSLR photo, natural lighting, sharp focus, 85mm lens",
  watercolor: "watercolor painting, soft washes, delicate textures, paper grain",
  cyberpunk: "cyberpunk, neon lights, rainy night city, futuristic, high contrast",
  minimal: "minimalist design, clean composition, soft pastel colors, lots of negative space",
  oil: "oil painting, rich brush strokes, classical composition, museum quality",
};

export const BOOSTER_PHRASES: Record<string, string> = {
  "cinematic-light": "dramatic cinematic lighting",
  detail: "highly detailed, intricate details, sharp textures",
  vivid: "vibrant saturated colors",
  bokeh: "softly blurred background, bokeh",
  "4k": "ultra high resolution, 4K quality",
  "golden-hour": "warm golden hour sunlight",
  "wide-angle": "wide-angle composition, panoramic view",
  dreamy: "dreamy ethereal atmosphere, soft glow",
};

const TRANSLATION_SYSTEM = [
  "You are a professional Persian-to-English translator for image generation.",
  "Translate the user's complete image description into one natural, precise English image prompt.",
  "Preserve every detail exactly: subject, number of people or objects, identity, age when stated, clothing, colors, pose, action, location, background, camera angle, composition, lighting, mood, and all restrictions such as 'only change...' or 'do not change...'.",
  "Do not add objects, people, styles, or details the user did not request.",
  "For mixed Persian and English, translate the Persian parts and preserve meaningful English terms.",
  "Translate colloquial Persian naturally; fix spelling mistakes using context without changing the meaning.",
  "Return only the English prompt. No introduction, no quotation marks, no labels, and no explanation.",
].join(" ");

export function has(map: Record<string, string>, key: unknown): key is string {
  return typeof key === "string" && Object.prototype.hasOwnProperty.call(map, key);
}

export function getAI(): any {
  const { env } = getCloudflareContext();
  return (env as any).AI;
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function errorMessage(error: any): string {
  if (typeof error?.message === "string" && error.message) return error.message;
  if (typeof error === "string") return error;
  try {
    return JSON.stringify(error);
  } catch {
    return "خطای نامشخص در Workers AI";
  }
}

export function hasPersian(text: string) {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

function valueToText(value: any): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item.text === "string") return item.text;
        if (item && typeof item.content === "string") return item.content;
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (value && typeof value === "object") {
    if (typeof value.text === "string") return value.text;
    if (typeof value.content === "string") return value.content;
  }
  return "";
}

function extractChatText(result: any): string {
  return (
    valueToText(result?.choices?.[0]?.message?.content) ||
    valueToText(result?.choices?.[0]?.text) ||
    valueToText(result?.response) ||
    valueToText(result?.output_text) ||
    valueToText(result?.text) ||
    valueToText(result?.result)
  );
}

function cleanPromptText(value: unknown): string {
  let output = typeof value === "string" ? value : "";
  output = output
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^\s*```(?:english|text)?\s*/i, "")
    .replace(/\s*```\s*$/i, "")
    .replace(/^\s*(?:english\s+)?(?:image\s+)?prompt\s*:\s*/i, "")
    .trim();

  // Remove only wrapping quotation marks; keep quotes that are part of the prompt.
  output = output.replace(/^["'“”«»]+|["'“”«»]+$/g, "").trim();
  return output;
}

function getApiError(data: any, fallback: string): string {
  const message =
    data?.error?.message ??
    data?.error?.error?.message ??
    data?.message ??
    (typeof data?.error === "string" ? data.error : "");
  return String(message || fallback).slice(0, 350);
}

async function translateWithGemini(text: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured");

  const models = Array.from(
    new Set(
      [process.env.GEMINI_MODEL?.trim(), "gemini-3.6-flash", "gemini-2.5-flash"].filter(
        (item): item is string => Boolean(item)
      )
    )
  );
  const errors: string[] = [];

  for (const model of models) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: TRANSLATION_SYSTEM }] },
            contents: [{ role: "user", parts: [{ text }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 700,
              candidateCount: 1,
            },
          }),
        }
      );

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${getApiError(data, "Gemini request failed")}`);
      }

      const candidateParts = data?.candidates?.[0]?.content?.parts;
      const raw = Array.isArray(candidateParts)
        ? candidateParts.map((part: any) => (typeof part?.text === "string" ? part.text : "")).join("\n")
        : "";
      const output = cleanPromptText(raw);
      if (output) return output;
      throw new Error("Gemini returned an empty translation");
    } catch (error) {
      errors.push(`${model}: ${errorMessage(error)}`);
    }
  }

  throw new Error(errors.join(" | ") || "Gemini translation failed");
}

async function translateWithOpenRouter(text: string): Promise<string> {
  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) throw new Error("OPENROUTER_API_KEY is not configured");

  const models = ["openai/gpt-oss-120b", "google/gemini-2.5-flash"];
  const errors: string[] = [];

  for (const model of models) {
    try {
      const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
          "HTTP-Referer": "https://mobixa-ai.benyaminkazemi3308.workers.dev",
          "X-Title": "Mobixa AI",
        },
        body: JSON.stringify({
          model,
          stream: false,
          max_tokens: 700,
          temperature: 0.1,
          messages: [
            { role: "system", content: TRANSLATION_SYSTEM },
            { role: "user", content: text },
          ],
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${getApiError(data, "OpenRouter request failed")}`);
      }

      const output = cleanPromptText(extractChatText(data));
      if (output) return output;
      throw new Error("OpenRouter returned an empty translation");
    } catch (error) {
      errors.push(`${model}: ${errorMessage(error)}`);
    }
  }

  throw new Error(errors.join(" | ") || "OpenRouter translation failed");
}

async function translateWithGroq(text: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) throw new Error("GROQ_API_KEY is not configured");

  const response = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "openai/gpt-oss-120b",
      stream: false,
      max_tokens: 700,
      temperature: 0.1,
      messages: [
        { role: "system", content: TRANSLATION_SYSTEM },
        { role: "user", content: text },
      ],
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${getApiError(data, "Groq request failed")}`);
  }

  const output = cleanPromptText(extractChatText(data));
  if (!output) throw new Error("Groq returned an empty translation");
  return output;
}

async function translateWithWorkersAI(ai: any, text: string): Promise<string> {
  if (!ai || typeof ai.run !== "function") {
    throw new Error("Workers AI binding is not available");
  }

  const result = await ai.run(TEXT_MODEL, {
    messages: [
      { role: "system", content: TRANSLATION_SYSTEM },
      { role: "user", content: text },
    ],
    max_completion_tokens: 700,
    temperature: 0.1,
  });

  const output = cleanPromptText(extractChatText(result));
  if (!output) {
    // Include the response shape, not the user's prompt, to aid debugging safely.
    const keys = result && typeof result === "object" ? Object.keys(result).join(",") : typeof result;
    throw new Error(`Workers AI returned no text (response keys: ${keys || "none"})`);
  }
  return output;
}

/*
 * One shared translation path for BOTH /api/image and /api/image/edit.
 * Provider order: Gemini -> OpenRouter -> Groq -> Workers AI.
 */
export async function toEnglish(ai: any, text: string): Promise<string> {
  const source = text.trim();
  if (!source || !hasPersian(source)) return source;

  const attempts: Array<{ name: string; run: () => Promise<string> }> = [];

  if (process.env.GEMINI_API_KEY?.trim()) {
    attempts.push({ name: "Gemini", run: () => translateWithGemini(source) });
  }
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    attempts.push({ name: "OpenRouter", run: () => translateWithOpenRouter(source) });
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    attempts.push({ name: "Groq", run: () => translateWithGroq(source) });
  }
  if (ai && typeof ai.run === "function") {
    attempts.push({ name: "Cloudflare Workers AI", run: () => translateWithWorkersAI(ai, source) });
  }

  if (attempts.length === 0) {
    throw new Error(
      "سرویس ترجمه تنظیم نشده است. حداقل یکی از سرویس‌های Gemini، OpenRouter، Groq یا Workers AI باید فعال باشد."
    );
  }

  const failures: string[] = [];
  for (const attempt of attempts) {
    try {
      const output = cleanPromptText(await attempt.run());
      if (output) {
        console.log("IMAGE_TRANSLATION_SUCCESS", attempt.name);
        return output;
      }
      throw new Error("empty translation");
    } catch (error) {
      const message = errorMessage(error);
      failures.push(`${attempt.name}: ${message}`);
      console.error("IMAGE_TRANSLATION_PROVIDER_FAILED", attempt.name, message);
    }
  }

  console.error("IMAGE_TRANSLATION_ALL_PROVIDERS_FAILED", failures);
  throw new Error(
    "ترجمه‌ی توضیح فارسی انجام نشد؛ همه‌ی سرویس‌های ترجمه خطا دادند. جزئیات در لاگ Workers با عبارت IMAGE_TRANSLATION_PROVIDER_FAILED ثبت شده است."
  );
}

export function buildPrompt(base: string, styleId: string, boosterIds: string[]) {
  const parts = [
    base,
    has(STYLE_PHRASES, styleId) ? STYLE_PHRASES[styleId] : "",
    ...boosterIds.map((id) => (has(BOOSTER_PHRASES, id) ? BOOSTER_PHRASES[id] : "")),
  ].filter(Boolean);

  return parts.join(", ").slice(0, MAX_PROMPT);
}

export function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

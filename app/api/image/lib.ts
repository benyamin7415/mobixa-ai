import { getCloudflareContext } from "@opennextjs/cloudflare";

/*
  مشترک بین ساخت و ویرایش تصویر.
  - ترجمه‌ی فارسی به انگلیسی با مدل متنی Workers AI (فقط وقتی متن فارسی دارد)
  - سبک‌ها و افزودنی‌ها به انگلیسی تبدیل و به پرامپت اضافه می‌شوند
*/

export const MAX_PROMPT = 2048;
export const MAX_EDIT_BYTES = 5 * 1024 * 1024;

export const TEXT_MODEL = "@cf/google/gemma-4-26b-a4b-it";
export const IMAGE_MODEL = "@cf/black-forest-labs/flux-1-schnell";
export const EDIT_MODEL = "@cf/runwayml/stable-diffusion-v1-5-img2img";

/* id سبک ← عبارت انگلیسی که واقعاً به مدل داده می‌شود */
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

/* id افزودنی ← عبارت انگلیسی */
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
      "Content-Type": "application/json",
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
  return /[؀-ۿ]/.test(text);
}

/*
  اگر متن فارسی باشد، با مدل متنی به یک پرامپت انگلیسی دقیق تبدیل می‌شود.
  جزئیات کاربر (اشیا، رنگ، حالت، ترکیب‌بندی) باید حفظ شود.
*/
async function translateOnce(ai: any, text: string): Promise<string> {
  const result = await ai.run(TEXT_MODEL, {
    messages: [
      {
        role: "system",
        content:
          "You convert an image description written in Persian (Farsi) or mixed Persian/English into one clear English image-generation prompt. Keep every detail the user mentions: objects, people, colors, places, mood, lighting, style and composition. Output only the English prompt on a single line, with no quotes, no labels and no explanations.",
      },
      { role: "user", content: text },
    ],
    max_completion_tokens: 1024,
    temperature: 0.2,
  });

  const raw =
    result?.choices?.[0]?.message?.content ?? result?.response ?? "";
  const out = String(raw)
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();

  if (!out) {
    console.error("TRANSLATE_EMPTY_RESULT", JSON.stringify(result).slice(0, 500));
    return "";
  }

  return out.replace(/^["'«»“”]+|["'«»“”]+$/g, "").trim();
}

/*
  اگر متن فارسی باشد، با مدل متنی به انگلیسی ترجمه می‌شود.
  یک بار دوباره امتحان می‌کند چون خروجی گاهی خالی برمی‌گردد.
*/
export async function toEnglish(ai: any, text: string): Promise<string> {
  if (!hasPersian(text)) return text;

  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await translateOnce(ai, text);
    if (out) return out;
  }

  throw new Error("ترجمه‌ی توضیح فارسی انجام نشد. دوباره امتحان کن.");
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

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { MAX_PROMPT, MAX_EDIT_BYTES, getAI, toEnglish } from "../lib";

const EDIT_MODEL = "google/gemini-2.5-flash-image";
const OPENROUTER_IMAGES_URL = "https://openrouter.ai/api/v1/images";

type ImageItem = {
  b64_json?: string;
  media_type?: string;
  url?: string;
};

type ImagesPayload = {
  data?: ImageItem[];
  error?: { message?: string };
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function fail(message: string, status: number): Response {
  return json({ success: false, error: message }, status);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function upstreamMessage(status: number): string {
  if (status === 429) {
    return "سهمیه‌ی OpenRouter فعلاً تموم شده. چند دقیقه دیگه دوباره امتحان کن.";
  }
  if (status === 402) {
    return "موجودی حساب OpenRouter کافی نیست. لطفاً حساب رو شارژ کن.";
  }
  if (status === 401 || status === 403) {
    return "کلید OpenRouter معتبر نیست یا دسترسی به این مدل نداره.";
  }
  return `ویرایش تصویر انجام نشد (کد ${status}). دوباره امتحان کن.`;
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { env } = getCloudflareContext();
    const apiKey = (env as unknown as Record<string, string | undefined>)
      .OPENROUTER_API_KEY;

    if (!apiKey) {
      console.error("IMAGE_EDIT_MISSING_KEY");
      return fail(
        "کلید OPENROUTER_API_KEY در تنظیمات Workers پیدا نشد.",
        500,
      );
    }

    const form = await request.formData();
    const image = form.get("image");
    const rawPrompt = String(form.get("prompt") ?? "").trim();

    if (!(image instanceof File)) {
      return fail("عکسی برای ویرایش ارسال نشده.", 400);
    }
    if (!image.type.startsWith("image/")) {
      return fail("فایل ارسالی باید عکس باشه.", 400);
    }
    if (image.size > MAX_EDIT_BYTES) {
      return fail("حجم عکس بیشتر از حد مجاز (۵ مگابایت) است.", 413);
    }
    if (!rawPrompt) {
      return fail("بنویس چه تغییری روی عکس بدم.", 400);
    }
    if (rawPrompt.length > MAX_PROMPT) {
      return fail("متن درخواست خیلی طولانیه.", 413);
    }

    const ai = getAI();
    const englishPrompt = await toEnglish(ai, rawPrompt);
    const instruction = `Edit the provided image as follows: ${englishPrompt}. Keep everything that is not mentioned unchanged.`;

    const bytes = new Uint8Array(await image.arrayBuffer());
    const inputDataUrl = `data:${image.type};base64,${toBase64(bytes)}`;

    console.log("IMAGE_EDIT_START", { model: EDIT_MODEL, bytes: bytes.length });

    const upstream = await fetch(OPENROUTER_IMAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: EDIT_MODEL,
        prompt: instruction,
        input_references: [inputDataUrl],
      }),
    });

    const text = await upstream.text();

    if (!upstream.ok) {
      console.error("IMAGE_EDIT_UPSTREAM_ERROR", upstream.status, text.slice(0, 500));
      const status = upstream.status === 429 ? 429 : 502;
      return fail(upstreamMessage(upstream.status), status);
    }

    let payload: ImagesPayload;
    try {
      payload = JSON.parse(text) as ImagesPayload;
    } catch {
      console.error("IMAGE_EDIT_BAD_JSON", text.slice(0, 500));
      return fail("پاسخ نامعتبر از سرویس تصویر دریافت شد. دوباره امتحان کن.", 502);
    }

    const item = payload.data?.[0];
    let resultImage: string | undefined;

    if (item?.b64_json) {
      resultImage = `data:${item.media_type || "image/png"};base64,${item.b64_json}`;
    } else if (item?.url) {
      resultImage = item.url;
    }

    if (!resultImage) {
      console.error("IMAGE_EDIT_NO_IMAGE", text.slice(0, 500));
      return fail("مدل تصویری برنگردوند. دوباره امتحان کن.", 502);
    }

    console.log("IMAGE_EDIT_SUCCESS");
    return json({ success: true, image: resultImage });
  } catch (err) {
    const message = err instanceof Error ? err.message : "خطای نامشخص";
    console.error("IMAGE_EDIT_ERROR", message);
    return fail(
      message.includes("ترجمه")
        ? message
        : "ویرایش تصویر با خطا روبه‌رو شد. دوباره امتحان کن.",
      500,
    );
  }
}

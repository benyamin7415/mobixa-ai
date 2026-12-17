import { getCloudflareContext } from "@opennextjs/cloudflare";
import { MAX_EDIT_BYTES, MAX_PROMPT, getAI, toEnglish } from "../lib";

/*
  POST /api/image/edit
  form-data: image (File), prompt (string)
  جواب: { success, image, error }

  ویرایش تصویر با OpenRouter.
  اول Grok Imagine را امتحان می‌کند و اگر در دسترس نبود یا سهمیه‌اش تمام شده بود،
  مدل بعدی را امتحان می‌کند.
*/

const OPENROUTER_IMAGES_URL = "https://openrouter.ai/api/v1/images";

const EDIT_MODELS = [
  "x-ai/grok-imagine-image-quality",
  "black-forest-labs/flux.2-flex",
];

const REQUEST_TIMEOUT_MS = 55_000;

const FALLBACK_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504]);

type ImageItem = {
  b64_json?: string;
  media_type?: string;
  url?: string;
};

type ImagesPayload = {
  data?: ImageItem[];
};

type ModelResult = {
  ok: boolean;
  image: string;
  status: number;
  detail: string;
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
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
    return "سهمیه‌ی ویرایش تصویر فعلاً تموم شده. چند دقیقه دیگه دوباره امتحان کن.";
  }
  if (status === 402) {
    return "موجودی حساب OpenRouter کافی نیست. لطفاً حساب رو شارژ کن.";
  }
  if (status === 401 || status === 403) {
    return "کلید OpenRouter معتبر نیست یا دسترسی به این مدل نداره.";
  }
  if (status === 400) {
    return "مدل نتونست این درخواست رو انجام بده. متن یا عکس رو عوض کن و دوباره امتحان کن.";
  }
  if (status === 504) {
    return "ویرایش خیلی طول کشید. دوباره امتحان کن.";
  }
  return "ویرایش تصویر انجام نشد. دوباره امتحان کن.";
}

async function callModel(
  apiKey: string,
  model: string,
  instruction: string,
  inputDataUrl: string,
): Promise<ModelResult> {
  let upstream: Response;

  try {
    upstream = await fetch(OPENROUTER_IMAGES_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        prompt: instruction,
        input_references: [
          { type: "image_url", image_url: { url: inputDataUrl } },
        ],
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "network error";
    console.error("IMAGE_EDIT_FETCH_ERROR", model, detail);
    return { ok: false, image: "", status: 504, detail };
  }

  const text = await upstream.text();

  if (!upstream.ok) {
    console.error("IMAGE_EDIT_UPSTREAM_ERROR", model, upstream.status, text.slice(0, 500));
    return { ok: false, image: "", status: upstream.status, detail: text.slice(0, 500) };
  }

  let payload: ImagesPayload;
  try {
    payload = JSON.parse(text) as ImagesPayload;
  } catch {
    console.error("IMAGE_EDIT_BAD_JSON", model, text.slice(0, 500));
    return { ok: false, image: "", status: 502, detail: "invalid json" };
  }

  const item = payload.data?.[0];

  if (item?.b64_json) {
    return {
      ok: true,
      image: `data:${item.media_type || "image/png"};base64,${item.b64_json}`,
      status: 200,
      detail: "",
    };
  }

  if (item?.url) {
    return { ok: true, image: item.url, status: 200, detail: "" };
  }

  console.error("IMAGE_EDIT_NO_IMAGE", model, text.slice(0, 500));
  return { ok: false, image: "", status: 502, detail: "no image in response" };
}

export async function POST(request: Request): Promise<Response> {
  try {
    const { env } = getCloudflareContext();
    const apiKey = (env as unknown as Record<string, string | undefined>)
      .OPENROUTER_API_KEY;

    if (!apiKey) {
      console.error("IMAGE_EDIT_MISSING_KEY");
      return fail("کلید OPENROUTER_API_KEY در تنظیمات Workers پیدا نشد.", 500);
    }

    const form = await request.formData();
    const image = form.get("image");
    const rawPrompt = String(form.get("prompt") ?? "").trim();

    if (!(image instanceof File)) {
      return fail("عکسی برای ویرایش ارسال نشده.", 400);
    }

    if (!image.type.startsWith("image/")) {
      return fail("فایل ارسالی باید عکس باشد.", 400);
    }

    if (image.size === 0) {
      return fail("عکس خالی است.", 400);
    }

    if (image.size > MAX_EDIT_BYTES) {
      return fail("حجم عکس بیشتر از ۵ مگابایت است.", 413);
    }

    if (!rawPrompt) {
      return fail("بنویس چه تغییری روی عکس بدم.", 400);
    }

    if (rawPrompt.length > MAX_PROMPT) {
      return fail("متن درخواست خیلی طولانی است.", 413);
    }

    const ai = getAI();
    const englishPrompt = await toEnglish(ai, rawPrompt);

    const instruction = `Edit the provided image as follows: ${englishPrompt}. Keep everything that is not mentioned unchanged.`;

    const bytes = new Uint8Array(await image.arrayBuffer());
    const inputDataUrl = `data:${image.type};base64,${toBase64(bytes)}`;

    console.log("IMAGE_EDIT_START", { bytes: bytes.length });

    let lastStatus = 502;

    for (let i = 0; i < EDIT_MODELS.length; i++) {
      const model = EDIT_MODELS[i];
      const result = await callModel(apiKey, model, instruction, inputDataUrl);

      if (result.ok) {
        console.log("IMAGE_EDIT_SUCCESS", model);
        return json({ success: true, image: result.image });
      }

      lastStatus = result.status;

      const hasNext = i < EDIT_MODELS.length - 1;
      if (!hasNext || !FALLBACK_STATUSES.has(result.status)) {
        break;
      }
    }

    const status = lastStatus === 429 ? 429 : 502;
    return fail(upstreamMessage(lastStatus), status);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    console.error("IMAGE_EDIT_ERROR", message);

    if (message.includes("ترجمه")) {
      return fail(message, 500);
    }

    return fail("ویرایش تصویر با خطا روبه‌رو شد. دوباره امتحان کن.", 500);
  }
}

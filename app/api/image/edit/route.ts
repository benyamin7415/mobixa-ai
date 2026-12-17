import { MAX_EDIT_BYTES, MAX_PROMPT, getAI, toEnglish } from "../lib";

/*
  POST /api/image/edit
  form-data: image (File), prompt (string)

  موتور ویرایش تصویر:
  Cloudflare Workers AI — FLUX.2 Klein 4B

  ساخت تصویر و ترجمه فارسی خارج از این فایل تغییر نمی‌کنند.
*/

const EDIT_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function fail(message: string, status = 500): Response {
  return json({ success: false, error: message }, status);
}

export async function POST(request: Request): Promise<Response> {
  try {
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

    if (!ai) {
      return fail("اتصال Workers AI برقرار نیست.", 500);
    }

    // ترجمه فارسی با همان تابع قبلی پروژه
    const englishPrompt = await toEnglish(ai, rawPrompt);

    const instruction =
      `Edit the provided image as follows: ${englishPrompt}. ` +
      "Keep the original subject, identity, facial features, " +
      "body proportions and all unmentioned details unchanged.";

    // ساخت ورودی multipart مطابق مستندات Cloudflare
    const modelForm = new FormData();

    modelForm.append("prompt", instruction);
    modelForm.append("input_image_0", image, "mobixa-input.png");

    const multipartRequest = new Response(modelForm);
    const contentType = multipartRequest.headers.get("content-type");

    if (!multipartRequest.body || !contentType) {
      return fail("ساخت ورودی تصویر برای هوش مصنوعی انجام نشد.", 500);
    }

    console.log("IMAGE_EDIT_START", {
      model: EDIT_MODEL,
      bytes: image.size,
      type: image.type,
    });

    const result = await ai.run(EDIT_MODEL, {
      multipart: {
        body: multipartRequest.body,
        contentType,
      },
    });

    if (!result || typeof result.image !== "string" || !result.image) {
      console.error("IMAGE_EDIT_EMPTY_RESULT");
      return fail("هوش مصنوعی تصویری برنگرداند. دوباره امتحان کن.", 502);
    }

    console.log("IMAGE_EDIT_SUCCESS", EDIT_MODEL);

    return json({
      success: true,
      image: `data:image/png;base64,${result.image}`,
    });

  } catch (error: any) {
    const message = error instanceof Error ? error.message : "";

    console.error("IMAGE_EDIT_ERROR", message);

    if (message.includes("ترجمه")) {
      return fail(message, 500);
    }

    if (
      error?.status === 429 ||
      error?.status === 503
    ) {
      return fail(
        "سهمیه یا ظرفیت موقت Workers AI در دسترس نیست. کمی بعد دوباره امتحان کن.",
        429
      );
    }

    return fail(
      "ویرایش تصویر با خطا روبه‌رو شد. لطفاً دوباره امتحان کن.",
      500
    );
  }
}

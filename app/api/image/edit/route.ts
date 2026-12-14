import { NextRequest } from "next/server";
import {
  EDIT_MODEL,
  MAX_EDIT_BYTES,
  MAX_PROMPT,
  bytesToBase64,
  errorMessage,
  getAI,
  jsonResponse,
  toEnglish,
} from "../lib";

/*
  POST /api/image/edit   (multipart/form-data)
  fields: image (File), prompt (string)
  جواب: { success, image, error }
  تصویر ورودی با مدل img2img تغییر می‌کند؛ strength مشخص می‌کند چقدر از عکس اصلی فاصله گرفته شود.
*/
export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const file = form.get("image");
    const prompt = String(form.get("prompt") ?? "").trim();

    if (!(file instanceof File)) {
      return jsonResponse({ success: false, error: "لطفاً یک عکس انتخاب کن." }, 400);
    }

    if (!file.type.startsWith("image/")) {
      return jsonResponse({ success: false, error: "فقط فایل عکس قابل قبول است." }, 400);
    }

    if (file.size > MAX_EDIT_BYTES) {
      return jsonResponse({ success: false, error: "حجم عکس بیشتر از ۵ مگابایت است." }, 413);
    }

    if (!prompt) {
      return jsonResponse({ success: false, error: "لطفاً بنویس چی باید تغییر کنه." }, 400);
    }

    if (prompt.length > MAX_PROMPT) {
      return jsonResponse({ success: false, error: "متن درخواست ویرایش بیش از حد طولانی است." }, 400);
    }

    const ai = getAI();

    if (!ai) {
      return jsonResponse({ success: false, error: "Workers AI به پروژه متصل نیست." }, 500);
    }

    console.log("IMAGE_EDIT_START");

    const english = await toEnglish(ai, prompt);
    const bytes = new Uint8Array(await file.arrayBuffer());

    const result = await ai.run(EDIT_MODEL, {
      prompt: english,
      image_b64: bytesToBase64(bytes),
      strength: 0.6,
      guidance: 7.5,
      num_steps: 20,
    });

    const outBuffer = await new Response(result).arrayBuffer();

    if (outBuffer.byteLength === 0) {
      return jsonResponse({ success: false, error: "ویرایش انجام شد اما تصویری برنگشت." }, 500);
    }

    console.log("IMAGE_EDIT_SUCCESS");

    return jsonResponse({
      success: true,
      image: `data:image/png;base64,${bytesToBase64(new Uint8Array(outBuffer))}`,
    });
  } catch (error: any) {
    console.error("IMAGE_EDIT_ERROR", error);

    return jsonResponse({ success: false, error: errorMessage(error) }, 500);
  }
}

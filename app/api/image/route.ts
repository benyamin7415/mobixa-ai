import { NextRequest } from "next/server";
import {
  BOOSTER_PHRASES,
  IMAGE_MODEL,
  MAX_PROMPT,
  STYLE_PHRASES,
  buildPrompt,
  errorMessage,
  getAI,
  has,
  jsonResponse,
  toEnglish,
} from "./lib";

/*
  POST /api/image
  body: { prompt: string, style?: string, boosters?: string[] }
  جواب: { success, image, error }
*/
export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);

    const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";

    if (!prompt) {
      return jsonResponse({ success: false, error: "لطفاً توضیح تصویر را وارد کنید." }, 400);
    }

    if (prompt.length > MAX_PROMPT) {
      return jsonResponse({ success: false, error: "متن درخواست تصویر بیش از حد طولانی است." }, 400);
    }

    const styleId = has(STYLE_PHRASES, body?.style) ? body.style : "none";

    const boosters: string[] = Array.isArray(body?.boosters)
      ? body.boosters.filter((b: unknown) => has(BOOSTER_PHRASES, b)).slice(0, 8)
      : [];

    const ai = getAI();

    if (!ai) {
      return jsonResponse({ success: false, error: "Workers AI به پروژه متصل نیست." }, 500);
    }

    console.log("IMAGE_REQUEST_START");

    const english = await toEnglish(ai, prompt);
    const finalPrompt = buildPrompt(english, styleId, boosters);

    const result = await ai.run(IMAGE_MODEL, {
      prompt: finalPrompt,
      steps: 4,
    });

    console.log("IMAGE_REQUEST_SUCCESS");

    if (!result?.image) {
      return jsonResponse({ success: false, error: "Workers AI اجرا شد اما تصویر برنگرداند." }, 500);
    }

    return jsonResponse({
      success: true,
      image: `data:image/jpeg;base64,${result.image}`,
    });
  } catch (error: any) {
    console.error("IMAGE_GENERATION_ERROR", error);

    return jsonResponse(
      { success: false, error: errorMessage(error), type: error?.name || "UnknownError" },
      500
    );
  }
}

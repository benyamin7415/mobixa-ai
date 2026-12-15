"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/*
============================================================
MOBIXA — IMAGE STUDIO  (app/image/page.tsx)
============================================================
دو حالت: ساخت تصویر | ویرایش تصویر

- ساخت تصویر:  POST /api/image       body: { prompt, style, boosters }  →  { success, image, error }
- ویرایش تصویر: POST /api/image/edit  multipart: image + prompt         →  { success, image, error }
- تصاویر ساخته‌شده روی همین دستگاه (IndexedDB) ذخیره می‌شوند.
- انیمیشن‌ها فقط با transform و opacity هستند تا روی گوشی‌های ضعیف روان بمانند.
============================================================
*/

type Mode = "create" | "edit";

type Option = { id: string; label: string };

type Saved = {
  id: string;
  prompt: string;
  style: string;
  createdAt: number;
  blob: Blob | null;
  url: string;
};

/* =========================================================
   DATA
========================================================= */

const MAX_LEN = 2048;
const MAX_SAVED = 60;
const DB_NAME = "mobixa-image-lab";
const STORE = "images";
const FONT_HREF =
  "https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css";

const MODES: { id: Mode; label: string }[] = [
  { id: "create", label: "ساخت تصویر" },
  { id: "edit", label: "ویرایش تصویر" },
];

const STYLES: Option[] = [
  { id: "none", label: "بدون سبک" },
  { id: "cinematic", label: "سینمایی" },
  { id: "anime", label: "انیمه" },
  { id: "3d", label: "سه‌بعدی" },
  { id: "fantasy", label: "فانتزی" },
  { id: "photo", label: "واقع‌گرایانه" },
  { id: "watercolor", label: "آبرنگ" },
  { id: "cyberpunk", label: "سایبرپانک" },
  { id: "minimal", label: "مینیمال" },
  { id: "oil", label: "رنگ روغن" },
];

const BOOSTERS: Option[] = [
  { id: "cinematic-light", label: "نور سینمایی" },
  { id: "detail", label: "جزئیات بالا" },
  { id: "vivid", label: "رنگ‌های زنده" },
  { id: "bokeh", label: "پس‌زمینه‌ی تار" },
  { id: "4k", label: "کیفیت ۴K" },
  { id: "golden-hour", label: "نور طلایی غروب" },
  { id: "wide-angle", label: "زاویه‌ی وسیع" },
  { id: "dreamy", label: "فضای رویایی" },
];

const CREATE_STAGES = [
  "ایده‌ات رو می‌خونم",
  "ترکیب‌بندی رو می‌چینم",
  "نور و رنگ رو تنظیم می‌کنم",
  "جزئیات رو اضافه می‌کنم",
  "در حال نهایی کردن",
];

const EDIT_STAGES = [
  "عکس رو می‌خونم",
  "تغییرات رو اعمال می‌کنم",
  "یکدست‌سازی نور و رنگ",
  "در حال نهایی کردن",
];

/* =========================================================
   HELPERS
========================================================= */

function toFa(value: string | number) {
  const digits = "۰۱۲۳۴۵۶۷۸۹";
  return String(value).replace(/\d/g, (d) => digits[Number(d)]);
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------- IndexedDB ---------- */

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbAll(): Promise<Saved[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).getAll();
    req.onsuccess = () => {
      db.close();
      const list = (req.result as Saved[]).sort((a, b) => b.createdAt - a.createdAt);
      resolve(list);
    };
    req.onerror = () => {
      db.close();
      reject(req.error);
    };
  });
}

async function dbWrite(run: (store: IDBObjectStore) => void): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function srcToBlob(src: string): Promise<Blob | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    return await res.blob();
  } catch {
    return null;
  }
}

/* =========================================================
   ICONS  (خطوط نازک برای ظاهر مینیمال)
========================================================= */

const svgProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function Icon({ children }: { children: ReactNode }) {
  return <svg {...svgProps}>{children}</svg>;
}

const IconBack = () => <Icon><path d="M9 6l6 6-6 6" /></Icon>;
const IconDownload = () => <Icon><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Icon>;
const IconTrash = () => <Icon><path d="M5 7h14M10 11v6M14 11v6M8 7l1-3h6l1 3M7 7l1 13h8l1-13" /></Icon>;
const IconClose = () => <Icon><path d="M6 6l12 12M18 6 6 18" /></Icon>;
const IconUpload = () => <Icon><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></Icon>;
const IconImage = () => (
  <Icon>
    <rect x="3.5" y="4.5" width="17" height="15" rx="3.5" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="m5.5 17 4.2-4 3 2.6 2.3-2.2 3.5 3.6" />
  </Icon>
);
const IconChat = () => (
  <Icon>
    <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v6a2.5 2.5 0 0 1-2.5 2.5H11l-4 3.5V15h-.5A2.5 2.5 0 0 1 4 12.5" />
  </Icon>
);
const IconMic = () => (
  <Icon>
    <rect x="9" y="3.5" width="6" height="11" rx="3" />
    <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5M9 20.5h6" />
  </Icon>
);
const IconSpark = () => (
  <Icon>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
  </Icon>
);
const IconWand = () => (
  <Icon>
    <path d="M4 20 15 9M14 4l1 2 2 1-2 1-1 2-1-2-2-1 2-1 1-2zM19 12l.6 1.4 1.4.6-1.4.6L19 16l-.6-1.4L17 14l1.4-.6z" />
  </Icon>
);

/* =========================================================
   PAGE
========================================================= */

export default function ImageStudio() {
  const router = useRouter();

  const [mode, setMode] = useState<Mode>("create");
  const [toast, setToast] = useState("");
  const [viewer, setViewer] = useState<Saved | null>(null);
  const [viewerUrl, setViewerUrl] = useState("");
  const [saved, setSaved] = useState<Saved[]>([]);
  const [savedUrls, setSavedUrls] = useState<Record<string, string>>({});

  /* ---- ساخت تصویر ---- */
  const [prompt, setPrompt] = useState("");
  const [styleId, setStyleId] = useState("none");
  const [boosters, setBoosters] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [image, setImage] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");

  /* ---- ویرایش تصویر ---- */
  const [srcFile, setSrcFile] = useState<File | null>(null);
  const [srcPreview, setSrcPreview] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [editResult, setEditResult] = useState<string | null>(null);
  const [editError, setEditError] = useState("");

  /* ---- زمان‌سنج مشترک برای هر دو حالت ---- */
  const [elapsed, setElapsed] = useState(0);

  const controllerRef = useRef<AbortController | null>(null);
  const toastTimer = useRef<number | null>(null);

  const busy = loading || editLoading;

  /* =========================================================
     EFFECTS
  ========================================================= */

  /* فونت فارسی */
  useEffect(() => {
    const id = "mx-vazirmatn-font";
    if (document.getElementById(id)) return;
    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }, []);

  /* بارگذاری تصاویر ذخیره‌شده */
  useEffect(() => {
    dbAll().then(setSaved).catch(() => setSaved([]));
  }, []);

  /* آدرس موقت برای نمایش تصاویر ذخیره‌شده */
  useEffect(() => {
    const urls: Record<string, string> = {};
    saved.forEach((item) => {
      urls[item.id] = item.blob ? URL.createObjectURL(item.blob) : item.url;
    });
    setSavedUrls(urls);
    return () => {
      saved.forEach((item) => {
        if (item.blob && urls[item.id]) URL.revokeObjectURL(urls[item.id]);
      });
    };
  }, [saved]);

  /* آزاد کردن آدرس موقت عکس ورودی */
  useEffect(() => {
    return () => {
      if (srcPreview) URL.revokeObjectURL(srcPreview);
    };
  }, [srcPreview]);

  /* زمان‌سنج برای نوار پیشرفت و تغییر مرحله */
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsed((Date.now() - started) / 1000);
    }, 300);
    return () => window.clearInterval(id);
  }, [busy]);

  /* بستن نمای بزرگ با Escape */
  useEffect(() => {
    if (!viewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setViewer(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [viewer]);

  /* آدرس موقت نمای بزرگ */
  useEffect(() => {
    if (!viewer) {
      setViewerUrl("");
      return;
    }
    setViewerUrl(savedUrls[viewer.id] || viewer.url);
  }, [viewer, savedUrls]);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  /* =========================================================
     ACTIONS
  ========================================================= */

  function showToast(message: string) {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  }

  /* ذخیره‌ی تصویر روی دستگاه، با نگه داشتن حداکثر MAX_SAVED مورد */
  async function persist(src: string, text: string, style: string) {
    try {
      const blob = await srcToBlob(src);
      const item: Saved = {
        id: newId(),
        prompt: text,
        style,
        createdAt: Date.now(),
        blob,
        url: blob ? "" : src,
      };
      await dbWrite((store) => store.put(item));

      const all = await dbAll();
      if (all.length > MAX_SAVED) {
        const extra = all.slice(MAX_SAVED);
        await dbWrite((store) => extra.forEach((x) => store.delete(x.id)));
      }
      setSaved(await dbAll());
    } catch {
      showToast("ذخیره‌سازی روی این دستگاه انجام نشد");
    }
  }

  async function removeSaved(id: string) {
    try {
      await dbWrite((store) => store.delete(id));
      setSaved((old) => old.filter((x) => x.id !== id));
      setViewer(null);
      showToast("حذف شد");
    } catch {
      showToast("حذف انجام نشد");
    }
  }

  async function download(src: string) {
    try {
      const blob = await srcToBlob(src);
      if (!blob) {
        window.open(src, "_blank");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mobixa-image.${blob.type.includes("png") ? "png" : "jpg"}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("دانلود شد");
    } catch {
      showToast("دانلود انجام نشد");
    }
  }

  /* ---------- ساخت تصویر ---------- */

  async function generate() {
    const text = prompt.trim();
    if (!text || loading) return;

    const controller = new AbortController();
    controllerRef.current = controller;

    setLoading(true);
    setCreateError("");

    try {
      const res = await fetch("/api/image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, style: styleId, boosters }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ساخت تصویر با خطا مواجه شد.");
      }
      setImage(data.image);
      void persist(data.image, text, styleId);
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setCreateError(
        (err instanceof Error && err.message) || "یه مشکلی پیش اومد، دوباره امتحان کن."
      );
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setLoading(false);
    }
  }

  function cancelGenerate() {
    controllerRef.current?.abort();
    setLoading(false);
  }

  function toggleBooster(id: string) {
    setBoosters((old) =>
      old.includes(id) ? old.filter((x) => x !== id) : [...old, id]
    );
  }

  /* ---------- ویرایش تصویر ---------- */

  function pickImage(file: File | undefined) {
    if (!file) return;
    setSrcFile(file);
    setSrcPreview(URL.createObjectURL(file));
    setEditResult(null);
    setEditError("");
  }

  async function editImage() {
    if (!srcFile || !editPrompt.trim() || editLoading) return;

    setEditLoading(true);
    setEditError("");

    try {
      const form = new FormData();
      form.append("image", srcFile);
      form.append("prompt", editPrompt.trim());

      const res = await fetch("/api/image/edit", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ویرایش تصویر انجام نشد، دوباره امتحان کن.");
      }
      setEditResult(data.image);
      void persist(data.image, editPrompt.trim(), "edit");
    } catch (err: unknown) {
      setEditError(
        (err instanceof Error && err.message) || "ویرایش انجام نشد، دوباره امتحان کن."
      );
    } finally {
      setEditLoading(false);
    }
  }

  /* =========================================================
     DERIVED
  ========================================================= */

  const ratio = Math.min(1, prompt.length / MAX_LEN);
  const stages = mode === "create" ? CREATE_STAGES : EDIT_STAGES;
  const stageIndex = Math.min(stages.length - 1, Math.floor(elapsed / 4.5));
  const progress = Math.min(94, 100 * (1 - Math.exp(-elapsed / 13)));
  const modeIndex = MODES.findIndex((m) => m.id === mode);

  /* =========================================================
     UI
  ========================================================= */

  return (
    <div className="ix">
      <div className="ix-scroll">
        {/* ---------- TOP ---------- */}
        <header className="ix-top">
          <button
            type="button"
            className="ix-round"
            onClick={() => router.back()}
            aria-label="بازگشت"
          >
            <span className="ix-flip"><IconBack /></span>
          </button>

          <div className="ix-brand" dir="ltr">MOBIXA</div>

          <span className="ix-count" aria-label="تعداد ساخته‌ها">
            {toFa(saved.length)}
          </span>
        </header>

        <main className="ix-wrap">
          {/* ---------- SEGMENT ---------- */}
          <nav className="ix-seg" role="tablist" aria-label="حالت">
            <span
              className="ix-seg-ind"
              aria-hidden
              style={{ transform: `translateX(${modeIndex === 0 ? 0 : -100}%)` }}
            />
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                className={`ix-seg-btn${mode === m.id ? " on" : ""}`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </nav>

          {/* ================= CREATE ================= */}
          {mode === "create" && (
            <div key="create" className="ix-panel">
              <div className="ix-head" style={{ "--i": 0 } as CSSProperties}>
                <h1>یک تصویر بساز</h1>
                <p>ایده‌ات رو بنویس، بعد سبک و افزودنی‌ها رو انتخاب کن.</p>
              </div>

              <div className="ix-card">
                <div className="ix-field" style={{ "--i": 1 } as CSSProperties}>
                  <textarea
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        generate();
                      }
                    }}
                    maxLength={MAX_LEN}
                    disabled={loading}
                    rows={4}
                    placeholder="ایده‌ات رو اینجا بنویس…"
                    aria-label="ایده‌ی تصویر"
                    dir="auto"
                  />
                  <span className="ix-meter" dir="ltr" style={{ "--p": `${ratio * 100}%` } as CSSProperties}>
                    {toFa(prompt.length)} / {toFa(MAX_LEN)}
                  </span>
                </div>

                <div className="ix-group" style={{ "--i": 2 } as CSSProperties}>
                  <span className="ix-label">افزودنی‌ها</span>
                  <div className="ix-chips">
                    {BOOSTERS.map((item) => {
                      const on = boosters.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={loading}
                          className={`ix-chip${on ? " on" : ""}`}
                          aria-pressed={on}
                          onClick={() => toggleBooster(item.id)}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="ix-group" style={{ "--i": 3 } as CSSProperties}>
                  <span className="ix-label">سبک</span>
                  <div className="ix-chips" role="radiogroup" aria-label="سبک">
                    {STYLES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        role="radio"
                        aria-checked={styleId === item.id}
                        disabled={loading}
                        className={`ix-chip${styleId === item.id ? " on" : ""}`}
                        onClick={() => setStyleId(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {createError && <div className="ix-error" role="alert">{createError}</div>}

                {loading ? (
                  <div className="ix-frame ix-frame-busy" aria-live="polite">
                    <div className="ix-frame-center">
                      <span key={stageIndex} className="ix-stage">{stages[stageIndex]}</span>
                      <span className="ix-sec" dir="ltr">{toFa(Math.floor(elapsed))}s</span>
                    </div>
                    <div className="ix-hair"><span style={{ width: `${progress}%` }} /></div>
                    <button type="button" className="ix-text-btn" onClick={cancelGenerate}>
                      لغو ساخت
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ix-cta"
                    onClick={generate}
                    disabled={!prompt.trim()}
                  >
                    <IconSpark />
                    <span>بساز</span>
                  </button>
                )}

                {image && !loading && (
                  <figure className="ix-result">
                    <img
                      className="ix-reveal"
                      src={image}
                      alt="تصویر ساخته‌شده"
                      onClick={() => download(image)}
                    />
                    <div className="ix-actions">
                      <button type="button" className="ix-act" onClick={() => download(image)}>
                        <IconDownload /> <span>دانلود</span>
                      </button>
                      <button type="button" className="ix-act" onClick={generate}>
                        <span>تلاش دوباره</span>
                      </button>
                    </div>
                  </figure>
                )}
              </div>
            </div>
          )}

          {/* ================= EDIT ================= */}
          {mode === "edit" && (
            <div key="edit" className="ix-panel">
              <div className="ix-head" style={{ "--i": 0 } as CSSProperties}>
                <h1>عکس رو ویرایش کن</h1>
                <p>عکس رو انتخاب کن و بنویس چه تغییری می‌خوای.</p>
              </div>

              <div className="ix-card">
                <div style={{ "--i": 1 } as CSSProperties}>
                  {srcPreview ? (
                    <div className={`ix-preview${editLoading ? " scanning" : ""}`}>
                      <img src={srcPreview} alt="عکس ورودی" />
                      {editLoading && <span className="ix-scan" aria-hidden />}
                      {!editLoading && (
                        <label className="ix-swap">
                          <span>تعویض عکس</span>
                          <input
                            type="file"
                            accept="image/*"
                            onChange={(e) => pickImage(e.target.files?.[0])}
                          />
                        </label>
                      )}
                    </div>
                  ) : (
                    <label className="ix-drop">
                      <span className="ix-drop-icon"><IconUpload /></span>
                      <b>انتخاب عکس</b>
                      <small>JPG · PNG · WEBP</small>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => pickImage(e.target.files?.[0])}
                      />
                    </label>
                  )}
                </div>

                <div className="ix-field" style={{ "--i": 2 } as CSSProperties}>
                  <textarea
                    value={editPrompt}
                    onChange={(e) => setEditPrompt(e.target.value)}
                    maxLength={MAX_LEN}
                    disabled={editLoading || !srcFile}
                    rows={3}
                    placeholder="بنویس چه تغییری لازمه…"
                    aria-label="دستور ویرایش"
                    dir="auto"
                  />
                </div>

                {editError && <div className="ix-error" role="alert">{editError}</div>}

                {editLoading ? (
                  <div className="ix-frame ix-frame-busy" aria-live="polite">
                    <div className="ix-frame-center">
                      <span key={stageIndex} className="ix-stage">{stages[stageIndex]}</span>
                      <span className="ix-sec" dir="ltr">{toFa(Math.floor(elapsed))}s</span>
                    </div>
                    <div className="ix-hair"><span style={{ width: `${progress}%` }} /></div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="ix-cta"
                    onClick={editImage}
                    disabled={!srcFile || !editPrompt.trim()}
                  >
                    <IconWand />
                    <span>ویرایش کن</span>
                  </button>
                )}

                {editResult && !editLoading && (
                  <figure className="ix-result">
                    <img
                      className="ix-reveal"
                      src={editResult}
                      alt="تصویر ویرایش‌شده"
                      onClick={() => download(editResult)}
                    />
                    <div className="ix-actions">
                      <button type="button" className="ix-act" onClick={() => download(editResult)}>
                        <IconDownload /> <span>دانلود</span>
                      </button>
                    </div>
                  </figure>
                )}
              </div>
            </div>
          )}

          {/* ================= GALLERY ================= */}
          <section className="ix-card ix-gallery" style={{ "--i": 4 } as CSSProperties}>
            <div className="ix-sec-head">
              <h2>ساخته‌های من</h2>
              <span>{toFa(saved.length)} تصویر</span>
            </div>

            {saved.length === 0 ? (
              <div className="ix-empty">
                <IconImage />
                <p>تصاویری که بسازی یا ویرایش کنی، همین‌جا روی این دستگاه ذخیره می‌شن.</p>
              </div>
            ) : (
              <div className="ix-grid">
                {saved.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="ix-thumb"
                    onClick={() => setViewer(item)}
                    aria-label={item.prompt}
                  >
                    {savedUrls[item.id] && (
                      <img src={savedUrls[item.id]} alt="" loading="lazy" />
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* ---------- VIEWER ---------- */}
      {viewer && (
        <div
          className="ix-viewer"
          role="dialog"
          aria-modal="true"
          onClick={() => setViewer(null)}
        >
          <button
            type="button"
            className="ix-viewer-x"
            onClick={() => setViewer(null)}
            aria-label="بستن"
          >
            <IconClose />
          </button>
          {viewerUrl && (
            <img
              className="ix-reveal"
              src={viewerUrl}
              alt={viewer.prompt}
              onClick={(e) => e.stopPropagation()}
            />
          )}
          <div className="ix-viewer-bar" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="ix-act ix-act-dark"
              onClick={() => download(viewerUrl || viewer.url)}
            >
              <IconDownload /> <span>دانلود</span>
            </button>
            <button type="button" className="ix-act ix-act-dark" onClick={() => removeSaved(viewer.id)}>
              <IconTrash /> <span>حذف</span>
            </button>
          </div>
        </div>
      )}

      {/* ---------- DOCK ---------- */}
      <nav className="ix-dock" aria-label="دسترسی سریع">
        <Link href="/chat"><IconChat /><span>گفتگو</span></Link>
        <Link href="/image" className="on" aria-current="page"><IconImage /><span>تصویر</span></Link>
        <Link href="/voice"><IconMic /><span>صدا</span></Link>
      </nav>

      {toast && <div className="ix-toast" role="status">{toast}</div>}

      <style jsx global>{`
        .ix {
          --ink: #161616;
          --ink-2: #3a3a38;
          --muted: #8a877f;
          --line: rgba(22, 22, 22, 0.08);
          --line-strong: rgba(22, 22, 22, 0.14);
          --paper: #f5f4f0;
          --card: rgba(255, 255, 255, 0.78);
          --accent: #4b47e8;
          --accent-soft: rgba(75, 71, 232, 0.1);
          --ease: cubic-bezier(0.2, 0.7, 0.2, 1);

          position: fixed;
          inset: 0;
          z-index: 1;
          direction: rtl;
          color: var(--ink);
          font-family: "Vazirmatn", Tahoma, "Segoe UI", Arial, sans-serif;
          background: var(--paper);
        }

        .ix button, .ix textarea { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
        .ix button { cursor: pointer; }
        .ix button:disabled { cursor: default; }
        .ix button:focus-visible, .ix a:focus-visible, .ix textarea:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .ix-scroll {
          position: absolute;
          inset: 0;
          overflow-y: auto;
          overflow-x: hidden;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding-bottom: 120px;
        }

        .ix-flip { display: inline-grid; transform: scaleX(-1); }

        /* ---------- top ---------- */
        .ix-top {
          position: sticky;
          top: 0;
          z-index: 20;
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          padding: calc(env(safe-area-inset-top, 0px) + 14px) 18px 12px;
          background: rgba(245, 244, 240, 0.86);
          border-bottom: 1px solid var(--line);
        }
        .ix-round {
          justify-self: start;
          width: 40px;
          height: 40px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          border: 1px solid var(--line-strong);
          background: #fff;
          color: var(--ink-2);
        }
        .ix-round svg { width: 18px; height: 18px; }
        .ix-brand {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.42em;
          color: var(--ink);
        }
        .ix-count {
          justify-self: end;
          font-size: 13px;
          font-weight: 700;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        /* ---------- layout ---------- */
        .ix-wrap {
          width: 100%;
          max-width: 640px;
          margin: 0 auto;
          padding: 22px 18px 0;
          display: flex;
          flex-direction: column;
          gap: 22px;
        }

        /* ---------- segment (two tabs, sliding indicator) ---------- */
        .ix-seg {
          position: relative;
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding: 4px;
          border-radius: 16px;
          background: rgba(22, 22, 22, 0.05);
        }
        .ix-seg-ind {
          position: absolute;
          top: 4px;
          bottom: 4px;
          right: 4px;
          width: calc(50% - 4px);
          border-radius: 12px;
          background: #fff;
          box-shadow: 0 1px 2px rgba(22, 22, 22, 0.06), 0 6px 16px rgba(22, 22, 22, 0.06);
          transition: transform 0.5s var(--ease);
        }
        .ix-seg-btn {
          position: relative;
          z-index: 1;
          height: 40px;
          border: 0;
          background: transparent;
          font-size: 14px;
          font-weight: 700;
          color: var(--muted);
          transition: color 0.3s ease;
        }
        .ix-seg-btn.on { color: var(--ink); }

        /* ---------- panel enter ---------- */
        .ix-panel {
          display: flex;
          flex-direction: column;
          gap: 18px;
          animation: ixPanel 0.6s var(--ease) both;
        }
        .ix-panel > * > *,
        .ix-panel > * {
          animation: ixRise 0.7s var(--ease) both;
          animation-delay: calc(var(--i, 0) * 70ms);
        }

        .ix-head { padding: 0 4px; }
        .ix-head h1 {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          line-height: 1.5;
          letter-spacing: -0.01em;
        }
        .ix-head p {
          margin: 6px 0 0;
          font-size: 14px;
          line-height: 1.9;
          color: var(--muted);
        }

        .ix-card {
          padding: 22px;
          border-radius: 26px;
          background: var(--card);
          border: 1px solid #fff;
          box-shadow: 0 1px 0 rgba(255, 255, 255, 0.9) inset, 0 20px 50px rgba(22, 22, 22, 0.06);
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        /* ---------- field ---------- */
        .ix-field { position: relative; }
        .ix-field textarea {
          display: block;
          width: 100%;
          min-height: 120px;
          resize: vertical;
          padding: 16px 16px 30px;
          border-radius: 18px;
          border: 1px solid var(--line-strong);
          background: rgba(255, 255, 255, 0.9);
          font-size: 16px;
          line-height: 2;
          outline: 0;
          transition: border-color 0.35s ease, box-shadow 0.35s ease;
        }
        .ix-field textarea::placeholder { color: #aaa79f; }
        .ix-field textarea:focus {
          border-color: rgba(75, 71, 232, 0.5);
          box-shadow: 0 0 0 4px var(--accent-soft);
        }
        .ix-field textarea:disabled { opacity: 0.55; }
        .ix-meter {
          position: absolute;
          left: 14px;
          bottom: 10px;
          font-size: 11px;
          font-weight: 700;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        /* ---------- groups & chips ---------- */
        .ix-group { display: flex; flex-direction: column; gap: 10px; margin-top: 18px; }
        .ix-label {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.02em;
          color: var(--muted);
        }
        .ix-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .ix-chip {
          height: 34px;
          padding: 0 14px;
          border-radius: 999px;
          border: 1px solid var(--line-strong);
          background: transparent;
          font-size: 13px;
          font-weight: 600;
          color: var(--ink-2);
          transition: background 0.3s ease, color 0.3s ease, border-color 0.3s ease, transform 0.2s ease;
        }
        .ix-chip:active { transform: scale(0.97); }
        .ix-chip.on {
          color: #fff;
          background: var(--ink);
          border-color: var(--ink);
        }
        .ix-chip:disabled { opacity: 0.45; }

        /* ---------- CTA ---------- */
        .ix-cta {
          width: 100%;
          height: 54px;
          margin-top: 22px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          border: 0;
          border-radius: 16px;
          font-size: 16px;
          font-weight: 700;
          color: #fff;
          background: var(--ink);
          transition: transform 0.25s var(--ease), opacity 0.25s ease, background 0.3s ease;
        }
        .ix-cta:active { transform: scale(0.985); }
        .ix-cta:disabled { opacity: 0.35; }
        .ix-cta svg { width: 18px; height: 18px; }

        /* ---------- busy frame ---------- */
        .ix-frame {
          margin-top: 22px;
          padding: 18px;
          border-radius: 20px;
          border: 1px solid var(--line-strong);
          background: linear-gradient(110deg, #f1f0eb 30%, #fbfaf7 50%, #f1f0eb 70%);
          background-size: 260% 100%;
        }
        .ix-frame-busy { animation: ixShimmer 2.6s linear infinite; }
        .ix-frame-center {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          min-height: 40px;
        }
        .ix-stage {
          font-size: 14px;
          font-weight: 700;
          color: var(--ink-2);
          animation: ixFade 0.6s var(--ease) both;
        }
        .ix-sec {
          font-size: 12px;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }
        .ix-hair {
          height: 2px;
          margin-top: 12px;
          border-radius: 2px;
          overflow: hidden;
          background: var(--line-strong);
        }
        .ix-hair span {
          display: block;
          height: 100%;
          background: var(--ink);
          transition: width 0.6s linear;
        }
        .ix-text-btn {
          margin-top: 10px;
          border: 0;
          background: transparent;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--muted);
          text-decoration: underline;
          text-underline-offset: 4px;
        }

        /* ---------- error ---------- */
        .ix-error {
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 14px;
          font-size: 13px;
          font-weight: 600;
          line-height: 1.9;
          color: #a3243f;
          background: #fdf3f5;
          border: 1px solid rgba(163, 36, 63, 0.16);
        }

        /* ---------- result ---------- */
        .ix-result {
          margin: 22px 0 0;
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .ix-reveal {
          display: block;
          width: 100%;
          height: auto;
          border-radius: 20px;
          cursor: zoom-in;
          animation: ixReveal 1.1s var(--ease) both;
        }
        .ix-actions { display: flex; gap: 10px; }

        .ix-act {
          flex: 1;
          height: 46px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          border-radius: 14px;
          border: 1px solid var(--line-strong);
          background: #fff;
          font-size: 14px;
          font-weight: 700;
          color: var(--ink);
          transition: transform 0.2s ease, background 0.3s ease;
        }
        .ix-act:active { transform: scale(0.98); }
        .ix-act svg { width: 17px; height: 17px; }
        .ix-act-dark { color: #fff; border-color: rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.12); }

        /* ---------- edit: drop & preview ---------- */
        .ix-drop {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          min-height: 200px;
          border-radius: 20px;
          border: 1px dashed rgba(22, 22, 22, 0.22);
          background: rgba(255, 255, 255, 0.6);
          cursor: pointer;
          transition: border-color 0.3s ease, background 0.3s ease;
        }
        .ix-drop:hover { border-color: var(--ink); background: #fff; }
        .ix-drop input,
        .ix-swap input {
          position: absolute;
          width: 1px;
          height: 1px;
          opacity: 0;
          pointer-events: none;
        }
        .ix-drop-icon {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: var(--ink);
          color: #fff;
          margin-bottom: 4px;
        }
        .ix-drop-icon svg { width: 20px; height: 20px; }
        .ix-drop b { font-size: 15px; font-weight: 800; }
        .ix-drop small { font-size: 11.5px; color: var(--muted); letter-spacing: 0.04em; direction: ltr; }

        .ix-preview {
          position: relative;
          overflow: hidden;
          border-radius: 20px;
          background: #ebeae5;
        }
        .ix-preview img {
          display: block;
          width: 100%;
          max-height: 420px;
          object-fit: contain;
          transition: filter 0.6s ease, opacity 0.6s ease;
        }
        .ix-preview.scanning img { opacity: 0.55; }
        .ix-scan {
          position: absolute;
          left: 0;
          right: 0;
          top: 0;
          height: 38%;
          pointer-events: none;
          background: linear-gradient(to bottom, transparent, rgba(75, 71, 232, 0.16) 70%, rgba(75, 71, 232, 0.32));
          border-bottom: 1px solid rgba(75, 71, 232, 0.5);
          animation: ixScan 1.9s var(--ease) infinite;
        }
        .ix-swap {
          position: absolute;
          left: 12px;
          bottom: 12px;
          height: 34px;
          display: inline-flex;
          align-items: center;
          padding: 0 14px;
          border-radius: 999px;
          background: rgba(22, 22, 22, 0.72);
          color: #fff;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          backdrop-filter: blur(6px);
          -webkit-backdrop-filter: blur(6px);
        }

        /* ---------- gallery ---------- */
        .ix-gallery { gap: 14px; }
        .ix-sec-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
        }
        .ix-sec-head h2 { margin: 0; font-size: 16px; font-weight: 800; }
        .ix-sec-head span { font-size: 12px; font-weight: 700; color: var(--muted); }
        .ix-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
        }
        .ix-thumb {
          aspect-ratio: 1 / 1;
          padding: 0;
          overflow: hidden;
          border-radius: 14px;
          border: 1px solid var(--line);
          background: #ebeae5;
          transition: transform 0.4s var(--ease);
        }
        .ix-thumb:active { transform: scale(0.97); }
        .ix-thumb img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }
        .ix-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 26px 16px;
          border-radius: 18px;
          border: 1px dashed var(--line-strong);
          color: var(--muted);
          text-align: center;
        }
        .ix-empty svg { width: 26px; height: 26px; color: var(--ink-2); }
        .ix-empty p { margin: 0; font-size: 13px; line-height: 1.9; }

        /* ---------- viewer ---------- */
        .ix-viewer {
          position: fixed;
          inset: 0;
          z-index: 60;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 64px 16px 104px;
          background: rgba(14, 14, 13, 0.94);
          animation: ixFade 0.35s ease both;
        }
        .ix-viewer img {
          max-width: 100%;
          max-height: 100%;
          border-radius: 16px;
        }
        .ix-viewer-x {
          position: absolute;
          top: calc(env(safe-area-inset-top, 0px) + 14px);
          right: 16px;
          width: 40px;
          height: 40px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          border: 0;
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
        }
        .ix-viewer-x svg { width: 18px; height: 18px; }
        .ix-viewer-bar {
          position: absolute;
          left: 16px;
          right: 16px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 20px);
          display: flex;
          gap: 10px;
          max-width: 420px;
          margin: 0 auto;
        }

        /* ---------- dock ---------- */
        .ix-dock {
          position: fixed;
          left: 50%;
          bottom: calc(16px + env(safe-area-inset-bottom, 0px));
          transform: translateX(-50%);
          z-index: 30;
          display: flex;
          gap: 4px;
          padding: 6px;
          border-radius: 22px;
          background: rgba(255, 255, 255, 0.94);
          border: 1px solid var(--line);
          box-shadow: 0 14px 34px rgba(22, 22, 22, 0.12);
        }
        .ix-dock a {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          min-width: 80px;
          padding: 8px 12px;
          border-radius: 16px;
          font-size: 11.5px;
          font-weight: 700;
          color: var(--muted);
          transition: background 0.3s ease, color 0.3s ease;
        }
        .ix-dock a svg { width: 21px; height: 21px; }
        .ix-dock a.on { background: var(--ink); color: #fff; }

        /* ---------- toast ---------- */
        .ix-toast {
          position: fixed;
          left: 50%;
          bottom: calc(100px + env(safe-area-inset-bottom, 0px));
          z-index: 80;
          transform: translateX(-50%);
          padding: 10px 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 600;
          color: #fff;
          background: rgba(22, 22, 22, 0.92);
          white-space: nowrap;
          animation: ixRise 0.4s var(--ease) both;
        }

        /* ---------- keyframes (فقط transform و opacity) ---------- */
        @keyframes ixPanel {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: none; }
        }
        @keyframes ixRise {
          from { opacity: 0; transform: translateY(14px); }
          to { opacity: 1; transform: none; }
        }
        @keyframes ixFade {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @keyframes ixReveal {
          from { opacity: 0; transform: scale(1.025); }
          to { opacity: 1; transform: none; }
        }
        @keyframes ixShimmer {
          from { background-position: 100% 0; }
          to { background-position: -100% 0; }
        }
        @keyframes ixScan {
          0% { transform: translateY(-100%); }
          100% { transform: translateY(270%); }
        }

        @media (min-width: 760px) {
          .ix-grid { grid-template-columns: repeat(5, 1fr); }
        }

        @media (prefers-reduced-motion: reduce) {
          .ix *, .ix *::before, .ix *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
          }
        }
      `}</style>
    </div>
  );
}

"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

/*
============================================================
MOBIXA — IMAGE LAB  (app/image/page.tsx)
============================================================
سه حالت: ساخت تصویر | ویرایش تصویر | ویرایش ویدیو

- ساخت تصویر: POST /api/image  body: { prompt }  →  { success, image, error }
  (دقیقاً همان قرارداد قبلی)
- ویرایش تصویر: POST /api/image/edit  multipart: image + prompt  →  { success, image, error }
  (این مسیر هنوز در بک‌اند وجود ندارد؛ تا آن موقع پیام خطای روشن نشان داده می‌شود)
- ویرایش ویدیو: کاملاً در مرورگر (پیش‌نمایش، برش، سرعت). خروجی گرفتن فعلاً غیرفعال است.
- تصاویر ساخته‌شده روی همین دستگاه (IndexedDB) ذخیره می‌شوند.
============================================================
*/

type Mode = "create" | "edit" | "video";

type StyleOption = {
  id: string;
  label: string;
  icon: string;
  phrase: string;
};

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
  { id: "video", label: "ویرایش ویدیو" },
];

const STYLES: StyleOption[] = [
  { id: "none", label: "بدون سبک", icon: "✦", phrase: "" },
  { id: "cinematic", label: "سینمایی", icon: "🎬", phrase: "cinematic film still, dramatic lighting, shallow depth of field, ultra detailed" },
  { id: "anime", label: "انیمه", icon: "🌸", phrase: "anime style, vibrant colors, clean line art, studio quality illustration" },
  { id: "3d", label: "سه‌بعدی", icon: "🧊", phrase: "3D render, soft studio lighting, smooth materials, highly detailed" },
  { id: "fantasy", label: "فانتزی", icon: "🐉", phrase: "epic fantasy art, magical atmosphere, intricate details, painterly" },
  { id: "photo", label: "واقع‌گرایانه", icon: "📷", phrase: "photorealistic, DSLR photo, natural lighting, sharp focus, 85mm lens" },
  { id: "watercolor", label: "آبرنگ", icon: "🎨", phrase: "watercolor painting, soft washes, delicate textures, paper grain" },
  { id: "cyberpunk", label: "سایبرپانک", icon: "🌃", phrase: "cyberpunk, neon lights, rainy night city, futuristic, high contrast" },
  { id: "minimal", label: "مینیمال", icon: "◻️", phrase: "minimalist design, clean composition, soft pastel colors, lots of negative space" },
  { id: "oil", label: "رنگ روغن", icon: "🖼️", phrase: "oil painting, rich brush strokes, classical composition, museum quality" },
];

const BOOSTERS = [
  "نور سینمایی",
  "جزئیات بالا",
  "رنگ‌های زنده",
  "پس‌زمینه‌ی تار",
  "کیفیت ۴K",
  "نور طلایی غروب",
];

const STAGES = [
  "ایده‌ات رو درک می‌کنم",
  "رنگ‌ها رو انتخاب می‌کنم",
  "نور و سایه رو می‌چینم",
  "جزئیات رو اضافه می‌کنم",
  "لمس نهایی",
];

const SPEEDS = [0.5, 1, 1.5, 2];

/* =========================================================
   HELPERS
========================================================= */

function toFa(value: string | number) {
  const digits = "۰۱۲۳۴۵۶۷۸۹";
  return String(value).replace(/\d/g, (d) => digits[Number(d)]);
}

function fmtTime(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = String(s % 60).padStart(2, "0");
  return toFa(`${m}:${r}`);
}

/* سبک انتخاب‌شده به انتهای ایده اضافه می‌شود (فرمت درخواست همان قبلی است) */
function buildFinalPrompt(text: string, styleId: string): string {
  const style = STYLES.find((item) => item.id === styleId);
  if (!style || !style.phrase) {
    return text.slice(0, MAX_LEN);
  }
  const suffix = `. Style: ${style.phrase}`;
  return `${text.slice(0, MAX_LEN - suffix.length)}${suffix}`;
}

function newId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/* ---------- IndexedDB (ذخیره‌ی تصاویر روی همین دستگاه) ---------- */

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
   ICONS
========================================================= */

const svgProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.9,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

function Icon({ children }: { children: ReactNode }) {
  return <svg {...svgProps}>{children}</svg>;
}

const IconBack = () => <Icon><path d="M9 6l6 6-6 6" /></Icon>;
const IconSpark = () => (
  <Icon>
    <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
  </Icon>
);
const IconDownload = () => <Icon><path d="M12 4v11M7 10l5 5 5-5M5 20h14" /></Icon>;
const IconTrash = () => <Icon><path d="M5 7h14M10 11v6M14 11v6M8 7l1-3h6l1 3M7 7l1 13h8l1-13" /></Icon>;
const IconClose = () => <Icon><path d="M6 6l12 12M18 6 6 18" /></Icon>;
const IconUpload = () => <Icon><path d="M12 16V4M7 9l5-5 5 5M5 20h14" /></Icon>;
const IconImage = () => (
  <Icon>
    <rect x="3.5" y="4.5" width="17" height="15" rx="4" />
    <circle cx="9" cy="10" r="1.6" fill="currentColor" />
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
const IconVideo = () => (
  <Icon>
    <rect x="3.5" y="6" width="12" height="12" rx="3.5" />
    <path d="m15.5 10.5 5-3v9l-5-3" />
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

export default function ImageLab() {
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
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [image, setImage] = useState<string | null>(null);
  const [createError, setCreateError] = useState("");

  /* ---- ویرایش تصویر ---- */
  const [srcFile, setSrcFile] = useState<File | null>(null);
  const [srcPreview, setSrcPreview] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [editLoading, setEditLoading] = useState(false);
  const [editResult, setEditResult] = useState<string | null>(null);
  const [editError, setEditError] = useState("");

  /* ---- ویرایش ویدیو ---- */
  const [vidFile, setVidFile] = useState<File | null>(null);
  const [vidUrl, setVidUrl] = useState("");
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);
  const [trim, setTrim] = useState<[number, number]>([0, 0]);
  const [speed, setSpeed] = useState(1);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const controllerRef = useRef<AbortController | null>(null);
  const toastTimer = useRef<number | null>(null);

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

  /* ساخت آدرس موقت برای نمایش تصاویر ذخیره‌شده */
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

  /* آدرس موقت ویدیو و عکس ورودی را آزاد کن */
  useEffect(() => {
    return () => {
      if (vidUrl) URL.revokeObjectURL(vidUrl);
    };
  }, [vidUrl]);

  useEffect(() => {
    return () => {
      if (srcPreview) URL.revokeObjectURL(srcPreview);
    };
  }, [srcPreview]);

  /* زمان‌سنج ساخت */
  useEffect(() => {
    if (!loading) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const id = window.setInterval(() => {
      setElapsed((Date.now() - started) / 1000);
    }, 300);
    return () => window.clearInterval(id);
  }, [loading]);

  /* سرعت پخش ویدیو */
  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, vidUrl]);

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

  /* ذخیره‌ی تصویر روی دستگاه + نگه داشتن حداکثر MAX_SAVED مورد */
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
      showToast("دانلود شد ✓");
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
        body: JSON.stringify({ prompt: buildFinalPrompt(text, styleId) }),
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
        throw new Error(data.error || "ویرایش تصویر فعلاً روی سرور فعال نیست.");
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

  /* ---------- ویرایش ویدیو ---------- */

  function pickVideo(file: File | undefined) {
    if (!file) return;
    setVidFile(file);
    setVidUrl(URL.createObjectURL(file));
    setDuration(0);
    setTrim([0, 0]);
    setCurrent(0);
  }

  function onVideoMeta() {
    const d = videoRef.current?.duration ?? 0;
    if (!Number.isFinite(d) || d <= 0) return;
    setDuration(d);
    setTrim([0, d]);
  }

  function onVideoTime() {
    const v = videoRef.current;
    if (!v) return;
    setCurrent(v.currentTime);
    const [s, e] = trim;
    if (e > s && (v.currentTime >= e || v.currentTime < s)) {
      v.currentTime = s;
    }
  }

  /* =========================================================
     DERIVED
  ========================================================= */

  const ratio = Math.min(1, prompt.length / MAX_LEN);
  const stageText = STAGES[Math.min(STAGES.length - 1, Math.floor(elapsed / 4.5))];
  const progress = Math.min(94, 100 * (1 - Math.exp(-elapsed / 13)));
  const trimLen = Math.max(0, trim[1] - trim[0]);

  /* =========================================================
     UI
  ========================================================= */

  return (
    <div className="ix">
      <div className="ix-scroll">
        {/* ---------- TOP ---------- */}
        <header className="ix-top">
          <button type="button" className="ix-pill" onClick={() => router.back()} aria-label="بازگشت">
            <span className="ix-flip"><IconBack /></span>
            <span>بازگشت</span>
          </button>

          <div className="ix-brand" dir="ltr">
            <i className="ix-logo"><IconSpark /></i>
            <b>MOBIXA</b>
          </div>

          <span className="ix-pill ix-count-pill" aria-label="تعداد ساخته‌ها">
            <IconImage />
            <span>{toFa(saved.length)}</span>
          </span>
        </header>

        <main className="ix-wrap">
          {/* ---------- TABS ---------- */}
          <nav className="ix-tabs" role="tablist" aria-label="ابزار">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={mode === m.id}
                className={`ix-tab${mode === m.id ? " on" : ""}`}
                onClick={() => setMode(m.id)}
              >
                {m.label}
              </button>
            ))}
          </nav>

          {/* ================= CREATE ================= */}
          {mode === "create" && (
            <section className="ix-card">
              <div className="ix-title">
                <h1>ایده بده، تصویر بگیر</h1>
                <p>هر چی تو ذهنته بنویس و سبکش رو انتخاب کن.</p>
              </div>

              <div className="ix-field">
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
                  placeholder="مثلاً: یک گربه‌ی فضانورد کنار ایستگاه فضایی…"
                  aria-label="ایده‌ی تصویر"
                  dir="auto"
                />
                <span className="ix-count" dir="ltr" style={{ "--p": `${ratio * 100}%` } as CSSProperties}>
                  {toFa(prompt.length)}/{toFa(MAX_LEN)}
                </span>
              </div>

              <div className="ix-label">افزودنی‌ها</div>
              <div className="ix-row">
                {BOOSTERS.map((item) => {
                  const on = prompt.includes(item);
                  return (
                    <button
                      key={item}
                      type="button"
                      disabled={loading}
                      className={`ix-chip${on ? " on" : ""}`}
                      onClick={() =>
                        setPrompt((old) => {
                          const cur = old.trim();
                          if (cur.includes(item)) {
                            return cur.replace(new RegExp(`[،,]?\\s*${item}`), "").replace(/^[،,\s]+/, "");
                          }
                          const next = cur ? `${cur}، ${item}` : item;
                          return next.length > MAX_LEN ? old : next;
                        })
                      }
                    >
                      {on ? "✓ " : "+ "}
                      {item}
                    </button>
                  );
                })}
              </div>

              <div className="ix-label">سبک</div>
              <div className="ix-row ix-styles" role="radiogroup" aria-label="سبک">
                {STYLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={styleId === item.id}
                    disabled={loading}
                    className={`ix-style${styleId === item.id ? " on" : ""}`}
                    onClick={() => setStyleId(item.id)}
                  >
                    <i>{item.icon}</i>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              {createError && <div className="ix-error" role="alert">{createError}</div>}

              {loading ? (
                <div className="ix-loading" aria-live="polite">
                  <div className="ix-loading-top">
                    <span className="ix-spinner" />
                    <span>{stageText}</span>
                    <span className="ix-sec" dir="ltr">{toFa(Math.floor(elapsed))}s</span>
                  </div>
                  <div className="ix-bar"><span style={{ width: `${progress}%` }} /></div>
                  <button type="button" className="ix-ghost" onClick={cancelGenerate}>لغو ساخت</button>
                </div>
              ) : (
                <button
                  type="button"
                  className="ix-primary"
                  onClick={generate}
                  disabled={!prompt.trim()}
                >
                  <IconSpark />
                  <span>بساز</span>
                </button>
              )}

              {image && !loading && (
                <div className="ix-result">
                  <img src={image} alt="تصویر ساخته‌شده" onClick={() => download(image)} />
                  <div className="ix-actions">
                    <button type="button" className="ix-act" onClick={() => download(image)}>
                      <IconDownload /> <span>دانلود</span>
                    </button>
                    <button type="button" className="ix-act" onClick={generate}>
                      <span>تلاش مجدد</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ================= EDIT IMAGE ================= */}
          {mode === "edit" && (
            <section className="ix-card">
              <div className="ix-title">
                <h1>عکس رو تغییر بده</h1>
                <p>یک عکس بفرست و بگو چی عوض بشه.</p>
              </div>

              <label className={`ix-drop${srcPreview ? " has" : ""}`}>
                {srcPreview ? (
                  <img src={srcPreview} alt="عکس ورودی" />
                ) : (
                  <span className="ix-drop-empty">
                    <IconUpload />
                    <b>انتخاب عکس</b>
                    <small>JPG، PNG یا WEBP</small>
                  </span>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => pickImage(e.target.files?.[0])}
                />
              </label>

              <div className="ix-field">
                <textarea
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  maxLength={MAX_LEN}
                  disabled={editLoading || !srcFile}
                  rows={3}
                  placeholder="مثلاً: پس‌زمینه رو به ساحل غروب تبدیل کن"
                  aria-label="دستور ویرایش"
                  dir="auto"
                />
              </div>

              {editError && <div className="ix-error" role="alert">{editError}</div>}

              <button
                type="button"
                className="ix-primary"
                onClick={editImage}
                disabled={!srcFile || !editPrompt.trim() || editLoading}
              >
                <IconWand />
                <span>{editLoading ? "در حال ویرایش…" : "ویرایش کن"}</span>
              </button>

              {editResult && (
                <div className="ix-result">
                  <img src={editResult} alt="تصویر ویرایش‌شده" onClick={() => download(editResult)} />
                  <div className="ix-actions">
                    <button type="button" className="ix-act" onClick={() => download(editResult)}>
                      <IconDownload /> <span>دانلود</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ================= EDIT VIDEO ================= */}
          {mode === "video" && (
            <section className="ix-card">
              <div className="ix-title">
                <h1>ویدیو رو ویرایش کن</h1>
                <p>بخش موردنظرت رو انتخاب کن و سرعت پخش رو تنظیم کن.</p>
              </div>

              {!vidUrl ? (
                <label className="ix-drop">
                  <span className="ix-drop-empty">
                    <IconVideo />
                    <b>انتخاب ویدیو</b>
                    <small>MP4 یا MOV</small>
                  </span>
                  <input
                    type="file"
                    accept="video/*"
                    onChange={(e) => pickVideo(e.target.files?.[0])}
                  />
                </label>
              ) : (
                <>
                  <div className="ix-video">
                    <video
                      ref={videoRef}
                      src={vidUrl}
                      controls
                      playsInline
                      preload="metadata"
                      onLoadedMetadata={onVideoMeta}
                      onTimeUpdate={onVideoTime}
                    />
                  </div>

                  <div className="ix-meta">
                    <span dir="ltr">{fmtTime(current)} / {fmtTime(duration)}</span>
                    <span>بخش انتخابی: {fmtTime(trimLen)}</span>
                  </div>

                  <div className="ix-trim">
                    <label>
                      <span>شروع</span>
                      <input
                        type="range"
                        min={0}
                        max={duration || 0}
                        step={0.1}
                        value={trim[0]}
                        disabled={!duration}
                        onChange={(e) => {
                          const v = Math.min(Number(e.target.value), trim[1] - 0.2);
                          setTrim([Math.max(0, v), trim[1]]);
                        }}
                      />
                      <b dir="ltr">{fmtTime(trim[0])}</b>
                    </label>
                    <label>
                      <span>پایان</span>
                      <input
                        type="range"
                        min={0}
                        max={duration || 0}
                        step={0.1}
                        value={trim[1]}
                        disabled={!duration}
                        onChange={(e) => {
                          const v = Math.max(Number(e.target.value), trim[0] + 0.2);
                          setTrim([trim[0], Math.min(duration, v)]);
                        }}
                      />
                      <b dir="ltr">{fmtTime(trim[1])}</b>
                    </label>
                  </div>

                  <div className="ix-label">سرعت پخش</div>
                  <div className="ix-row">
                    {SPEEDS.map((s) => (
                      <button
                        key={s}
                        type="button"
                        className={`ix-chip${speed === s ? " on" : ""}`}
                        onClick={() => setSpeed(s)}
                      >
                        {toFa(s)}×
                      </button>
                    ))}
                  </div>

                  <button type="button" className="ix-primary" disabled>
                    <span>ذخیره‌ی ویدیو (به‌زودی)</span>
                  </button>
                  <p className="ix-note">
                    پیش‌نمایش و برش همین‌جا کار می‌کند. خروجی گرفتن ویدیو به پردازش روی سرور نیاز دارد.
                  </p>

                  <label className="ix-link">
                    <IconVideo />
                    <span>انتخاب ویدیوی دیگر</span>
                    <input type="file" accept="video/*" onChange={(e) => pickVideo(e.target.files?.[0])} />
                  </label>
                </>
              )}
            </section>
          )}

          {/* ================= GALLERY ================= */}
          <section className="ix-card">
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
                    {savedUrls[item.id] && <img src={savedUrls[item.id]} alt="" loading="lazy" />}
                  </button>
                ))}
              </div>
            )}
          </section>
        </main>
      </div>

      {/* ---------- VIEWER ---------- */}
      {viewer && (
        <div className="ix-viewer" role="dialog" aria-modal="true" onClick={() => setViewer(null)}>
          <button type="button" className="ix-viewer-x" onClick={() => setViewer(null)} aria-label="بستن">
            <IconClose />
          </button>
          {viewerUrl && (
            <img src={viewerUrl} alt={viewer.prompt} onClick={(e) => e.stopPropagation()} />
          )}
          <div className="ix-viewer-bar" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="ix-act ix-act-main" onClick={() => download(viewerUrl || viewer.url)}>
              <IconDownload /> <span>دانلود</span>
            </button>
            <button type="button" className="ix-act" onClick={() => removeSaved(viewer.id)}>
              <IconTrash /> <span>حذف</span>
            </button>
          </div>
        </div>
      )}

      {/* ---------- DOCK ---------- */}
      <nav className="ix-dock" aria-label="دسترسی سریع">
        <Link href="/chat"><IconChat /><span>گفتگو</span></Link>
        <Link href="/image" className="on"><IconImage /><span>تصویر</span></Link>
        <Link href="/voice"><IconMic /><span>صدا</span></Link>
      </nav>

      {toast && <div className="ix-toast" role="status">{toast}</div>}

      <style jsx global>{`
        .ix {
          --ink: #1b1740;
          --muted: rgba(27, 23, 64, 0.62);
          --violet: #6d4cff;
          --blue: #3e7bff;
          --pink: #ff5fae;
          position: fixed;
          inset: 0;
          z-index: 1;
          direction: rtl;
          color: var(--ink);
          font-family: "Vazirmatn", Tahoma, "Segoe UI", Arial, sans-serif;
          background: linear-gradient(180deg, #d9d3ff 0%, #d2e1ff 32%, #e4dbff 64%, #f2dcf3 100%);
        }

        .ix button, .ix textarea { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
        .ix button:focus-visible, .ix a:focus-visible { outline: 2px solid rgba(109, 76, 255, 0.8); outline-offset: 2px; }

        .ix-scroll {
          position: absolute;
          inset: 0;
          overflow-y: auto;
          overflow-x: hidden;
          overscroll-behavior: contain;
          -webkit-overflow-scrolling: touch;
          padding-bottom: 110px;
        }

        .ix-flip { display: inline-grid; transform: scaleX(-1); }

        /* ---- top ---- */
        .ix-top {
          position: sticky;
          top: 0;
          z-index: 20;
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          gap: 10px;
          padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 10px;
          background: rgba(225, 215, 255, 0.92);
        }
        .ix-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 14px;
          border-radius: 999px;
          border: 1px solid #fff;
          background: #fff;
          box-shadow: 0 4px 12px rgba(86, 66, 200, 0.12);
          font-size: 13px;
          font-weight: 700;
          color: #4a36d6;
          cursor: pointer;
        }
        .ix-pill svg { width: 17px; height: 17px; }
        .ix-back { justify-self: start; }
        .ix-count-pill { justify-self: end; cursor: default; font-variant-numeric: tabular-nums; }
        .ix-brand { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; letter-spacing: 4px; color: #2a1f7a; }
        .ix-logo {
          width: 26px; height: 26px; display: grid; place-items: center; border-radius: 9px; color: #fff;
          background: linear-gradient(135deg, #7c5cff, #3e7bff);
        }
        .ix-logo svg { width: 15px; height: 15px; }

        /* ---- layout ---- */
        .ix-wrap {
          width: 100%;
          max-width: 680px;
          margin: 0 auto;
          padding: 6px 16px 0;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .ix-card {
          padding: 20px;
          border-radius: 28px;
          background: rgba(255, 255, 255, 0.92);
          border: 1px solid #fff;
          box-shadow: 0 16px 40px rgba(70, 55, 190, 0.14);
        }

        .ix-title h1 { margin: 0; font-size: 22px; font-weight: 900; line-height: 1.6; }
        .ix-title p { margin: 4px 0 14px; font-size: 14px; color: var(--muted); }

        /* ---- tabs ---- */
        .ix-tabs {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 4px;
          padding: 5px;
          border-radius: 20px;
          background: rgba(255, 255, 255, 0.8);
          border: 1px solid #fff;
          box-shadow: 0 8px 22px rgba(70, 55, 190, 0.12);
        }
        .ix-tab {
          height: 42px;
          border: 0;
          border-radius: 15px;
          background: transparent;
          font-size: 13.5px;
          font-weight: 800;
          color: var(--muted);
          cursor: pointer;
        }
        .ix-tab.on {
          color: #fff;
          background: linear-gradient(135deg, #6d4cff, #3e7bff);
          box-shadow: 0 8px 18px rgba(109, 76, 255, 0.35);
        }

        /* ---- field ---- */
        .ix-field { position: relative; margin-top: 4px; }
        .ix-field textarea {
          width: 100%;
          min-height: 110px;
          resize: vertical;
          padding: 14px 14px 26px;
          border-radius: 18px;
          border: 1px solid rgba(109, 76, 255, 0.18);
          background: #fbfaff;
          font-size: 16px;
          line-height: 1.9;
          outline: 0;
        }
        .ix-field textarea:focus { border-color: #6d4cff; box-shadow: 0 0 0 3px rgba(109, 76, 255, 0.15); }
        .ix-field textarea:disabled { opacity: 0.6; }
        .ix-count {
          position: absolute;
          left: 12px;
          bottom: 8px;
          font-size: 11px;
          font-weight: 700;
          color: rgba(27, 23, 64, 0.5);
          font-variant-numeric: tabular-nums;
        }

        .ix-label { margin: 16px 2px 8px; font-size: 12.5px; font-weight: 800; color: var(--muted); }

        .ix-row { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; scrollbar-width: none; }
        .ix-row::-webkit-scrollbar { display: none; }

        .ix-chip {
          flex: 0 0 auto;
          height: 34px;
          padding: 0 13px;
          border-radius: 999px;
          border: 1px solid rgba(109, 76, 255, 0.2);
          background: #fff;
          font-size: 12.5px;
          font-weight: 700;
          color: rgba(27, 23, 64, 0.8);
          cursor: pointer;
        }
        .ix-chip.on { color: #fff; border-color: transparent; background: linear-gradient(135deg, #6d4cff, #3e7bff); }
        .ix-chip:disabled { opacity: 0.5; }

        .ix-styles { gap: 8px; }
        .ix-style {
          flex: 0 0 auto;
          width: 76px;
          padding: 9px 6px 8px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          border-radius: 16px;
          border: 1px solid rgba(109, 76, 255, 0.16);
          background: #fff;
          cursor: pointer;
        }
        .ix-style i { font-style: normal; font-size: 20px; }
        .ix-style span { font-size: 11px; font-weight: 700; white-space: nowrap; }
        .ix-style.on { border: 2px solid #6d4cff; background: #f6f2ff; }
        .ix-style:disabled { opacity: 0.5; }

        /* ---- buttons ---- */
        .ix-primary {
          width: 100%;
          height: 54px;
          margin-top: 16px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          border: 0;
          border-radius: 18px;
          font-size: 17px;
          font-weight: 900;
          color: #fff;
          background: linear-gradient(135deg, #5a3df0, #3e7bff);
          box-shadow: 0 12px 26px rgba(90, 61, 240, 0.35);
          cursor: pointer;
        }
        .ix-primary svg { width: 20px; height: 20px; }
        .ix-primary:disabled { opacity: 0.5; box-shadow: none; cursor: default; }

        .ix-ghost {
          height: 36px;
          margin-top: 10px;
          padding: 0 18px;
          border-radius: 999px;
          border: 1px solid rgba(27, 23, 64, 0.15);
          background: #fff;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .ix-act {
          flex: 1;
          height: 48px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          border-radius: 16px;
          border: 1px solid #fff;
          background: #fff;
          box-shadow: 0 6px 16px rgba(86, 66, 200, 0.14);
          font-size: 14px;
          font-weight: 800;
          color: #4a36d6;
          cursor: pointer;
        }
        .ix-act svg { width: 18px; height: 18px; }
        .ix-act-main { color: #fff; border: 0; background: linear-gradient(135deg, #6d4cff, #b04bff); }

        /* ---- loading ---- */
        .ix-loading {
          margin-top: 16px;
          padding: 14px;
          border-radius: 20px;
          background: #f6f2ff;
          border: 1px solid rgba(109, 76, 255, 0.15);
        }
        .ix-loading-top { display: flex; align-items: center; gap: 10px; font-size: 14px; font-weight: 800; color: #4a36d6; }
        .ix-loading-top > span:nth-child(2) { flex: 1; }
        .ix-sec { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
        .ix-bar { height: 6px; margin-top: 12px; border-radius: 6px; overflow: hidden; background: rgba(109, 76, 255, 0.15); }
        .ix-bar span { display: block; height: 100%; background: linear-gradient(90deg, #6d4cff, #3e7bff); transition: width 0.6s linear; }
        .ix-spinner {
          width: 18px; height: 18px; border-radius: 50%;
          border: 2.5px solid rgba(109, 76, 255, 0.25); border-top-color: #6d4cff;
          animation: ixSpin 0.8s linear infinite;
        }

        /* ---- errors & notes ---- */
        .ix-error {
          margin-top: 14px;
          padding: 12px 14px;
          border-radius: 16px;
          font-size: 13px;
          font-weight: 700;
          line-height: 1.8;
          color: #b4234f;
          background: #fff5f7;
          border: 1px solid rgba(255, 93, 122, 0.35);
        }
        .ix-note { margin: 10px 2px 0; font-size: 12.5px; line-height: 1.9; color: var(--muted); }

        /* ---- result ---- */
        .ix-result { margin-top: 18px; display: flex; flex-direction: column; gap: 12px; }
        .ix-result img { width: 100%; height: auto; display: block; border-radius: 22px; cursor: zoom-in; }
        .ix-result .ix-actions { display: flex; gap: 10px; }

        /* ---- drop / upload ---- */
        .ix-drop {
          position: relative;
          display: block;
          min-height: 180px;
          margin-top: 4px;
          border-radius: 22px;
          border: 1.5px dashed rgba(109, 76, 255, 0.4);
          background: #fbfaff;
          overflow: hidden;
          cursor: pointer;
        }
        .ix-drop input, .ix-link input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
        .ix-drop img { width: 100%; height: auto; max-height: 420px; object-fit: contain; display: block; }
        .ix-drop-empty {
          height: 180px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 6px;
          color: #4a36d6;
        }
        .ix-drop-empty svg { width: 30px; height: 30px; }
        .ix-drop-empty b { font-size: 15px; font-weight: 900; }
        .ix-drop-empty small { font-size: 12px; color: var(--muted); }

        .ix-link {
          position: relative;
          margin-top: 14px;
          display: inline-flex;
          align-items: center;
          gap: 7px;
          font-size: 13px;
          font-weight: 800;
          color: #4a36d6;
          cursor: pointer;
        }
        .ix-link svg { width: 17px; height: 17px; }

        /* ---- video ---- */
        .ix-video { border-radius: 20px; overflow: hidden; background: #000; }
        .ix-video video { display: block; width: 100%; max-height: 420px; }
        .ix-meta { display: flex; justify-content: space-between; margin-top: 10px; font-size: 12.5px; font-weight: 700; color: var(--muted); }
        .ix-trim { display: flex; flex-direction: column; gap: 10px; margin-top: 14px; }
        .ix-trim label { display: grid; grid-template-columns: 44px 1fr 56px; align-items: center; gap: 10px; font-size: 12.5px; font-weight: 800; }
        .ix-trim b { font-size: 12px; text-align: end; font-variant-numeric: tabular-nums; }
        .ix-trim input[type="range"] { width: 100%; accent-color: #6d4cff; }

        /* ---- gallery ---- */
        .ix-sec-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 12px; }
        .ix-sec-head h2 { margin: 0; font-size: 17px; font-weight: 900; }
        .ix-sec-head span { font-size: 12px; font-weight: 700; color: var(--muted); }
        .ix-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .ix-thumb {
          aspect-ratio: 1 / 1;
          padding: 0;
          overflow: hidden;
          border-radius: 16px;
          border: 1px solid #fff;
          background: #f1edff;
          cursor: pointer;
        }
        .ix-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .ix-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 24px 16px;
          border-radius: 20px;
          border: 1.5px dashed rgba(109, 76, 255, 0.3);
          color: var(--muted);
          text-align: center;
        }
        .ix-empty svg { width: 28px; height: 28px; color: #6d4cff; }
        .ix-empty p { margin: 0; font-size: 13px; line-height: 1.9; }

        /* ---- viewer ---- */
        .ix-viewer {
          position: fixed;
          inset: 0;
          z-index: 60;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 60px 14px 96px;
          background: rgba(20, 14, 52, 0.92);
        }
        .ix-viewer img { max-width: 100%; max-height: 100%; border-radius: 16px; }
        .ix-viewer-x {
          position: absolute;
          top: calc(env(safe-area-inset-top, 0px) + 12px);
          right: 14px;
          width: 40px; height: 40px;
          display: grid; place-items: center;
          border-radius: 50%;
          border: 0;
          background: rgba(255, 255, 255, 0.18);
          color: #fff;
          cursor: pointer;
        }
        .ix-viewer-x svg { width: 20px; height: 20px; }
        .ix-viewer-bar {
          position: absolute;
          left: 14px;
          right: 14px;
          bottom: calc(env(safe-area-inset-bottom, 0px) + 18px);
          display: flex;
          gap: 10px;
          max-width: 420px;
          margin: 0 auto;
        }
        .ix-viewer-bar .ix-act { color: #fff; border-color: transparent; background: rgba(255, 255, 255, 0.16); box-shadow: none; }
        .ix-viewer-bar .ix-act-main { background: linear-gradient(135deg, #6d4cff, #b04bff); }

        /* ---- dock ---- */
        .ix-dock {
          position: fixed;
          left: 50%;
          bottom: calc(14px + env(safe-area-inset-bottom, 0px));
          transform: translateX(-50%);
          z-index: 30;
          display: flex;
          gap: 4px;
          padding: 6px;
          border-radius: 24px;
          background: rgba(255, 255, 255, 0.96);
          border: 1px solid #fff;
          box-shadow: 0 16px 40px rgba(60, 45, 170, 0.25);
        }
        .ix-dock a {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          min-width: 78px;
          padding: 8px 12px;
          border-radius: 18px;
          font-size: 11.5px;
          font-weight: 800;
          color: #4a36d6;
        }
        .ix-dock a svg { width: 22px; height: 22px; }
        .ix-dock a.on { background: linear-gradient(135deg, #6d4cff, #3e7bff); color: #fff; }

        /* ---- toast ---- */
        .ix-toast {
          position: fixed;
          left: 50%;
          bottom: calc(96px + env(safe-area-inset-bottom, 0px));
          z-index: 80;
          transform: translateX(-50%);
          padding: 10px 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 700;
          color: #fff;
          background: rgba(27, 23, 64, 0.92);
          white-space: nowrap;
        }

        @keyframes ixSpin { to { transform: rotate(360deg); } }

        @media (min-width: 760px) {
          .ix-grid { grid-template-columns: repeat(5, 1fr); }
        }
      `}</style>
    </div>
  );
}

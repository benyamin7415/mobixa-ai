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
type StyleOption = Option & { tone: string };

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

/* tone: فقط یک نمونه‌ی رنگیِ کوچک از حال‌وهوای هر سبک */
const STYLES: StyleOption[] = [
  { id: "none", label: "بدون سبک", tone: "linear-gradient(135deg,#f7f6fd,#dedbf1)" },
  { id: "cinematic", label: "سینمایی", tone: "linear-gradient(135deg,#232c47,#c98b57)" },
  { id: "anime", label: "انیمه", tone: "linear-gradient(135deg,#f3b4d0,#95b6f5)" },
  { id: "3d", label: "سه‌بعدی", tone: "linear-gradient(135deg,#a5d8f5,#7676f0)" },
  { id: "fantasy", label: "فانتزی", tone: "linear-gradient(135deg,#8164f0,#47c2b4)" },
  { id: "photo", label: "واقع‌گرایانه", tone: "linear-gradient(135deg,#7f8f9e,#d9d0bf)" },
  { id: "watercolor", label: "آبرنگ", tone: "linear-gradient(135deg,#f5d5cb,#c0def5)" },
  { id: "cyberpunk", label: "سایبرپانک", tone: "linear-gradient(135deg,#e5499f,#43c9ee)" },
  { id: "minimal", label: "مینیمال", tone: "linear-gradient(135deg,#ffffff,#dad8e8)" },
  { id: "oil", label: "رنگ روغن", tone: "linear-gradient(135deg,#b97236,#e6c673)" },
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
  "عکس رو بررسی می‌کنم",
  "تغییرات رو اعمال می‌کنم",
  "نور و رنگ رو یکدست می‌کنم",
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
  strokeWidth: 1.7,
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
    <circle cx="9" cy="10" r="1.6" fill="currentColor" stroke="none" />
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

  /* ---- مقایسه‌ی قبل و بعد ---- */
  const [cmp, setCmp] = useState(50);
  const [settle, setSettle] = useState(false);
  const cmpRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  /* ---- زمان‌سنج مشترک ---- */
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

  /* انیمیشن ورود مقایسه: از «قبل» شروع و به وسط می‌آید */
  useEffect(() => {
    if (!editResult) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => setCmp(50));
    });
    const timer = window.setTimeout(() => setSettle(false), 1700);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
  }, [editResult]);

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

    const controller = new AbortController();
    controllerRef.current = controller;

    setEditLoading(true);
    setEditError("");

    try {
      const form = new FormData();
      form.append("image", srcFile);
      form.append("prompt", editPrompt.trim());

      const res = await fetch("/api/image/edit", {
        method: "POST",
        body: form,
        signal: controller.signal,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || "ویرایش تصویر انجام نشد، دوباره امتحان کن.");
      }
      setCmp(100);
      setSettle(true);
      setEditResult(data.image);
      void persist(data.image, editPrompt.trim(), "edit");
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setEditError(
        (err instanceof Error && err.message) || "ویرایش انجام نشد، دوباره امتحان کن."
      );
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
      setEditLoading(false);
    }
  }

  function cancelEdit() {
    controllerRef.current?.abort();
    setEditLoading(false);
  }

  /* ---------- مقایسه‌ی قبل و بعد ---------- */

  function moveCmp(clientX: number) {
    const el = cmpRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const p = ((clientX - rect.left) / rect.width) * 100;
    setCmp(Math.max(0, Math.min(100, p)));
  }

  /* =========================================================
     DERIVED
  ========================================================= */

  const ratio = Math.min(1, prompt.length / MAX_LEN);
  const stages = editLoading ? EDIT_STAGES : CREATE_STAGES;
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
            <span
              className="ix-tab-ind"
              aria-hidden
              style={{ transform: `translateX(${modeIndex === 0 ? 0 : -100}%)` }}
            />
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
            <section key="create" className="ix-card ix-panel">
              <div className="ix-title" style={{ "--i": 0 } as CSSProperties}>
                <h1>تصویرت رو بساز</h1>
                <p>اول ایده‌ات رو بنویس، بعد سبک رو انتخاب کن.</p>
              </div>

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
                <span className="ix-count" dir="ltr" style={{ "--p": `${ratio * 100}%` } as CSSProperties}>
                  {toFa(prompt.length)} / {toFa(MAX_LEN)}
                </span>
              </div>

              <div className="ix-group" style={{ "--i": 2 } as CSSProperties}>
                <div className="ix-label">افزودنی‌ها</div>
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
                        <i aria-hidden />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="ix-group" style={{ "--i": 3 } as CSSProperties}>
                <div className="ix-label">سبک</div>
                <div className="ix-row" role="radiogroup" aria-label="سبک">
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
                      <i aria-hidden style={{ background: item.tone }} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {createError && <div className="ix-error" role="alert">{createError}</div>}

              {loading ? (
                <div className="ix-orb" aria-live="polite">
                  <span className="ix-orb-a" aria-hidden />
                  <span className="ix-orb-b" aria-hidden />
                  <span className="ix-core" aria-hidden><IconSpark /></span>
                  <div className="ix-orb-text">
                    <span key={stageIndex} className="ix-stage">{stages[stageIndex]}</span>
                    <span className="ix-sec" dir="ltr">{toFa(Math.floor(elapsed))}s</span>
                  </div>
                  <div className="ix-hair"><span style={{ width: `${progress}%` }} /></div>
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

              {loading && (
                <button type="button" className="ix-text-btn" onClick={cancelGenerate}>
                  لغو ساخت
                </button>
              )}

              {image && !loading && (
                <figure className="ix-result">
                  <img
                    className="ix-curtain"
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
            </section>
          )}

          {/* ================= EDIT ================= */}
          {mode === "edit" && (
            <section key="edit" className="ix-card ix-panel">
              <div className="ix-title" style={{ "--i": 0 } as CSSProperties}>
                <h1>عکست رو ویرایش کن</h1>
                <p>یک عکس انتخاب کن و بنویس چه تغییری می‌خوای.</p>
              </div>

              <div className="ix-media" style={{ "--i": 1 } as CSSProperties}>
                {srcPreview ? (
                  <div className={`ix-preview${editLoading ? " scanning" : ""}`}>
                    <img src={srcPreview} alt="عکس ورودی" />
                    {editLoading && (
                      <>
                        <span className="ix-tint" aria-hidden />
                        <span className="ix-beam" aria-hidden />
                        <span className="ix-corner tl" aria-hidden />
                        <span className="ix-corner tr" aria-hidden />
                        <span className="ix-corner bl" aria-hidden />
                        <span className="ix-corner br" aria-hidden />
                        <div className="ix-status" aria-live="polite">
                          <span key={stageIndex} className="ix-stage">{stages[stageIndex]}</span>
                          <span className="ix-sec" dir="ltr">{toFa(Math.floor(elapsed))}s</span>
                        </div>
                      </>
                    )}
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
                    <small>JPG · PNG · WEBP — تا ۵ مگابایت</small>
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
                <>
                  <div className="ix-hair ix-hair-solo"><span style={{ width: `${progress}%` }} /></div>
                  <button type="button" className="ix-text-btn" onClick={cancelEdit}>
                    لغو ویرایش
                  </button>
                </>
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
                  <div
                    ref={cmpRef}
                    className="ix-compare"
                    dir="ltr"
                    data-settle={settle ? "1" : "0"}
                    style={{ "--cmp": `${cmp}%` } as CSSProperties}
                    onPointerDown={(e) => {
                      draggingRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setSettle(false);
                      moveCmp(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (draggingRef.current) moveCmp(e.clientX);
                    }}
                    onPointerUp={() => {
                      draggingRef.current = false;
                    }}
                    onPointerCancel={() => {
                      draggingRef.current = false;
                    }}
                  >
                    <img className="ix-cmp-after" src={editResult} alt="تصویر ویرایش‌شده" draggable={false} />
                    {srcPreview && (
                      <img className="ix-cmp-before" src={srcPreview} alt="عکس اصلی" draggable={false} />
                    )}
                    <span className="ix-cmp-line" aria-hidden><i /></span>
                    <span className="ix-tag ix-tag-l">قبل</span>
                    <span className="ix-tag ix-tag-r">بعد</span>
                  </div>
                  <p className="ix-hint">برای مقایسه، روی عکس بکش.</p>
                  <div className="ix-actions">
                    <button type="button" className="ix-act" onClick={() => download(editResult)}>
                      <IconDownload /> <span>دانلود نتیجه</span>
                    </button>
                  </div>
                </figure>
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
        <Link href="/image" className="on" aria-current="page"><IconImage /><span>تصویر</span></Link>
        <Link href="/voice"><IconMic /><span>صدا</span></Link>
      </nav>

      {toast && <div className="ix-toast" role="status">{toast}</div>}

      <style jsx global>{`
        .ix {
          --ink: #1b1740;
          --ink-2: #3a3470;
          --muted: rgba(27, 23, 64, 0.58);
          --violet: #6d4cff;
          --blue: #3e7bff;
          --line: rgba(109, 76, 255, 0.16);
          --ease: cubic-bezier(0.2, 0.7, 0.2, 1);
          position: fixed;
          inset: 0;
          z-index: 1;
          direction: rtl;
          color: var(--ink);
          font-family: "Vazirmatn", Tahoma, "Segoe UI", Arial, sans-serif;
          background:
            radial-gradient(70% 38% at 85% 0%, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0) 70%),
            linear-gradient(180deg, #dcd6ff 0%, #d3e2ff 34%, #e6ddff 66%, #f3deef 100%);
        }

        .ix, .ix *, .ix *::before, .ix *::after { box-sizing: border-box; }
        .ix button, .ix textarea { font: inherit; color: inherit; -webkit-tap-highlight-color: transparent; }
        .ix button { cursor: pointer; }
        .ix button:disabled { cursor: default; }
        .ix button:focus-visible, .ix a:focus-visible { outline: 2px solid rgba(109, 76, 255, 0.8); outline-offset: 2px; }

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
        .ix-media { margin-bottom: 16px; }

        /* ---------- top ---------- */
        .ix-top {
          position: sticky;
          top: 0;
          z-index: 20;
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          gap: 10px;
          padding: calc(env(safe-area-inset-top, 0px) + 12px) 16px 10px;
          background: rgba(226, 218, 255, 0.92);
        }
        .ix-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 14px;
          border-radius: 999px;
          border: 1px solid #fff;
          background: rgba(255, 255, 255, 0.92);
          box-shadow: 0 4px 12px rgba(86, 66, 200, 0.1);
          font-size: 13px;
          font-weight: 700;
          color: #4a36d6;
        }
        .ix-pill svg { width: 17px; height: 17px; }
        .ix-count-pill { justify-self: end; cursor: default; font-variant-numeric: tabular-nums; }
        .ix-brand { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; letter-spacing: 4px; color: #2a1f7a; }
        .ix-logo {
          width: 26px; height: 26px; display: grid; place-items: center; border-radius: 9px; color: #fff;
          background: linear-gradient(135deg, #7c5cff, #3e7bff);
        }
        .ix-logo svg { width: 15px; height: 15px; }

        /* ---------- layout ---------- */
        .ix-wrap {
          width: 100%;
          max-width: 680px;
          margin: 0 auto;
          padding: 8px 16px 0;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .ix-card {
          padding: 22px 20px;
          border-radius: 28px;
          background: rgba(255, 255, 255, 0.78);
          border: 1px solid rgba(255, 255, 255, 0.95);
          box-shadow: 0 1px 0 #fff inset, 0 22px 54px rgba(70, 55, 190, 0.12);
        }

        .ix-title h1 { margin: 0; font-size: 22px; font-weight: 800; line-height: 1.6; letter-spacing: -0.01em; }
        .ix-title p { margin: 2px 0 16px; font-size: 14px; line-height: 1.9; color: var(--muted); }

        /* ---------- tabs (دو تب، نشانگر متحرک) ---------- */
        .ix-tabs {
          position: relative;
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding: 5px;
          border-radius: 20px;
          background: rgba(255, 255, 255, 0.66);
          border: 1px solid rgba(255, 255, 255, 0.95);
          box-shadow: 0 8px 22px rgba(70, 55, 190, 0.1);
        }
        .ix-tab-ind {
          position: absolute;
          top: 5px;
          bottom: 5px;
          right: 5px;
          width: calc(50% - 5px);
          border-radius: 15px;
          background: linear-gradient(135deg, #6d4cff, #3e7bff);
          box-shadow: 0 8px 18px rgba(109, 76, 255, 0.32);
          transition: transform 0.55s var(--ease);
        }
        .ix-tab {
          position: relative;
          z-index: 1;
          height: 44px;
          border: 0;
          border-radius: 15px;
          background: transparent;
          font-size: 14px;
          font-weight: 800;
          color: var(--muted);
          transition: color 0.35s ease;
        }
        .ix-tab.on { color: #fff; }

        /* ---------- panel enter ---------- */
        .ix-panel { animation: ixPanel 0.6s var(--ease) both; }
        .ix-panel > * { animation: ixRise 0.7s var(--ease) both; animation-delay: calc(var(--i, 0) * 70ms); }

        /* ---------- field ---------- */
        .ix-field { position: relative; margin-top: 4px; }
        .ix-field textarea {
          display: block;
          width: 100%;
          min-height: 128px;
          resize: vertical;
          padding: 18px 18px 32px;
          border-radius: 20px;
          border: 1px solid var(--line);
          background: rgba(251, 250, 255, 0.9);
          font-size: 16px;
          line-height: 2;
          outline: 0;
          transition: background 0.4s ease, box-shadow 0.4s ease, border-color 0.4s ease;
        }
        .ix-field textarea::placeholder { color: rgba(27, 23, 64, 0.38); transition: opacity 0.3s ease; }
        .ix-field textarea:focus::placeholder { opacity: 0.45; }
        .ix-field textarea:focus {
          background: #fff;
          border-color: rgba(109, 76, 255, 0.4);
          box-shadow: 0 0 0 4px rgba(109, 76, 255, 0.1), 0 12px 30px rgba(109, 76, 255, 0.1);
        }
        .ix-field textarea:disabled { opacity: 0.6; }
        .ix-field::after {
          content: "";
          position: absolute;
          left: 26px;
          right: 26px;
          bottom: 0;
          height: 2px;
          border-radius: 2px;
          background: linear-gradient(90deg, #6d4cff, #3e7bff);
          transform: scaleX(0);
          transition: transform 0.6s var(--ease);
          pointer-events: none;
        }
        .ix-field:focus-within::after { transform: scaleX(1); }
        .ix-count {
          position: absolute;
          left: 16px;
          bottom: 10px;
          font-size: 11px;
          font-weight: 700;
          color: rgba(27, 23, 64, 0.45);
          font-variant-numeric: tabular-nums;
          pointer-events: none;
        }

        /* ---------- groups, chips, styles ---------- */
        .ix-group { margin-top: 20px; }
        .ix-label { margin: 0 2px 10px; font-size: 12.5px; font-weight: 800; color: var(--muted); }

        .ix-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .ix-chip {
          display: inline-flex;
          align-items: center;
          height: 36px;
          padding: 0 15px;
          border-radius: 999px;
          border: 1px solid var(--line);
          background: rgba(255, 255, 255, 0.8);
          font-size: 13px;
          font-weight: 700;
          color: var(--ink-2);
          transition: background 0.3s ease, color 0.3s ease, border-color 0.3s ease, transform 0.2s ease;
        }
        .ix-chip i {
          width: 0;
          height: 6px;
          border-radius: 50%;
          background: #fff;
          transition: width 0.3s var(--ease), margin 0.3s var(--ease);
        }
        .ix-chip:active { transform: scale(0.97); }
        .ix-chip.on { color: #fff; border-color: transparent; background: linear-gradient(135deg, #6d4cff, #3e7bff); }
        .ix-chip.on i { width: 6px; margin-inline-end: 8px; }
        .ix-chip:disabled { opacity: 0.5; }

        .ix-row { display: flex; gap: 8px; overflow-x: auto; padding: 2px 2px 6px; scrollbar-width: none; }
        .ix-row::-webkit-scrollbar { display: none; }
        .ix-style {
          flex: 0 0 auto;
          width: 84px;
          padding: 12px 6px 10px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 9px;
          border-radius: 18px;
          border: 1px solid var(--line);
          background: rgba(255, 255, 255, 0.8);
          transition: border-color 0.3s ease, background 0.3s ease, box-shadow 0.3s ease, transform 0.2s ease;
        }
        .ix-style i {
          width: 28px;
          height: 28px;
          border-radius: 10px;
          box-shadow: 0 0 0 1px rgba(27, 23, 64, 0.06) inset;
          transition: transform 0.4s var(--ease);
        }
        .ix-style span { font-size: 11.5px; font-weight: 700; white-space: nowrap; color: var(--ink-2); }
        .ix-style:active { transform: scale(0.97); }
        .ix-style.on {
          border-color: rgba(109, 76, 255, 0.7);
          background: #f6f2ff;
          box-shadow: 0 0 0 3px rgba(109, 76, 255, 0.12);
        }
        .ix-style.on i { transform: scale(1.12) rotate(-4deg); }
        .ix-style:disabled { opacity: 0.5; }

        /* ---------- CTA ---------- */
        .ix-cta {
          position: relative;
          overflow: hidden;
          width: 100%;
          height: 56px;
          margin-top: 22px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          border: 0;
          border-radius: 18px;
          font-size: 17px;
          font-weight: 800;
          color: #fff;
          background: linear-gradient(135deg, #5a3df0, #3e7bff);
          box-shadow: 0 14px 30px rgba(90, 61, 240, 0.32);
          transition: transform 0.25s var(--ease), opacity 0.3s ease, box-shadow 0.3s ease;
        }
        .ix-cta:active { transform: scale(0.985); }
        .ix-cta svg { width: 20px; height: 20px; }
        .ix-cta::after {
          content: "";
          position: absolute;
          top: 0;
          bottom: 0;
          left: 0;
          width: 40%;
          background: linear-gradient(100deg, transparent, rgba(255, 255, 255, 0.35), transparent);
          transform: translateX(-160%) skewX(-18deg);
          animation: ixSheen 4.2s ease-in-out infinite;
          pointer-events: none;
        }
        .ix-cta:disabled { opacity: 0.45; box-shadow: none; }
        .ix-cta:disabled::after { display: none; }

        .ix-text-btn {
          display: block;
          margin: 12px auto 0;
          border: 0;
          background: transparent;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--muted);
          text-decoration: underline;
          text-underline-offset: 4px;
        }

        /* ---------- ساخت: حالت در حال ساخت ---------- */
        .ix-orb {
          position: relative;
          overflow: hidden;
          margin-top: 22px;
          padding: 30px 18px 20px;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 16px;
          border-radius: 24px;
          background: linear-gradient(160deg, #f7f4ff, #eaf1ff);
          border: 1px solid var(--line);
        }
        .ix-orb-a, .ix-orb-b {
          position: absolute;
          width: 270px;
          height: 270px;
          border-radius: 50%;
          pointer-events: none;
          will-change: transform;
        }
        .ix-orb-a {
          top: -120px;
          right: -90px;
          background: radial-gradient(circle, rgba(109, 76, 255, 0.4), rgba(109, 76, 255, 0) 66%);
          animation: ixOrbA 7s ease-in-out infinite alternate;
        }
        .ix-orb-b {
          bottom: -140px;
          left: -100px;
          background: radial-gradient(circle, rgba(62, 123, 255, 0.38), rgba(62, 123, 255, 0) 66%);
          animation: ixOrbB 8s ease-in-out infinite alternate;
        }
        .ix-core {
          position: relative;
          width: 66px;
          height: 66px;
          display: grid;
          place-items: center;
          color: #4a36d6;
        }
        .ix-core::before {
          content: "";
          position: absolute;
          inset: 0;
          border-radius: 50%;
          border: 1.5px solid rgba(109, 76, 255, 0.18);
          border-top-color: #6d4cff;
          border-right-color: rgba(109, 76, 255, 0.5);
          animation: ixSpin 1.6s linear infinite;
        }
        .ix-core::after {
          content: "";
          position: absolute;
          inset: 10px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.85);
          box-shadow: 0 6px 18px rgba(109, 76, 255, 0.24);
          animation: ixPulse 2.2s ease-in-out infinite;
        }
        .ix-core svg { position: relative; z-index: 1; width: 22px; height: 22px; }
        .ix-orb-text {
          position: relative;
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: 14px;
          font-weight: 800;
          color: #4a36d6;
        }
        .ix-stage { animation: ixFade 0.6s var(--ease) both; }
        .ix-sec { font-size: 12px; font-weight: 700; color: var(--muted); font-variant-numeric: tabular-nums; }
        .ix-hair {
          position: relative;
          width: 100%;
          height: 3px;
          border-radius: 3px;
          overflow: hidden;
          background: rgba(109, 76, 255, 0.14);
        }
        .ix-hair-solo { margin-top: 22px; }
        .ix-hair span {
          display: block;
          height: 100%;
          background: linear-gradient(90deg, #6d4cff, #3e7bff);
          transition: width 0.6s linear;
        }

        /* ---------- نتیجه ---------- */
        .ix-result { margin: 22px 0 0; display: flex; flex-direction: column; gap: 12px; }
        .ix-curtain {
          display: block;
          width: 100%;
          height: auto;
          border-radius: 22px;
          cursor: zoom-in;
          animation: ixCurtain 1.2s var(--ease) both;
        }
        .ix-actions { display: flex; gap: 10px; }
        .ix-hint { margin: -4px 0 0; text-align: center; font-size: 12px; font-weight: 700; color: var(--muted); }

        .ix-act {
          flex: 1;
          height: 48px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          border-radius: 16px;
          border: 1px solid #fff;
          background: rgba(255, 255, 255, 0.95);
          box-shadow: 0 6px 16px rgba(86, 66, 200, 0.12);
          font-size: 14px;
          font-weight: 800;
          color: #4a36d6;
          transition: transform 0.2s ease;
        }
        .ix-act:active { transform: scale(0.98); }
        .ix-act svg { width: 18px; height: 18px; }
        .ix-act-main { color: #fff; border: 0; background: linear-gradient(135deg, #6d4cff, #b04bff); }

        /* ---------- ویرایش: انتخاب عکس ---------- */
        .ix-drop {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 212px;
          margin-top: 4px;
          border-radius: 24px;
          border: 1.5px dashed rgba(109, 76, 255, 0.32);
          background: linear-gradient(180deg, rgba(255, 255, 255, 0.85), rgba(246, 242, 255, 0.85));
          cursor: pointer;
          transition: border-color 0.3s ease, background 0.3s ease;
        }
        .ix-drop:active { border-color: #6d4cff; }
        .ix-drop input, .ix-swap input { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
        .ix-drop-icon {
          position: relative;
          width: 56px;
          height: 56px;
          margin-bottom: 4px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: #fff;
          color: #5a3df0;
          box-shadow: 0 10px 24px rgba(90, 61, 240, 0.18);
        }
        .ix-drop-icon::after {
          content: "";
          position: absolute;
          inset: -8px;
          border-radius: 50%;
          border: 1px solid rgba(109, 76, 255, 0.3);
          animation: ixRing 2.8s ease-out infinite;
        }
        .ix-drop-icon svg { width: 22px; height: 22px; }
        .ix-drop b { font-size: 15px; font-weight: 800; }
        .ix-drop small { font-size: 11.5px; font-weight: 600; color: var(--muted); }

        /* ---------- ویرایش: پیش‌نمایش و اسکن ---------- */
        .ix-preview {
          position: relative;
          overflow: hidden;
          border-radius: 24px;
          background: #e7e2fb;
        }
        .ix-preview img { display: block; width: 100%; max-height: 440px; object-fit: contain; transition: opacity 0.6s ease; }
        .ix-preview.scanning img { opacity: 0.7; }
        .ix-tint { position: absolute; inset: 0; background: rgba(70, 50, 200, 0.14); pointer-events: none; }
        .ix-beam {
          position: absolute;
          left: 0;
          right: 0;
          top: 0;
          height: 34%;
          pointer-events: none;
          background: linear-gradient(to bottom, rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.28) 78%, rgba(255, 255, 255, 0.7));
          border-bottom: 1.5px solid rgba(255, 255, 255, 0.95);
          box-shadow: 0 8px 22px rgba(109, 76, 255, 0.45);
          animation: ixBeam 2.3s var(--ease) infinite;
          will-change: transform;
        }
        .ix-corner {
          position: absolute;
          width: 24px;
          height: 24px;
          pointer-events: none;
          border: 0 solid #fff;
          animation: ixCorner 1.8s ease-in-out infinite;
        }
        .ix-corner.tl { top: 14px; left: 14px; border-top-width: 2px; border-left-width: 2px; border-top-left-radius: 8px; }
        .ix-corner.tr { top: 14px; right: 14px; border-top-width: 2px; border-right-width: 2px; border-top-right-radius: 8px; }
        .ix-corner.bl { bottom: 14px; left: 14px; border-bottom-width: 2px; border-left-width: 2px; border-bottom-left-radius: 8px; }
        .ix-corner.br { bottom: 14px; right: 14px; border-bottom-width: 2px; border-right-width: 2px; border-bottom-right-radius: 8px; }
        .ix-status {
          position: absolute;
          left: 50%;
          bottom: 22px;
          transform: translateX(-50%);
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 9px 16px;
          border-radius: 999px;
          background: rgba(27, 23, 64, 0.78);
          color: #fff;
          font-size: 13px;
          font-weight: 700;
          white-space: nowrap;
        }
        .ix-status .ix-sec { color: rgba(255, 255, 255, 0.7); }
        .ix-swap {
          position: absolute;
          left: 12px;
          bottom: 12px;
          height: 34px;
          display: inline-flex;
          align-items: center;
          padding: 0 14px;
          border-radius: 999px;
          background: rgba(27, 23, 64, 0.72);
          color: #fff;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        /* ---------- مقایسه‌ی قبل و بعد ---------- */
        .ix-compare {
          --cmp: 50%;
          position: relative;
          overflow: hidden;
          border-radius: 22px;
          background: #e7e2fb;
          cursor: ew-resize;
          touch-action: pan-y;
          user-select: none;
          -webkit-user-select: none;
        }
        .ix-compare img { display: block; width: 100%; -webkit-user-drag: none; pointer-events: none; }
        .ix-cmp-after { height: auto; }
        .ix-cmp-before {
          position: absolute;
          inset: 0;
          height: 100%;
          object-fit: cover;
          clip-path: inset(0 calc(100% - var(--cmp)) 0 0);
        }
        .ix-cmp-line {
          position: absolute;
          top: 0;
          bottom: 0;
          left: var(--cmp);
          width: 2px;
          margin-left: -1px;
          background: #fff;
          box-shadow: 0 0 14px rgba(27, 23, 64, 0.35);
          pointer-events: none;
        }
        .ix-cmp-line i {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 34px;
          height: 34px;
          margin: -17px 0 0 -17px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 6px 18px rgba(27, 23, 64, 0.3);
        }
        .ix-cmp-line i::before, .ix-cmp-line i::after {
          content: "";
          position: absolute;
          top: 50%;
          width: 6px;
          height: 6px;
          margin-top: -3px;
          border-top: 2px solid #5a3df0;
          border-left: 2px solid #5a3df0;
        }
        .ix-cmp-line i::before { left: 8px; transform: rotate(-45deg); }
        .ix-cmp-line i::after { right: 8px; transform: rotate(135deg); }
        .ix-compare[data-settle="1"] .ix-cmp-before { transition: clip-path 1.4s var(--ease); }
        .ix-compare[data-settle="1"] .ix-cmp-line { transition: left 1.4s var(--ease); }
        .ix-tag {
          position: absolute;
          top: 12px;
          padding: 5px 12px;
          border-radius: 999px;
          background: rgba(27, 23, 64, 0.68);
          color: #fff;
          font-size: 11.5px;
          font-weight: 700;
          pointer-events: none;
        }
        .ix-tag-l { left: 12px; }
        .ix-tag-r { right: 12px; }

        /* ---------- errors ---------- */
        .ix-error {
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 16px;
          font-size: 13px;
          font-weight: 700;
          line-height: 1.8;
          color: #b4234f;
          background: #fff5f7;
          border: 1px solid rgba(255, 93, 122, 0.35);
        }

        /* ---------- gallery ---------- */
        .ix-sec-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 14px; }
        .ix-sec-head h2 { margin: 0; font-size: 17px; font-weight: 800; }
        .ix-sec-head span { font-size: 12px; font-weight: 700; color: var(--muted); }
        .ix-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .ix-thumb {
          aspect-ratio: 1 / 1;
          padding: 0;
          overflow: hidden;
          border-radius: 16px;
          border: 1px solid #fff;
          background: #f1edff;
          transition: transform 0.4s var(--ease);
        }
        .ix-thumb:active { transform: scale(0.96); }
        .ix-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
        .ix-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 26px 16px;
          border-radius: 20px;
          border: 1.5px dashed rgba(109, 76, 255, 0.28);
          color: var(--muted);
          text-align: center;
        }
        .ix-empty svg { width: 28px; height: 28px; color: #6d4cff; }
        .ix-empty p { margin: 0; font-size: 13px; line-height: 1.9; }

        /* ---------- viewer ---------- */
        .ix-viewer {
          position: fixed;
          inset: 0;
          z-index: 60;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 60px 14px 96px;
          background: rgba(20, 14, 52, 0.93);
          animation: ixFade 0.35s ease both;
        }
        .ix-viewer img { max-width: 100%; max-height: 100%; border-radius: 16px; }
        .ix-viewer-x {
          position: absolute;
          top: calc(env(safe-area-inset-top, 0px) + 12px);
          right: 14px;
          width: 40px;
          height: 40px;
          display: grid;
          place-items: center;
          border-radius: 50%;
          border: 0;
          background: rgba(255, 255, 255, 0.18);
          color: #fff;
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

        /* ---------- dock ---------- */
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
          box-shadow: 0 16px 40px rgba(60, 45, 170, 0.22);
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
          transition: background 0.3s ease, color 0.3s ease;
        }
        .ix-dock a svg { width: 22px; height: 22px; }
        .ix-dock a.on { background: linear-gradient(135deg, #6d4cff, #3e7bff); color: #fff; }

        /* ---------- toast ---------- */
        .ix-toast {
          position: fixed;
          left: 50%;
          bottom: calc(98px + env(safe-area-inset-bottom, 0px));
          z-index: 80;
          transform: translateX(-50%);
          padding: 10px 18px;
          border-radius: 999px;
          font-size: 13px;
          font-weight: 700;
          color: #fff;
          background: rgba(27, 23, 64, 0.92);
          white-space: nowrap;
          animation: ixFade 0.35s ease both;
        }

        /* ---------- keyframes ---------- */
        @keyframes ixPanel { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
        @keyframes ixRise { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
        @keyframes ixFade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes ixCurtain {
          from { opacity: 0.4; transform: scale(1.02); clip-path: inset(0 0 100% 0); }
          to { opacity: 1; transform: none; clip-path: inset(0 0 0 0); }
        }
        @keyframes ixSpin { to { transform: rotate(360deg); } }
        @keyframes ixPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(0.9); } }
        @keyframes ixOrbA { from { transform: translate(0, 0) scale(1); } to { transform: translate(-70px, 60px) scale(1.18); } }
        @keyframes ixOrbB { from { transform: translate(0, 0) scale(1.1); } to { transform: translate(80px, -50px) scale(0.92); } }
        @keyframes ixSheen {
          0%, 55% { transform: translateX(-160%) skewX(-18deg); }
          100% { transform: translateX(420%) skewX(-18deg); }
        }
        @keyframes ixRing { 0% { transform: scale(0.85); opacity: 0.9; } 100% { transform: scale(1.4); opacity: 0; } }
        @keyframes ixBeam { 0% { transform: translateY(-100%); } 100% { transform: translateY(295%); } }
        @keyframes ixCorner { 0%, 100% { transform: scale(1); opacity: 1; } 50% { transform: scale(0.9); opacity: 0.6; } }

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

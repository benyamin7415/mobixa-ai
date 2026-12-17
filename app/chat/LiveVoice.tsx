"use client";

import { useEffect, useRef, useState } from "react";

/*
============================================================
MOBIXA — LIVE VOICE (صفحه‌ی مکالمه‌ی صوتی زنده)
============================================================

مسیر فایل در گیت‌هاب:
app/chat/LiveVoice.tsx

این کامپوننت کاملاً مستقل است و به ظاهر صفحه‌ی چت دست نمی‌زند.

جریان کار هر نوبت:
1) میکروفون گوش می‌دهد و وقتی کاربر ساکت شد، صدا را برمی‌دارد
2) /api/live  → تبدیل صدا به متن (Deepgram)
3) /api/chat  → جواب هوش مصنوعی (همان API فعلی چت)
4) /api/voice → تبدیل جواب به صدا (همان API فعلی ElevenLabs)
5) دوباره به حالت گوش دادن برمی‌گردد
*/

export type LiveHistoryItem = {
  role: "user" | "assistant";
  content: string;
};

type LiveVoiceProps = {
  history: LiveHistoryItem[];
  onTurn: (userText: string, assistantText: string) => void;
  onClose: () => void;
};

type Status =
  | "connecting"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

type RGB = [number, number, number];

type LangMode = "auto" | "fa" | "en";

type TtsItem = {
  text: string;
  blob: Blob | null;
};

/* =========================================================
   SETTINGS
========================================================= */

const VOICE_PREFIX =
  "[LIVE VOICE MODE: the user spoke this message out loud and your reply will be read aloud. " +
  "Reply in the SAME language the user spoke. " +
  "Keep it short, warm and conversational: usually two or three short sentences, and always finish your thought completely. " +
  "Do not use markdown, lists, tables, code, links or emojis. " +
  "Write numbers and abbreviations the way they are spoken. " +
  "For Persian: use natural, friendly spoken Persian that sounds good when read aloud, and avoid unnecessary English words. " +
  "If the user wants a long explanation, give a short but complete spoken summary and then ask if they want more detail.]\n\n";

const SILENCE_END_MS = 1100;
const MIN_SPEECH_MS = 350;
const MAX_UTTERANCE_MS = 30000;
const NO_SPEECH_RESET_MS = 25000;
const ENVELOPE_FPS = 30;
const BAR_COUNT = 72;
const HISTORY_LIMIT = 16;
const CANVAS_SIZE = 340;

const SILENT_WAV =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

const IDLE_LINES = [
  "بگو، من دارم گوش می‌دم",
  "هر ایده‌ای داری با صدات بریز بیرون",
  "راحت و آروم صحبت کن",
  "من اینجام تا باهات حرف بزنم",
];

const STATUS_LABELS: Record<Status, string> = {
  connecting: "در حال آماده‌سازی...",
  listening: "دارم گوش می‌دم",
  thinking: "دارم فکر می‌کنم",
  speaking: "موبیکسا داره حرف می‌زنه",
  error: "مشکلی پیش اومد",
};

const PALETTES: Record<Status, RGB[]> = {
  connecting: [
    [120, 92, 255],
    [255, 120, 196],
    [255, 204, 140],
  ],
  listening: [
    [40, 176, 255],
    [112, 82, 245],
    [128, 232, 255],
  ],
  thinking: [
    [120, 92, 255],
    [255, 120, 196],
    [255, 204, 140],
  ],
  speaking: [
    [255, 112, 190],
    [140, 94, 255],
    [255, 200, 130],
  ],
  error: [
    [255, 93, 122],
    [190, 84, 170],
    [130, 96, 220],
  ],
};

const LANG_ORDER: LangMode[] = ["auto", "fa", "en"];

const LANG_LABELS: Record<LangMode, string> = {
  auto: "همه زبان‌ها",
  fa: "فارسی",
  en: "English",
};

/* =========================================================
   HELPERS
========================================================= */

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function rgba(color: RGB, alpha: number) {
  return `rgba(${Math.round(color[0])},${Math.round(
    color[1]
  )},${Math.round(color[2])},${alpha})`;
}

function mixColor(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function formatTime(totalSeconds: number) {
  const m = Math.floor(totalSeconds / 60);
  const s = totalSeconds % 60;

  return `${String(m).padStart(2, "0")}:${String(s).padStart(
    2,
    "0"
  )}`;
}

/*
  متن را برای خواندن با صدا و نمایش تمیز می‌کند
  (بدون مارک‌داون، لینک، کد و ایموجی).
*/
function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[*_#>~|]+/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(
      /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}✦]/gu,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

/*
  اولین جمله‌ی کامل را از متنِ در حال دریافت جدا می‌کند
  تا صدا زودتر شروع شود.
*/
function takeSentences(
  buffer: string,
  minLength: number
): { ready: string; rest: string } {
  for (let i = 0; i < buffer.length - 1; i++) {
    const ch = buffer[i];

    const isEnd =
      ch === "." ||
      ch === "!" ||
      ch === "?" ||
      ch === "؟" ||
      ch === "…" ||
      ch === "؛" ||
      ch === "\n";

    if (!isEnd) {
      continue;
    }

    if (ch !== "\n" && !/\s/.test(buffer[i + 1])) {
      continue;
    }

    const candidate = buffer.slice(0, i + 1);

    if (cleanForSpeech(candidate).length >= minLength) {
      return {
        ready: candidate,
        rest: buffer.slice(i + 1),
      };
    }
  }

  return { ready: "", rest: buffer };
}

/*
  برای متن‌های فارسی/عربی از مدل eleven_v3 استفاده می‌شود
  (فقط همین مدل رسماً فارسی را پشتیبانی می‌کند).
  برای بقیه‌ی زبان‌ها مدل پیش‌فرض خود API صدا استفاده می‌شود.
*/
/*
  زبان‌هایی که Deepgram Aura-2 می‌تواند بخواند
*/
const AURA_LANGS = ["en", "es", "de", "fr", "nl", "it", "ja"];

/*
  زبان متن را برای انتخاب سرویس صدا حدس می‌زند:
  - زبان‌های Deepgram → همان کد زبان
  - فارسی/عربی و بقیه → رشته‌ی خالی (یعنی ElevenLabs)
*/
function guessTtsLang(text: string, hint: string): string {
  if (/[\u3040-\u30FF]/.test(text)) {
    return "ja";
  }

  const letters = text.match(/\p{L}/gu);

  if (!letters || letters.length === 0) {
    return "";
  }

  const latin = text.match(/[A-Za-z\u00C0-\u024F]/g);

  if (!latin || latin.length / letters.length < 0.8) {
    return "";
  }

  return AURA_LANGS.includes(hint) ? hint : "";
}

function pickTtsModel(text: string): string {
  return /[\u0600-\u06FF]/.test(text) ? "eleven_v3" : "";
}

function pickRecorderMime(): string {
  if (typeof MediaRecorder === "undefined") {
    return "";
  }

  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ];

  for (const type of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(type)) {
        return type;
      }
    } catch {
      // ignore
    }
  }

  return "";
}

/* =========================================================
   ORB DRAWING (pure function)
========================================================= */

type OrbFrame = {
  t: number;
  status: Status;
  lvl: number;
  rot: number;
  colors: RGB[];
  freq: Uint8Array | null;
};

const PARTICLES = Array.from({ length: 14 }, (_, i) => ({
  angle: (i / 14) * Math.PI * 2 + (i % 3) * 0.5,
  radius: 104 + ((i * 29) % 40),
  speed: 0.00012 + ((i * 11) % 5) * 0.00005,
  size: 0.8 + ((i * 5) % 3) * 0.35,
  phase: i * 1.3,
}));

/* دو مدار بیضی، هر کدام با یک نقطه‌ی نورانی */
const ORBITS = [
  { rx: 150, ry: 44, tilt: -0.5, speed: 0.00055, phase: 0.4 },
  { rx: 158, ry: 38, tilt: 0.42, speed: -0.00042, phase: 2.2 },
];

const SPECTRUM_BARS = 48;

const TAU_VALUE = Math.PI * 2;

function drawDot(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: RGB,
  r: number
) {
  const glow = g.createRadialGradient(x, y, 0, x, y, r * 4.5);

  glow.addColorStop(0, rgba(color, 0.85));
  glow.addColorStop(1, rgba(color, 0));

  g.fillStyle = glow;
  g.beginPath();
  g.arc(x, y, r * 4.5, 0, TAU_VALUE);
  g.fill();

  g.fillStyle = "rgba(255,255,255,0.96)";
  g.beginPath();
  g.arc(x, y, r * 0.6, 0, TAU_VALUE);
  g.fill();
}

function drawOrb(g: CanvasRenderingContext2D, f: OrbFrame) {
  const { t, status: st, lvl, rot, colors, freq } = f;

  const S = CANVAS_SIZE;
  const cx = S / 2;
  const cy = S / 2 - 10;
  const TAU = TAU_VALUE;

  const c0 = colors[0];
  const c1 = colors[1];
  const c2 = colors[2];

  const R = 60 * (1 + lvl * 0.07);
  const ringR = R + 24 + lvl * 5;
  const busy = st === "thinking" || st === "connecting";

  g.clearRect(0, 0, S, S);
  g.globalCompositeOperation = "source-over";
  g.globalAlpha = 1;

  /* ---- هاله‌ی نرم پشت کره ---- */
  const halo = g.createRadialGradient(cx, cy, R * 0.8, cx, cy, S * 0.5);
  halo.addColorStop(0, rgba(c1, 0.2));
  halo.addColorStop(0.55, rgba(c0, 0.05));
  halo.addColorStop(1, rgba(c0, 0));
  g.fillStyle = halo;
  g.fillRect(0, 0, S, S);

  /* ---- ستون نور و پایه‌ی درخشان زیر کره ---- */
  const baseY = cy + R + 58;

  g.save();
  g.translate(cx, cy + R * 0.95);
  g.scale(0.42, 1.5);
  const beam = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.1);
  beam.addColorStop(0, rgba(c2, 0.34));
  beam.addColorStop(1, rgba(c2, 0));
  g.fillStyle = beam;
  g.beginPath();
  g.arc(0, 0, R * 1.1, 0, TAU_VALUE);
  g.fill();
  g.restore();

  g.save();
  g.translate(cx, baseY);
  g.scale(1, 0.2);

  const pool = g.createRadialGradient(0, 0, 0, 0, 0, R * 1.8);
  pool.addColorStop(0, rgba(c2, 0.7));
  pool.addColorStop(0.4, rgba(c1, 0.28));
  pool.addColorStop(1, rgba(c1, 0));

  g.fillStyle = pool;
  g.beginPath();
  g.arc(0, 0, R * 1.8, 0, TAU);
  g.fill();
  g.restore();

  /* ---- حلقه‌های باریک و چرخان ---- */
  g.lineWidth = 1;
  g.strokeStyle = rgba(c0, 0.26);
  g.beginPath();
  g.arc(cx, cy, ringR, 0, TAU);
  g.stroke();

  g.save();
  g.translate(cx, cy);
  g.rotate(rot * 1.8);
  g.setLineDash([1.5, 6]);
  g.strokeStyle = rgba(c2, 0.6);
  g.lineWidth = 1.4;
  g.beginPath();
  g.arc(0, 0, ringR + 10, 0, TAU);
  g.stroke();
  g.setLineDash([]);
  g.restore();

  g.save();
  g.translate(cx, cy);
  g.rotate(-rot * 1.1 + (busy ? t / 900 : 0));
  g.strokeStyle = rgba(c1, 0.7);
  g.lineWidth = 2;
  g.lineCap = "round";
  for (let k = 0; k < 3; k++) {
    const a0 = (k * TAU) / 3;
    g.beginPath();
    g.arc(0, 0, ringR + 20, a0, a0 + 0.5);
    g.stroke();
  }
  g.restore();
  g.lineCap = "butt";

  /* ---- بخش پشت مدارها (پشت کره) ---- */
  for (let i = 0; i < ORBITS.length; i++) {
    const o = ORBITS[i];
    const color = i === 0 ? c1 : c2;

    g.save();
    g.translate(cx, cy);
    g.rotate(o.tilt);
    g.lineWidth = 1;
    g.strokeStyle = rgba(color, 0.3);
    g.beginPath();
    g.ellipse(0, 0, o.rx, o.ry, 0, Math.PI, TAU);
    g.stroke();
    g.restore();
  }

  /* ---- ذره‌های آرام اطراف ---- */
  for (const p of PARTICLES) {
    const a = p.angle + t * p.speed;
    const r = p.radius * (1 + lvl * 0.04);
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 0.6;
    const alpha = 0.22 + 0.2 * Math.sin(t * 0.002 + p.phase);

    g.fillStyle = rgba(c0, alpha);
    g.beginPath();
    g.arc(x, y, p.size * (1 + lvl * 0.5), 0, TAU);
    g.fill();
  }

  /* ---- نوارهای صوتی (فقط وقتی گوش می‌دیم) ---- */
  if (freq && freq.length > 0 && st === "listening") {
    g.lineCap = "round";
    g.lineWidth = 2.2;

    for (let i = 0; i < SPECTRUM_BARS; i++) {
      const v =
        freq[
          Math.floor((i / SPECTRUM_BARS) * freq.length)
        ] / 255;

      const a = (i / SPECTRUM_BARS) * TAU - Math.PI / 2;
      const r0 = ringR + 30;
      const len = 3 + v * 16;

      g.strokeStyle = rgba(c2, 0.35 + v * 0.5);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      g.lineTo(
        cx + Math.cos(a) * (r0 + len),
        cy + Math.sin(a) * (r0 + len)
      );
      g.stroke();
    }

    g.lineCap = "butt";
  }

  /* ---- کره‌ی شیشه‌ای ---- */
  const body = g.createRadialGradient(
    cx - R * 0.35,
    cy - R * 0.4,
    R * 0.1,
    cx,
    cy,
    R
  );
  body.addColorStop(0, "rgba(150,130,255,0.95)");
  body.addColorStop(0.45, "rgba(78,56,190,0.93)");
  body.addColorStop(1, "rgba(24,16,70,0.97)");

  g.fillStyle = body;
  g.beginPath();
  g.arc(cx, cy, R, 0, TAU);
  g.fill();

  g.save();
  g.beginPath();
  g.arc(cx, cy, R, 0, TAU);
  g.clip();

  const liquid = g.createRadialGradient(
    cx,
    cy + R * 0.35,
    0,
    cx,
    cy + R * 0.35,
    R * 1.1
  );
  liquid.addColorStop(0, rgba(c1, 0.55));
  liquid.addColorStop(1, rgba(c1, 0));
  g.fillStyle = liquid;
  g.fillRect(cx - R, cy - R, R * 2, R * 2);

  const spec = g.createRadialGradient(
    cx - R * 0.42,
    cy - R * 0.5,
    0,
    cx - R * 0.42,
    cy - R * 0.5,
    R * 0.7
  );
  spec.addColorStop(0, "rgba(255,255,255,0.55)");
  spec.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = spec;
  g.fillRect(cx - R, cy - R, R * 2, R * 2);
  g.restore();

  g.strokeStyle = "rgba(255,255,255,0.5)";
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(cx, cy, R - 0.6, 0, TAU);
  g.stroke();

  /* ---- حرف M در مرکز ---- */
  g.save();
  g.shadowColor = rgba(c1, 0.9);
  g.shadowBlur = 16;
  g.fillStyle = "rgba(255,255,255,0.95)";
  g.font = `500 ${Math.round(R * 0.9)}px "Inter", "Helvetica Neue", Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("M", cx, cy + 2);
  g.restore();

  /* ---- بخش جلوی مدارها و نقطه‌ها (روی کره) ---- */
  for (let i = 0; i < ORBITS.length; i++) {
    const o = ORBITS[i];
    const color = i === 0 ? c1 : c2;
    const a = o.phase + t * o.speed;

    const px = Math.cos(a) * o.rx;
    const py = Math.sin(a) * o.ry;
    const ca = Math.cos(o.tilt);
    const sa = Math.sin(o.tilt);

    g.save();
    g.translate(cx, cy);
    g.rotate(o.tilt);
    g.lineWidth = 1;
    g.strokeStyle = rgba(color, 0.42);
    g.beginPath();
    g.ellipse(0, 0, o.rx, o.ry, 0, 0, Math.PI);
    g.stroke();
    g.restore();

    if (py > 0) {
      drawDot(g, cx + px * ca - py * sa, cy + px * sa + py * ca, color, 2.2);
    }
  }

  for (let i = 0; i < ORBITS.length; i++) {
    const o = ORBITS[i];
    const color = i === 0 ? c1 : c2;
    const a = o.phase + t * o.speed;

    const px = Math.cos(a) * o.rx;
    const py = Math.sin(a) * o.ry;

    if (py <= 0) {
      const ca = Math.cos(o.tilt);
      const sa = Math.sin(o.tilt);
      drawDot(g, cx + px * ca - py * sa, cy + px * sa + py * ca, color, 2.2);
    }
  }
}

/* =========================================================
   ICONS
========================================================= */

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="9"
        y="3"
        width="6"
        height="11"
        rx="3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <path
        d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MicOffIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M15 9.3V6a3 3 0 0 0-5.9-.8M9 9v2a3 3 0 0 0 4.6 2.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      <path
        d="M5.5 11.5a6.5 6.5 0 0 0 10.4 5.2M18.5 11.5c0 .8-.1 1.5-.4 2.2M12 18v3M4 4l16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
      />
      <path
        d="M3 12h18M12 3c2.6 2.4 4 5.5 4 9s-1.4 6.6-4 9c-2.6-2.4-4-5.5-4-9s1.4-6.6 4-9z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </svg>
  );
}

function EndIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M6 6l12 12M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* =========================================================
   COMPONENT
========================================================= */

export default function LiveVoice({
  history,
  onTurn,
  onClose,
}: LiveVoiceProps) {
  const [status, setStatus] = useState<Status>("connecting");
  const [muted, setMuted] = useState(false);
  const [closing, setClosing] = useState(false);
  const [userText, setUserText] = useState("");
  const [aiText, setAiText] = useState("");
  const [notice, setNotice] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [needTap, setNeedTap] = useState(false);
  const [lineIndex, setLineIndex] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [lang, setLang] = useState<LangMode>("auto");

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const statusRef = useRef<Status>("connecting");
  const mutedRef = useRef(false);
  const closingRef = useRef(false);
  const langRef = useRef<LangMode>("auto");

  const historyRef = useRef<LiveHistoryItem[]>(
    history.slice(-HISTORY_LIMIT)
  );

  const onTurnRef = useRef(onTurn);
  const onCloseRef = useRef(onClose);

  const actionsRef = useRef({
    orbTap: () => {},
    toggleMute: () => {},
    retry: () => {},
    shutdown: () => {},
  });

  useEffect(() => {
    onTurnRef.current = onTurn;
    onCloseRef.current = onClose;
  });

  /* ---------- فونت وزیرمتن (خوانا و مدرن برای فارسی) ---------- */

  useEffect(() => {
    const id = "lv-vazirmatn-font";

    if (document.getElementById(id)) {
      return;
    }

    const link = document.createElement("link");
    link.id = id;
    link.rel = "stylesheet";
    link.href =
      "https://cdn.jsdelivr.net/gh/rastikerdar/vazirmatn@v33.003/Vazirmatn-font-face.css";

    document.head.appendChild(link);
  }, []);

  /* ---------- زمان مکالمه ---------- */

  const timerPaused =
    status === "connecting" || status === "error";

  useEffect(() => {
    if (timerPaused) {
      return;
    }

    const id = window.setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);

    return () => {
      window.clearInterval(id);
    };
  }, [timerPaused]);

  /* ---------- جمله‌های انگیزشی در حالت گوش دادن ---------- */

  useEffect(() => {
    if (status !== "listening") {
      return;
    }

    const id = window.setInterval(() => {
      setLineIndex((i) => (i + 1) % IDLE_LINES.length);
    }, 4500);

    return () => {
      window.clearInterval(id);
    };
  }, [status]);

  /* ---------- اسکرول خودکار متن ---------- */

  useEffect(() => {
    const el = captionRef.current;

    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [aiText, userText]);

  /* =======================================================
     MAIN ENGINE
  ======================================================= */

  useEffect(() => {
    let disposed = false;
    let raf = 0;
    let frame = 0;

    let stream: MediaStream | null = null;
    let micAnalyser: AnalyserNode | null = null;
    let micSource: MediaStreamAudioSourceNode | null = null;
    let timeBuf = new Uint8Array(0);
    let freqBuf = new Uint8Array(0);

    let recorder: MediaRecorder | null = null;
    let chunks: Blob[] = [];
    const recorderMime = pickRecorderMime();

    let wakeLock: { release: () => Promise<void> } | null = null;

    let turnId = 0;
    let abortCtrl: AbortController | null = null;
    let ttsFailures = 0;
    let langHint = "";
    let quotaNotified = false;
    let playSeq = 0;
    let stopCurrent: (() => void) | null = null;
    let tapPlay: (() => void) | null = null;
    let envelope: Float32Array | null = null;
    let synthSpeaking = false;
    let noticeTimer = 0;

    /* VAD */
    let noise = 0.01;
    let calibFrames = 0;
    let calibSum = 0;
    let threshold = 0.03;
    let loudFrames = 0;
    let speaking = false;
    let speechStart = 0;
    let lastVoice = 0;
    let listenStart = 0;
    let micLevel = 0;

    /* Visuals */
    let lvl = 0;
    let rot = 0;
    const colors: RGB[] = PALETTES.connecting.map(
      (c) => [c[0], c[1], c[2]] as RGB
    );

    /* ---------- Audio context (ساخته می‌شود در همان لحظه‌ی لمس) ---------- */

    const AudioCtor: typeof AudioContext =
      window.AudioContext ||
      (
        window as unknown as {
          webkitAudioContext: typeof AudioContext;
        }
      ).webkitAudioContext;

    const actx = new AudioCtor();

    void actx.resume().catch(() => undefined);

    /* ---------- Audio element برای پخش صدای هوش مصنوعی ---------- */

    const audio = new Audio();
    audio.preload = "auto";
    audio.setAttribute("playsinline", "true");
    audioRef.current = audio;

    /*
      پخش یک صدای خالی برای باز شدن قفل پخش صدا در مرورگرها (به‌خصوص iOS)
    */
    audio.src = SILENT_WAV;
    void audio.play().catch(() => undefined);

    /* ---------- State helpers ---------- */

    function setStatusSafe(next: Status) {
      statusRef.current = next;

      if (!disposed) {
        setStatus(next);
      }
    }

    function showNotice(message: string) {
      if (disposed) {
        return;
      }

      setNotice(message);

      window.clearTimeout(noticeTimer);

      noticeTimer = window.setTimeout(() => {
        setNotice("");
      }, 3800);
    }

    /* ---------- Wake lock ---------- */

    try {
      const wl = (
        navigator as unknown as {
          wakeLock?: {
            request: (
              type: "screen"
            ) => Promise<{ release: () => Promise<void> }>;
          };
        }
      ).wakeLock;

      if (wl) {
        wl.request("screen")
          .then((lock) => {
            if (disposed) {
              void lock.release().catch(() => undefined);
            } else {
              wakeLock = lock;
            }
          })
          .catch(() => undefined);
      }
    } catch {
      // ignore
    }

    /* =====================================================
       RECORDER
    ===================================================== */

    function startRecorder(): boolean {
      if (!stream) {
        return false;
      }

      try {
        chunks = [];

        const rec = recorderMime
          ? new MediaRecorder(stream, { mimeType: recorderMime })
          : new MediaRecorder(stream);

        rec.ondataavailable = (event: BlobEvent) => {
          if (event.data && event.data.size > 0) {
            chunks.push(event.data);
          }
        };

        rec.start(200);
        recorder = rec;

        return true;
      } catch (error) {
        console.error("RECORDER_START_ERROR:", error);
        return false;
      }
    }

    function discardRecorder() {
      const rec = recorder;
      recorder = null;

      if (rec) {
        rec.onstop = null;
        rec.ondataavailable = null;

        try {
          if (rec.state !== "inactive") {
            rec.stop();
          }
        } catch {
          // ignore
        }
      }

      chunks = [];
    }

    function resetVad() {
      speaking = false;
      loudFrames = 0;
      listenStart = performance.now();
    }

    function beginListening() {
      if (disposed || !stream) {
        return;
      }

      discardRecorder();
      resetVad();

      if (!startRecorder()) {
        fatal(
          "ضبط صدا روی این مرورگر پشتیبانی نمی‌شود. مرورگر Chrome یا Safari جدید رو امتحان کن."
        );
        return;
      }

      setStatusSafe("listening");
    }

    function endUtterance() {
      const rec = recorder;
      recorder = null;

      if (!rec) {
        beginListening();
        return;
      }

      setStatusSafe("thinking");
      speaking = false;
      loudFrames = 0;

      rec.onstop = () => {
        const type = rec.mimeType || recorderMime || "audio/webm";
        const blob = new Blob(chunks, { type });
        chunks = [];

        void runTurn(blob);
      };

      try {
        rec.stop();
      } catch {
        beginListening();
      }
    }

    function finishSpeech() {
      const duration = lastVoice - speechStart;

      speaking = false;
      loudFrames = 0;

      if (duration < MIN_SPEECH_MS) {
        beginListening();
        return;
      }

      endUtterance();
    }

    /* =====================================================
       MIC ANALYSIS + VAD
    ===================================================== */

    function processMic() {
      if (!micAnalyser) {
        return;
      }

      micAnalyser.getByteTimeDomainData(timeBuf);
      micAnalyser.getByteFrequencyData(freqBuf);

      let sum = 0;

      for (let i = 0; i < timeBuf.length; i++) {
        const x = (timeBuf[i] - 128) / 128;
        sum += x * x;
      }

      const rms = Math.sqrt(sum / timeBuf.length);

      if (mutedRef.current) {
        micLevel *= 0.9;
        return;
      }

      const now = performance.now();

      if (calibFrames < 20) {
        calibSum += rms;
        calibFrames += 1;
        noise = Math.min(0.025, calibSum / calibFrames);
      }

      threshold = Math.max(0.022, noise * 2.6 + 0.012);

      const loud = rms > threshold;

      if (!loud && !speaking) {
        noise = Math.min(0.025, noise * 0.99 + rms * 0.01);
      }

      micLevel = clamp((rms - noise) / 0.16, 0, 1);

      if (loud) {
        loudFrames += 1;
      } else {
        loudFrames = 0;
      }

      if (!speaking) {
        if (loudFrames >= 2) {
          speaking = true;
          speechStart = now - 70;
          lastVoice = now;
        } else if (now - listenStart > NO_SPEECH_RESET_MS) {
          beginListening();
        }

        return;
      }

      if (loud) {
        lastVoice = now;
      }

      if (
        now - lastVoice > SILENCE_END_MS ||
        now - speechStart > MAX_UTTERANCE_MS
      ) {
        finishSpeech();
      }
    }

    /* =====================================================
       TTS + PLAYBACK
    ===================================================== */

    async function fetchTts(
      text: string,
      signal: AbortSignal
    ): Promise<TtsItem> {
      if (ttsFailures >= 2) {
        return { text, blob: null };
      }

      try {
        const payload: {
          text: string;
          modelId?: string;
          lang?: string;
        } = { text };

        const ttsModel = pickTtsModel(text);

        if (ttsModel) {
          payload.modelId = ttsModel;
        }

        const ttsLang = guessTtsLang(text, langHint);

        if (ttsLang) {
          payload.lang = ttsLang;
        }

        const response = await fetch("/api/voice", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
          signal,
        });

        if (!response.ok) {
          if (
            (response.status === 401 ||
              response.status === 402 ||
              response.status === 429) &&
            !quotaNotified
          ) {
            quotaNotified = true;

            showNotice(
              "سرویس صدای هوش مصنوعی در دسترس نیست (احتمالاً اعتبار ماهانه تموم شده). جواب‌ها فقط نوشته می‌شن."
            );
          }

          throw new Error(`TTS ${response.status}`);
        }

        const blob = await response.blob();

        if (blob.size < 200) {
          throw new Error("TTS empty");
        }

        ttsFailures = 0;

        return { text, blob };
      } catch (error) {
        if (!signal.aborted) {
          ttsFailures += 1;
          console.error("LIVE_TTS_ERROR:", error);
        }

        return { text, blob: null };
      }
    }

    async function computeEnvelope(
      blob: Blob
    ): Promise<Float32Array | null> {
      try {
        const buffer = await blob.arrayBuffer();
        const decoded = await actx.decodeAudioData(buffer);
        const channel = decoded.getChannelData(0);

        const hop = Math.max(
          1,
          Math.floor(decoded.sampleRate / ENVELOPE_FPS)
        );

        const count = Math.ceil(channel.length / hop);
        const env = new Float32Array(count);

        let max = 0.0001;

        for (let i = 0; i < count; i++) {
          const from = i * hop;
          const to = Math.min(channel.length, from + hop);

          let sum = 0;
          let n = 0;

          for (let j = from; j < to; j += 2) {
            sum += channel[j] * channel[j];
            n += 1;
          }

          const value = n ? Math.sqrt(sum / n) : 0;
          env[i] = value;

          if (value > max) {
            max = value;
          }
        }

        for (let i = 0; i < count; i++) {
          env[i] = Math.min(1, env[i] / (max * 0.85));
        }

        return env;
      } catch {
        return null;
      }
    }

    function playBlob(blob: Blob): Promise<void> {
      return new Promise<void>((resolve) => {
        const url = URL.createObjectURL(blob);
        const myPlay = ++playSeq;
        let finished = false;

        envelope = null;

        const finish = () => {
          if (finished) {
            return;
          }

          finished = true;
          audio.onended = null;
          audio.onerror = null;

          try {
            audio.pause();
          } catch {
            // ignore
          }

          URL.revokeObjectURL(url);

          if (stopCurrent === finish) {
            stopCurrent = null;
          }

          tapPlay = null;
          envelope = null;

          if (!disposed) {
            setNeedTap(false);
          }

          resolve();
        };

        stopCurrent = finish;

        audio.onended = finish;
        audio.onerror = finish;
        audio.src = url;

        void computeEnvelope(blob).then((env) => {
          if (myPlay === playSeq && !finished) {
            envelope = env;
          }
        });

        audio.play().catch((error: unknown) => {
          const name =
            error instanceof Error ? error.name : "";

          if (name === "NotAllowedError") {
            tapPlay = () => {
              audio
                .play()
                .then(() => {
                  if (!disposed) {
                    setNeedTap(false);
                  }
                })
                .catch(finish);
            };

            if (!disposed) {
              setNeedTap(true);
            }
          } else {
            finish();
          }
        });
      });
    }

    /*
      اگر ElevenLabs جواب نداد، از صدای خود مرورگر استفاده می‌شود
      (اگر صدای فارسی داشته باشد). در غیر این صورت متن فقط نمایش داده می‌شود.
    */
    function speakFallback(text: string): Promise<void> {
      return new Promise<void>((resolve) => {
        let done = false;
        let timer = 0;

        const finish = () => {
          if (done) {
            return;
          }

          done = true;
          window.clearTimeout(timer);
          synthSpeaking = false;

          if (stopCurrent === finish) {
            stopCurrent = null;
          }

          resolve();
        };

        stopCurrent = finish;
        synthSpeaking = true;

        const synth = window.speechSynthesis;

        const arabicScript = /[\u0600-\u06FF]/.test(text);

        const voice =
          synth && arabicScript
            ? synth
                .getVoices()
                .find((v) => /^(fa|ar)/i.test(v.lang))
            : undefined;

        if (!synth || (arabicScript && !voice)) {
          timer = window.setTimeout(
            finish,
            Math.min(7000, 700 + text.length * 55)
          );
          return;
        }

        const utterance = new SpeechSynthesisUtterance(text);

        if (voice) {
          utterance.voice = voice;
          utterance.lang = voice.lang;
        }

        utterance.onend = finish;
        utterance.onerror = finish;

        timer = window.setTimeout(finish, 60000);

        try {
          synth.speak(utterance);
        } catch {
          finish();
        }
      });
    }

    async function playItem(item: TtsItem) {
      setStatusSafe("speaking");

      if (item.blob) {
        await playBlob(item.blob);
      } else {
        await speakFallback(item.text);
      }
    }

    /* =====================================================
       ONE FULL TURN: STT → CHAT → TTS
    ===================================================== */

    async function runTurn(blob: Blob) {
      const myTurn = ++turnId;
      const ctrl = new AbortController();
      abortCtrl = ctrl;

      const alive = () => !disposed && turnId === myTurn;

      let heardText = "";
      let fullText = "";
      let recorded = false;

      const record = () => {
        if (recorded) {
          return;
        }

        recorded = true;

        const reply = cleanForSpeech(fullText);

        if (heardText && reply) {
          historyRef.current = [
            ...historyRef.current,
            { role: "user" as const, content: heardText },
            { role: "assistant" as const, content: reply },
          ].slice(-HISTORY_LIMIT);

          onTurnRef.current(heardText, reply);
        }
      };

      try {
        /* ---------- 1) صدا → متن ---------- */

        const sttResponse = await fetch(`/api/live?lang=${langRef.current}`, {
          method: "POST",
          headers: {
            "Content-Type": blob.type || "audio/webm",
          },
          body: blob,
          signal: ctrl.signal,
        });

        const sttData = (await sttResponse
          .json()
          .catch(() => null)) as {
          transcript?: string;
          language?: string;
          error?: string;
        } | null;

        if (!alive()) {
          return;
        }

        if (!sttResponse.ok) {
          throw new Error(
            sttData?.error || "تشخیص صدا انجام نشد."
          );
        }

        heardText = (sttData?.transcript || "").trim();

        if (sttData && typeof sttData.language === "string") {
          const detected = sttData.language
            .trim()
            .toLowerCase()
            .split(/[-_]/)[0];

          if (detected) {
            langHint = detected;
          }
        }

        if (heardText.length < 2) {
          beginListening();
          return;
        }

        setUserText(heardText);
        setAiText("");

        /* ---------- 2) متن → جواب هوش مصنوعی ---------- */

        const chatResponse = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: ctrl.signal,
          body: JSON.stringify({
            message: VOICE_PREFIX + heardText,
            history: historyRef.current,
            image: null,
          }),
        });

        if (!chatResponse.ok) {
          let message = "سرویس هوش مصنوعی در دسترس نیست.";

          try {
            const data = await chatResponse.json();

            if (data && typeof data.error === "string") {
              message = data.error;
            }
          } catch {
            // ignore
          }

          throw new Error(message);
        }

        if (!chatResponse.body) {
          throw new Error("پاسخی از سرویس دریافت نشد.");
        }

        /* ---------- 3) جواب → صدا (جمله به جمله) ---------- */

        const items: Promise<TtsItem>[] = [];
        let pending = "";
        let finished = false;
        let started = false;
        let playerPromise: Promise<void> = Promise.resolve();

        const runPlayer = async () => {
          let index = 0;

          while (alive()) {
            if (index < items.length) {
              const item = await items[index];
              index += 1;

              if (!alive()) {
                return;
              }

              await playItem(item);
            } else if (finished) {
              return;
            } else {
              await sleep(40);
            }
          }
        };

        /*
          تمام جواب جمله به جمله با صدا خوانده می‌شود
        */
        const enqueue = (raw: string) => {
          const clean = cleanForSpeech(raw);

          if (!clean) {
            return;
          }

          items.push(fetchTts(clean, ctrl.signal));

          if (!started) {
            started = true;
            playerPromise = runPlayer();
          }
        };

        const reader = chatResponse.body.getReader();
        const decoder = new TextDecoder("utf-8");

        while (true) {
          const { value, done } = await reader.read();

          if (done) {
            break;
          }

          if (!alive()) {
            try {
              await reader.cancel();
            } catch {
              // ignore
            }

            break;
          }

          if (!value) {
            continue;
          }

          const chunk = decoder.decode(value, { stream: true });

          if (!chunk) {
            continue;
          }

          fullText += chunk;
          pending += chunk;

          setAiText(cleanForSpeech(fullText));

          for (;;) {
            const taken = takeSentences(
              pending,
              items.length === 0 ? 14 : 45
            );

            if (!taken.ready) {
              break;
            }

            enqueue(taken.ready);
            pending = taken.rest;
          }
        }

        if (alive() && pending.trim()) {
          enqueue(pending);
          pending = "";
        }

        finished = true;

        await playerPromise;

        if (!alive()) {
          return;
        }

        if (!cleanForSpeech(fullText)) {
          showNotice("جوابی دریافت نشد. دوباره بگو.");
        }

        record();
        beginListening();
      } catch (error) {
        if (!alive()) {
          return;
        }

        console.error("LIVE_TURN_ERROR:", error);

        const raw = error instanceof Error ? error.message : "";

        const message = /failed to fetch|network|load failed/i.test(
          raw
        )
          ? "ارتباط با سرور برقرار نشد. اینترنتت رو چک کن."
          : raw || "یه مشکلی پیش اومد. دوباره امتحان کن.";

        showNotice(message);
        beginListening();
      } finally {
        record();

        if (abortCtrl === ctrl) {
          abortCtrl = null;
        }
      }
    }

    /* =====================================================
       ACTIONS
    ===================================================== */

    function interrupt() {
      turnId += 1;

      if (abortCtrl) {
        abortCtrl.abort();
        abortCtrl = null;
      }

      if (stopCurrent) {
        stopCurrent();
      }

      try {
        audio.pause();
      } catch {
        // ignore
      }

      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }

      synthSpeaking = false;
      envelope = null;
      tapPlay = null;

      if (!disposed) {
        setNeedTap(false);
      }
    }

    function orbTap() {
      void actx.resume().catch(() => undefined);

      if (tapPlay) {
        const play = tapPlay;
        tapPlay = null;
        play();
        return;
      }

      const current = statusRef.current;

      if (current === "speaking" || current === "thinking") {
        interrupt();
        beginListening();
        return;
      }

      if (current === "listening" && speaking) {
        finishSpeech();
      }
    }

    function toggleMute() {
      const next = !mutedRef.current;
      mutedRef.current = next;

      if (!disposed) {
        setMuted(next);
      }

      if (stream) {
        stream.getAudioTracks().forEach((track) => {
          track.enabled = !next;
        });
      }

      speaking = false;
      loudFrames = 0;
      listenStart = performance.now();
    }

    function releaseMic() {
      discardRecorder();

      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
        stream = null;
      }

      if (micSource) {
        try {
          micSource.disconnect();
        } catch {
          // ignore
        }

        micSource = null;
      }

      micAnalyser = null;
    }

    function fatal(message: string) {
      releaseMic();
      interrupt();

      if (!disposed) {
        setErrorMsg(message);
      }

      setStatusSafe("error");
    }

    function shutdown() {
      if (disposed) {
        return;
      }

      interrupt();
      disposed = true;

      releaseMic();

      window.clearTimeout(noticeTimer);

      try {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      } catch {
        // ignore
      }

      if (wakeLock) {
        void wakeLock.release().catch(() => undefined);
        wakeLock = null;
      }
    }

    /* =====================================================
       INIT (میکروفون)
    ===================================================== */

    async function init() {
      setStatusSafe("connecting");

      if (!disposed) {
        setErrorMsg("");
      }

      try {
        if (
          !navigator.mediaDevices ||
          typeof navigator.mediaDevices.getUserMedia !== "function"
        ) {
          throw new Error("NO_MEDIA");
        }

        if (typeof MediaRecorder === "undefined") {
          throw new Error("NO_RECORDER");
        }

        const media = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });

        if (disposed) {
          media.getTracks().forEach((track) => track.stop());
          return;
        }

        stream = media;

        if (mutedRef.current) {
          media.getAudioTracks().forEach((track) => {
            track.enabled = false;
          });
        }

        void actx.resume().catch(() => undefined);

        micSource = actx.createMediaStreamSource(media);

        const analyser = actx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.6;

        micSource.connect(analyser);

        micAnalyser = analyser;
        timeBuf = new Uint8Array(analyser.fftSize);
        freqBuf = new Uint8Array(analyser.frequencyBinCount);

        calibFrames = 0;
        calibSum = 0;

        await sleep(900);

        if (disposed) {
          return;
        }

        beginListening();
      } catch (error) {
        console.error("LIVE_INIT_ERROR:", error);

        const name =
          error instanceof Error ? error.name : "";

        const text = error instanceof Error ? error.message : "";

        if (
          name === "NotAllowedError" ||
          name === "SecurityError"
        ) {
          fatal(
            "دسترسی به میکروفون داده نشد. از تنظیمات مرورگر، اجازه‌ی میکروفون رو برای این سایت فعال کن و دوباره امتحان کن."
          );
        } else if (
          name === "NotFoundError" ||
          name === "OverconstrainedError"
        ) {
          fatal("میکروفونی روی دستگاهت پیدا نشد.");
        } else if (text === "NO_MEDIA") {
          fatal(
            "این مرورگر به میکروفون دسترسی نمی‌ده. سایت باید با HTTPS باز بشه."
          );
        } else if (text === "NO_RECORDER") {
          fatal(
            "ضبط صدا روی این مرورگر پشتیبانی نمی‌شود. Chrome یا Safari جدید رو امتحان کن."
          );
        } else {
          fatal("راه‌اندازی میکروفون انجام نشد. دوباره امتحان کن.");
        }
      }
    }

    actionsRef.current = {
      orbTap,
      toggleMute,
      retry: () => {
        void init();
      },
      shutdown,
    };

    /* =====================================================
       CANVAS DRAWING
    ===================================================== */

    const canvas = canvasRef.current;
    const g = canvas ? canvas.getContext("2d") : null;

    if (canvas && g) {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

      canvas.width = Math.round(CANVAS_SIZE * dpr);
      canvas.height = Math.round(CANVAS_SIZE * dpr);

      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function aiLevel(t: number): number {
      if (synthSpeaking) {
        return (
          0.34 +
          0.26 * Math.sin(t / 110) * Math.sin(t / 330)
        );
      }

      if (audio.paused) {
        return 0.05;
      }

      if (envelope && envelope.length > 0) {
        const index = Math.min(
          envelope.length - 1,
          Math.floor(audio.currentTime * ENVELOPE_FPS)
        );

        return envelope[index] || 0;
      }

      return (
        0.34 + 0.26 * Math.sin(t / 110) * Math.sin(t / 330)
      );
    }

    function draw(t: number) {
      if (!g) {
        return;
      }

      const st = statusRef.current;
      const target = PALETTES[st];

      for (let k = 0; k < 3; k++) {
        for (let j = 0; j < 3; j++) {
          colors[k][j] += (target[k][j] - colors[k][j]) * 0.06;
        }
      }

      let tgt = 0.04;

      if (st === "listening") {
        tgt = mutedRef.current ? 0.02 : micLevel;
      } else if (st === "speaking") {
        tgt = aiLevel(t);
      } else if (st === "thinking") {
        tgt = 0.16 + 0.07 * Math.sin(t / 240);
      } else if (st === "connecting") {
        tgt = 0.1 + 0.05 * Math.sin(t / 300);
      }

      lvl += (tgt - lvl) * (tgt > lvl ? 0.35 : 0.12);
      rot += 0.003 + lvl * 0.01;

      drawOrb(g, {
        t,
        status: st,
        lvl,
        rot,
        colors,
        freq:
          st === "listening" &&
          !mutedRef.current &&
          freqBuf.length > 0
            ? freqBuf
            : null,
      });
    }

    function loop(t: number) {
      raf = requestAnimationFrame(loop);
      frame += 1;

      if (frame % 45 === 0 && actx.state === "suspended") {
        void actx.resume().catch(() => undefined);
      }

      draw(t);
    }

    raf = requestAnimationFrame(loop);

    /*
      تشخیص صحبت جدا از انیمیشن اجرا می‌شود
      تا حتی روی گوشی‌های ضعیف هم دقیق کار کند.
    */
    const vadTimer = window.setInterval(() => {
      if (micAnalyser && statusRef.current === "listening") {
        processMic();
      } else {
        micLevel *= 0.85;
      }
    }, 30);

    void init();

    return () => {
      shutdown();
      window.clearInterval(vadTimer);
      cancelAnimationFrame(raf);
      void actx.close().catch(() => undefined);
    };
  }, []);

  /* =======================================================
     UI
  ======================================================= */

  function requestClose() {
    if (closingRef.current) {
      return;
    }

    closingRef.current = true;
    setClosing(true);

    actionsRef.current.shutdown();

    window.setTimeout(() => {
      onCloseRef.current();
    }, 430);
  }

  function cycleLang() {
    const next =
      LANG_ORDER[
        (LANG_ORDER.indexOf(langRef.current) + 1) % LANG_ORDER.length
      ];

    langRef.current = next;
    setLang(next);
  }

  let hint = "";

  if (status === "listening") {
    hint = muted
      ? "میکروفون بی‌صداست"
      : IDLE_LINES[lineIndex % IDLE_LINES.length];
  } else if (status === "thinking") {
    hint = "یه لحظه...";
  } else if (status === "speaking") {
    hint = "برای قطع کردن، روی دایره بزن";
  } else if (status === "connecting") {
    hint = "میکروفون در حال روشن شدنه";
  }

  if (needTap) {
    hint = "برای شنیدن پاسخ، روی دایره بزن";
  }

  return (
    <div
      className={`lv-root st-${status}${closing ? " closing" : ""}`}
      role="region"
      aria-label="مکالمه‌ی صوتی زنده"
      aria-label="مکالمه‌ی صوتی زنده"
    >
      <div className="lv-grip" aria-hidden="true" />

      <header className="lv-top">
        <div className="lv-badge">
          <i className="lv-dot" />
          <span>مکالمه‌ی زنده</span>
        </div>

        <div className="lv-brand" dir="ltr">
          MOBIXA
        </div>

        <div className="lv-time" dir="ltr">
          {formatTime(seconds)}
        </div>
      </header>

      <main className="lv-stage">
        <button
          type="button"
          className="lv-orb"
          onClick={() => actionsRef.current.orbTap()}
          aria-label="دایره‌ی مکالمه؛ برای قطع کردن صحبت یا ارسال سریع لمس کن"
          disabled={status === "error"}
        >
          <canvas ref={canvasRef} />
        </button>

        {status === "error" ? (
          <div className="lv-error">
            <p>{errorMsg}</p>

            <button
              type="button"
              className="lv-retry"
              onClick={() => actionsRef.current.retry()}
            >
              تلاش دوباره
            </button>
          </div>
        ) : (
          <>
            <div className="lv-status" key={status} aria-live="polite">
              {STATUS_LABELS[status]}
            </div>

            <div className="lv-hint" key={hint}>
              {hint}
            </div>
          </>
        )}

        {(userText || aiText) && status !== "error" && (
          <div className="lv-captions" ref={captionRef}>
            {userText && (
              <div className="lv-card lv-card-user">
                <span className="lv-who">تو</span>
                <p dir="auto">{userText}</p>
              </div>
            )}

            {aiText && (
              <div className="lv-card lv-card-ai">
                <span className="lv-who">✦ موبیکسا</span>
                <p dir="auto">{aiText}</p>
              </div>
            )}
          </div>
        )}
      </main>

      {notice && <div className="lv-notice">{notice}</div>}

      <footer className="lv-controls">
        <div className="lv-ctl">
          <button
            type="button"
            className={`lv-btn lv-mute${muted ? " on" : ""}`}
            onClick={() => actionsRef.current.toggleMute()}
            aria-pressed={muted}
            aria-label={
              muted ? "روشن کردن میکروفون" : "بی‌صدا کردن میکروفون"
            }
            disabled={status === "error"}
          >
            {muted ? <MicOffIcon /> : <MicIcon />}
          </button>

          <span>{muted ? "روشن کردن" : "بی‌صدا"}</span>
        </div>

        <div className="lv-ctl">
          <button
            type="button"
            className="lv-btn lv-end"
            onClick={requestClose}
            aria-label="پایان مکالمه"
          >
            <EndIcon />
          </button>

          <span>پایان</span>
        </div>

        <div className="lv-ctl">
          <button
            type="button"
            className="lv-btn lv-lang"
            onClick={cycleLang}
            aria-label="تغییر زبان تشخیص صدا"
          >
            <GlobeIcon />
          </button>

          <span>{LANG_LABELS[lang]}</span>
        </div>
      </footer>

      <style jsx global>{`
        .lv-root {
          --ink: #1b1740;
          --muted: rgba(27, 23, 64, 0.6);
          --violet: #6d4cff;
          --blue: #3e7bff;
          --ease: cubic-bezier(0.2, 0.7, 0.2, 1);
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          z-index: 30;
          box-sizing: border-box;
          height: 54%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: space-between;
          direction: rtl;
          text-align: center;
          color: var(--ink);
          overflow: hidden;
          font-family: Vazirmatn, Tahoma, "Segoe UI", Arial, sans-serif;
          -webkit-font-smoothing: antialiased;
          padding: 30px 20px calc(env(safe-area-inset-bottom, 0px) + 12px);
          background: linear-gradient(
            180deg,
            rgba(226, 220, 255, 0) 0%,
            rgba(226, 220, 255, 0.9) 18%,
            rgba(232, 226, 255, 0.97) 36%,
            rgba(236, 230, 255, 1) 100%
          );
          transform: translate3d(0, 0, 0);
          animation: lv-dock-in 0.28s var(--ease) both;
          transition: transform 0.26s var(--ease), opacity 0.26s ease;
          will-change: transform;
          contain: layout paint;
        }

        .lv-root.closing {
          opacity: 0;
          transform: translate3d(0, 24px, 0);
          transition: opacity 0.22s ease, transform 0.22s var(--ease);
        }

        .lv-grip {
          position: absolute;
          top: 6px;
          left: 50%;
          transform: translateX(-50%);
          width: 44px;
          height: 5px;
          border-radius: 999px;
          background: rgba(27, 23, 64, 0.2);
        }

        @keyframes lv-dock-in {
          from { transform: translate3d(0, 100%, 0); }
          to { transform: translate3d(0, 0, 0); }
        }

        .lv-root button {
          font: inherit;
          color: inherit;
          cursor: pointer;
          -webkit-tap-highlight-color: transparent;
        }

        .lv-root button:disabled { cursor: default; }

        /* ---------- پس‌زمینه: حباب‌های نرم بدون فیلتر ---------- */

        .lv-bg {
          position: absolute;
          inset: 0;
          overflow: hidden;
          pointer-events: none;
        }

        .lv-aura {
          position: absolute;
          border-radius: 50%;
          will-change: transform;
          animation: lv-drift 26s ease-in-out infinite alternate;
        }

        .lv-aura.a1 {
          top: -24vmax;
          left: -20vmax;
          width: 72vmax;
          height: 72vmax;
          background: radial-gradient(circle, rgba(139, 108, 255, 0.42) 0%, rgba(139, 108, 255, 0) 66%);
        }

        .lv-aura.a2 {
          right: -18vmax;
          bottom: -22vmax;
          width: 64vmax;
          height: 64vmax;
          background: radial-gradient(circle, rgba(62, 123, 255, 0.36) 0%, rgba(62, 123, 255, 0) 66%);
          animation-duration: 32s;
          animation-delay: -9s;
        }

        .lv-aura.a3 {
          top: 26%;
          left: 50%;
          width: 48vmax;
          height: 48vmax;
          margin-left: -24vmax;
          background: radial-gradient(circle, rgba(255, 255, 255, 0.7) 0%, rgba(255, 255, 255, 0) 66%);
          opacity: 0.5;
          animation-duration: 38s;
          animation-delay: -15s;
        }

        @keyframes lv-drift {
          from { transform: translate3d(0, 0, 0) scale(1); }
          to { transform: translate3d(3vmax, 2vmax, 0) scale(1.06); }
        }

        /* ---------- بالا ---------- */

        .lv-top {
          position: relative;
          z-index: 1;
          width: 100%;
          max-width: 520px;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        .lv-badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          height: 32px;
          padding: 0 13px;
          border: 1px solid #fff;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.72);
          box-shadow: 0 6px 18px rgba(70, 55, 190, 0.1);
          color: var(--ink);
          font-size: 13px;
          font-weight: 600;
        }

        .lv-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--violet);
          animation: lv-live 1.8s ease-out infinite;
        }

        @keyframes lv-live {
          0% { box-shadow: 0 0 0 0 rgba(109, 76, 255, 0.45); }
          100% { box-shadow: 0 0 0 8px rgba(109, 76, 255, 0); }
        }

        .lv-brand {
          color: var(--ink);
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.32em;
          opacity: 0.85;
        }

        .lv-time {
          min-width: 48px;
          color: var(--muted);
          font-size: 13px;
          font-variant-numeric: tabular-nums;
          text-align: end;
        }

        /* ---------- وسط ---------- */

        .lv-stage {
          position: relative;
          z-index: 1;
          flex: 0 0 auto;
          min-height: 0;
          width: 100%;
          max-width: 560px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          animation: lv-enter 0.8s var(--ease) both;
        }

        .lv-orb {
          position: relative;
          width: min(150px, 40vw);
          aspect-ratio: 1 / 1;
          padding: 0;
          border: 0;
          background: transparent;
        }

        .lv-orb canvas {
          display: block;
          width: 100%;
          height: 100%;
        }

        .lv-status {
          color: var(--ink);
          font-size: 18px;
          font-weight: 700;
          animation: lv-text 0.5s var(--ease) both;
        }

        .lv-hint {
          min-height: 1.6em;
          color: var(--muted);
          font-size: 14px;
          animation: lv-text 0.6s var(--ease) both;
        }

        /* ---------- کپشن‌ها ---------- */

        .lv-captions {
          display: none;
          width: 100%;
          max-height: 24vh;
          overflow-y: auto;
          flex-direction: column;
          gap: 10px;
          padding: 4px 2px;
          scrollbar-width: none;
        }

        .lv-captions::-webkit-scrollbar { display: none; }

        .lv-card {
          padding: 12px 16px;
          border: 1px solid #fff;
          border-radius: 22px;
          background: rgba(255, 255, 255, 0.72);
          box-shadow: 0 10px 26px rgba(70, 55, 190, 0.08);
          text-align: start;
          animation: lv-text 0.45s var(--ease) both;
        }

        .lv-card-user {
          align-self: flex-start;
          max-width: 86%;
          background: rgba(255, 255, 255, 0.6);
        }

        .lv-card-ai {
          align-self: stretch;
          background: rgba(255, 255, 255, 0.86);
        }

        .lv-who {
          display: block;
          margin-bottom: 4px;
          color: #4a36d6;
          font-size: 12px;
          font-weight: 700;
        }

        .lv-card p {
          margin: 0;
          color: var(--ink);
          font-size: 15px;
          line-height: 1.9;
        }

        /* ---------- خطا ---------- */

        .lv-error {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
        }

        .lv-error p {
          margin: 0;
          color: #b4371f;
          font-size: 15px;
        }

        .lv-retry {
          height: 42px;
          padding: 0 22px;
          border: 0;
          border-radius: 14px;
          background: linear-gradient(135deg, #6d4cff, #3e7bff);
          color: #fff;
          font-weight: 600;
          box-shadow: 0 10px 22px rgba(109, 76, 255, 0.3);
        }

        .lv-notice {
          position: absolute;
          top: calc(env(safe-area-inset-top, 0px) + 70px);
          left: 50%;
          z-index: 2;
          transform: translateX(-50%);
          padding: 8px 14px;
          border: 1px solid #fff;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.92);
          box-shadow: 0 8px 20px rgba(70, 55, 190, 0.12);
          color: var(--ink);
          font-size: 13px;
          white-space: nowrap;
        }

        /* ---------- کنترل‌ها ---------- */

        .lv-controls {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: flex-start;
          justify-content: center;
          gap: 26px;
        }

        .lv-ctl {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          color: var(--muted);
          font-size: 12.5px;
        }

        .lv-btn {
          width: 62px;
          height: 62px;
          display: grid;
          place-items: center;
          padding: 0;
          border: 1px solid #fff;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.78);
          color: var(--ink);
          box-shadow: 0 12px 28px rgba(70, 55, 190, 0.14), inset 0 1px 0 #fff;
          transition: transform 0.2s var(--ease), background 0.25s ease, color 0.25s ease;
        }

        .lv-btn:active { transform: scale(0.94); }

        .lv-btn svg {
          width: 24px;
          height: 24px;
        }

        .lv-btn.on {
          background: var(--ink);
          color: #fff;
        }

        .lv-end {
          border-color: transparent;
          background: linear-gradient(135deg, #ff5d7a, #e0457b);
          color: #fff;
          box-shadow: 0 14px 30px rgba(224, 69, 123, 0.3);
        }

        /* ---------- حرکت ---------- */

        @keyframes lv-enter {
          from { opacity: 0; transform: scale(0.97); }
          to { opacity: 1; transform: none; }
        }

        @keyframes lv-text {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: none; }
        }

        @media (prefers-reduced-motion: reduce) {
          .lv-root *,
          .lv-root *::before,
          .lv-root *::after {
            animation: none !important;
            transition: none !important;
          }
        }
      `}</style>
    </div>
  );
}

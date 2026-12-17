"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import LiveVoice from "./LiveVoice";

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  image?: string | null;
};

type HistoryMessage = {
  role: "user" | "assistant";
  content: string;
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const ALLOWED_IMAGE_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
];

/* =========================================================
   ICONS
========================================================= */

function BackIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M19 12H5M11 6l-6 6 6 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="send-icon"
    >
      <path
        d="M12 19V5M5.5 11.5 12 5l6.5 6.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="stop-icon"
    >
      <rect
        x="7"
        y="7"
        width="10"
        height="10"
        rx="2"
        fill="currentColor"
      />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="8"
        y="8"
        width="11"
        height="11"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />

      <path
        d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m5 12 4 4L19 6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ImageUploadIcon() {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className="upload-icon"
    >
      <rect
        x="4"
        y="6"
        width="24"
        height="20"
        rx="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      />

      <circle
        cx="11"
        cy="12"
        r="2.3"
        fill="currentColor"
      />

      <path
        d="m7 23 6.5-6 4.5 4 3-3 4 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      <path
        d="M22 9v7M18.5 12.5H25.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m7 7 10 10M17 7 7 17"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/* =========================================================
   COPY
========================================================= */

function copyWithFallback(text: string) {
  const area = document.createElement("textarea");

  area.value = text;
  area.style.position = "fixed";
  area.style.opacity = "0";
  area.style.pointerEvents = "none";

  document.body.appendChild(area);
  area.select();

  try {
    document.execCommand("copy");
  } catch {
    // کپی پشتیبانی نشد.
  }

  document.body.removeChild(area);
}

function CopyButton({
  text,
  className,
}: {
  text: string;
  className: string;
}) {
  const [copied, setCopied] = useState(false);

  const timerRef =
    useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        window.clearTimeout(
          timerRef.current
        );
      }
    };
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(
        text
      );
    } catch {
      copyWithFallback(text);
    }

    setCopied(true);

    if (timerRef.current) {
      window.clearTimeout(
        timerRef.current
      );
    }

    timerRef.current =
      window.setTimeout(() => {
        setCopied(false);
      }, 1800);
  }

  return (
    <button
      type="button"
      className={`${className}${
        copied ? " copied" : ""
      }`}
      onClick={copy}
      aria-label="کپی"
    >
      {copied ? (
        <>
          <CheckIcon />
          <span>کپی شد</span>
        </>
      ) : (
        <>
          <CopyIcon />
          <span>کپی</span>
        </>
      )}
    </button>
  );
}

/* =========================================================
   CODE HIGHLIGHT
========================================================= */

const KEYWORDS = new Set([
  "const", "let", "var", "function", "return",
  "if", "else", "for", "while", "do", "switch",
  "case", "break", "continue", "new", "class",
  "extends", "import", "from", "export",
  "default", "async", "await", "try", "catch",
  "finally", "throw", "typeof", "instanceof",
  "in", "of", "this", "super", "static",
  "public", "private", "protected", "interface",
  "type", "enum", "implements", "void",
  "def", "elif", "lambda", "pass", "with", "as",
  "is", "not", "and", "or", "yield", "global",
  "raise", "except", "del", "self",
  "None", "True", "False",
  "true", "false", "null", "undefined", "NaN",
  "fn", "mut", "pub", "use", "struct", "impl",
  "match", "func", "package", "defer", "go",
  "namespace", "using", "echo", "fi", "then",
  "done", "int", "string", "bool", "float",
  "double", "char", "long",
  "SELECT", "FROM", "WHERE", "INSERT", "INTO",
  "VALUES", "UPDATE", "DELETE", "CREATE",
  "TABLE", "JOIN", "ON", "ORDER", "BY",
  "GROUP", "LIMIT", "AND", "OR",
]);

const HASH_COMMENT_LANGUAGES = [
  "python", "py", "bash", "sh", "shell",
  "zsh", "yaml", "yml", "ruby", "rb",
  "toml", "dockerfile", "r", "perl",
];

const PLAIN_LANGUAGES = [
  "", "text", "txt", "plaintext",
  "markdown", "md", "prompt",
];

/*
  بلاک‌های متنی (پرامپت، کپشن، ایمیل و ...)
  باید خط‌به‌خط بشکنند و از کادر بیرون نزنند.
*/
const WRAP_LANGUAGES = [
  "text", "txt", "plaintext",
  "markdown", "md", "prompt",
];

const SLASH_PATTERN =
  /(\/\/.*|\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)/g;

const HASH_PATTERN =
  /(#.*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(\b\d+(?:\.\d+)?\b)|(\b[A-Za-z_$][\w$]*\b)/g;

function highlightCode(
  code: string,
  language: string
): ReactNode[] {
  const lang = language.toLowerCase();

  if (
    PLAIN_LANGUAGES.includes(lang) ||
    code.length > 20000
  ) {
    return [code];
  }

  try {
    const base =
      HASH_COMMENT_LANGUAGES.includes(lang)
        ? HASH_PATTERN
        : SLASH_PATTERN;

    const pattern = new RegExp(
      base.source,
      "g"
    );

    const output: ReactNode[] = [];

    let last = 0;
    let key = 0;
    let match: RegExpExecArray | null;

    while (
      (match = pattern.exec(code)) !== null
    ) {
      if (match.index > last) {
        output.push(
          code.slice(last, match.index)
        );
      }

      const token = match[0];
      let tokenClass = "";

      if (match[1]) {
        tokenClass = "tk-comment";
      } else if (match[2]) {
        tokenClass = "tk-string";
      } else if (match[3]) {
        tokenClass = "tk-number";
      } else if (match[4]) {
        if (KEYWORDS.has(token)) {
          tokenClass = "tk-keyword";
        } else {
          let next = pattern.lastIndex;

          while (
            code[next] === " " ||
            code[next] === "\t"
          ) {
            next += 1;
          }

          if (code[next] === "(") {
            tokenClass = "tk-function";
          } else if (
            token.length > 1 &&
            /^[A-Z][A-Za-z0-9_]*$/.test(
              token
            )
          ) {
            tokenClass = "tk-type";
          }
        }
      }

      if (tokenClass) {
        output.push(
          <span
            key={key++}
            className={tokenClass}
          >
            {token}
          </span>
        );
      } else {
        output.push(token);
      }

      last = pattern.lastIndex;
    }

    if (last < code.length) {
      output.push(code.slice(last));
    }

    return output;
  } catch {
    return [code];
  }
}

/* =========================================================
   MARKDOWN
========================================================= */

function CodeBlock({
  code,
  language,
}: {
  code: string;
  language?: string;
}) {
  const nodes = useMemo(
    () =>
      highlightCode(
        code,
        language || ""
      ),
    [code, language]
  );

  const lang = (language || "").toLowerCase();

  const wrap = WRAP_LANGUAGES.includes(lang);

  return (
    <div className="code-block">
      <div className="code-header">
        <span className="code-language">
          {wrap ? "متن" : language || "code"}
        </span>

        <CopyButton
          text={code}
          className="code-copy"
        />
      </div>

      <pre className={wrap ? "wrap" : undefined}>
        <code dir={wrap ? "auto" : undefined}>
          {nodes}
        </code>
      </pre>
    </div>
  );
}

function InlineText({
  text,
}: {
  text: string;
}) {
  const parts = text.split(
    /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g
  );

  return (
    <>
      {parts.map((part, index) => {
        if (
          part.startsWith("**") &&
          part.endsWith("**") &&
          part.length > 4
        ) {
          return (
            <strong
              key={index}
              className="inline-bold"
            >
              {part.slice(2, -2)}
            </strong>
          );
        }

        if (
          part.startsWith("`") &&
          part.endsWith("`") &&
          part.length > 2
        ) {
          return (
            <code
              key={index}
              className="inline-code"
            >
              {part.slice(1, -1)}
            </code>
          );
        }

        const link = part.match(
          /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/
        );

        if (link) {
          return (
            <a
              key={index}
              href={link[2]}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-link"
            >
              {link[1]}
            </a>
          );
        }

        return (
          <span key={index}>
            {part}
          </span>
        );
      })}
    </>
  );
}

function splitTableRow(line: string) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function renderLines(
  lines: string[]
): ReactNode[] {
  const nodes: ReactNode[] = [];

  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      nodes.push(
        <div
          key={i}
          className="message-space"
        />
      );

      i += 1;
      continue;
    }

    if (
      /^(-{3,}|\*{3,}|_{3,})$/.test(
        trimmed
      )
    ) {
      nodes.push(
        <hr
          key={i}
          className="message-rule"
        />
      );

      i += 1;
      continue;
    }

    if (trimmed.startsWith("### ")) {
      nodes.push(
        <h3
          key={i}
          dir="auto"
          className="message-heading heading-3"
        >
          <InlineText
            text={trimmed.slice(4)}
          />
        </h3>
      );

      i += 1;
      continue;
    }

    if (trimmed.startsWith("## ")) {
      nodes.push(
        <h2
          key={i}
          dir="auto"
          className="message-heading heading-2"
        >
          <InlineText
            text={trimmed.slice(3)}
          />
        </h2>
      );

      i += 1;
      continue;
    }

    if (trimmed.startsWith("# ")) {
      nodes.push(
        <h1
          key={i}
          dir="auto"
          className="message-heading heading-1"
        >
          <InlineText
            text={trimmed.slice(2)}
          />
        </h1>
      );

      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const start = i;
      const quote: string[] = [];

      while (
        i < lines.length &&
        lines[i].trim().startsWith(">")
      ) {
        quote.push(
          lines[i]
            .trim()
            .replace(/^>\s?/, "")
        );

        i += 1;
      }

      nodes.push(
        <blockquote
          key={start}
          dir="auto"
          className="message-quote"
        >
          {quote.map((item, index) => (
            <div key={index}>
              <InlineText text={item} />
            </div>
          ))}
        </blockquote>
      );

      continue;
    }

    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/.test(
        lines[i + 1].trim()
      )
    ) {
      const start = i;
      const header = splitTableRow(line);
      const rows: string[][] = [];

      i += 2;

      while (
        i < lines.length &&
        lines[i].trim().startsWith("|")
      ) {
        rows.push(
          splitTableRow(lines[i])
        );

        i += 1;
      }

      nodes.push(
        <div
          key={start}
          className="table-wrap"
        >
          <table className="message-table">
            <thead>
              <tr>
                {header.map(
                  (cell, index) => (
                    <th key={index}>
                      <InlineText
                        text={cell}
                      />
                    </th>
                  )
                )}
              </tr>
            </thead>

            <tbody>
              {rows.map(
                (row, rowIndex) => (
                  <tr key={rowIndex}>
                    {row.map(
                      (cell, index) => (
                        <td key={index}>
                          <InlineText
                            text={cell}
                          />
                        </td>
                      )
                    )}
                  </tr>
                )
              )}
            </tbody>
          </table>
        </div>
      );

      continue;
    }

    const indent = Math.min(
      line.length - line.trimStart().length,
      8
    );

    const bullet = trimmed.match(
      /^[-*•]\s+(.+)$/
    );

    if (bullet) {
      nodes.push(
        <div
          key={i}
          dir="auto"
          className="message-list-item"
          style={{
            marginInlineStart:
              indent * 5,
          }}
        >
          <span className="list-dot">
            •
          </span>

          <span className="list-content">
            <InlineText text={bullet[1]} />
          </span>
        </div>
      );

      i += 1;
      continue;
    }

    const numbered = trimmed.match(
      /^(\d+)[.)]\s+(.+)$/
    );

    if (numbered) {
      nodes.push(
        <div
          key={i}
          dir="auto"
          className="message-list-item numbered"
          style={{
            marginInlineStart:
              indent * 5,
          }}
        >
          <span className="list-number">
            {numbered[1]}.
          </span>

          <span className="list-content">
            <InlineText
              text={numbered[2]}
            />
          </span>
        </div>
      );

      i += 1;
      continue;
    }

    nodes.push(
      <div
        key={i}
        dir="auto"
        className="message-line"
      >
        <InlineText text={line} />
      </div>
    );

    i += 1;
  }

  return nodes;
}

function MessageContentInner({
  content,
}: {
  content: string;
}) {
  if (!content) {
    return null;
  }

  /*
    اگر مدل سه‌بک‌تیک را وسط یک خط نوشته بود،
    آن را به ابتدای یک خط جدید می‌بریم.
  */

  const lines = content
    .replace(/\r/g, "")
    .replace(/([^\n`])(```)/g, "$1\n$2")
    .split("\n");

  const output: ReactNode[] = [];

  let textBuffer: string[] = [];
  let codeBuffer: string[] = [];
  let codeLanguage = "";
  let insideCode = false;

  const flushText = () => {
    if (!textBuffer.length) {
      return;
    }

    const text = textBuffer.join("\n");

    if (!text.trim()) {
      textBuffer = [];
      return;
    }

    output.push(
      <div
        key={`text-${output.length}`}
        className="message-text"
      >
        {renderLines(text.split("\n"))}
      </div>
    );

    textBuffer = [];
  };

  const pushCode = () => {
    if (!codeBuffer.join("\n").trim()) {
      codeBuffer = [];
      codeLanguage = "";
      insideCode = false;
      return;
    }

    output.push(
      <CodeBlock
        key={`code-${output.length}`}
        code={codeBuffer.join("\n")}
        language={codeLanguage}
      />
    );

    codeBuffer = [];
    codeLanguage = "";
    insideCode = false;
  };

  for (const line of lines) {
    const match = line.match(
      /^\s*```(.*)$/
    );

    if (match) {
      const info = match[1].trim();

      if (!insideCode) {
        flushText();

        insideCode = true;
        codeBuffer = [];
        codeLanguage = "";

        /*
          ```text  یا  ```ts کد...
          اولین کلمه اگر شبیه اسم زبان بود
          زبان است و بقیه‌ی خط، محتوای کد.
        */

        /*
          کادر تک‌خطی: ```متن```
          (بدون اسم زبان)
        */

        if (info.endsWith("```")) {
          codeBuffer.push(
            info.slice(0, -3).trim()
          );

          pushCode();
          continue;
        }

        const info2 = info.match(
          /^([A-Za-z0-9_+#.-]{1,20})(?:\s+(.*))?$/
        );

        let rest = "";

        if (info2) {
          codeLanguage = info2[1];
          rest = info2[2] || "";
        } else {
          rest = info;
        }

        /*
          کادر تک‌خطی: ```متن```
        */

        if (rest.endsWith("```")) {
          codeBuffer.push(
            rest.slice(0, -3).trim()
          );

          pushCode();
          continue;
        }

        if (rest) {
          codeBuffer.push(rest);
        }
      } else {
        pushCode();

        /*
          اگر بعد از بستن کادر در همان خط متنی بود،
          آن را به عنوان متن عادی نگه می‌داریم.
        */

        if (info) {
          textBuffer.push(info);
        }
      }

      continue;
    }

    if (insideCode) {
      codeBuffer.push(line);
    } else {
      textBuffer.push(line);
    }
  }

  if (insideCode) {
    pushCode();
  }

  flushText();

  return <>{output}</>;
}

/*
  اگر محتوای یک پیام تغییر نکرده باشد، دوباره پردازش نمی‌شود.
  (هنگام استریم، فقط پیام در حال نوشتن تغییر می‌کند.)
*/
const MessageContent = memo(MessageContentInner);

/* =========================================================
   ICONS 2
========================================================= */

function ArrowDownIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 5v14M6 13l6 6 6-6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* =========================================================
   PAGE
========================================================= */

/* =========================================================
   LIVE VOICE ICON
========================================================= */

function LiveIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="live-icon"
    >
      <rect x="2.7" y="9" width="2.6" height="6" rx="1.3" fill="currentColor" />
      <rect x="6.7" y="6" width="2.6" height="12" rx="1.3" fill="currentColor" />
      <rect x="10.7" y="3" width="2.6" height="18" rx="1.3" fill="currentColor" />
      <rect x="14.7" y="6" width="2.6" height="12" rx="1.3" fill="currentColor" />
      <rect x="18.7" y="9" width="2.6" height="6" rx="1.3" fill="currentColor" />
    </svg>
  );
}

/* =========================================================
   CHAT HISTORY (فقط روی همین مرورگر ذخیره می‌شود)
========================================================= */

const HISTORY_KEY = "mobixa-chat-history-v1";
const HISTORY_LIMIT = 30;
const HISTORY_MESSAGE_LIMIT = 120;

type SavedMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
};

type SavedChat = {
  id: string;
  title: string;
  updatedAt: number;
  messages: SavedMessage[];
};

function readHistory(): SavedChat[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);

    if (!raw) {
      return [];
    }

    const data = JSON.parse(raw);

    if (!Array.isArray(data)) {
      return [];
    }

    return data.filter(
      (item): item is SavedChat =>
        !!item &&
        typeof item.id === "string" &&
        typeof item.updatedAt === "number" &&
        Array.isArray(item.messages)
    );
  } catch {
    return [];
  }
}

function writeHistory(list: SavedChat[]) {
  try {
    window.localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(list)
    );
  } catch {
    // حافظه‌ی مرورگر پر است؛ گفتگو همچنان در صفحه باقی می‌ماند.
  }
}

function toSavedMessages(messages: Message[]): SavedMessage[] {
  return messages
    .filter(
      (item) =>
        item.content.trim() &&
        !item.content.startsWith("⚠️")
    )
    .slice(-HISTORY_MESSAGE_LIMIT)
    .map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content.slice(0, 8000),
    }));
}

function sameSavedMessages(
  a: SavedMessage[],
  b: SavedMessage[]
): boolean {
  if (a.length !== b.length) {
    return false;
  }

  return a.every(
    (item, index) =>
      item.id === b[index].id &&
      item.content === b[index].content
  );
}

function makeChatTitle(messages: SavedMessage[]): string {
  const first = messages.find(
    (item) => item.role === "user"
  );

  const text = (first?.content || "")
    .replace(/\s+/g, " ")
    .trim();

  if (!text) {
    return "گفتگو با تصویر";
  }

  return text.length > 46
    ? `${text.slice(0, 46)}…`
    : text;
}

function formatHistoryDate(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat("fa-IR", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(timestamp);
  } catch {
    return "";
  }
}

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
        d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 5v14M5 12h14"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4.5 7h15M9.5 7V5h5v2M6.8 7l.9 12.1A2 2 0 0 0 9.7 21h4.6a2 2 0 0 0 2-1.9L17.2 7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HistoryPanel({
  open,
  items,
  activeId,
  disabled,
  onClose,
  onNew,
  onLoad,
  onDelete,
}: {
  open: boolean;
  items: SavedChat[];
  activeId: string | null;
  disabled: boolean;
  onClose: () => void;
  onNew: () => void;
  onLoad: (chat: SavedChat) => void;
  onDelete: (id: string) => void;
}) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const onKey = (event: Event) => {
      if (
        (event as unknown as { key?: string }).key ===
        "Escape"
      ) {
        onClose();
      }
    };

    window.addEventListener("keydown", onKey);

    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <>
      <div
        className={`hist-backdrop${open ? " show" : ""}`}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className={`hist-panel${open ? " open" : ""}`}
        aria-label="تاریخچه گفتگوها"
        aria-hidden={!open}
      >
        <div className="hist-head">
          <div>
            <span className="hist-kicker">HISTORY</span>
            <h2>گفتگوهای قبلی</h2>
          </div>

          <button
            type="button"
            className="hist-close"
            onClick={onClose}
            aria-label="بستن"
            tabIndex={open ? 0 : -1}
          >
            <CloseIcon />
          </button>
        </div>

        <button
          type="button"
          className="hist-new"
          onClick={onNew}
          disabled={disabled}
          tabIndex={open ? 0 : -1}
        >
          <PlusIcon />
          <span>گفتگوی جدید</span>
        </button>

        <div className="hist-list">
          {items.length === 0 ? (
            <div className="hist-empty">
              <b>هنوز گفتگویی ذخیره نشده</b>
              <span>
                اولین پیامت رو که بفرستی، اینجا می‌مونه.
              </span>
            </div>
          ) : (
            items.map((item, index) => (
              <div
                key={item.id}
                className={`hist-item${
                  item.id === activeId ? " active" : ""
                }`}
                style={
                  { "--i": index } as CSSProperties
                }
              >
                <button
                  type="button"
                  className="hist-open"
                  onClick={() => onLoad(item)}
                  disabled={disabled}
                  tabIndex={open ? 0 : -1}
                >
                  <span className="hist-title" dir="auto">
                    {item.title}
                  </span>
                  <span className="hist-date">
                    {formatHistoryDate(item.updatedAt)}
                  </span>
                </button>

                <button
                  type="button"
                  className="hist-del"
                  onClick={() => onDelete(item.id)}
                  disabled={disabled}
                  aria-label="حذف این گفتگو"
                  tabIndex={open ? 0 : -1}
                >
                  <TrashIcon />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </>
  );
}

export default function ChatPage() {
  const router = useRouter();

  /*
    مکالمه‌ی صوتی زنده
  */
  const [liveOpen, setLiveOpen] =
    useState(false);

  function openLive() {
    if (loading) {
      return;
    }

    setLiveOpen(true);
  }

  function getLiveHistory(): HistoryMessage[] {
    return messages
      .filter(
        (item) =>
          item.content.trim() &&
          !item.content.startsWith("⚠️")
      )
      .slice(-12)
      .map((item) => ({
        role: item.role,
        content: item.content.slice(0, 20000),
      }));
  }

  function addLiveTurn(
    userText: string,
    assistantText: string
  ) {
    setMessages((old) => [
      ...old,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: userText,
      },
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: assistantText,
      },
    ]);
  }

  const [messages, setMessages] =
    useState<Message[]>([]);

  const [input, setInput] =
    useState("");

  const [loading, setLoading] =
    useState(false);

  const [selectedImage, setSelectedImage] =
    useState<File | null>(null);

  const [imagePreview, setImagePreview] =
    useState<string | null>(null);

  /*
    آخرین عکس واقعی کاربر.

    اگر کاربر:
    1. عکس بفرستد
    2. بعداً درباره همان عکس سؤال کند

    همان عکس دوباره برای API فرستاده می‌شود.
  */
  const lastImageDataUrlRef =
    useRef<string | null>(null);

  const textareaRef =
    useRef<HTMLTextAreaElement | null>(
      null
    );

  const imageInputRef =
    useRef<HTMLInputElement | null>(
      null
    );

  const scrollRef =
    useRef<HTMLDivElement | null>(null);

  const abortControllerRef =
    useRef<AbortController | null>(null);

  const previewUrlRef =
    useRef<string | null>(null);

  /*
    فقط وقتی کاربر نزدیک انتهای چت است،
    هنگام دریافت پاسخ خودکار پایین می‌رویم.
  */
  const stickToBottomRef =
    useRef(true);

  const [showJump, setShowJump] =
    useState(false);

  const [greeting, setGreeting] =
    useState("سلام");

  /*
    تاریخچه‌ی گفتگوها (فقط روی همین مرورگر)
  */
  const [historyOpen, setHistoryOpen] =
    useState(false);

  const [historyList, setHistoryList] =
    useState<SavedChat[]>([]);

  const [activeId, setActiveId] =
    useState<string | null>(null);

  const activeIdRef = useRef<string | null>(null);

  function setActive(id: string | null) {
    activeIdRef.current = id;
    setActiveId(id);
  }

  useEffect(() => {
    setHistoryList(readHistory());
  }, []);

  /*
    ذخیره‌ی گفتگوی فعلی؛ وقتی پاسخ هنوز در حال نوشتن است
    ذخیره نمی‌شود تا با هر تکه‌ی جواب، حافظه نوشته نشود.
  */
  useEffect(() => {
    if (loading || messages.length === 0) {
      return;
    }

    const saved = toSavedMessages(messages);

    if (saved.length === 0) {
      return;
    }

    if (!activeIdRef.current) {
      setActive(crypto.randomUUID());
    }

    const id = activeIdRef.current as string;

    setHistoryList((old) => {
      const existing = old.find(
        (item) => item.id === id
      );

      if (
        existing &&
        sameSavedMessages(existing.messages, saved)
      ) {
        return old;
      }

      const chat: SavedChat = {
        id,
        title: makeChatTitle(saved),
        updatedAt: Date.now(),
        messages: saved,
      };

      const next = [
        chat,
        ...old.filter((item) => item.id !== id),
      ].slice(0, HISTORY_LIMIT);

      writeHistory(next);

      return next;
    });
  }, [messages, loading]);

  function startNewChat() {
    if (loading) {
      return;
    }

    setActive(null);
    setMessages([]);
    setHistoryOpen(false);

    lastImageDataUrlRef.current = null;
    removeSelectedImage();
  }

  function loadChat(chat: SavedChat) {
    if (loading) {
      return;
    }

    setActive(chat.id);

    setMessages(
      chat.messages.map((item) => ({
        id: item.id,
        role: item.role,
        content: item.content,
      }))
    );

    setHistoryOpen(false);

    lastImageDataUrlRef.current = null;
    removeSelectedImage();
  }

  function deleteChat(id: string) {
    if (loading) {
      return;
    }

    setHistoryList((old) => {
      const next = old.filter((item) => item.id !== id);

      writeHistory(next);

      return next;
    });

    if (activeIdRef.current === id) {
      startNewChat();
    }
  }

  const closeHistory = useCallback(
    () => setHistoryOpen(false),
    []
  );

  function goBack() {
    if (window.history.length > 1) {
      router.back();
    } else {
      router.push("/");
    }
  }

  function openImagePicker() {
    if (loading) {
      return;
    }

    imageInputRef.current?.click();
  }

  function handleImageSelect(
    event: ChangeEvent<HTMLInputElement>
  ) {
    const file =
      event.target.files?.[0];

    if (!file) {
      return;
    }

    if (
      !ALLOWED_IMAGE_TYPES.includes(
        file.type
      )
    ) {
      event.target.value = "";

      window.alert(
        "فقط تصاویر JPG، PNG و WEBP پشتیبانی می‌شوند."
      );

      return;
    }

    if (file.size > MAX_IMAGE_BYTES) {
      event.target.value = "";

      window.alert(
        "حجم تصویر نباید بیشتر از ۵ مگابایت باشد."
      );

      return;
    }

    if (previewUrlRef.current) {
      URL.revokeObjectURL(
        previewUrlRef.current
      );
    }

    const previewUrl =
      URL.createObjectURL(file);

    previewUrlRef.current =
      previewUrl;

    setSelectedImage(file);
    setImagePreview(previewUrl);

    requestAnimationFrame(() => {
      textareaRef.current?.focus();
    });
  }

  function removeSelectedImage() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(
        previewUrlRef.current
      );

      previewUrlRef.current = null;
    }

    setSelectedImage(null);
    setImagePreview(null);

    if (imageInputRef.current) {
      imageInputRef.current.value = "";
    }
  }

  /*
    تشخیص صحبت (دیکته‌کردن پیام)
  */
  const [listening, setListening] =
    useState(false);

  const recognitionRef = useRef<any>(null);

  const micBaseRef = useRef("");

  function stopListening() {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setListening(false);
  }

  function toggleMic() {
    if (listening) {
      stopListening();
      return;
    }

    const w = window as any;

    const SpeechCtor =
      w.SpeechRecognition ||
      w.webkitSpeechRecognition;

    if (!SpeechCtor) {
      window.alert(
        "این مرورگر تشخیص صدا رو پشتیبانی نمی‌کنه. از Safari یا Chrome استفاده کن."
      );

      return;
    }

    const recognition = new SpeechCtor();

    recognition.lang =
      navigator.language || "fa-IR";
    recognition.continuous = true;
    recognition.interimResults = true;

    micBaseRef.current = input.trim()
      ? `${input.trimEnd()} `
      : "";

    recognition.onresult = (event: any) => {
      let text = "";

      for (
        let i = 0;
        i < event.results.length;
        i += 1
      ) {
        text += event.results[i][0].transcript;
      }

      setInput(micBaseRef.current + text);
    };

    recognition.onerror = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };

    recognitionRef.current = recognition;

    try {
      recognition.start();
      setListening(true);
    } catch {
      recognitionRef.current = null;
      setListening(false);
    }
  }

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  function stopGeneration() {
    abortControllerRef.current?.abort();
  }

  async function fileToDataUrl(
    file: File
  ): Promise<string> {
    const rawDataUrl =
      await new Promise<string>(
        (resolve, reject) => {
          const reader =
            new FileReader();

          reader.onload = () => {
            if (
              typeof reader.result ===
              "string"
            ) {
              resolve(reader.result);
            } else {
              reject(
                new Error(
                  "نتوانستم تصویر را آماده کنم."
                )
              );
            }
          };

          reader.onerror = () => {
            reject(
              new Error(
                "خواندن تصویر ناموفق بود."
              )
            );
          };

          reader.readAsDataURL(file);
        }
      );

    /*
      برای جلوگیری از درخواست‌های خیلی سنگین،
      تصویر در مرورگر کوچک می‌شود.
    */

    return await new Promise<string>(
      (resolve) => {
        const img = new Image();

        img.onload = () => {
          try {
            const maxDimension = 1024;

            const originalWidth =
              img.naturalWidth ||
              img.width;

            const originalHeight =
              img.naturalHeight ||
              img.height;

            const largest =
              Math.max(
                originalWidth,
                originalHeight
              );

            const scale =
              largest > maxDimension
                ? maxDimension / largest
                : 1;

            const width =
              Math.max(
                1,
                Math.round(
                  originalWidth * scale
                )
              );

            const height =
              Math.max(
                1,
                Math.round(
                  originalHeight * scale
                )
              );

            const canvas =
              document.createElement(
                "canvas"
              );

            canvas.width = width;
            canvas.height = height;

            const context =
              canvas.getContext("2d");

            if (!context) {
              resolve(rawDataUrl);
              return;
            }

            context.drawImage(
              img,
              0,
              0,
              width,
              height
            );

            const compressed =
              canvas.toDataURL(
                "image/jpeg",
                0.8
              );

            resolve(
              compressed ||
              rawDataUrl
            );
          } catch {
            resolve(rawDataUrl);
          }
        };

        img.onerror = () => {
          resolve(rawDataUrl);
        };

        img.src = rawDataUrl;
      }
    );
  }

  /*
  ==========================================================
  SEND MESSAGE
  ==========================================================
  */

  async function sendMessage(
    customMessage?: string
  ) {
    const message =
      (
        customMessage ??
        input
      ).trim();

    /*
      سه حالت داریم:

      1. فقط متن
      2. فقط عکس
      3. متن + عکس

      هر سه باید قابل ارسال باشند.
    */

    if (
      !message &&
      !selectedImage &&
      !lastImageDataUrlRef.current
    ) {
      return;
    }

    if (loading) {
      return;
    }

    const imageFile =
      selectedImage;

    const imagePreviewForMessage =
      imagePreview;

    let imageDataUrl:
      string | null = null;

    try {
      /*
        اگر کاربر عکس جدید انتخاب کرده،
        آن را به Data URL تبدیل می‌کنیم.
      */

      if (imageFile) {
        if (
          imageFile.size >
          MAX_IMAGE_BYTES
        ) {
          throw new Error(
            "حجم تصویر نباید بیشتر از ۵ مگابایت باشد."
          );
        }

        if (
          !ALLOWED_IMAGE_TYPES.includes(
            imageFile.type
          )
        ) {
          throw new Error(
            "فقط تصاویر JPG، PNG و WEBP پشتیبانی می‌شوند."
          );
        }

        imageDataUrl =
          await fileToDataUrl(
            imageFile
          );

        /*
          برای سؤال بعدی هم ذخیره می‌کنیم.
        */

        lastImageDataUrlRef.current =
          imageDataUrl;
      }
    } catch (error) {
      window.alert(
        error instanceof Error
          ? error.message
          : "تصویر آماده ارسال نشد."
      );

      return;
    }

    /*
      اگر عکس جدید داریم، همان عکس را بفرست.

      اگر عکس جدید نداریم ولی قبلاً عکس ارسال شده،
      همان عکس قبلی را برای سؤال جدید بفرست.
    */

    const imageForRequest =
      imageDataUrl ||
      lastImageDataUrlRef.current ||
      null;

    /*
      فقط متن پیام‌های قبلی در history می‌رود.
      عکس فعلی جداگانه در image ارسال می‌شود.
    */

    const history: HistoryMessage[] =
      messages
        .filter(
          (item) =>
            item.content.trim()
        )
        .slice(-12)
        .map((item) => ({
          role: item.role,
          content:
            item.content.slice(
              0,
              20000
            ),
        }));

    setInput("");

    /*
      فقط عکس انتخاب‌شده از composer پاک می‌شود.
      lastImageDataUrlRef باقی می‌ماند تا سؤال بعدی
      همچنان بتواند درباره همان عکس باشد.
    */

    removeSelectedImage();

    const userId =
      crypto.randomUUID();

    const assistantId =
      crypto.randomUUID();

    /*
      اگر فقط عکس باشد:

      content = ""

      بنابراین هیچ جمله مصنوعی داخل پیام کاربر
      نمایش داده نمی‌شود.
    */

    setMessages((old) => [
      ...old,
      {
        id: userId,
        role: "user",
        content: message,
        image:
          imageDataUrl ||
          imagePreviewForMessage,
      },
      {
        id: assistantId,
        role: "assistant",
        content: "",
      },
    ]);

    setLoading(true);

    const controller =
      new AbortController();

    abortControllerRef.current =
      controller;

    try {
      const response =
        await fetch(
          "/api/chat",
          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",
            },

            signal:
              controller.signal,

            body: JSON.stringify({
              message,
              history,
              image:
                imageForRequest,
            }),
          }
        );

      if (!response.ok) {
        let errorMessage =
          "سرویس هوش مصنوعی در دسترس نیست.";

        try {
          const data =
            await response.json();

          if (
            data &&
            typeof data.error ===
              "string"
          ) {
            errorMessage =
              data.error;
          }
        } catch {
          // پاسخ JSON نبود.
        }

        throw new Error(
          errorMessage
        );
      }

      if (!response.body) {
        throw new Error(
          "پاسخی از سرویس دریافت نشد."
        );
      }

      const reader =
        response.body.getReader();

      const decoder =
        new TextDecoder(
          "utf-8"
        );

      let assistantText = "";

      while (true) {
        const {
          value,
          done,
        } = await reader.read();

        if (done) {
          break;
        }

        if (!value) {
          continue;
        }

        const chunk =
          decoder.decode(
            value,
            {
              stream: true,
            }
          );

        if (!chunk) {
          continue;
        }

        assistantText += chunk;

        setMessages((old) =>
          old.map((item) =>
            item.id ===
            assistantId
              ? {
                  ...item,
                  content:
                    assistantText,
                }
              : item
          )
        );
      }

      /*
        باقی‌مانده decoder
      */

      const finalChunk =
        decoder.decode();

      if (finalChunk) {
        assistantText +=
          finalChunk;

        setMessages((old) =>
          old.map((item) =>
            item.id ===
            assistantId
              ? {
                  ...item,
                  content:
                    assistantText,
                }
              : item
          )
        );
      }

      if (!assistantText.trim()) {
        setMessages((old) =>
          old.map((item) =>
            item.id ===
            assistantId
              ? {
                  ...item,
                  content:
                    "پاسخی از هوش مصنوعی دریافت نشد.",
                }
              : item
          )
        );
      }
    } catch (error) {
      if (
        error instanceof DOMException &&
        error.name ===
          "AbortError"
      ) {
        return;
      }

      const errorMessage =
        error instanceof Error
          ? error.message
          : "در دریافت پاسخ مشکلی پیش آمد.";

      setMessages((old) =>
        old.map((item) =>
          item.id ===
          assistantId
            ? {
                ...item,
                content:
                  `⚠️ ${errorMessage}`,
              }
            : item
        )
      );
    } finally {
      setLoading(false);

      abortControllerRef.current =
        null;
    }
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLTextAreaElement>
  ) {
    // Enter فقط خط جدید می‌سازد؛
    // ارسال فقط با دکمه ارسال انجام می‌شود.
    if (event.key === "Enter") {
      return;
    }
  }

  useEffect(() => {
    const textarea = textareaRef.current;

    if (!textarea) {
      return;
    }

    textarea.style.height = "auto";

    textarea.style.height = `${Math.min(
      Math.max(44, textarea.scrollHeight),
      110
    )}px`;
  }, [input]);

  function handleScroll() {
    const element = scrollRef.current;

    if (!element) {
      return;
    }

    const distance =
      element.scrollHeight -
      element.scrollTop -
      element.clientHeight;

    stickToBottomRef.current =
      distance < 140;

    setShowJump(distance > 260);
  }

  function scrollToBottom() {
    const element = scrollRef.current;

    if (!element) {
      return;
    }

    stickToBottomRef.current = true;

    element.scrollTo({
      top: element.scrollHeight,
      behavior: "smooth",
    });
  }

  useEffect(() => {
    const element = scrollRef.current;

    if (!element) {
      return;
    }

    const last =
      messages[messages.length - 1];

    /*
      پیام جدید ارسال شده:
      همیشه به پایین برو.
    */

    if (
      last &&
      last.role === "assistant" &&
      !last.content
    ) {
      stickToBottomRef.current = true;
    }

    if (!stickToBottomRef.current) {
      return;
    }

    element.scrollTo({
      top: element.scrollHeight,
      behavior: loading
        ? "auto"
        : "smooth",
    });
  }, [messages, loading]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(
          previewUrlRef.current
        );
      }

      abortControllerRef.current?.abort();
    };
  }, []);

  return (
    <main
      dir="rtl"
      className="mobixa"
    >
      <header className="header">
        <button
          className="back"
          onClick={goBack}
          type="button"
        >
          <BackIcon />
          <span>بازگشت</span>
        </button>

        <div className="wordmark">
          <span>MOBIXA</span>
          <b>AI</b>
        </div>

        <button
          type="button"
          className={`hist-toggle${historyOpen ? " is-open" : ""}`}
          onClick={() => setHistoryOpen((value) => !value)}
          disabled={loading}
          aria-label="تاریخچه گفتگوها"
          aria-expanded={historyOpen}
        >
          <span />
          <span />
          <span />
        </button>
      </header>

      <section className="page-content">
        <div
          ref={scrollRef}
          className="message-area"
          onScroll={handleScroll}
        >
          {messages.length === 0 ? (
            <div className="cx-empty">
              <h1>
                {greeting}، چطور می‌تونم کمکت کنم؟
              </h1>

              <p>
                هر سؤال، ایده، متن یا عکسی داری،
                همین‌جا بنویس.
              </p>
            </div>
          ) : (
            <div className="messages">
              {messages.map(
                (message, index) => {
                  const isLast =
                    index ===
                    messages.length - 1;

                  const streaming =
                    loading &&
                    isLast &&
                    message.role ===
                      "assistant";

                  if (
                    message.role === "user"
                  ) {
                    return (
                      <div
                        key={message.id}
                        className="message user-message"
                      >
                        <div className="user-bubble">
                          {message.image && (
                            <img
                              src={
                                message.image
                              }
                              alt="تصویر ارسال‌شده"
                              className="sent-image"
                            />
                          )}

                          {message.content && (
                            <div
                              className="user-text"
                              dir="auto"
                            >
                              <InlineText
                                text={
                                  message.content
                                }
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }

                  const isError =
                    message.content.startsWith(
                      "⚠️"
                    );

                  return (
                    <div
                      key={message.id}
                      className="message ai-message"
                    >
                      <div className="ai-body">
                        <div
                          className={`ai-content ai-bubble${
                            streaming
                              ? " streaming"
                              : ""
                          }${
                            isError
                              ? " is-error"
                              : ""
                          }`}
                        >
                          {message.content ? (
                            <MessageContent
                              content={
                                message.content
                              }
                            />
                          ) : loading &&
                            isLast ? (
                            <div
                              className="thinking"
                              role="status"
                            >
                              <span className="thinking-text">
                                در حال فکر کردن
                              </span>

                              <span className="thinking-dots">
                                <i />
                                <i />
                                <i />
                              </span>
                            </div>
                          ) : (
                            <span className="stopped-note">
                              پاسخ متوقف شد
                            </span>
                          )}
                        </div>

                        {message.content &&
                          !isError &&
                          !streaming && (
                            <div className="message-actions">
                              <CopyButton
                                text={
                                  message.content
                                }
                                className="message-copy"
                              />
                            </div>
                          )}
                      </div>
                    </div>
                  );
                }
              )}

              <div className="jump-wrap">
                <button
                  type="button"
                  className={`jump${
                    showJump
                      ? " show"
                      : ""
                  }`}
                  onClick={scrollToBottom}
                  aria-label="رفتن به آخرین پیام"
                  tabIndex={
                    showJump ? 0 : -1
                  }
                >
                  <ArrowDownIcon />
                </button>
              </div>
            </div>
          )}
        </div>

        <div className="composer-zone">
          {imagePreview && (
            <div className="image-preview-wrap">
              <div className="image-preview-card">
                <img
                  src={imagePreview}
                  alt="پیش‌نمایش تصویر"
                  className="image-preview"
                />

                <div className="image-preview-info">
                  <span>
                    تصویر آماده ارسال است
                  </span>

                  <small>
                    می‌تونی بدون متن هم
                    ارسالش کنی
                  </small>
                </div>

                <button
                  type="button"
                  className="remove-image"
                  onClick={
                    removeSelectedImage
                  }
                  aria-label="حذف تصویر"
                >
                  <CloseIcon />
                </button>
              </div>
            </div>
          )}

          <div className="composer">
            <input
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={
                handleImageSelect
              }
              hidden
            />

            <button
              type="button"
              className="upload"
              onClick={
                openImagePicker
              }
              disabled={loading}
              aria-label="انتخاب تصویر"
            >
              <ImageUploadIcon />

              <span className="upload-tooltip">
                ارسال تصویر
              </span>
            </button>

            <button
              type="button"
              className={`upload mic${
                listening ? " is-on" : ""
              }`}
              onClick={toggleMic}
              disabled={loading}
              aria-label={
                listening
                  ? "توقف تشخیص صدا"
                  : "ارسال با صدا"
              }
            >
              <MicIcon />
            </button>

            <textarea
              ref={textareaRef}
              value={input}
              onChange={(event) =>
                setInput(
                  event.target.value
                )
              }
              onKeyDown={
                handleKeyDown
              }
              disabled={loading}
              rows={1}
              enterKeyHint="enter"
              placeholder={
                imagePreview
                  ? "اگر می‌خوای درباره عکس چیزی بپرسی، بنویس..."
                  : "پیامت رو برای موبیکسا بنویس..."
              }
            />

            {!loading &&
              !input.trim() &&
              !selectedImage && (
                <button
                  type="button"
                  className="live-btn"
                  onClick={openLive}
                  aria-label="شروع مکالمه صوتی"
                >
                  <LiveIcon />

                  <span className="live-tooltip">
                    مکالمه صوتی
                  </span>
                </button>
              )}

            <button
              type="button"
              className={`send${
                loading
                  ? " is-loading"
                  : ""
              }`}
              onClick={() => {
                if (loading) {
                  stopGeneration();
                } else {
                  stopListening();
                  void sendMessage();
                }
              }}
              disabled={
                !loading &&
                !input.trim() &&
                !selectedImage &&
                !lastImageDataUrlRef.current
              }
              aria-label={
                loading
                  ? "توقف"
                  : "ارسال"
              }
            >
              {loading ? (
                <StopIcon />
              ) : (
                <SendIcon />
              )}
            </button>
          </div>

        </div>
      </section>

      <HistoryPanel
        open={historyOpen}
        items={historyList}
        activeId={activeId}
        disabled={loading}
        onClose={closeHistory}
        onNew={startNewChat}
        onLoad={loadChat}
        onDelete={deleteChat}
      />

      {liveOpen && (
        <LiveVoice
          history={getLiveHistory()}
          onTurn={addLiveTurn}
          onClose={() => setLiveOpen(false)}
        />
      )}

      <style jsx global>{`
        .mobixa {
          --ink: #1b1740;
          --ink-2: #3a3470;
          --muted: rgba(27, 23, 64, 0.58);
          --violet: #6d4cff;
          --blue: #3e7bff;
          --line: rgba(109, 76, 255, 0.16);
          --glass: rgba(255, 255, 255, 0.78);
          --glass-strong: rgba(255, 255, 255, 0.92);
          --ease: cubic-bezier(0.2, 0.7, 0.2, 1);
          position: relative;
          display: flex;
          flex-direction: column;
          height: 100vh;
          height: 100dvh;
          overflow: hidden;
          color: var(--ink);
          font-family: "Vazirmatn", Tahoma, "Segoe UI", Arial, sans-serif;
          font-size: 16px;
          background:
            radial-gradient(70% 38% at 85% 0%, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0) 70%),
            linear-gradient(180deg, #dcd6ff 0%, #d3e2ff 34%, #e6ddff 66%, #f3deef 100%);
          -webkit-font-smoothing: antialiased;
        }

        .mobixa * { box-sizing: border-box; }

        .mobixa button {
          font: inherit;
          color: inherit;
          cursor: pointer;
          -webkit-tap-highlight-color: transparent;
          transition: background 0.2s var(--ease), color 0.2s var(--ease), transform 0.2s var(--ease), opacity 0.2s ease;
        }

        .mobixa button:active { transform: scale(0.96); }
        .mobixa button:disabled { cursor: default; }

        .mobixa button:focus-visible,
        .mobixa textarea:focus-visible {
          outline: 2px solid rgba(109, 76, 255, 0.8);
          outline-offset: 2px;
        }

        /* ---------- header ---------- */

        .mobixa .header {
          position: relative;
          z-index: 5;
          flex-shrink: 0;
          display: grid;
          grid-template-columns: 1fr auto 1fr;
          align-items: center;
          gap: 12px;
          height: 60px;
          padding: 0 16px;
        }

        .mobixa .back { justify-self: start; }
        .mobixa .wordmark { justify-self: center; }
        .mobixa .hist-toggle { justify-self: end; }

        .mobixa .back {
          display: flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 12px 0 10px;
          border: 0;
          border-radius: 14px;
          background: transparent;
          color: var(--muted);
          font-size: 14px;
        }

        .mobixa .back:hover {
          background: rgba(255, 255, 255, 0.6);
          color: var(--ink);
        }

        .mobixa .back svg,
        .mobixa .hist-toggle svg { width: 18px; height: 18px; }

        .mobixa .wordmark {
          display: flex;
          flex-direction: row-reverse;
          align-items: baseline;
          gap: 6px;
          font-size: 15px;
          font-weight: 700;
          letter-spacing: 0.08em;
          color: var(--ink);
        }

        .mobixa .wordmark b {
          color: var(--violet);
          font-weight: 600;
          letter-spacing: 0.04em;
        }

        .mobixa .hist-toggle {
          width: 38px;
          height: 38px;
          border: 0;
          border-radius: 14px;
          background: transparent;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 4px;
        }

        .mobixa .hist-toggle:hover { background: rgba(255, 255, 255, 0.6); }

        .mobixa .hist-toggle span {
          display: block;
          width: 16px;
          height: 1.6px;
          border-radius: 2px;
          background: var(--ink);
          transition: transform 0.25s var(--ease), opacity 0.2s ease;
        }

        .mobixa .hist-toggle.is-open span:nth-child(1) { transform: translateY(5.6px) rotate(45deg); }
        .mobixa .hist-toggle.is-open span:nth-child(2) { opacity: 0; }
        .mobixa .hist-toggle.is-open span:nth-child(3) { transform: translateY(-5.6px) rotate(-45deg); }

        /* ---------- content ---------- */

        .mobixa .page-content {
          flex: 1;
          min-height: 0;
          display: flex;
          flex-direction: column;
        }

        .mobixa .message-area {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          overscroll-behavior: contain;
          padding: 16px 18px 12px;
          scrollbar-width: thin;
        }

        .mobixa .cx-empty {
          min-height: 100%;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          padding-bottom: 56px;
          text-align: center;
          animation: cx-in 0.6s var(--ease) both;
        }

        .mobixa .cx-empty h1 {
          margin: 0;
          font-size: clamp(24px, 5.5vw, 30px);
          font-weight: 700;
          letter-spacing: -0.01em;
          color: var(--ink);
        }

        .mobixa .cx-empty h1 span {
          background: linear-gradient(90deg, #5a3df0, #3e7bff);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }

        .mobixa .cx-empty p {
          margin: 0;
          color: var(--muted);
          font-size: 15px;
          line-height: 1.9;
        }

        .mobixa .messages {
          position: relative;
          max-width: 760px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 28px;
        }

        /* ---------- messages ---------- */

        .mobixa .message { animation: cx-in 0.4s var(--ease) both; }

        .mobixa .user-message { display: flex; justify-content: flex-start; }

        .mobixa .user-bubble {
          max-width: 82%;
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 8px;
          padding: 12px 18px;
          border: 1px solid #fff;
          border-radius: 24px;
          background: var(--glass);
          box-shadow: 0 8px 22px rgba(70, 55, 190, 0.1);
        }

        .mobixa .sent-image {
          display: block;
          max-width: min(260px, 70vw);
          max-height: 260px;
          border-radius: 16px;
          object-fit: cover;
        }

        .mobixa .user-text {
          line-height: 1.9;
          white-space: pre-wrap;
          word-break: break-word;
        }

        .mobixa .ai-body { min-width: 0; padding: 0 4px; }

        .mobixa .ai-bubble {
          line-height: 2;
          color: var(--ink);
          word-break: break-word;
        }

        .mobixa .ai-bubble.is-error {
          padding: 12px 16px;
          border-radius: 18px;
          background: rgba(255, 255, 255, 0.7);
          color: #b4371f;
        }

        .mobixa .stopped-note {
          color: var(--muted);
          font-size: 14px;
          font-style: italic;
        }

        .mobixa .thinking {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          padding: 6px 0;
          color: var(--muted);
          font-size: 15px;
        }

        .mobixa .thinking-dots { display: inline-flex; gap: 5px; }

        .mobixa .thinking-dots i {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--violet);
          animation: cx-dot 1.2s ease-in-out infinite;
        }

        .mobixa .thinking-dots i:nth-child(2) { animation-delay: 0.15s; }
        .mobixa .thinking-dots i:nth-child(3) { animation-delay: 0.3s; }

        .mobixa .message-actions { display: flex; margin-top: 6px; }

        .mobixa .message-copy,
        .mobixa .code-copy {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 30px;
          padding: 0 10px;
          border: 0;
          border-radius: 10px;
          background: transparent;
          color: var(--muted);
          font-size: 13px;
        }

        .mobixa .message-copy:hover,
        .mobixa .code-copy:hover {
          background: rgba(109, 76, 255, 0.1);
          color: var(--ink);
        }

        .mobixa .message-copy.copied,
        .mobixa .code-copy.copied { color: #4a36d6; }

        .mobixa .message-copy svg,
        .mobixa .code-copy svg { width: 15px; height: 15px; }

        .mobixa .jump-wrap {
          position: sticky;
          bottom: 0;
          height: 0;
          display: flex;
          justify-content: center;
          pointer-events: none;
        }

        .mobixa .jump {
          position: absolute;
          bottom: 12px;
          width: 38px;
          height: 38px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 1px solid #fff;
          border-radius: 50%;
          background: #fff;
          color: #5a3df0;
          box-shadow: 0 10px 24px rgba(90, 61, 240, 0.18);
          opacity: 0;
          transform: translateY(6px);
          pointer-events: none;
          transition: opacity 0.2s ease, transform 0.2s var(--ease);
        }

        .mobixa .jump.show {
          opacity: 1;
          transform: none;
          pointer-events: auto;
        }

        .mobixa .jump svg { width: 18px; height: 18px; }

        /* ---------- markdown ---------- */

        .mobixa .message-text { display: block; }
        .mobixa .message-space { height: 10px; }
        .mobixa .message-line { display: block; }

        .mobixa .message-heading {
          margin: 20px 0 8px;
          font-weight: 700;
          line-height: 1.6;
          color: var(--ink);
        }

        .mobixa .heading-1 { font-size: 22px; }
        .mobixa .heading-2 { font-size: 19px; }
        .mobixa .heading-3 { font-size: 17px; }

        .mobixa .message-rule {
          margin: 20px 0;
          border: 0;
          border-top: 1px solid var(--line);
        }

        .mobixa .message-quote {
          margin: 14px 0;
          padding: 6px 16px;
          border-inline-start: 3px solid var(--violet);
          border-radius: 4px;
          color: var(--muted);
        }

        .mobixa .table-wrap {
          margin: 14px 0;
          overflow-x: auto;
          border: 1px solid #fff;
          border-radius: 16px;
          background: var(--glass);
        }

        .mobixa .message-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 14.5px;
        }

        .mobixa .message-table th,
        .mobixa .message-table td {
          padding: 10px 14px;
          text-align: start;
          vertical-align: top;
          border-bottom: 1px solid var(--line);
        }

        .mobixa .message-table th {
          background: rgba(109, 76, 255, 0.07);
          font-weight: 600;
        }

        .mobixa .message-table tr:last-child td { border-bottom: 0; }

        .mobixa .message-table th,
        .mobixa .message-table td {
          min-width: 120px;
          white-space: normal;
        }

        .mobixa .message-list-item {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin: 6px 0;
        }

        .mobixa .list-dot,
        .mobixa .list-number {
          flex-shrink: 0;
          color: var(--violet);
          line-height: 2;
        }

        .mobixa .list-number {
          min-width: 1.4em;
          font-variant-numeric: tabular-nums;
        }

        .mobixa .list-content { min-width: 0; }

        .mobixa .inline-bold { font-weight: 700; }

        .mobixa .inline-code {
          direction: ltr;
          unicode-bidi: isolate;
          padding: 2px 7px;
          border: 1px solid var(--line);
          border-radius: 7px;
          background: rgba(255, 255, 255, 0.75);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 0.88em;
        }

        .mobixa .inline-link {
          color: #4a36d6;
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .mobixa .code-block {
          margin: 16px 0;
          overflow: hidden;
          direction: ltr;
          border: 1px solid #fff;
          border-radius: 18px;
          background: var(--glass);
          box-shadow: 0 8px 22px rgba(70, 55, 190, 0.08);
        }

        .mobixa .code-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 6px 8px 6px 14px;
          border-bottom: 1px solid var(--line);
          color: var(--muted);
          font-size: 12.5px;
        }

        .mobixa .code-language {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        }

        .mobixa .code-block pre {
          margin: 0;
          padding: 14px 16px;
          overflow-x: auto;
          direction: ltr;
          text-align: left;
          color: var(--ink);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 13.5px;
          line-height: 1.7;
        }

        .mobixa .code-block pre.wrap {
          white-space: pre-wrap;
          word-break: break-word;
        }

        .mobixa .code-block code { font-family: inherit; }

        .mobixa .tk-comment { color: #8a86a8; font-style: italic; }
        .mobixa .tk-string { color: #15803d; }
        .mobixa .tk-number { color: #b45309; }
        .mobixa .tk-keyword { color: #7c3aed; }
        .mobixa .tk-function { color: #1d4ed8; }
        .mobixa .tk-type { color: #a16207; }

        /* ---------- composer ---------- */

        .mobixa .composer-zone {
          flex-shrink: 0;
          padding: 8px 16px 18px;
        }

        .mobixa .image-preview-wrap {
          max-width: 760px;
          margin: 0 auto 10px;
        }

        .mobixa .image-preview-card {
          position: relative;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 8px 10px;
          border: 1px solid #fff;
          border-radius: 20px;
          background: var(--glass-strong);
          box-shadow: 0 10px 26px rgba(70, 55, 190, 0.1);
        }

        .mobixa .image-preview {
          width: 52px;
          height: 52px;
          border-radius: 12px;
          object-fit: cover;
        }

        .mobixa .image-preview-info {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .mobixa .image-preview-info span { font-size: 14px; }

        .mobixa .image-preview-info small {
          color: var(--muted);
          font-size: 12.5px;
        }

        .mobixa .remove-image {
          width: 30px;
          height: 30px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 50%;
          background: transparent;
          color: var(--muted);
        }

        .mobixa .remove-image:hover { background: rgba(109, 76, 255, 0.1); }
        .mobixa .remove-image svg { width: 16px; height: 16px; }

        .mobixa .composer {
          position: relative;
          max-width: 760px;
          margin: 0 auto;
          display: flex;
          align-items: flex-end;
          gap: 6px;
          padding: 8px;
          border: 1px solid #fff;
          border-radius: 30px;
          background: var(--glass-strong);
          box-shadow: 0 1px 0 #fff inset, 0 22px 54px rgba(70, 55, 190, 0.12);
          transition: border-color 0.25s ease, box-shadow 0.25s ease;
        }

        .mobixa .composer:focus-within {
          border-color: rgba(109, 76, 255, 0.4);
          box-shadow: 0 0 0 4px rgba(109, 76, 255, 0.1), 0 22px 54px rgba(70, 55, 190, 0.12);
        }

        .mobixa .upload,
        .mobixa .live-btn,
        .mobixa .send {
          flex-shrink: 0;
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 50%;
        }

        .mobixa .upload,
        .mobixa .live-btn {
          background: transparent;
          color: var(--muted);
        }

        .mobixa .upload:hover,
        .mobixa .live-btn:hover {
          background: rgba(109, 76, 255, 0.1);
          color: #4a36d6;
        }

        .mobixa .upload svg,
        .mobixa .live-btn svg { width: 20px; height: 20px; }

        .mobixa .upload-tooltip,
        .mobixa .live-tooltip { display: none; }

        .mobixa .composer textarea {
          flex: 1;
          min-width: 0;
          min-height: 40px;
          max-height: 160px;
          padding: 10px 6px;
          border: 0;
          outline: none;
          resize: none;
          background: transparent;
          color: var(--ink);
          font: inherit;
          font-size: 16px;
          line-height: 1.6;
        }

        .mobixa .composer textarea::placeholder { color: rgba(27, 23, 64, 0.4); }
        .mobixa .composer textarea:disabled { opacity: 0.6; }

        .mobixa .send {
          background: linear-gradient(135deg, #6d4cff, #3e7bff);
          color: #fff;
          box-shadow: 0 8px 18px rgba(109, 76, 255, 0.32);
        }

        .mobixa .send svg { width: 18px; height: 18px; }
        .mobixa .send:disabled {
          opacity: 0.35;
          box-shadow: none;
        }

        /* ---------- history panel ---------- */

        .mobixa .hist-backdrop {
          position: fixed;
          inset: 0;
          z-index: 40;
          background: rgba(27, 23, 64, 0.2);
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.25s ease;
        }

        .mobixa .hist-backdrop.show {
          opacity: 1;
          pointer-events: auto;
        }

        .mobixa .hist-panel {
          position: fixed;
          top: 0;
          right: 0;
          bottom: 0;
          z-index: 41;
          width: min(340px, 88vw);
          display: flex;
          flex-direction: column;
          padding: 20px 14px 16px;
          border-inline-start: 1px solid #fff;
          background: linear-gradient(160deg, #f7f4ff, #eaf1ff);
          box-shadow: -20px 0 50px rgba(70, 55, 190, 0.12);
          transform: translateX(100%);
          transition: transform 0.35s var(--ease);
        }

        .mobixa .hist-panel.open { transform: none; }

        .mobixa .hist-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          margin-bottom: 16px;
        }

        .mobixa .hist-head h2 {
          margin: 0;
          font-size: 17px;
          font-weight: 700;
          color: var(--ink);
        }

        .mobixa .hist-kicker { display: none; }

        .mobixa .hist-close {
          width: 36px;
          height: 36px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 12px;
          background: transparent;
          color: var(--muted);
        }

        .mobixa .hist-close:hover { background: rgba(255, 255, 255, 0.7); }
        .mobixa .hist-close svg { width: 18px; height: 18px; }

        .mobixa .hist-new {
          display: flex;
          align-items: center;
          gap: 8px;
          height: 42px;
          margin-bottom: 14px;
          padding: 0 14px;
          border: 1px solid rgba(109, 76, 255, 0.2);
          border-radius: 14px;
          background: #fff;
          color: #4a36d6;
          font-size: 14px;
          font-weight: 600;
        }

        .mobixa .hist-new:hover { box-shadow: 0 8px 20px rgba(109, 76, 255, 0.12); }
        .mobixa .hist-new svg { width: 16px; height: 16px; }

        .mobixa .hist-list {
          flex: 1;
          min-height: 0;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .mobixa .hist-item {
          display: flex;
          align-items: center;
          gap: 4px;
          padding-inline-end: 4px;
          border: 1px solid transparent;
          border-radius: 14px;
        }

        .mobixa .hist-item:hover { background: rgba(255, 255, 255, 0.6); }

        .mobixa .hist-item.active {
          border-color: #fff;
          background: rgba(255, 255, 255, 0.9);
          box-shadow: 0 6px 16px rgba(70, 55, 190, 0.08);
        }

        .mobixa .hist-open {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 3px;
          padding: 11px 12px;
          border: 0;
          background: transparent;
          text-align: start;
        }

        .mobixa .hist-title {
          width: 100%;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
          font-size: 14px;
          color: var(--ink);
        }

        .mobixa .hist-date {
          color: var(--muted);
          font-size: 12px;
        }

        .mobixa .hist-del {
          width: 32px;
          height: 32px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 10px;
          background: transparent;
          color: var(--muted);
          opacity: 0.6;
        }

        .mobixa .hist-del:hover {
          opacity: 1;
          color: #dc2626;
        }

        .mobixa .hist-del svg { width: 15px; height: 15px; }

        .mobixa .hist-empty {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 32px 12px;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.8;
          text-align: center;
        }

        .mobixa .hist-empty b {
          color: var(--ink);
          font-weight: 700;
        }

        /* ---------- mic ---------- */

        .mobixa .upload.is-on {
          background: linear-gradient(135deg, #6d4cff, #3e7bff);
          color: #fff;
          animation: cx-pulse 1.4s ease-in-out infinite;
        }

        @keyframes cx-pulse {
          0%, 100% { box-shadow: 0 0 0 0 rgba(109, 76, 255, 0.35); }
          50% { box-shadow: 0 0 0 8px rgba(109, 76, 255, 0); }
        }

        /* ---------- motion ---------- */

        @keyframes cx-in {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: none; }
        }

        @keyframes cx-dot {
          0%, 80%, 100% { opacity: 0.25; transform: translateY(0); }
          40% { opacity: 1; transform: translateY(-3px); }
        }

        @media (prefers-reduced-motion: reduce) {
          .mobixa * {
            animation: none !important;
            transition: none !important;
          }
        }
      `}</style>
    </main>
  );
}

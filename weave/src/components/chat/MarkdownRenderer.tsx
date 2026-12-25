import React, { useEffect, useMemo, useState } from "react";
import Markdown, { type Components, defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import type { Schema } from "hast-util-sanitize";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import { Check, Copy } from "lucide-react";
import { copyToClipboard } from "../../services/externalLauncher";
import { useI18n } from "../../services/i18n";

/**
 * Ported from OpenHands-main/src/components/features/markdown/markdown-renderer.tsx.
 * Deliberately disallows `style` and `data:` protocols for safe HTML rendering.
 */
export const MARKDOWN_SANITIZE_SCHEMA: Schema = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "className", "id"],
    a: [
      "href",
      "title",
      ["target", "_blank", "_self"],
      ["rel", /^(?!.*(?:^|\s)opener(?:\s|$))/i],
    ],
    img: [
      ...(defaultSchema.attributes?.img ?? []),
      "src",
      "alt",
      "title",
      "width",
      "height",
      "loading",
    ],
  },
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "img",
    "details",
    "summary",
    "figure",
    "figcaption",
    "mark",
    "kbd",
    "sub",
    "sup",
  ],
  protocols: {
    ...defaultSchema.protocols,
    src: ["http", "https"],
    href: ["http", "https", "mailto", "tel"],
  },
};

function useIsDarkMode(): boolean {
  const [dark, setDark] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : false,
  );
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") {
      return;
    }
    const target = document.documentElement;
    const sync = () => setDark(target.classList.contains("dark"));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(target, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return dark;
}

function CodeBlock({ language, value }: { language: string; value: string }) {
  const { t } = useI18n();
  const isDark = useIsDarkMode();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await copyToClipboard(value);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="my-2.5 rounded-xl border border-[#E5E5E1] dark:border-[#2E2E2A] overflow-hidden bg-[#FAFAF9] dark:bg-[#1E1E1C]">
      <div className="px-3 py-1.5 border-b border-[#EAEAE6] dark:border-[#2E2E2A] flex items-center justify-between text-[11px] bg-[#F4F4F2] dark:bg-[#262624]">
        <span className="font-mono-code text-[#686864] dark:text-[#A4A49D]">
          {language || "text"}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[#686864] dark:text-[#A4A49D] hover:text-[#141413] dark:hover:text-[#F1F1EE] hover:bg-[#E8E8E5] dark:hover:bg-[#32322E] transition"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-[#15803D] dark:text-[#86EFAC]" />
              <span className="text-[#15803D] dark:text-[#86EFAC]">
                {t("已复制", "Copied")}
              </span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>{t("复制", "Copy")}</span>
            </>
          )}
        </button>
      </div>
      <SyntaxHighlighter
        language={language || "text"}
        style={isDark ? oneDark : oneLight}
        PreTag="div"
        customStyle={{
          margin: 0,
          padding: "12px 14px",
          fontSize: "12px",
          lineHeight: "1.55",
          background: "transparent",
          fontFamily:
            '"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
        }}
      >
        {value}
      </SyntaxHighlighter>
    </div>
  );
}

export interface MarkdownRendererProps {
  children?: string;
  content?: string;
  allowHtml?: boolean;
  compact?: boolean;
  className?: string;
}

const remarkPlugins = [remarkGfm, remarkBreaks];
const htmlRehypePlugins = [
  rehypeRaw,
  [rehypeSanitize, MARKDOWN_SANITIZE_SCHEMA] as [
    typeof rehypeSanitize,
    Schema,
  ],
];

function MarkdownRendererComponent({
  children,
  content,
  allowHtml = true,
  compact = false,
  className = "",
}: MarkdownRendererProps) {
  const source = content ?? children ?? "";

  const components = useMemo<Components>(
    () => ({
      p: ({ children: pChildren }) => (
        <p className={compact ? "m-0 leading-6" : "my-2 first:mt-0 last:mb-0 leading-6"}>
          {pChildren}
        </p>
      ),
      h1: ({ children: hChildren }) => (
        <h1 className="text-[18px] font-semibold mt-4 mb-2 text-[#141413] dark:text-[#F1F1EE]">
          {hChildren}
        </h1>
      ),
      h2: ({ children: hChildren }) => (
        <h2 className="text-[16px] font-semibold mt-3.5 mb-1.5 text-[#141413] dark:text-[#F1F1EE]">
          {hChildren}
        </h2>
      ),
      h3: ({ children: hChildren }) => (
        <h3 className="text-[14px] font-semibold mt-3 mb-1 text-[#141413] dark:text-[#F1F1EE]">
          {hChildren}
        </h3>
      ),
      ul: ({ children: lChildren }) => (
        <ul className="my-2 pl-5 list-disc space-y-1 text-[#3F3F3C] dark:text-[#D2D2CC]">
          {lChildren}
        </ul>
      ),
      ol: ({ children: lChildren }) => (
        <ol className="my-2 pl-5 list-decimal space-y-1 text-[#3F3F3C] dark:text-[#D2D2CC]">
          {lChildren}
        </ol>
      ),
      li: ({ children: lChildren }) => <li className="leading-6">{lChildren}</li>,
      blockquote: ({ children: bChildren }) => (
        <blockquote className="my-2 pl-3 border-l-2 border-[#D6D6D1] dark:border-[#3F3F3A] text-[#686864] dark:text-[#A4A49D] italic">
          {bChildren}
        </blockquote>
      ),
      hr: () => <hr className="my-3 border-[#E8E8E5] dark:border-[#2E2E2A]" />,
      a: ({ href, children: aChildren }) => (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#1D4ED8] dark:text-[#93C5FD] underline underline-offset-2 hover:opacity-80 break-all"
        >
          {aChildren}
        </a>
      ),
      table: ({ children: tChildren }) => (
        <div className="my-2.5 overflow-x-auto rounded-lg border border-[#E8E8E5] dark:border-[#2E2E2A]">
          <table className="w-full text-[12px] border-collapse">{tChildren}</table>
        </div>
      ),
      th: ({ children: thChildren }) => (
        <th className="px-3 py-1.5 bg-[#F4F4F2] dark:bg-[#262624] border-b border-[#E8E8E5] dark:border-[#2E2E2A] text-left font-medium text-[#141413] dark:text-[#F1F1EE]">
          {thChildren}
        </th>
      ),
      td: ({ children: tdChildren }) => (
        <td className="px-3 py-1.5 border-b border-[#EFEFED] dark:border-[#2E2E2A] text-[#3F3F3C] dark:text-[#D2D2CC] align-top">
          {tdChildren}
        </td>
      ),
      code: ({ className: codeClassName, children: cChildren }) => {
        const match = /language-(\w+)/.exec(codeClassName || "");
        const raw = String(cChildren ?? "").replace(/\n$/, "");
        const isBlock = Boolean(match) || raw.includes("\n");
        if (isBlock) {
          return <CodeBlock language={match?.[1] ?? "text"} value={raw} />;
        }
        return (
          <code className="font-mono-code text-[12px] px-1.5 py-0.5 rounded bg-[#F4F4F2] dark:bg-[#262624] border border-[#E8E8E5] dark:border-[#2E2E2A] text-[#141413] dark:text-[#F1F1EE]">
            {cChildren}
          </code>
        );
      },
      pre: ({ children: preChildren }) => <>{preChildren}</>,
    }),
    [compact],
  );

  return (
    <div
      data-testid="markdown-renderer"
      className={`min-w-0 text-[13.5px] leading-6 text-[#141413] dark:text-[#F1F1EE] break-words ${className}`.trim()}
    >
      <Markdown
        components={components}
        remarkPlugins={remarkPlugins}
        rehypePlugins={allowHtml ? htmlRehypePlugins : undefined}
        urlTransform={defaultUrlTransform}
      >
        {source}
      </Markdown>
    </div>
  );
}

export const MarkdownRenderer = React.memo(MarkdownRendererComponent);

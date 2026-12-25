import React from "react";
import { Check, Copy, FileText, Search, Terminal } from "lucide-react";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import { copyToClipboard } from "../../../services/externalLauncher";
import { useI18n, type Language } from "../../../services/i18n";
import { MarkdownRenderer } from "../../shared/MarkdownRenderer";
import { MAX_CONTENT_LENGTH } from "../logic/eventContentHelpers";
import { usePersistentExpansion } from "../stores/useExpansionStore";
import {
  SecurityRisk,
  type Action,
  type ActionEvent,
  type FileEditorAction,
  type FileEditorObservation,
  type ImageContent,
  type Observation,
  type ObservationEvent,
  type OpenHandsEvent,
  type StrReplaceEditorAction,
  type StrReplaceEditorObservation,
  type TextContent,
} from "../types/ohEvents";
import { isActionEvent, isObservationEvent } from "../types/typeGuards";
import { cn } from "../utils/cn";
import { isMarkdownFilePath } from "../utils/fileValidation";
import { useEventExpansionKey } from "./RowExpansionContext";

// =============================================================================
// Path Interactive Context (mirrors OpenHands-main PathInteractiveContext)
// =============================================================================

export const PathInteractiveContext = React.createContext(true);

// =============================================================================
// Visualizer Registry Types & Helpers
// =============================================================================

type ActionKind = Action["kind"];
type ObservationKind = Observation["kind"];
type ActionByKind<K extends ActionKind> = Extract<Action, { kind: K }>;
type ObservationByKind<K extends ObservationKind> = Extract<
  Observation,
  { kind: K }
>;

export interface VisualizerProps<A extends Action, O extends Observation> {
  action?: ActionEvent<A>;
  observation?: ObservationEvent<O>;
  lang?: Language;
}

export interface ToolVisualizer<
  AK extends ActionKind,
  OK extends ObservationKind,
> {
  actionKinds: AK[];
  observationKinds?: OK[];
  Body: React.FC<VisualizerProps<ActionByKind<AK>, ObservationByKind<OK>>>;
}

export interface RegisteredVisualizer {
  actionKinds: string[];
  observationKinds?: string[];
  Body: React.FC<VisualizerProps<Action, Observation>>;
}

export const defineVisualizer = <
  AK extends ActionKind,
  OK extends ObservationKind = never,
>(
  visualizer: ToolVisualizer<AK, OK>,
): RegisteredVisualizer => visualizer as unknown as RegisteredVisualizer;

export const textFromContent = (
  content: Array<TextContent | ImageContent> | undefined,
): string =>
  (content ?? [])
    .filter((c): c is TextContent => c.type === "text")
    .map((c) => c.text)
    .join("\n");

export const getLanguageFromPath = (path: string): string => {
  const filename = path.split(/[\\/]/).pop();
  if (filename?.toLowerCase() === "dockerfile") {
    return "dockerfile";
  }
  const extension = filename?.split(".").pop()?.toLowerCase();
  switch (extension) {
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "javascript";
    case "ts":
    case "tsx":
    case "mts":
    case "cts":
      return "typescript";
    case "py":
    case "pyi":
      return "python";
    case "html":
    case "htm":
      return "html";
    case "css":
    case "scss":
    case "less":
      return "css";
    case "json":
    case "jsonc":
    case "jsonl":
      return "json";
    case "md":
    case "markdown":
    case "mdx":
      return "markdown";
    case "yml":
    case "yaml":
      return "yaml";
    case "sh":
    case "bash":
    case "zsh":
      return "bash";
    case "ps1":
    case "psm1":
      return "powershell";
    case "dockerfile":
      return "dockerfile";
    case "rs":
      return "rust";
    case "go":
      return "go";
    case "java":
      return "java";
    case "cpp":
    case "cc":
    case "cxx":
    case "hpp":
      return "cpp";
    case "c":
    case "h":
      return "c";
    case "rb":
      return "ruby";
    case "php":
      return "php";
    case "sql":
      return "sql";
    case "toml":
      return "toml";
    default:
      return "text";
  }
};

function useIsDarkMode(): boolean {
  const [dark, setDark] = React.useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : false,
  );
  React.useEffect(() => {
    if (
      typeof document === "undefined" ||
      typeof MutationObserver === "undefined"
    ) {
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

// =============================================================================
// Primitives
// =============================================================================

export function CopyableContentWrapper({
  text,
  children,
}: {
  text: string;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const [isHovering, setIsHovering] = React.useState(false);
  const [isCopied, setIsCopied] = React.useState(false);

  const handleCopy = async () => {
    if (await copyToClipboard(text)) {
      setIsCopied(true);
    }
  };

  React.useEffect(() => {
    if (!isCopied) return;
    const timeout = window.setTimeout(() => setIsCopied(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [isCopied]);

  return (
    <div
      className="relative"
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
    >
      <div className="absolute top-2 right-2 z-10">
        <button
          hidden={!isHovering && !isCopied}
          disabled={isCopied}
          data-testid="copy-to-clipboard"
          type="button"
          onClick={handleCopy}
          aria-label={isCopied ? t("已复制", "Copied") : t("复制", "Copy")}
          className="flex items-center justify-center rounded-md border border-border bg-surface-raised/90 p-1 text-muted shadow-subtle transition-colors hover:bg-interactive-hover hover:text-foreground cursor-pointer"
        >
          {isCopied ? (
            <Check className="h-3.5 w-3.5 text-status-success" />
          ) : (
            <Copy className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      {children}
    </div>
  );
}

export interface CodeBlockProps {
  code: string;
  language?: string;
  copy?: boolean;
  placeholder?: string;
  expandable?: boolean;
  wrapLongLines?: boolean;
  expansionKey?: string;
}

export function CodeBlock({
  code,
  language,
  copy = true,
  placeholder,
  expandable = false,
  wrapLongLines = false,
  expansionKey = "code-block",
}: CodeBlockProps) {
  const { t } = useI18n();
  const isDark = useIsDarkMode();
  const key = useEventExpansionKey(expansionKey);
  const [isExpanded, toggleExpanded] = usePersistentExpansion(key, false);
  const isTruncated = code.length > MAX_CONTENT_LENGTH;
  const display =
    isTruncated && !(expandable && isExpanded)
      ? `${code.slice(0, MAX_CONTENT_LENGTH)}…`
      : code;
  const text = display.trim() || placeholder || "";
  const canCopy = copy && code.trim().length > 0;
  const toggleLabel = isExpanded
    ? t("收起", "Collapse")
    : t("展开全部", "Expand");

  const block = (
    <div className="overflow-hidden rounded-lg border border-border-subtle bg-surface-deep">
      <SyntaxHighlighter
        language={language || "text"}
        style={isDark ? oneDark : oneLight}
        PreTag="div"
        wrapLongLines={wrapLongLines}
        customStyle={{
          margin: 0,
          padding: "0.5rem 0.75rem",
          fontSize: "0.75rem",
          lineHeight: "1.125rem",
          background: "transparent",
          fontFamily:
            '"JetBrains Mono", "SF Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
          ...(wrapLongLines ? { whiteSpace: "pre-wrap" } : {}),
        }}
        codeTagProps={{
          style: {
            fontSize: "inherit",
            lineHeight: "inherit",
            ...(wrapLongLines ? { whiteSpace: "pre-wrap" } : {}),
          },
        }}
      >
        {text}
      </SyntaxHighlighter>
    </div>
  );

  return (
    <div className="flex flex-col gap-1">
      {canCopy ? (
        <CopyableContentWrapper text={code}>{block}</CopyableContentWrapper>
      ) : (
        block
      )}
      {expandable && isTruncated && (
        <button
          type="button"
          onClick={() => toggleExpanded()}
          className="self-start text-xs text-muted transition-colors hover:text-foreground hover:underline cursor-pointer"
        >
          {toggleLabel}
        </button>
      )}
    </div>
  );
}

type DiffRow = { type: "add" | "del" | "ctx"; text: string };

const DIFF_CONTEXT = 3;
const DIFF_MAX_ROWS = 300;
const LCS_CELL_BUDGET = 250_000;

const lcsDiff = (a: string[], b: string[]): DiffRow[] => {
  if (a.length * b.length > LCS_CELL_BUDGET) {
    return [
      ...a.map((text): DiffRow => ({ type: "del", text })),
      ...b.map((text): DiffRow => ({ type: "add", text })),
    ];
  }
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: "ctx", text: a[i] });
      i += 1;
      j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      rows.push({ type: "del", text: a[i] });
      i += 1;
    } else {
      rows.push({ type: "add", text: b[j] });
      j += 1;
    }
  }
  while (i < n) {
    rows.push({ type: "del", text: a[i] });
    i += 1;
  }
  while (j < m) {
    rows.push({ type: "add", text: b[j] });
    j += 1;
  }
  return rows;
};

const computeLineDiff = (oldText: string, newText: string): DiffRow[] => {
  const a = oldText.split("\n");
  const b = newText.split("\n");

  let lo = 0;
  while (lo < a.length && lo < b.length && a[lo] === b[lo]) lo += 1;
  let hiA = a.length;
  let hiB = b.length;
  while (hiA > lo && hiB > lo && a[hiA - 1] === b[hiB - 1]) {
    hiA -= 1;
    hiB -= 1;
  }

  const lead = a.slice(Math.max(0, lo - DIFF_CONTEXT), lo);
  const trail = a.slice(hiA, Math.min(a.length, hiA + DIFF_CONTEXT));

  return [
    ...lead.map((text): DiffRow => ({ type: "ctx", text })),
    ...lcsDiff(a.slice(lo, hiA), b.slice(lo, hiB)),
    ...trail.map((text): DiffRow => ({ type: "ctx", text })),
  ];
};

const DIFF_ROW_STYLE: Record<DiffRow["type"], string> = {
  add: "diff-add",
  del: "diff-del",
  ctx: "text-muted",
};
const DIFF_ROW_PREFIX: Record<DiffRow["type"], string> = {
  add: "+ ",
  del: "- ",
  ctx: "  ",
};

export function DiffView({
  oldText,
  newText,
}: {
  oldText: string;
  newText: string;
}) {
  const { t } = useI18n();
  const rows = computeLineDiff(oldText, newText);
  const truncated = rows.length > DIFF_MAX_ROWS;
  const shown = truncated ? rows.slice(0, DIFF_MAX_ROWS) : rows;

  return (
    <div className="flex flex-col gap-1" data-testid="tool-diff-view">
      <div className="max-h-80 overflow-auto rounded-lg border border-border-subtle bg-surface font-mono-code text-xs leading-5">
        {shown.map((row, index) => (
          <div
            key={`${index}-${row.type}`}
            className={cn(
              "whitespace-pre-wrap px-2.5",
              DIFF_ROW_STYLE[row.type],
            )}
          >
            {`${DIFF_ROW_PREFIX[row.type]}${row.text}`}
          </div>
        ))}
      </div>
      {truncated && (
        <span className="text-xs text-muted">
          {t("输出已截断", "Truncated")}
        </span>
      )}
    </div>
  );
}

export function FilePathChip({
  path,
  range,
}: {
  path: string;
  range?: string;
}) {
  return (
    <span
      data-testid="file-path-chip"
      title={path}
      className="inline-flex max-w-full items-center gap-1.5 self-start rounded-md border border-border-subtle bg-surface-raised px-2 py-0.5 text-left font-mono-code text-xs text-foreground"
    >
      <FileText className="h-3.5 w-3.5 flex-shrink-0 text-muted" />
      <span className="break-all">{range ? `${path}:${range}` : path}</span>
    </span>
  );
}

export function KeyValueGrid({
  rows,
}: {
  rows: Array<{ label: string; value: React.ReactNode }>;
}) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
      {rows.map(({ label, value }) => (
        <React.Fragment key={label}>
          <span className="text-muted">{label}</span>
          <span className="break-all font-mono-code text-foreground">
            {value}
          </span>
        </React.Fragment>
      ))}
    </div>
  );
}

export function MarkdownFilePreview({
  content,
  path,
}: {
  content: string;
  path: string;
}) {
  const fileName = path.split(/[/\\]/).pop() || path;

  return (
    <CopyableContentWrapper text={content}>
      <div
        className="w-full overflow-hidden rounded-xl border border-border bg-surface"
        data-testid="markdown-file-preview"
      >
        <div
          data-testid="markdown-file-preview-content"
          className="custom-scrollbar max-h-48 overflow-y-auto px-4 py-3 text-foreground"
        >
          <MarkdownRenderer compact>{content}</MarkdownRenderer>
        </div>
        <div className="flex h-9 items-center justify-between gap-2 border-t border-border bg-surface-raised px-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <FileText className="h-3.5 w-3.5 flex-shrink-0 text-muted" />
            <span className="truncate font-mono-code text-2xs leading-4 text-muted">
              {fileName}
            </span>
          </div>
        </div>
      </div>
    </CopyableContentWrapper>
  );
}

export function OutputPane({
  output,
  exitCode,
  copy = true,
  expansionKey,
}: {
  output: string;
  exitCode?: number | null;
  copy?: boolean;
  expansionKey?: string;
}) {
  const { t } = useI18n();
  const showExitBadge = exitCode != null && exitCode !== 0 && exitCode !== -1;

  return (
    <div className="flex flex-col gap-1">
      {showExitBadge && (
        <span className="self-start rounded bg-danger-soft px-1.5 py-0.5 font-mono-code text-xs text-danger-soft-foreground">
          {t(`退出码: ${exitCode}`, `Exit code: ${exitCode}`)}
        </span>
      )}
      <CodeBlock
        code={output}
        language="bash"
        copy={copy}
        placeholder={t("(无输出)", "(no output)")}
        expandable
        wrapLongLines
        expansionKey={expansionKey}
      />
    </div>
  );
}

// =============================================================================
// Tool Visualizers
// =============================================================================

export const bashVisualizer = defineVisualizer({
  actionKinds: ["ExecuteBashAction", "TerminalAction"],
  observationKinds: ["ExecuteBashObservation", "TerminalObservation"],
  Body: function BashBody({ action, observation, lang }) {
    const { t, lang: ctxLang } = useI18n();
    const effectiveLang = lang ?? ctxLang;
    const isEn = effectiveLang === "en-US";
    const command =
      observation?.observation.command ?? action?.action.command ?? "";
    const risk = action?.security_risk;

    return (
      <div className="flex flex-col gap-2">
        {command && (
          <div className="flex flex-col gap-1">
            <span className="inline-flex items-center gap-1.5 text-2xs font-medium text-muted">
              <Terminal className="h-3 w-3" />
              {isEn ? "Command" : t("执行命令", "Command")}
            </span>
            <CodeBlock code={command} language="bash" />
          </div>
        )}
        {(risk === SecurityRisk.HIGH || risk === SecurityRisk.MEDIUM) && (
          <span className="text-xs text-danger-soft-foreground">
            {risk === SecurityRisk.HIGH
              ? isEn
                ? "Security risk: High"
                : "安全风险：高"
              : isEn
                ? "Security risk: Medium"
                : "安全风险：中"}
          </span>
        )}
        {observation && (
          <OutputPane
            output={textFromContent(observation.observation.content)}
            exitCode={observation.observation.exit_code}
            expansionKey="bash-output"
          />
        )}
      </div>
    );
  },
});

type FileEditorCardProps = VisualizerProps<
  FileEditorAction | StrReplaceEditorAction,
  FileEditorObservation | StrReplaceEditorObservation
>;

const resolveEditorPath = ({
  action,
  observation,
}: FileEditorCardProps): string =>
  observation?.observation.path ?? action?.action.path ?? "";

export const fileEditorVisualizer = defineVisualizer({
  actionKinds: ["FileEditorAction", "StrReplaceEditorAction"],
  observationKinds: ["FileEditorObservation", "StrReplaceEditorObservation"],
  Body: function FileEditorBody({ action, observation }) {
    const path = resolveEditorPath({ action, observation });
    const command = observation?.observation.command ?? action?.action.command;
    const language = getLanguageFromPath(path);

    const viewRange = action?.action.view_range;
    const range =
      command === "view" && viewRange
        ? `${viewRange[0]}-${viewRange[1]}`
        : undefined;
    const chip = path ? <FilePathChip path={path} range={range} /> : null;

    const renderFileContent = (content: string) => {
      if (path && command === "create" && isMarkdownFilePath(path)) {
        return {
          chip: null as React.ReactNode,
          body: <MarkdownFilePreview content={content} path={path} />,
        };
      }
      return {
        chip,
        body: <CodeBlock code={content} language={language} expandable />,
      };
    };

    if (observation) {
      const obs = observation.observation;
      let body: React.ReactNode = null;
      let leadingChip: React.ReactNode = chip;
      if (obs.error) {
        body = (
          <span className="whitespace-pre-wrap text-xs text-danger">
            {obs.error}
          </span>
        );
      } else if (obs.old_content != null && obs.new_content != null) {
        body = <DiffView oldText={obs.old_content} newText={obs.new_content} />;
      } else {
        const content =
          obs.new_content ||
          obs.output ||
          (obs.content ? textFromContent(obs.content) : "");
        if (content) {
          const rendered = renderFileContent(content);
          leadingChip = rendered.chip;
          body = rendered.body;
        }
      }
      return (
        <div className="flex flex-col gap-2">
          {leadingChip}
          {body}
        </div>
      );
    }

    if (action) {
      const act = action.action;
      let body: React.ReactNode = null;
      let leadingChip: React.ReactNode = chip;
      if (act.command === "create" && act.file_text) {
        const rendered = renderFileContent(act.file_text);
        leadingChip = rendered.chip;
        body = rendered.body;
      } else if (
        (act.command === "str_replace" || act.command === "insert") &&
        act.new_str != null
      ) {
        body = <DiffView oldText={act.old_str ?? ""} newText={act.new_str} />;
      }
      return (
        <div className="flex flex-col gap-2">
          {leadingChip}
          {body}
        </div>
      );
    }

    return null;
  },
});

export const searchVisualizer = defineVisualizer({
  actionKinds: ["GrepAction", "GlobAction"],
  observationKinds: ["GrepObservation", "GlobObservation"],
  Body: function SearchBody({ action, observation, lang }) {
    const { lang: ctxLang } = useI18n();
    const isEn = (lang ?? ctxLang) === "en-US";
    const obs = observation?.observation;
    const act = action?.action;

    const pattern = obs?.pattern ?? act?.pattern ?? "";
    const path = obs?.search_path ?? act?.path ?? "";
    const include = obs
      ? "include_pattern" in obs
        ? obs.include_pattern
        : null
      : act && "include" in act
        ? act.include
        : null;

    const results = obs ? ("matches" in obs ? obs.matches : obs.files) : [];

    const rows = [
      { label: isEn ? "Pattern" : "匹配模式", value: pattern },
      ...(path ? [{ label: isEn ? "Path" : "路径", value: path }] : []),
      ...(include
        ? [{ label: isEn ? "Include" : "包含", value: include }]
        : []),
    ];

    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-start gap-2">
          <Search className="mt-0.5 h-3.5 w-3.5 flex-shrink-0 text-muted" />
          <KeyValueGrid rows={rows} />
        </div>
        {obs &&
          (obs.is_error ? (
            <span className="whitespace-pre-wrap text-xs text-danger">
              {textFromContent(obs.content)}
            </span>
          ) : results.length === 0 ? (
            <span className="text-xs text-muted">
              {isEn ? "No results found" : "未找到匹配结果"}
            </span>
          ) : (
            <div className="flex flex-col gap-1">
              <span className="text-xs text-muted">
                {isEn
                  ? `${results.length} results`
                  : `共 ${results.length} 条结果`}
              </span>
              <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto rounded-lg border border-border-subtle bg-surface-raised p-2 font-mono-code text-xs text-foreground">
                {results.map((file, idx) => (
                  <span key={`${file}-${idx}`} className="break-all">
                    {file}
                  </span>
                ))}
              </div>
              {obs.truncated && (
                <span className="text-xs text-muted">
                  {isEn ? "Truncated" : "结果已截断"}
                </span>
              )}
            </div>
          ))}
      </div>
    );
  },
});

function TaskMarkdownSection({
  label,
  text,
  isError = false,
}: {
  label: string;
  text: string;
  isError?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted">{label}</span>
      <CopyableContentWrapper text={text}>
        <div
          className={cn(
            "overflow-auto rounded-lg border border-border-subtle bg-surface-raised p-2.5 text-xs",
            isError ? "text-danger" : "text-foreground",
          )}
        >
          <MarkdownRenderer compact>{text}</MarkdownRenderer>
        </div>
      </CopyableContentWrapper>
    </div>
  );
}

export const taskVisualizer = defineVisualizer({
  actionKinds: ["TaskAction"],
  observationKinds: ["TaskObservation"],
  Body: function TaskBody({ action, observation, lang }) {
    const { lang: ctxLang } = useI18n();
    const isEn = (lang ?? ctxLang) === "en-US";
    const act = action?.action;
    const obs = observation?.observation;

    const subagent = obs?.subagent ?? act?.subagent_type ?? "";
    const taskId = obs?.task_id;
    const query = act?.prompt?.trim() ?? "";
    const answer = obs ? textFromContent(obs.content).trim() : "";

    const rows = [
      ...(subagent
        ? [{ label: isEn ? "Subagent" : "子代理", value: subagent }]
        : []),
      ...(taskId
        ? [{ label: isEn ? "Task ID" : "任务 ID", value: taskId }]
        : []),
    ];

    return (
      <div className="flex flex-col gap-2">
        {rows.length > 0 && <KeyValueGrid rows={rows} />}
        {query && (
          <TaskMarkdownSection
            label={isEn ? "Query" : "委派指令"}
            text={query}
          />
        )}
        {answer && (
          <TaskMarkdownSection
            label={isEn ? "Result" : "执行结果"}
            text={answer}
            isError={obs?.is_error}
          />
        )}
      </div>
    );
  },
});

// =============================================================================
// Dispatcher Registry & resolveToolBody
// =============================================================================

const ALL_VISUALIZERS: RegisteredVisualizer[] = [
  bashVisualizer,
  fileEditorVisualizer,
  searchVisualizer,
  taskVisualizer,
];

const indexByKind = (
  kindsOf: (visualizer: RegisteredVisualizer) => string[] | undefined,
): Map<string, RegisteredVisualizer> =>
  new Map(
    ALL_VISUALIZERS.flatMap((visualizer) =>
      (kindsOf(visualizer) ?? []).map((kind) => [kind, visualizer] as const),
    ),
  );

export const actionVisualizers = indexByKind((v) => v.actionKinds);
export const observationVisualizers = indexByKind((v) => v.observationKinds);

export function resolveVisualizerBody(
  event: OpenHandsEvent,
  correspondingAction?: ActionEvent,
  lang?: Language,
): React.ReactNode | null {
  if (isActionEvent(event)) {
    const visualizer = actionVisualizers.get(event.action.kind);
    if (visualizer) {
      return <visualizer.Body action={event} lang={lang} />;
    }
  } else if (isObservationEvent(event)) {
    const visualizer = observationVisualizers.get(event.observation.kind);
    if (visualizer) {
      return (
        <visualizer.Body
          action={correspondingAction}
          observation={event}
          lang={lang}
        />
      );
    }
  }
  return null;
}

/**
 * Resolves a rich React tool body for `getEventContent` in `logic/eventContentHelpers.tsx`.
 * Accepts either `(event, lang, correspondingAction?)` or `(event, correspondingAction)`.
 */
export function resolveToolBody(
  event: OpenHandsEvent,
  langOrAction?: Language | ActionEvent,
  maybeAction?: ActionEvent,
): React.ReactNode | null {
  const lang = typeof langOrAction === "string" ? langOrAction : undefined;
  const correspondingAction =
    typeof langOrAction === "object" ? langOrAction : maybeAction;
  return resolveVisualizerBody(event, correspondingAction, lang);
}

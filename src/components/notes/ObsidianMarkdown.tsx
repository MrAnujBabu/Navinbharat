import { Children, isValidElement, useMemo, useRef, useState, type ReactNode } from "react";
import { Markdown } from "../Markdown";
import { Info, Quote, AlertTriangle, Lightbulb, FileText, Link2, ChevronRight, HelpCircle } from "lucide-react";
import type { ComponentProps } from "react";

type CalloutType = "info" | "quote" | "note" | "tip" | "warning" | "success" | "example";

const CALLOUT_META: Record<CalloutType, { label: string; cls: string; Icon: typeof Info }> = {
  info:    { label: "Info",    cls: "border-sky-400/70 bg-sky-50 dark:bg-sky-950/40",           Icon: Info },
  quote:   { label: "Quote",   cls: "border-violet-400/70 bg-violet-50 dark:bg-violet-950/30",  Icon: Quote },
  note:    { label: "Note",    cls: "border-slate-400/70 bg-slate-50 dark:bg-slate-900/40",     Icon: FileText },
  tip:     { label: "Tip",     cls: "border-emerald-400/70 bg-emerald-50 dark:bg-emerald-950/40", Icon: Lightbulb },
  warning: { label: "Warning", cls: "border-amber-500/70 bg-amber-50 dark:bg-amber-950/40",     Icon: AlertTriangle },
  success: { label: "Success", cls: "border-green-500/70 bg-green-50 dark:bg-green-950/40",     Icon: Lightbulb },
  example: { label: "Example", cls: "border-fuchsia-400/70 bg-fuchsia-50 dark:bg-fuchsia-950/30", Icon: FileText },
};

/** Recall cards (`> [!recall-red]- Question`): colour comes from the suffix. */
const RECALL_CLS: Record<string, string> = {
  red: "border-red-400/70 bg-red-50 dark:bg-red-950/30",
  green: "border-green-500/70 bg-green-50 dark:bg-green-950/40",
  blue: "border-sky-400/70 bg-sky-50 dark:bg-sky-950/40",
  yellow: "border-amber-500/70 bg-amber-50 dark:bg-amber-950/40",
};

export interface ParsedCallout {
  rawType: string;
  /** "-" starts closed, "+" starts open, "" is not foldable (Obsidian's rule). */
  fold: "" | "+" | "-";
  title: ReactNode[];
  /** Lines that follow the title inside the same paragraph. */
  body: ReactNode[];
}

/** Read `[!type]- Title` from a blockquote's first paragraph; the title ends at the first line break. */
export function parseCallout(firstParagraphChildren: ReactNode): ParsedCallout | null {
  const children = Children.toArray(firstParagraphChildren);
  const head = children[0];
  if (typeof head !== "string") return null;
  const marker = /^\s*\[!([\w-]+)\]([+-]?)[ \t]*/.exec(head);
  if (!marker) return null;
  const title: ReactNode[] = [];
  const body: ReactNode[] = [];
  let inBody = false;
  children.forEach((child, index) => {
    const node = index === 0 ? head.slice(marker[0].length) : child;
    if (!inBody && typeof node === "string") {
      const lineBreak = node.indexOf("\n");
      if (lineBreak >= 0) {
        if (node.slice(0, lineBreak)) title.push(node.slice(0, lineBreak));
        if (node.slice(lineBreak + 1)) body.push(node.slice(lineBreak + 1));
        inBody = true;
        return;
      }
    }
    if (node !== "") (inBody ? body : title).push(node);
  });
  return { rawType: marker[1].toLowerCase(), fold: marker[2] as ParsedCallout["fold"], title, body };
}

/** Foldable callout: the question shows, the answer opens on tap. The answer stays in the page
 *  (hidden) so saved highlights inside it keep their place. */
function FoldCallout({ cls, title, defaultOpen, children }: { cls: string; title: ReactNode; defaultOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`my-4 rounded-lg border-l-4 ${cls} px-3 py-2.5 not-italic`} data-callout-fold={open ? "open" : "closed"}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        className="flex cursor-pointer items-start gap-1.5 text-[14px] font-semibold leading-relaxed text-foreground"
        onClick={() => {
          // Finishing a text selection on the question is not a tap.
          const selection = window.getSelection();
          if (selection && !selection.isCollapsed) return;
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          setOpen((value) => !value);
        }}
      >
        <ChevronRight aria-hidden="true" className={`mt-1 h-4 w-4 shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`} />
        <span className="min-w-0">{title}</span>
      </div>
      <div hidden={!open} className="mt-1.5 pl-[22px] text-[14px] leading-relaxed [&_p:last-child]:mb-0 [&_p]:my-1.5">
        {children}
      </div>
    </div>
  );
}

/**
 * Pre-process Obsidian-isms before handing the markdown to react-markdown:
 *  - `[[Wikilink|alias]]` → `[alias](#nb-wiki:Wikilink)` so it renders as a link
 *    we can style and (optionally) intercept with onOpenLink.
 */
function preprocess(md: string): string {
  return md.replace(/\[\[([^\]]+)\]\]/g, (_m, inner: string) => {
    const [target, alias] = inner.split("|").map((s) => s.trim());
    const label = alias || target;
    return `[${label}](#nb-wiki:${encodeURIComponent(target)})`;
  });
}



interface Props {
  children: string;
  onOpenLink?: (name: string) => void;
}

/**
 * Obsidian-flavoured markdown: callouts (`> [!info]`), wikilinks (`[[Name]]`),
 * GFM tables/lists, fenced code, task lists. Renders inside an article using
 * the project's `.markdown-body flexoki` look + extra polish for tables/code.
 */
export function ObsidianMarkdown({ children, onOpenLink }: Props) {
  const md = useMemo(() => preprocess(children), [children]);

  // Kept in a ref so the renderers below stay the same functions on every render: a new
  // function is a new component to React, which would remount the notes and close open answers.
  const onOpenLinkRef = useRef(onOpenLink);
  onOpenLinkRef.current = onOpenLink;

  const components = useMemo<ComponentProps<typeof Markdown>["components"]>(() => ({
    blockquote(props) {
      // Detect "[!type] Title" on the first paragraph of the blockquote.
      const kids = Children.toArray(props.children as ReactNode);
      const firstP = kids.find((c) => isValidElement(c) && (c.type === "p" || (c as { props?: unknown })?.props));
      const parsed = isValidElement(firstP)
        ? parseCallout((firstP.props as { children?: ReactNode }).children)
        : null;
      if (!parsed) {
        return (
          <blockquote className="border-l-4 border-primary/40 bg-muted/30 pl-4 pr-3 py-2 my-3 italic text-foreground/90 rounded-r-md">
            {props.children}
          </blockquote>
        );
      }
      const isRecall = parsed.rawType.startsWith("recall");
      const type: CalloutType = CALLOUT_META[parsed.rawType as CalloutType] ? (parsed.rawType as CalloutType) : "note";
      const meta = CALLOUT_META[type];
      const cls = isRecall ? (RECALL_CLS[parsed.rawType.split("-")[1] ?? "red"] ?? RECALL_CLS.red) : meta.cls;
      const Icon = isRecall ? HelpCircle : meta.Icon;
      // Drop the first paragraph (the "[!type] Title" line) — keep the rest.
      const firstIdx = kids.findIndex((c) => c === firstP);
      const rest = firstIdx >= 0 ? [...kids.slice(0, firstIdx), ...kids.slice(firstIdx + 1)] : kids;
      const body = (
        <>
          {parsed.body.length > 0 && <p>{parsed.body}</p>}
          {rest}
        </>
      );
      const hasTitle = parsed.title.some((node) => typeof node !== "string" || node.trim() !== "");
      if (parsed.fold) {
        return (
          <FoldCallout cls={cls} title={hasTitle ? parsed.title : (isRecall ? "Question" : meta.label)} defaultOpen={parsed.fold === "+"}>
            {body}
          </FoldCallout>
        );
      }
      return (
        <div className={`my-4 rounded-lg border-l-4 ${cls} px-3 py-2.5 not-italic`}>
          <div className="flex items-center gap-1.5 font-semibold text-foreground text-[13px] mb-1">
            <Icon className="h-3.5 w-3.5" />
            {hasTitle ? parsed.title : meta.label}
          </div>
          <div className="text-[14px] leading-relaxed [&_p:last-child]:mb-0 [&_p]:my-1.5">
            {body}
          </div>
        </div>
      );
    },
    a({ href, children: linkChildren, ...rest }) {
      const wikiPrefix = "#nb-wiki:";
      if (href?.startsWith(wikiPrefix)) {
        const name = decodeURIComponent(href.slice(wikiPrefix.length));
        return (
          <button
            type="button"
            onClick={(e) => { e.preventDefault(); onOpenLinkRef.current?.(name); }}
            className="inline-flex items-center gap-0.5 px-1 rounded text-primary bg-primary/10 hover:bg-primary/20 font-medium no-underline"
            title={`Wikilink: ${name}`}
          >
            <Link2 className="h-3 w-3" />
            {linkChildren}
          </button>
        );
      }
      return (
        <a {...rest} href={href} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
          {linkChildren}
        </a>
      );
    },
    table({ children }) {
      return (
        <div className="my-4 overflow-x-auto rounded-lg border border-border">
          <table className="w-full border-collapse text-[13px]">{children}</table>
        </div>
      );
    },
    th({ children }) {
      return <th className="border-b border-border bg-muted/60 px-3 py-2 text-left font-semibold">{children}</th>;
    },
    td({ children }) {
      return <td className="border-b border-border/60 px-3 py-2 align-top">{children}</td>;
    },
    code({ className, children, ...rest }) {
      const isInline = !className;
      if (isInline) {
        return (
          <code className="rounded bg-muted px-1.5 py-0.5 text-[0.85em] font-mono text-foreground" {...rest}>
            {children}
          </code>
        );
      }
      return (
        <code className={`${className ?? ""} block`} {...rest}>{children}</code>
      );
    },
    pre({ children }) {
      return (
        <pre className="my-3 overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-[12.5px] leading-relaxed font-mono">
          {children}
        </pre>
      );
    },
    ul({ children }) {
      return <ul className="my-2 list-disc pl-5 space-y-1 marker:text-primary">{children}</ul>;
    },
    ol({ children }) {
      return <ol className="my-2 list-decimal pl-5 space-y-1 marker:text-primary marker:font-semibold">{children}</ol>;
    },
    li({ children }) {
      return <li className="leading-relaxed">{children}</li>;
    },
    h1({ children }) { return <h1 className="text-2xl font-bold mt-6 mb-3 tracking-tight">{children}</h1>; },
    h2({ children }) { return <h2 className="text-xl font-bold mt-5 mb-2 tracking-tight">{children}</h2>; },
    h3({ children }) { return <h3 className="text-lg font-semibold mt-4 mb-2">{children}</h3>; },
    hr() { return <hr className="my-5 border-border" />; },
  }), []);

  return (
    <article className="markdown-body flexoki text-[15px] leading-[1.7] text-foreground" style={{ background: "transparent" }}>
      <Markdown components={components}>{md}</Markdown>
    </article>
  );
}

export default ObsidianMarkdown;

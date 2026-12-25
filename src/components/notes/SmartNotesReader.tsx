import { Suspense, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { BookMarked, BookmarkCheck, Loader2, NotebookPen, Save, Trash2, X } from "lucide-react";
import { ReaderBackIcon, ReaderDownloadIcon, ReaderFullscreenIcon, ReaderTextsIcon } from "../library/reader/ToolbarIcons";
import { Button } from "../ui/button";
import { Textarea } from "../ui/textarea";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { toast } from "sonner";
import ObsidianMarkdown from "./ObsidianMarkdown";
import AutoScrollFab from "../viewer/AutoScrollFab";
import RotatePhoneIcon from "../icons/RotatePhoneIcon";
import { lockOrientation, unlockOrientation } from "../../lib/screenOrientation";
import { useSmartNote } from "../../hooks/useSmartNote";
import { useReaderChrome } from "../../hooks/useReaderChrome";
import { useMarkdownHighlights } from "../../hooks/useMarkdownHighlights";
import { READER_CHROME_HIDE_MS } from "../../lib/reader/chromeVisibility";
import { MARKDOWN_HIGHLIGHT_COLORS, markdownDocumentKey, placeHighlightPopover, type MarkdownHighlightColor } from "../../lib/reader/markdownTextHighlights";
import { selectionHaptic } from "../../lib/native/haptics";
import { useMarkdownReaderBackdrop } from "../../hooks/useMarkdownReaderBackdrop";
import { useReaderFullscreen } from "../../hooks/useReaderFullscreen";
import { markdownSepiaOverlayColor } from "../../lib/reader/markdownPaper";
import { lazyWithRetry } from "../../lib/lazyWithRetry";

const NotesPanel = lazyWithRetry(() => import("../library/reader/NotesPanel")) as typeof import("../library/reader/NotesPanel").default;

// Same toolbar look as the PDF reader: a dark floating bar with evenly spread icons.
const BAR_BUTTON = "h-10 w-10 shrink-0 max-[359px]:h-9 max-[359px]:w-9";

/** Reading-mode toggle: tap = sepia theme, long-press (≥450ms) = focus mode. */
function ReadingToggleButton({
  mode,
  onTap,
  onLongPress,
}: {
  mode: "off" | "theme" | "focus";
  onTap: () => void;
  onLongPress: () => void;
}) {
  const timer = useRef<number | null>(null);
  const longFired = useRef(false);
  const start = () => {
    longFired.current = false;
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      longFired.current = true;
      onLongPress();
    }, 450);
  };
  const end = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
    if (!longFired.current) onTap();
  };
  const cancel = () => {
    if (timer.current) { window.clearTimeout(timer.current); timer.current = null; }
  };
  return (
    <Button
      variant={mode !== "off" ? "secondary" : "ghost"}
      size="icon"
      className={BAR_BUTTON}
      onPointerDown={(e) => { e.stopPropagation(); start(); }}
      onPointerUp={end}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onClick={(e) => e.stopPropagation()}
      aria-label="Reading mode (tap: theme, long-press: focus)"
      aria-pressed={mode !== "off"}
      title="Tap: sepia theme · Long-press: distraction-free"
    >
      <ReaderTextsIcon className="size-9!" />
    </Button>
  );
}

/** Inline title with pencil-to-edit; commit on Enter / blur, cancel on Esc. */
function EditableTitle({ value, canEdit, onSave, onEditingChange }: { value: string; canEdit: boolean; onSave: (next: string) => Promise<void> | void; onEditingChange: (editing: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  useEffect(() => { onEditingChange(editing); }, [editing, onEditingChange]);
  const [draft, setDraft] = useState(value);
  useEffect(() => { if (!editing) setDraft(value); }, [value, editing]);
  const commit = async () => {
    const next = draft.trim();
    setEditing(false);
    if (!next || next === value) return;
    await onSave(next);
  };
  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") void commit();
          if (e.key === "Escape") { setEditing(false); setDraft(value); }
        }}
        className="min-w-0 flex-1 truncate rounded-full border border-primary/40 bg-background px-3 py-1 text-sm font-semibold outline-hidden"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => { e.stopPropagation(); if (canEdit) setEditing(true); }}
      className="min-w-0 flex-1 truncate px-1 text-left text-sm font-semibold hover:text-primary"
      title={canEdit ? "Tap to rename" : value}
      disabled={!canEdit}
    >
      {value}
    </button>
  );
}

interface Props {
  /** Initial / fallback markdown content (e.g. lesson.transcript_md). */
  markdown: string;
  title: string;
  onBack: () => void;
  /** Optional save handler — wire to addDownload, downloadFile, etc. */
  onDownload?: () => void | Promise<void>;
  /** Save a one-shot incoming Markdown file into My Library. */
  onSaveToLibrary?: () => void | Promise<void>;
  /** Whether the incoming file has already been saved. */
  savedToLibrary?: boolean;
  /** Wikilink click handler for `[[Name]]` references. */
  onOpenLink?: (name: string) => void;
  /** When provided, reader will load/save the user's personal Smart Note
   *  for this lesson (or course) from the `smart_notes` table. */
  lessonId?: string | null;
  courseId?: number | null;
  /** When set, opens THIS specific smart_notes row (multi-note mode). */
  noteId?: string | null;
  /** Pre-arm reading mode when opening the reader (e.g. from a "Reading" shortcut). */
  defaultReadingMode?: "off" | "theme" | "focus";
  /** Stable local key for Markdown highlights; never used by PDF or Docs readers. */
  documentKey?: string;
}

/**
 * Fullscreen Smart Notes reader. Mirrors the PDF attachment fullscreen UX.
 *
 * When `lessonId`/`courseId`/`noteId` is supplied, the reader becomes
 * editable and includes an inline title rename control.
 */
export default function SmartNotesReader({ markdown, title, onBack, onDownload, onSaveToLibrary, savedToLibrary, onOpenLink, lessonId, courseId, noteId, defaultReadingMode, documentKey }: Props) {
  const isEditable = !!(lessonId || courseId || noteId);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesTitleId = useId();
  const noteItemId = useMemo(() => {
    const source = documentKey
      ? `document:${documentKey}`
      : noteId
        ? `smart-note:${noteId}`
        : lessonId
          ? `lesson:${lessonId}`
          : courseId !== null && courseId !== undefined
            ? `course:${courseId}:${title}`
            : `title:${title}`;
    return `markdown-reader:${markdownDocumentKey(source)}`;
  }, [courseId, documentKey, lessonId, noteId, title]);
  const { note, loading: noteLoading, saving: noteSaving, save: saveNote, scheduleAutoSave } = useSmartNote({
    lessonId, courseId, noteId, defaultTitle: title,
  });

  // Resolved markdown shown to the reader: prefer non-empty saved note,
  // otherwise fall back to the prop. NOTE: use `||` not `??` — an empty
  // string `""` in `content_md` was previously preferred over the fallback,
  // causing the "Open" button to show a blank reader when an empty
  // smart_note row existed alongside a populated `transcript_md`.
  const savedMd = (note?.content_md ?? "").trim();
  const resolvedMarkdown = savedMd ? note!.content_md : markdown;

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string>(resolvedMarkdown);
  const markdownContentRef = useRef<HTMLDivElement>(null);
  const {
    selection: highlightSelection,
    selectionHasHighlight,
    selectionColor,
    applySelectionHighlight,
    removeSelectionHighlight,
  } = useMarkdownHighlights(markdownContentRef, documentKey, !editing && !(noteLoading && isEditable));
  // Keep draft in sync when the note finishes loading or the source markdown changes.
  useEffect(() => { if (!editing) setDraft(resolvedMarkdown); }, [resolvedMarkdown, editing]);
  /** Two-tier reading mode:
   *   - `theme`  : sepia tint + reader typography, chrome still tappable.
   *   - `focus`  : sepia, and the page is cleared at once; a tap brings the bar back.
   *   - `off`    : default.
   *  Tapping the reading button toggles theme/off; long-press jumps to `focus`.
   */
  const [readingMode, setReadingMode] = useState<"off" | "theme" | "focus">(defaultReadingMode ?? "off");
  const isReaderTheme = readingMode !== "off";
  useMarkdownReaderBackdrop(isReaderTheme, { ownSystemBars: true });
  const [landscape, setLandscape] = useState(false);
  const [saving, setSaving] = useState(false);
  const [autoScrollActive, setAutoScrollActive] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [scrollSettingsOpen, setScrollSettingsOpen] = useState(false);

  // One idle timer drives the top bar and every floating control.
  const { visible: chromeVisible, show: showChrome, toggle: toggleChrome, setPinned } = useReaderChrome(READER_CHROME_HIDE_MS);
  const [openingTitleVisible, setOpeningTitleVisible] = useState(true);
  useEffect(() => {
    if (!chromeVisible) setOpeningTitleVisible(false);
  }, [chromeVisible]);
  const pinned = editing || renaming || scrollSettingsOpen || (!!highlightSelection && readingMode !== "focus");
  useEffect(() => { setPinned(pinned); }, [pinned, setPinned]);
  /** Whether the controls were up when the current touch began (the touch itself reveals them). */
  const tapStartedVisible = useRef(true);
  useEffect(() => {
    window.addEventListener("keydown", showChrome);
    return () => window.removeEventListener("keydown", showChrome);
  }, [showChrome]);

  // No ref is attached: the whole document goes fullscreen, so toasts and
  // body-level controls stay visible and the reader is never remounted.
  const fullscreenRootRef = useRef<HTMLElement | null>(null);
  const fullscreen = useReaderFullscreen(fullscreenRootRef);
  const { toggleFullscreen, isNativeFullscreen } = fullscreen;
  // In a browser the icon follows the browser itself: the shared helper stops
  // reporting changes after the preview's double mount.
  const [browserFullscreen, setBrowserFullscreen] = useState(false);
  useEffect(() => {
    const sync = () => setBrowserFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const isFullscreen = isNativeFullscreen ? fullscreen.isFullscreen : browserFullscreen;

  useEffect(() => () => { unlockOrientation().catch(() => {}); }, []);

  // Mark body so page-level chrome (ChatWidget FAB, lesson title bleed-through)
  // can be hidden via CSS while the fullscreen reader is open.
  useEffect(() => {
    document.body.classList.add("nb-reader-open");
    return () => { document.body.classList.remove("nb-reader-open"); };
  }, []);

  // Android hardware-back sentinel: closes the reader instead of
  // navigating the enclosing lesson/course route.
  useEffect(() => {
    // Cleanup never calls history.back(): a remount (dev double-mount, HMR)
    // would receive that late popstate and close the reader it just opened.
    // The entry is marked closed instead and reused by the next mount.
    try {
      if (window.history.state?.notesReader === "closed") {
        window.history.replaceState({ ...window.history.state, overlay: true, notesReader: "open" }, "");
      } else {
        window.history.pushState({ overlay: true, notesReader: "open" }, "");
      }
    } catch {}
    const onPop = () => { try { onBack(); } catch {} };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      try {
        if (window.history.state?.notesReader === "open") {
          window.history.replaceState({ ...window.history.state, overlay: false, notesReader: "closed" }, "");
        }
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTap = (e: React.MouseEvent) => {
    // Only a tap on the page itself toggles; portalled sheets bubble here too.
    const target = e.target as HTMLElement;
    if (pinned || !scrollRef.current?.contains(target)) return;
    if (target.closest("a, button, input, textarea, summary, [role='button']")) return;
    if (tapStartedVisible.current) toggleChrome();
    else showChrome();
  };

  const handleAutoScrollChange = useCallback((active: boolean) => {
    setAutoScrollActive(active);
    showChrome();
  }, [showChrome]);

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (saving) return;
    if (onDownload) {
      setSaving(true);
      try { await onDownload(); } finally { setSaving(false); }
      return;
    }
    // Fallback: download as .md
    try {
      const blob = new Blob([resolvedMarkdown], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(title || "smart-notes").replace(/[^\w.-]+/g, "_")}.md`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success("Smart Notes saved");
    } catch (err) {
      toast.error((err as Error)?.message || "Save failed");
    }
  };

  const handleSaveNote = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (noteSaving) return;
    try {
      await saveNote(draft, title);
      setEditing(false);
      toast.success("Smart Note saved");
    } catch (err) {
      toast.error((err as Error)?.message || "Save failed");
    }
  };

  const handleApplyHighlight = async (color: MarkdownHighlightColor) => {
    void selectionHaptic();
    const saved = await applySelectionHighlight(color);
    if (!saved) toast.error("Highlight save nahi hua — device storage check karein.");
  };

  const handleRemoveHighlight = async () => {
    const saved = await removeSelectionHighlight();
    if (!saved) toast.error("Highlight remove nahi hua — device storage check karein.");
  };


  // Stable ref object for AutoScrollFab.
  const targetRef = useMemo(() => scrollRef, []);

  const handleRotate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const next = !landscape;
    setLandscape(next);
    const ok = next ? await lockOrientation("landscape") : (await unlockOrientation(), true);
    // A11y feedback so the user knows the tap registered even when
    // the WebView fails silently (older Android, system orientation off).
    if (next && !ok) {
      toast("Rotate device manually — your phone may have auto-rotate disabled.", { duration: 2200 });
    }
    showChrome();
  };

  const chromeClass = `transition-[opacity,visibility] duration-300 ${
    chromeVisible ? "pointer-events-auto visible opacity-100" : "pointer-events-none invisible opacity-0"
  }`;

  return (
    <div
      // m-0: the list it opens from spaces its children with margins, which left a pale strip.
      className="fixed inset-0 z-[60] m-0 flex flex-col bg-background"
      style={{ isolation: "isolate" }}
      onClick={handleTap}
      onPointerDownCapture={() => { tapStartedVisible.current = chromeVisible; showChrome(); }}
      onWheel={showChrome}
    >
      {/* Floating toolbar. The wrapper is transparent, so nothing is left behind when hidden. */}
      <div
        className="dark pointer-events-none absolute inset-x-2 z-40 flex flex-col items-center gap-1.5 text-foreground"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 8px)" }}
      >
        <header
          data-testid="markdown-reader-bar"
          className={`flex w-full items-center justify-between rounded-xl border border-border bg-card/95 px-1.5 py-1 shadow-md backdrop-blur ${chromeClass}`}
          onClick={(e) => e.stopPropagation()}
        >
          <Button variant="ghost" size="icon" className={BAR_BUTTON} onClick={onBack} aria-label="Back">
            <ReaderBackIcon className="h-5 w-5" />
          </Button>
          {isEditable && !editing && (
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => { e.stopPropagation(); setDraft(resolvedMarkdown); setEditing(true); }}
              aria-label="Edit note"
              className={BAR_BUTTON}
              title="Edit note"
              disabled={noteLoading}
            >
              <NotebookPen className="h-5 w-5" />
            </Button>
          )}
          {isEditable && editing && (
            <>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => { e.stopPropagation(); setEditing(false); setDraft(resolvedMarkdown); }}
                aria-label="Discard changes"
                className={BAR_BUTTON}
                title="Discard"
              >
                <X className="h-5 w-5" />
              </Button>
              <Button
                variant="default"
                size="icon"
                onClick={handleSaveNote}
                aria-label="Save note"
                className={BAR_BUTTON}
                title="Save"
                disabled={noteSaving}
              >
                {noteSaving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); showChrome(); setNotesOpen(true); }}
            aria-label="Toggle notes"
            className={BAR_BUTTON}
            title="Notes"
          >
            <NotebookPen className="h-5 w-5" />
          </Button>
          {onSaveToLibrary && (
            <Button
              variant="ghost"
              size="icon"
              className={BAR_BUTTON}
              onClick={(e) => { e.stopPropagation(); showChrome(); if (!savedToLibrary) void onSaveToLibrary(); }}
              aria-label={savedToLibrary ? "Saved to My Library" : "Save to My Library"}
              title={savedToLibrary ? "Saved to My Library" : "Save to My Library"}
              aria-disabled={savedToLibrary || undefined}
            >
              {savedToLibrary ? <BookmarkCheck className="h-5 w-5 text-primary" /> : <BookMarked className="h-5 w-5" />}
            </Button>
          )}
          <ReadingToggleButton
            mode={readingMode}
            onTap={() => {
              // Tap cycles: off → theme → off (theme keeps chrome visible).
              setReadingMode((m) => (m === "off" ? "theme" : "off"));
            }}
            onLongPress={() => {
              // Long-press jumps straight into distraction-free focus mode.
              setReadingMode("focus");
              toggleChrome();
            }}
          />
          <Button
            variant="ghost"
            size="icon"
            className={BAR_BUTTON}
            onClick={handleRotate}
            aria-label={landscape ? "Exit landscape" : "Rotate to landscape"}
            aria-pressed={landscape}
            title="Rotate to landscape"
          >
            <RotatePhoneIcon className={`h-5 w-5 transition-transform ${landscape ? "rotate-90" : ""}`} />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className={BAR_BUTTON}
            onClick={handleSave}
            aria-label="Save Smart Notes"
            title="Download"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <ReaderDownloadIcon className="h-5 w-5" />}
          </Button>
          <Button
            variant={isFullscreen ? "secondary" : "ghost"}
            size="icon"
            className={BAR_BUTTON}
            onClick={(e) => {
              e.stopPropagation();
              // An embedded preview may forbid fullscreen. Keep this advice Markdown-only;
              // PDF readers continue using the shared helper unchanged.
              if (!isNativeFullscreen && window.self !== window.top && document.fullscreenEnabled === false) {
                toast.info("Is preview mein fullscreen ki permission nahi hai. App ko naye tab mein kholkar try karein.", {
                  action: {
                    label: "Naye tab mein kholo",
                    onClick: () => { window.open(window.location.href, "_blank", "noopener,noreferrer"); },
                  },
                });
                return;
              }
              void toggleFullscreen();
              // Entering clears the page right away; a tap brings the controls back.
              if (!isFullscreen) toggleChrome();
            }}
            aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
            aria-pressed={isFullscreen}
            title="Fullscreen"
          >
            <ReaderFullscreenIcon className="h-5 w-5" />
          </Button>
        </header>
        {/* The note's title (tap to rename) sits under the bar, which has no room for it. */}
        {openingTitleVisible && (
          <div
            className={`flex max-w-[85%] rounded-full border border-border bg-card/95 px-2 py-1 shadow-md backdrop-blur ${chromeClass}`}
            onClick={(e) => e.stopPropagation()}
          >
            <EditableTitle
              value={note?.title || title}
              canEdit={isEditable && !!note}
              onEditingChange={setRenaming}
              onSave={async (next) => {
                try { await saveNote(note?.content_md ?? "", next); toast.success("Renamed"); }
                catch (err) { toast.error((err as Error)?.message || "Rename failed"); }
              }}
            />
          </div>
        )}
      </div>

      {/* Sepia overlay during reading mode (theme + focus) */}
      {isReaderTheme && (
        <div
          className="pointer-events-none absolute inset-0 z-20"
          style={{ backgroundColor: markdownSepiaOverlayColor, mixBlendMode: "multiply" }}
          aria-hidden="true"
        />
      )}
      {/* Scrollable content */}
      <div
        ref={scrollRef}
        data-autoscroll-screen-pages="true"
        className="absolute inset-0 overflow-y-auto bg-background"
        onScroll={() => {
          // Reading by hand keeps visible controls up; auto-scroll's own scrolling must not.
          if (chromeVisible && !autoScrollActive) showChrome();
        }}
        style={{
          // Room for the floating bar and its title pill at the start of the page.
          paddingTop: "calc(max(env(safe-area-inset-top, 0px), var(--nb-status-floor, 0px)) + 112px)",
          // Bottom border = 0 — drop the 96 px reserved gutter so the
          // attachment / notes go edge-to-edge. FABs still float above
          // via z-40 + safe-area-bottom utility.
          paddingBottom: "env(safe-area-inset-bottom)",
        }}
      >
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          {editing ? (
            <Textarea
              value={draft}
              onChange={(e) => { setDraft(e.target.value); scheduleAutoSave(e.target.value); }}
              onClick={(e) => e.stopPropagation()}
              placeholder="Apne notes likho — Markdown supported (## heading, **bold**, - bullet, [[Wikilink]])."
              className="min-h-[60vh] w-full resize-none border border-border bg-card font-mono text-sm leading-relaxed"
            />
          ) : noteLoading && isEditable ? (
            <div className="flex items-center justify-center py-16 text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading your notes…
            </div>
          ) : (
            <div ref={markdownContentRef}>
              <ObsidianMarkdown onOpenLink={onOpenLink}>{resolvedMarkdown}</ObsidianMarkdown>
            </div>
          )}
        </div>

      </div>

      {highlightSelection && (() => {
        // Kindle-style colour bar: 40px targets, placed clear of the text, the reader bar and,
        // on touch screens, the system's own selection menu and handles.
        const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
        const fresh = highlightSelection.source === "selection";
        const barWidth = 12 + MARKDOWN_HIGHLIGHT_COLORS.length * 44 - 4 + (selectionHasHighlight ? 44 : 0);
        const position = placeHighlightPopover({
          anchor: highlightSelection.anchor,
          viewport: { width: window.innerWidth, height: window.innerHeight },
          size: { width: barWidth, height: 52 },
          topInset: readingMode === "focus" ? 8 : 108,
          preferBelow: touch && fresh,
          gapBelow: touch && fresh ? 30 : 10,
        });
        return (
        <div
          key={`${highlightSelection.source}-${highlightSelection.start}-${highlightSelection.end}`}
          data-testid="markdown-highlight-popover"
          data-markdown-highlight-popover=""
          role="toolbar"
          aria-label={fresh ? "Highlight selected text" : "Change or remove highlight"}
          className="fixed z-[75] flex select-none items-center gap-1 rounded-full border border-border bg-card/95 p-1.5 text-foreground shadow-lg backdrop-blur animate-in fade-in zoom-in-95 duration-150"
          style={{ left: position.left, top: position.top }}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          {MARKDOWN_HIGHLIGHT_COLORS.map((color) => (
            <Button
              key={color.key}
              variant="ghost"
              size="icon"
              className="h-10 w-10 rounded-full p-1 active:scale-90 transition-transform"
              aria-label={`Highlight in ${color.label}`}
              aria-pressed={selectionColor === color.key}
              title={`Highlight in ${color.label}`}
              data-testid={`markdown-highlight-${color.key}`}
              onClick={() => { void handleApplyHighlight(color.key); }}
            >
              <span
                aria-hidden="true"
                className={`size-7 rounded-full border shadow-inner ${selectionColor === color.key ? "border-foreground/70 ring-2 ring-foreground/60 ring-offset-2 ring-offset-card" : "border-foreground/15"}`}
                style={{ backgroundColor: color.swatch }}
              />
            </Button>
          ))}
          {selectionHasHighlight && (
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 rounded-full"
              aria-label="Remove highlight"
              title="Remove highlight"
              onClick={() => { void handleRemoveHighlight(); }}
            >
              {fresh ? <X className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
            </Button>
          )}
        </div>
        );
      })()}

      <Sheet open={notesOpen} onOpenChange={setNotesOpen}>
        <SheetContent
          side="bottom"
          aria-labelledby={notesTitleId}
          overlayClassName="z-[78]"
          onOpenAutoFocus={(event) => event.preventDefault()}
          className="z-[79] flex h-[82dvh] max-h-[720px] flex-col rounded-t-2xl p-0 [&>button:last-child]:hidden"
        >
          <SheetTitle id={notesTitleId} className="sr-only">Notes</SheetTitle>
          <button
            type="button"
            onClick={() => setNotesOpen(false)}
            aria-label="Close notes"
            className="absolute -top-[52px] left-1/2 z-10 flex h-10 w-10 -translate-x-1/2 items-center justify-center rounded-full border bg-background text-foreground shadow-lg active:scale-95 transition-transform"
          >
            <X className="h-5 w-5" />
          </button>
          <div className="flex shrink-0 justify-center pb-1 pt-2">
            <span className="h-1 w-9 rounded-full bg-muted-foreground/30" />
          </div>
          <div className="min-h-0 flex-1">
            <Suspense fallback={<div className="space-y-3 p-4" aria-hidden><div className="h-5 w-1/3 animate-pulse rounded bg-muted" /><div className="h-4 w-full animate-pulse rounded bg-muted" /><div className="h-4 w-5/6 animate-pulse rounded bg-muted" /></div>}>
              <NotesPanel
                itemId={noteItemId}
                title={title}
                onOpenLink={onOpenLink}
                onClose={() => setNotesOpen(false)}
              />
            </Suspense>
          </div>
        </SheetContent>
      </Sheet>

      {/* AutoScroll FAB */}
      <AutoScrollFab
        targetRef={targetRef}
        bottomOffset={96}
        visible={chromeVisible}
        onActiveChange={handleAutoScrollChange}
        onSettingsOpenChange={setScrollSettingsOpen}
      />

    </div>
  );
}

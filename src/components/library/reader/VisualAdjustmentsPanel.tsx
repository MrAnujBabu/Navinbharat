import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { DEFAULT_VISUAL_ADJUSTMENTS, type VisualAdjustments } from "@/lib/reader/visualAdjustments";
import { VisualAdjustmentsIcon } from "./ToolbarIcons";
interface Props { value: VisualAdjustments; onChange: (value: VisualAdjustments) => void; onOpenChange?: (open: boolean) => void }
interface PositionedProps extends Props { placement?: "toolbar" | "floating" }
export default function VisualAdjustmentsPanel({ value, onChange, onOpenChange, placement = "toolbar" }: PositionedProps) {
  const [open, setOpen] = useState(false);
  useEffect(() => { onOpenChange?.(open); }, [onOpenChange, open]);
  const panel = open && typeof document !== "undefined" ? createPortal(<section aria-label="Visual adjustments" className="fixed right-3 z-[81] w-[min(290px,calc(100vw-24px))] rounded-xl border bg-card p-4 text-card-foreground shadow-lg" style={{ top: "calc(env(safe-area-inset-top, 0px) + 72px)" }} onClick={(e) => e.stopPropagation()}>
      <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Visual adjustments</h2><button type="button" aria-label="Close visual adjustments" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center"><X className="h-4 w-4" /></button></div>
      <label className="mb-3 block text-sm">Brightness <span className="float-right tabular-nums">{value.brightness}%</span><input aria-label="Brightness" type="range" min="40" max="160" step="5" value={value.brightness} onChange={(e) => onChange({ ...value, brightness: Number(e.target.value) })} className="mt-2 w-full" /></label>
      <label className="mb-3 block text-sm">Contrast <span className="float-right tabular-nums">{value.contrast}%</span><input aria-label="Contrast" type="range" min="50" max="180" step="5" value={value.contrast} onChange={(e) => onChange({ ...value, contrast: Number(e.target.value) })} className="mt-2 w-full" /></label>
      <label className="mb-3 flex min-h-9 items-center justify-between text-sm">Invert colours<input type="checkbox" checked={value.invert} onChange={(e) => onChange({ ...value, invert: e.target.checked })} /></label>
      <label className="mb-3 flex min-h-9 items-center justify-between text-sm">Grayscale<input type="checkbox" checked={value.grayscale} onChange={(e) => onChange({ ...value, grayscale: e.target.checked })} /></label>
      <button type="button" onClick={() => onChange({ ...DEFAULT_VISUAL_ADJUSTMENTS })} className="min-h-10 w-full rounded-lg border text-sm font-medium">Reset visual adjustments</button>
      <p className="mt-2 text-xs text-muted-foreground">Saved on this device. Your original file stays unchanged.</p>
    </section>, document.body) : null;
  return <>
    <div className={placement === "floating" ? "fixed right-3 top-[calc(env(safe-area-inset-top,0px)+72px)] z-[80]" : "relative z-[80] shrink-0"} onClick={(e) => e.stopPropagation()}>
      <button type="button" aria-label="Visual adjustments" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={placement === "floating" ? "flex h-11 w-11 items-center justify-center rounded-full border bg-card/95 text-card-foreground shadow-lg" : "flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-foreground transition-colors hover:bg-muted active:scale-95"}>
        <VisualAdjustmentsIcon className="h-5 w-5" />
      </button>
    </div>
    {panel}
  </>;
}

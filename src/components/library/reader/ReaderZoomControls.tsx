import { Minus, Plus } from "lucide-react";
import { tapHaptic } from "../../../lib/native/haptics";
import { MIN_ZOOM } from "../../../lib/pdfZoom";
import { DESKTOP_MAX_ZOOM, DESKTOP_MIN_ZOOM, nextDesktopZoomStep, useIsDesktopReader } from "../../../lib/reader/desktopReader";

interface Props {
  zoom: number;
  visible: boolean;
  onZoomBy: (factor: number) => void;
  onFitWidth: () => void;
  allowZoomIn?: boolean;
}

/** One-handed zoom in, zoom out and fit-width controls. Pinch and double-tap also stay available. */
export default function ReaderZoomControls({ zoom, visible, onZoomBy, onFitWidth, allowZoomIn = false }: Props) {
  // Desktop zooms 50%–300% in fixed stops; phones and tablets keep 100% as the floor.
  const desktop = useIsDesktopReader();
  const atFloor = zoom <= (desktop ? DESKTOP_MIN_ZOOM : MIN_ZOOM) + 0.005;
  const atCeiling = desktop && zoom >= DESKTOP_MAX_ZOOM - 0.005;
  const zoomOut = () => onZoomBy(desktop ? nextDesktopZoomStep(zoom, -1) / zoom : 1 / 1.25);
  const zoomIn = () => onZoomBy(desktop ? nextDesktopZoomStep(zoom, 1) / zoom : 1.25);
  return (
    <div
      className={`dark fixed left-1/2 z-40 -translate-x-1/2 transition-opacity duration-300 ${
        visible ? "opacity-100" : "pointer-events-none opacity-0"
      }`}
      style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-1 rounded-full border bg-card/95 px-1 py-1 shadow-lg backdrop-blur">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={atFloor}
          onClick={() => { void tapHaptic("light"); zoomOut(); }}
          className="flex h-11 w-11 items-center justify-center rounded-full text-foreground active:scale-[0.94] disabled:opacity-40"
        >
          <Minus className="h-5 w-5" />
        </button>
        {allowZoomIn && <button type="button" aria-label="Zoom in" disabled={atCeiling} onClick={() => { void tapHaptic("light"); zoomIn(); }} className="flex h-11 w-11 items-center justify-center rounded-full text-foreground active:scale-[0.94] disabled:opacity-40"><Plus className="h-5 w-5" /></button>}
        <button
          type="button"
          aria-label={`Zoom ${Math.round(zoom * 100)} percent — tap to fit width`}
          onClick={() => { void tapHaptic("light"); onFitWidth(); }}
          className="min-w-[56px] rounded-full px-2 py-2 text-sm font-semibold tabular-nums text-foreground active:scale-[0.94]"
        >
          {Math.round(zoom * 100)}%
        </button>
      </div>
    </div>
  );
}


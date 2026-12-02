import { useCallback, useEffect, useRef, useState } from "react";

interface ProductImageZoomModalProps {
  isOpen: boolean;
  images: string[];
  activeIndex: number;
  productName: string;
  onChangeIndex: (nextIndex: number) => void;
  onClose: () => void;
}

interface Point {
  x: number;
  y: number;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const DOUBLE_TAP_ZOOM = 2.25;
const SWIPE_THRESHOLD_PX = 45;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ProductImageZoomModal({
  isOpen,
  images,
  activeIndex,
  productName,
  onChangeIndex,
  onClose,
}: ProductImageZoomModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [swipeOffsetX, setSwipeOffsetX] = useState(0);
  const [isInteracting, setIsInteracting] = useState(false);

  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;

  const gestureRef = useRef<
    | { mode: "idle" }
    | { mode: "pan"; startX: number; startY: number; startPan: Point; moved: boolean }
    | { mode: "swipe"; startX: number; startY: number; moved: boolean }
    | { mode: "pinch"; lastDist: number; lastMid: Point }
  >({ mode: "idle" });
  const isMouseDownRef = useRef(false);
  const lastTouchTimeRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const suppressClickCloseRef = useRef(false);

  const clampPan = useCallback((candidate: Point, targetZoom: number): Point => {
    if (targetZoom <= 1.001) return { x: 0, y: 0 };

    const stageEl = stageRef.current;
    const imgEl = imageRef.current;
    const stageRect = stageEl?.getBoundingClientRect();
    const imgW = imgEl?.offsetWidth ?? 0;
    const imgH = imgEl?.offsetHeight ?? 0;

    if (!stageRect || stageRect.width === 0 || stageRect.height === 0 || imgW === 0 || imgH === 0) {
      const fallbackLimit = (targetZoom - 1) * 240;
      return {
        x: clamp(candidate.x, -fallbackLimit, fallbackLimit),
        y: clamp(candidate.y, -fallbackLimit, fallbackLimit),
      };
    }

    const scaledW = imgW * targetZoom;
    const scaledH = imgH * targetZoom;
    const maxX = scaledW > stageRect.width ? (scaledW - stageRect.width) / 2 + 24 : 0;
    const usableHeight = Math.max(160, stageRect.height - 128);
    const maxY = scaledH > usableHeight ? (scaledH - usableHeight) / 2 + 24 : 0;

    return {
      x: clamp(candidate.x, -maxX, maxX),
      y: clamp(candidate.y, -maxY, maxY),
    };
  }, []);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const prevZoom = zoomRef.current;
      const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
      if (nextZoom <= 1.001) {
        zoomRef.current = MIN_ZOOM;
        panRef.current = { x: 0, y: 0 };
        setZoom(MIN_ZOOM);
        setPan({ x: 0, y: 0 });
        return;
      }

      const stageRect = stageRef.current?.getBoundingClientRect();
      let nextPan = panRef.current;
      if (
        stageRect &&
        stageRect.width > 0 &&
        stageRect.height > 0 &&
        clientX !== undefined &&
        clientY !== undefined &&
        Number.isFinite(clientX) &&
        Number.isFinite(clientY)
      ) {
        const fx = clientX - (stageRect.left + stageRect.width / 2);
        const fy = clientY - (stageRect.top + stageRect.height / 2);
        const ratio = nextZoom / prevZoom;
        nextPan = {
          x: fx - (fx - panRef.current.x) * ratio,
          y: fy - (fy - panRef.current.y) * ratio,
        };
      }
      const clamped = clampPan(nextPan, nextZoom);
      zoomRef.current = nextZoom;
      panRef.current = clamped;
      setZoom(nextZoom);
      setPan(clamped);
    },
    [clampPan],
  );

  const resetZoomAndPan = useCallback(() => {
    zoomRef.current = MIN_ZOOM;
    panRef.current = { x: 0, y: 0 };
    setZoom(MIN_ZOOM);
    setPan({ x: 0, y: 0 });
    setSwipeOffsetX(0);
    setIsInteracting(false);
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      resetZoomAndPan();
      isMouseDownRef.current = false;
      gestureRef.current = { mode: "idle" };
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      if (typeof dialog.close === "function") {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }
  }, [isOpen, resetZoomAndPan]);

  useEffect(() => {
    resetZoomAndPan();
  }, [activeIndex, resetZoomAndPan]);

  const navigateImage = useCallback(
    (delta: number) => {
      if (images.length <= 1) return;
      const nextIndex = (activeIndex + delta + images.length) % images.length;
      onChangeIndex(nextIndex);
    },
    [activeIndex, images.length, onChangeIndex],
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        navigateImage(1);
      } else if (event.key === "ArrowLeft") {
        navigateImage(-1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, navigateImage, onClose]);

  if (!isOpen) return null;

  const activeImage = images[activeIndex] ?? images[0];
  if (!activeImage) return null;

  const beginSinglePointGesture = (x: number, y: number) => {
    setIsInteracting(true);
    suppressClickCloseRef.current = false;
    gestureRef.current =
      zoomRef.current > 1.01
        ? { mode: "pan", startX: x, startY: y, startPan: panRef.current, moved: false }
        : { mode: "swipe", startX: x, startY: y, moved: false };
  };

  const moveSinglePointGesture = (x: number, y: number) => {
    const gesture = gestureRef.current;
    if (gesture.mode === "pan") {
      const dx = x - gesture.startX;
      const dy = y - gesture.startY;
      if (Math.hypot(dx, dy) > 4) {
        gesture.moved = true;
        suppressClickCloseRef.current = true;
      }
      const nextPan = clampPan(
        { x: gesture.startPan.x + dx, y: gesture.startPan.y + dy },
        zoomRef.current,
      );
      panRef.current = nextPan;
      setPan(nextPan);
    } else if (gesture.mode === "swipe") {
      const dx = x - gesture.startX;
      const dy = y - gesture.startY;
      if (Math.hypot(dx, dy) > 6) {
        gesture.moved = true;
        suppressClickCloseRef.current = true;
      }
      if (images.length > 1 && Math.abs(dx) > Math.abs(dy)) {
        setSwipeOffsetX(dx * 0.45);
      }
    }
  };

  const endSinglePointGesture = (x: number, y: number, allowDoubleTap: boolean) => {
    const gesture = gestureRef.current;
    setIsInteracting(false);
    setSwipeOffsetX(0);

    if (gesture.mode === "swipe") {
      const dx = x - gesture.startX;
      const dy = y - gesture.startY;
      if (images.length > 1 && Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy)) {
        suppressClickCloseRef.current = true;
        navigateImage(dx < 0 ? 1 : -1);
        gestureRef.current = { mode: "idle" };
        return;
      }
    }

    if (allowDoubleTap && (gesture.mode === "swipe" || gesture.mode === "pan") && !gesture.moved) {
      const now = Date.now();
      const prevTap = lastTapRef.current;
      if (
        prevTap &&
        now - prevTap.time < 280 &&
        Math.hypot(x - prevTap.x, y - prevTap.y) < 28
      ) {
        lastTapRef.current = null;
        suppressClickCloseRef.current = true;
        applyZoomAtPoint(zoomRef.current > 1.05 ? MIN_ZOOM : DOUBLE_TAP_ZOOM, x, y);
        gestureRef.current = { mode: "idle" };
        return;
      }
      lastTapRef.current = { time: now, x, y };
    }

    gestureRef.current = { mode: "idle" };
  };

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    if (event.touches.length === 2) {
      const first = event.touches[0];
      const second = event.touches[1];
      if (first && second) {
        setIsInteracting(true);
        setSwipeOffsetX(0);
        suppressClickCloseRef.current = true;
        gestureRef.current = {
          mode: "pinch",
          lastDist: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
          lastMid: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
        };
      }
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      if (touch) beginSinglePointGesture(touch.clientX, touch.clientY);
    }
  };

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    const gesture = gestureRef.current;

    if (event.touches.length === 2 && gesture.mode === "pinch") {
      const first = event.touches[0];
      const second = event.touches[1];
      if (!first || !second) return;

      const dist = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
      const mid = { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 };

      if (gesture.lastDist > 0) {
        const scaleFactor = dist / gesture.lastDist;
        const nextZoom = clamp(zoomRef.current * scaleFactor, MIN_ZOOM, MAX_ZOOM);
        panRef.current = {
          x: panRef.current.x + (mid.x - gesture.lastMid.x),
          y: panRef.current.y + (mid.y - gesture.lastMid.y),
        };
        applyZoomAtPoint(nextZoom, mid.x, mid.y);
      }

      gesture.lastDist = dist;
      gesture.lastMid = mid;
      suppressClickCloseRef.current = true;
      return;
    }

    if (event.touches.length === 1) {
      const touch = event.touches[0];
      if (touch) moveSinglePointGesture(touch.clientX, touch.clientY);
    }
  };

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    lastTouchTimeRef.current = Date.now();
    if (event.touches.length === 1) {
      const remaining = event.touches[0];
      if (remaining) {
        beginSinglePointGesture(remaining.clientX, remaining.clientY);
        if (gestureRef.current.mode === "pan" || gestureRef.current.mode === "swipe") {
          gestureRef.current.moved = true;
        }
      }
      return;
    }

    if (event.touches.length === 0) {
      const touch = event.changedTouches[0];
      if (touch) {
        endSinglePointGesture(touch.clientX, touch.clientY, true);
      } else {
        setIsInteracting(false);
        setSwipeOffsetX(0);
        gestureRef.current = { mode: "idle" };
      }
    }
  };

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (Date.now() - lastTouchTimeRef.current < 600) return;
    if (event.button !== 0) return;
    isMouseDownRef.current = true;
    beginSinglePointGesture(event.clientX, event.clientY);
  };

  const handleMouseMove = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDownRef.current) return;
    moveSinglePointGesture(event.clientX, event.clientY);
  };

  const handleMouseUp = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!isMouseDownRef.current) return;
    isMouseDownRef.current = false;
    endSinglePointGesture(event.clientX, event.clientY, false);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={`${productName} image viewer`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      className="product-zoom-dialog fixed inset-0 z-[100] m-0 flex h-[100dvh] w-screen max-h-none max-w-none flex-col border-0 bg-black/95 p-0 text-white"
    >
      {/* Top Bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between p-3 sm:p-5">
        {images.length > 1 ? (
          <span className="pointer-events-auto rounded-full bg-white/15 px-3 py-1 text-xs font-bold tracking-wide text-white backdrop-blur-sm">
            {activeIndex + 1} / {images.length}
          </span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close image viewer"
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-white/15 text-white transition-colors hover:bg-white/25 cursor-pointer"
        >
          <span className="material-symbols-outlined">close</span>
        </button>
      </div>

      {/* Interactive Pan / Zoom / Swipe Stage */}
      <div
        ref={stageRef}
        data-testid="zoom-image-stage"
        className={`relative flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-8 select-none ${
          zoom > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
        }`}
        style={{ touchAction: "none" }}
        onClick={(event) => {
          if (suppressClickCloseRef.current) {
            suppressClickCloseRef.current = false;
            return;
          }
          if (event.target === event.currentTarget && zoomRef.current <= 1.01) {
            onClose();
          }
        }}
        onDoubleClick={(event) => {
          applyZoomAtPoint(
            zoomRef.current > 1.05 ? MIN_ZOOM : DOUBLE_TAP_ZOOM,
            event.clientX,
            event.clientY,
          );
        }}
        onWheel={(event) => {
          event.preventDefault();
          applyZoomAtPoint(
            zoomRef.current + (event.deltaY < 0 ? 0.25 : -0.25),
            event.clientX,
            event.clientY,
          );
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={() => {
          setIsInteracting(false);
          setSwipeOffsetX(0);
          gestureRef.current = { mode: "idle" };
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => {
          if (!isMouseDownRef.current) return;
          isMouseDownRef.current = false;
          setIsInteracting(false);
          setSwipeOffsetX(0);
          gestureRef.current = { mode: "idle" };
        }}
      >
        <img
          ref={imageRef}
          src={activeImage}
          alt={productName}
          draggable={false}
          className={`max-h-full max-w-full select-none object-contain pointer-events-none ${
            isInteracting ? "transition-none" : "transition-transform duration-150 ease-out"
          }`}
          style={{
            transform: `translate3d(${pan.x + swipeOffsetX}px, ${pan.y}px, 0) scale(${zoom})`,
          }}
        />
      </div>

      {/* Prev / Next Image Controls */}
      {images.length > 1 && (
        <>
          <button
            type="button"
            onClick={() => navigateImage(-1)}
            aria-label="Previous image"
            className="absolute left-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25 sm:left-5 cursor-pointer"
          >
            <span className="material-symbols-outlined">chevron_left</span>
          </button>
          <button
            type="button"
            onClick={() => navigateImage(1)}
            aria-label="Next image"
            className="absolute right-2 top-1/2 z-20 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-sm transition-colors hover:bg-white/25 sm:right-5 cursor-pointer"
          >
            <span className="material-symbols-outlined">chevron_right</span>
          </button>
        </>
      )}

      {/* Bottom Dots & Zoom Controls */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex flex-col items-center gap-2.5 px-3">
        {images.length > 1 && (
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1.5 backdrop-blur-sm">
            {images.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onChangeIndex(idx)}
                aria-label={`View image ${idx + 1}`}
                aria-pressed={activeIndex === idx}
                className="flex h-4 w-4 items-center justify-center cursor-pointer"
              >
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full transition-all ${
                    activeIndex === idx ? "scale-125 bg-white" : "bg-white/45 hover:bg-white/75"
                  }`}
                />
              </button>
            ))}
          </div>
        )}

        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-white/15 p-1.5 text-white backdrop-blur-sm">
          <button
            type="button"
            onClick={() => applyZoomAtPoint(zoomRef.current - 0.5)}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-40 cursor-pointer"
          >
            <span className="material-symbols-outlined">remove</span>
          </button>
          <span className="min-w-12 text-center text-sm font-semibold">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => applyZoomAtPoint(zoomRef.current + 0.5)}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/15 disabled:opacity-40 cursor-pointer"
          >
            <span className="material-symbols-outlined">add</span>
          </button>
          <button
            type="button"
            onClick={resetZoomAndPan}
            className="rounded-full px-3 py-2 text-xs font-semibold hover:bg-white/15 cursor-pointer"
          >
            Reset
          </button>
        </div>
      </div>
    </dialog>
  );
}

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

interface ScrollableListContainerProps {
  children: React.ReactNode;
  as?: "div" | "ul";
  wrapperClassName?: string;
  className?: string;
  fadeFromClassName?: string;
  role?: string;
  "aria-label"?: string;
  "data-testid"?: string;
  /** Lock overscroll inside modal/popup dialogs while letting inline page lists chain to window scroll. */
  containOverscroll?: boolean;
}

/**
 * Wraps a scrollable list or popup body with unobtrusive top/bottom fade
 * gradients and a floating directional chevron button whenever items extend
 * beyond the visible viewport (especially useful on mobile where scrollbars hide).
 */
export function ScrollableListContainer({
  children,
  as = "div",
  wrapperClassName = "",
  className = "",
  fadeFromClassName = "from-surface-container-lowest",
  role,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
  containOverscroll = false,
}: ScrollableListContainerProps) {
  const scrollRef = useRef<HTMLDivElement & HTMLUListElement>(null);
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);

  const updateScrollIndicators = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    const hasOverflow = scrollHeight - clientHeight > 4;
    if (!hasOverflow) {
      setCanScrollUp(false);
      setCanScrollDown(false);
      return;
    }
    setCanScrollUp(scrollTop > 4);
    setCanScrollDown(scrollHeight - scrollTop - clientHeight > 4);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    updateScrollIndicators();

    let resizeObserver: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        updateScrollIndicators();
      });
      resizeObserver.observe(el);
    }

    let mutationObserver: MutationObserver | undefined;
    if (typeof MutationObserver !== "undefined") {
      mutationObserver = new MutationObserver(() => {
        updateScrollIndicators();
      });
      mutationObserver.observe(el, { childList: true, subtree: true });
    }

    window.addEventListener("resize", updateScrollIndicators);
    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      window.removeEventListener("resize", updateScrollIndicators);
    };
  }, [updateScrollIndicators, children]);

  const scrollByDirection = (direction: 1 | -1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step = Math.max(120, Math.round(el.clientHeight * 0.65)) * direction;
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ top: step, behavior: "smooth" });
    } else {
      el.scrollTop += step;
    }
  };

  const Component = as;

  return (
    <div className={`relative min-h-0 ${wrapperClassName}`}>
      {canScrollUp && (
        <div
          className={`pointer-events-none absolute inset-x-0 top-0 z-10 flex h-8 items-start justify-center bg-gradient-to-b ${fadeFromClassName} via-transparent to-transparent pt-0.5`}
        >
          <button
            type="button"
            onClick={() => scrollByDirection(-1)}
            aria-label="Scroll up for previous items"
            data-testid="scroll-up-indicator"
            className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-lowest/95 text-primary shadow-sm backdrop-blur-xs transition-transform hover:scale-105 active:scale-95 cursor-pointer"
          >
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <Component
        ref={scrollRef}
        onScroll={updateScrollIndicators}
        role={role}
        aria-label={ariaLabel}
        data-testid={dataTestId}
        className={`overflow-y-auto ${containOverscroll ? "overscroll-contain" : "overscroll-auto"} ${className}`}
      >
        {children}
      </Component>

      {canScrollDown && (
        <div
          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 flex h-10 items-end justify-center bg-gradient-to-t ${fadeFromClassName} via-transparent to-transparent pb-1`}
        >
          <button
            type="button"
            onClick={() => scrollByDirection(1)}
            aria-label="Scroll down for more items"
            data-testid="scroll-down-indicator"
            className="pointer-events-auto flex h-6 w-6 items-center justify-center rounded-full border border-outline-variant/40 bg-surface-container-lowest/95 text-primary shadow-md backdrop-blur-xs transition-transform hover:scale-105 active:scale-95 cursor-pointer"
          >
            <ChevronDown className="h-3.5 w-3.5 animate-bounce" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

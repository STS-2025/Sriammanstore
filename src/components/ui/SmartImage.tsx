import React, { useEffect, useRef, useState } from "react";
import { cn } from "../../lib/utils";

export interface SmartImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, "src" | "loading" | "fetchPriority"> {
  src?: string | null | undefined;
  alt: string;
  /**
   * "high": above-the-fold LCP hero/main image (eager + fetchPriority="high", no fade delay).
   * "low": hidden or offscreen carousel slides (lazy + fetchPriority="low").
   * undefined: standard below-the-fold image (lazy load, normal browser priority).
   */
  priority?: "high" | "low" | undefined;
  loading?: "eager" | "lazy" | undefined;
  wrapperClassName?: string | undefined;
  placeholderClassName?: string | undefined;
  fallback?: React.ReactNode | undefined;
}

/**
 * Progressive image wrapper: reserves layout space with a subtle shimmer placeholder
 * until decoded, sets priority/decoding hints without blocking text or layout,
 * and reveals the decoded bitmap smoothly.
 */
export function SmartImage({
  src,
  alt,
  priority,
  loading,
  decoding = "async",
  className,
  wrapperClassName,
  placeholderClassName,
  fallback = null,
  onLoad,
  onError,
  ...imgProps
}: SmartImageProps) {
  const wrapperRef = useRef<HTMLSpanElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const resolvedLoading = loading ?? (priority === "high" ? "eager" : "lazy");
  const [shouldLoad, setShouldLoad] = useState(
    () => priority === "high" || resolvedLoading === "eager",
  );
  const [status, setStatus] = useState<"loading" | "loaded" | "error">(() =>
    src ? (priority === "high" ? "loaded" : "loading") : "error"
  );

  useEffect(() => {
    if (!src) {
      setShouldLoad(false);
      setStatus("error");
      return;
    }

    setStatus(priority === "high" ? "loaded" : "loading");
    if (priority === "high" || resolvedLoading === "eager") {
      setShouldLoad(true);
      return;
    }

    setShouldLoad(false);
    const wrapper = wrapperRef.current;
    if (!wrapper) {
      setShouldLoad(true);
      return;
    }

    if (typeof IntersectionObserver === "undefined") {
      setShouldLoad(true);
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setShouldLoad(true);
        observer.disconnect();
      },
      { rootMargin: "250px 0px" },
    );
    observer.observe(wrapper);
    return () => observer.disconnect();
  }, [src, priority, resolvedLoading]);

  useEffect(() => {
    if (!src || !shouldLoad || priority === "high") return;
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      setStatus("loaded");
    } else {
      setStatus("loading");
    }
  }, [src, priority, shouldLoad]);

  if (!src || status === "error") {
    return <>{fallback}</>;
  }

  const isLoaded = status === "loaded";

  return (
    <span
      ref={wrapperRef}
      className={cn("relative block h-full w-full overflow-hidden", wrapperClassName)}
    >
      {priority !== "high" && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 bg-surface-container-low/75 animate-pulse transition-opacity duration-200",
            isLoaded ? "opacity-0" : "opacity-100",
            placeholderClassName
          )}
        />
      )}
      {shouldLoad && (
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          loading={resolvedLoading}
          decoding={decoding}
          {...(priority ? { fetchPriority: priority } : {})}
          onLoad={(event) => {
            setStatus("loaded");
            onLoad?.(event);
          }}
          onError={(event) => {
            setStatus("error");
            onError?.(event);
          }}
          className={cn(
            priority === "high"
              ? "opacity-100"
              : "transition-opacity duration-250 ease-out",
            priority !== "high" && (isLoaded ? "opacity-100" : "opacity-[0.01]"),
            className
          )}
          {...imgProps}
        />
      )}
    </span>
  );
}

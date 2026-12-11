import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ScrollableListContainer } from "../components/ui/ScrollableListContainer";

function mockScrollMetrics(
  element: HTMLElement,
  {
    scrollHeight,
    clientHeight,
    scrollTop = 0,
  }: { scrollHeight: number; clientHeight: number; scrollTop?: number }
) {
  Object.defineProperty(element, "scrollHeight", {
    configurable: true,
    value: scrollHeight,
  });
  Object.defineProperty(element, "clientHeight", {
    configurable: true,
    value: clientHeight,
  });
  Object.defineProperty(element, "scrollTop", {
    configurable: true,
    writable: true,
    value: scrollTop,
  });
}

describe("ScrollableListContainer overflow indicators", () => {
  const originalResizeObserver = globalThis.ResizeObserver;

  beforeEach(() => {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as typeof ResizeObserver;
  });

  afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
  });

  it("hides directional scroll arrows when list fits without overflow", () => {
    render(
      <ScrollableListContainer data-testid="scroll-viewport" className="max-h-72">
        <div>Row 1</div>
        <div>Row 2</div>
      </ScrollableListContainer>
    );

    const viewport = screen.getByTestId("scroll-viewport");
    mockScrollMetrics(viewport, { scrollHeight: 160, clientHeight: 288, scrollTop: 0 });
    act(() => {
      fireEvent.scroll(viewport);
    });

    expect(screen.queryByTestId("scroll-down-indicator")).toBeNull();
    expect(screen.queryByTestId("scroll-up-indicator")).toBeNull();
  });

  it("shows down arrow when overflowing, updates while scrolling, and hides at bottom", () => {
    render(
      <ScrollableListContainer data-testid="scroll-viewport" className="max-h-72">
        <div>Row 1</div>
        <div>Row 2</div>
        <div>Row 3</div>
        <div>Row 4</div>
      </ScrollableListContainer>
    );

    const viewport = screen.getByTestId("scroll-viewport");
    const scrollBySpy = vi.fn(({ top }: { top?: number }) => {
      viewport.scrollTop += top ?? 0;
      fireEvent.scroll(viewport);
    });
    viewport.scrollBy = scrollBySpy as typeof viewport.scrollBy;

    // Initial state with overflow
    mockScrollMetrics(viewport, { scrollHeight: 520, clientHeight: 240, scrollTop: 0 });
    act(() => {
      fireEvent.scroll(viewport);
    });

    const downBtn = screen.getByTestId("scroll-down-indicator");
    expect(downBtn).toBeInTheDocument();
    expect(screen.queryByTestId("scroll-up-indicator")).toBeNull();

    // Clicking down arrow scrolls down and shows up arrow while more remains below
    act(() => {
      fireEvent.click(downBtn);
    });
    expect(scrollBySpy).toHaveBeenCalled();
    expect(viewport.scrollTop).toBeGreaterThan(0);
    expect(screen.getByTestId("scroll-up-indicator")).toBeInTheDocument();
    expect(screen.getByTestId("scroll-down-indicator")).toBeInTheDocument();

    // Reach bottom -> down arrow hides, up arrow remains visible
    act(() => {
      viewport.scrollTop = 280;
      fireEvent.scroll(viewport);
    });
    expect(screen.queryByTestId("scroll-down-indicator")).toBeNull();
    expect(screen.getByTestId("scroll-up-indicator")).toBeInTheDocument();
  });

  it("chains overscroll to the window by default for inline lists and contains overscroll only for popup lists", () => {
    const { rerender } = render(
      <ScrollableListContainer data-testid="scroll-viewport" className="max-h-72">
        <div>Row 1</div>
      </ScrollableListContainer>,
    );

    expect(screen.getByTestId("scroll-viewport").className).toContain("overscroll-auto");
    expect(screen.getByTestId("scroll-viewport").className).not.toContain("overscroll-contain");

    rerender(
      <ScrollableListContainer
        data-testid="scroll-viewport"
        containOverscroll
        className="max-h-72"
      >
        <div>Row 1</div>
      </ScrollableListContainer>,
    );

    expect(screen.getByTestId("scroll-viewport").className).toContain("overscroll-contain");
  });
});

interface SearchLeadingActionProps {
  /** Whether the search bar is focused/selected or currently has a query. */
  isActive: boolean;
  /** Clears the search bar (or exits selection when already empty). */
  onClear: () => void;
  /** Focuses the companion search input when clicking the inactive search icon. */
  onFocusInput?: () => void;
  className?: string;
}

/**
 * Leading search-bar icon that switches to a clear cross button while search is active.
 */
export function SearchLeadingAction({
  isActive,
  onClear,
  onFocusInput,
  className = "",
}: SearchLeadingActionProps) {
  if (isActive) {
    return (
      <button
        type="button"
        aria-label="Clear search"
        title="Clear search"
        onMouseDown={(event) => {
          // Keep input focus intact until onClick completes.
          event.preventDefault();
        }}
        onClick={onClear}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-on-surface-variant transition-colors hover:bg-surface-container hover:text-on-surface cursor-pointer ${className}`}
      >
        <span className="material-symbols-outlined text-[20px]">close</span>
      </button>
    );
  }

  return (
    <span
      aria-hidden="true"
      onClick={onFocusInput}
      className={`flex h-6 w-6 shrink-0 items-center justify-center text-outline ${
        onFocusInput ? "cursor-text" : ""
      } ${className}`}
    >
      <span className="material-symbols-outlined text-[20px]">search</span>
    </span>
  );
}

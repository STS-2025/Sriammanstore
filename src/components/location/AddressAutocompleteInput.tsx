import React, { useEffect, useId, useRef, useState } from "react";
import { Loader2, MapPin } from "lucide-react";
import {
  resolveAddressSuggestion,
  searchAddressSuggestions,
  type AddressAutocompleteSuggestion,
  type ResolvedPostalAddress,
  type ReverseGeocodeCoordinates,
} from "../../services/reverseGeocodingService";

export interface AddressAutocompleteInputProps {
  id?: string;
  mode: "street" | "city";
  value: string;
  onChange: (value: string) => void;
  onSelectResolved: (
    resolved: ResolvedPostalAddress & { lat?: number; lng?: number },
  ) => void;
  biasCoordinates?: ReverseGeocodeCoordinates | null;
  placeholder?: string;
  required?: boolean;
  className?: string;
  ariaLabel?: string;
  debounceMs?: number;
}

/**
 * Type-ahead address input powered dynamically by Google Places / OpenStreetMap.
 * Triggers lookups only on user typing so programmatic pin/GPS fills do not open menus.
 */
export function AddressAutocompleteInput({
  id,
  mode,
  value,
  onChange,
  onSelectResolved,
  biasCoordinates = null,
  placeholder,
  required = false,
  className = "",
  ariaLabel,
  debounceMs = 350,
}: AddressAutocompleteInputProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const userTypedRef = useRef(false);
  const [suggestions, setSuggestions] = useState<AddressAutocompleteSuggestion[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isResolvingSelection, setIsResolvingSelection] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  const biasLat = biasCoordinates?.lat;
  const biasLng = biasCoordinates?.lng;

  useEffect(() => {
    if (!userTypedRef.current) return;

    const cleanQuery = value.trim();
    if (cleanQuery.length < 2) {
      setSuggestions([]);
      setIsOpen(false);
      setIsSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setIsSearching(true);
      void searchAddressSuggestions({
        query: cleanQuery,
        mode,
        biasCoordinates:
          typeof biasLat === "number" && typeof biasLng === "number"
            ? { lat: biasLat, lng: biasLng }
            : null,
        signal: controller.signal,
      })
        .then((items) => {
          if (controller.signal.aborted) return;
          setSuggestions(items);
          setActiveIndex(-1);
          setIsOpen(items.length > 0);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSuggestions([]);
            setIsOpen(false);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearching(false);
          }
        });
    }, debounceMs);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [value, mode, biasLat, biasLng, debounceMs]);

  const handleSelectSuggestion = async (suggestion: AddressAutocompleteSuggestion) => {
    userTypedRef.current = false;
    setIsOpen(false);
    setActiveIndex(-1);
    setIsResolvingSelection(true);
    try {
      const resolved = await resolveAddressSuggestion(suggestion);
      onSelectResolved(resolved);
    } finally {
      setIsResolvingSelection(false);
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen || suggestions.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (event.key === "Enter" && activeIndex >= 0 && suggestions[activeIndex]) {
      event.preventDefault();
      void handleSelectSuggestion(suggestions[activeIndex]);
    } else if (event.key === "Escape") {
      setIsOpen(false);
      setActiveIndex(-1);
    }
  };

  const providerSource = suggestions[0]?.source;

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <input
          id={id}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-label={ariaLabel}
          autoComplete="off"
          required={required}
          value={value}
          onChange={(event) => {
            userTypedRef.current = true;
            onChange(event.target.value);
          }}
          onFocus={() => {
            if (suggestions.length > 0 && value.trim().length >= 2) {
              setIsOpen(true);
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={className}
        />
        {(isSearching || isResolvingSelection) && (
          <Loader2
            aria-label="Searching addresses"
            className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 animate-spin text-primary"
          />
        )}
      </div>

      {isOpen && suggestions.length > 0 && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute left-0 right-0 z-30 mt-1 max-h-52 overflow-y-auto rounded-2xl border border-outline-variant/25 bg-surface-container-lowest shadow-xl"
        >
          {suggestions.map((suggestion, index) => {
            const isActive = index === activeIndex;
            return (
              <button
                key={suggestion.id}
                type="button"
                role="option"
                aria-selected={isActive}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => void handleSelectSuggestion(suggestion)}
                className={`flex w-full items-start gap-2.5 border-b border-outline-variant/10 px-3 py-2 text-left transition-colors last:border-b-0 cursor-pointer ${
                  isActive ? "bg-primary/10" : "hover:bg-surface-container-low"
                }`}
              >
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-bold text-on-surface">
                    {suggestion.primaryText}
                  </span>
                  {suggestion.secondaryText && (
                    <span className="block truncate text-[10px] text-on-surface-variant">
                      {suggestion.secondaryText}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {providerSource && (
            <div className="border-t border-outline-variant/10 bg-surface-container-low/60 px-3 py-1 text-right text-[9px] text-on-surface-variant">
              {providerSource === "google" ? "Suggestions by Google" : "Suggestions via OpenStreetMap"}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

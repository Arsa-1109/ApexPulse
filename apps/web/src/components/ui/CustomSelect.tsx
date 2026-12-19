"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Lock, Search } from "lucide-react";

export interface CustomSelectOption {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  colorDot?: string;
  disabled?: boolean;
  disabledReason?: string;
}

export type SelectOption = CustomSelectOption;

export interface CustomSelectProps {
  label?: string;
  value: string;
  options: CustomSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchable?: boolean;
  className?: string;
  accentClassName?: string;
  id?: string;
  showSublabelInTrigger?: boolean;
}

export function CustomSelect({
  label,
  value,
  options,
  onChange,
  placeholder = "Select option",
  searchable,
  className = "",
  accentClassName = "",
  id,
  showSublabelInTrigger = false,
}: CustomSelectProps) {
  const autoId = useId();
  const selectId = id || `custom-select-${autoId}`;
  const listboxId = `${selectId}-listbox`;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value) || options[0],
    [options, value]
  );

  const showSearch = searchable ?? options.length > 8;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.sublabel && opt.sublabel.toLowerCase().includes(q)) ||
        (opt.badge && opt.badge.toLowerCase().includes(q))
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEsc);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEsc);
    };
  }, [open]);

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        setQuery("");
        const currentIdx = options.findIndex((o) => o.value === value && !o.disabled);
        setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
        if (showSearch) {
          window.setTimeout(() => searchInputRef.current?.focus(), 20);
        }
      }
      return next;
    });
  };

  const handleSelect = (opt: CustomSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    setQuery("");
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape" || e.key === "Tab") {
      setOpen(false);
      return;
    }

    if (filteredOptions.length === 0) {
      return;
    }

    if (e.key === "Home") {
      e.preventDefault();
      const first = filteredOptions.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = filteredOptions.length - 1; i >= 0; i--) {
        if (!filteredOptions[i].disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      let nextIdx = activeIndex;
      for (let i = 1; i <= filteredOptions.length; i++) {
        const cand = (activeIndex + i) % filteredOptions.length;
        if (!filteredOptions[cand]?.disabled) {
          nextIdx = cand;
          break;
        }
      }
      setActiveIndex(nextIdx);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      let prevIdx = activeIndex;
      for (let i = 1; i <= filteredOptions.length; i++) {
        const cand = (activeIndex - i + filteredOptions.length) % filteredOptions.length;
        if (!filteredOptions[cand]?.disabled) {
          prevIdx = cand;
          break;
        }
      }
      setActiveIndex(prevIdx);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target && !target.disabled) {
        handleSelect(target);
      }
    }
  };

  return (
    <div ref={containerRef} className={`relative flex flex-col gap-1.5 ${className}`}>
      {label && (
        <label
          htmlFor={selectId}
          className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-2"
        >
          {label}
        </label>
      )}

      <button
        id={selectId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listboxId}
        onClick={handleToggle}
        onKeyDown={handleKeyDown}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2 text-left text-sm transition-all ${
          open
            ? "border-accent bg-surface ring-2 ring-accent/20"
            : "border-hairline-strong bg-well hover:border-ink-2/40"
        } ${accentClassName}`}
      >
        <span className="flex min-w-0 flex-1 items-center gap-2.5 truncate">
          {selectedOption?.colorDot && (
            <span
              className="size-2.5 shrink-0 rounded-full shadow-sm"
              style={{ backgroundColor: selectedOption.colorDot }}
              aria-hidden="true"
            />
          )}
          <span className="truncate font-medium text-ink">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 rounded-md border border-hairline bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-2">
              {selectedOption.badge}
            </span>
          )}
          {showSublabelInTrigger && selectedOption?.sublabel && (
            <span className="hidden truncate font-mono text-xs text-muted sm:inline">
              {selectedOption.sublabel}
            </span>
          )}
        </span>
        <ChevronDown
          className={`size-4 shrink-0 text-muted transition-transform duration-150 ${
            open ? "rotate-180 text-accent" : ""
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-labelledby={selectId}
          className="absolute top-full left-0 z-50 mt-1.5 flex max-h-80 w-full min-w-[240px] flex-col overflow-hidden rounded-2xl border border-hairline-strong bg-surface shadow-[0_20px_50px_rgba(0,0,0,0.65)] backdrop-blur-xl"
        >
          {showSearch && (
            <div className="flex items-center gap-2 border-b border-hairline bg-well/70 px-3 py-2">
              <Search className="size-3.5 shrink-0 text-muted" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder="Filter options…"
                aria-label={`Filter ${label || "options"}`}
                className="w-full bg-transparent text-xs text-ink placeholder:text-muted focus:outline-none"
              />
            </div>
          )}

          <div className="thin-scroll flex flex-col overflow-y-auto p-1.5">
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center font-mono text-xs text-muted">
                No matching options
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isFocused = idx === activeIndex;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled}
                    disabled={opt.disabled}
                    onMouseEnter={() => {
                      if (!opt.disabled) setActiveIndex(idx);
                    }}
                    onClick={() => handleSelect(opt)}
                    className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                      opt.disabled
                        ? "cursor-not-allowed opacity-45"
                        : isSelected
                          ? "bg-accent/15 font-semibold text-ink"
                          : isFocused
                            ? "bg-well text-ink"
                            : "text-ink-2 hover:bg-well hover:text-ink"
                    }`}
                  >
                    <span className="flex min-w-0 flex-1 items-center gap-2 truncate">
                      {opt.colorDot && (
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: opt.colorDot }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`truncate ${
                          opt.disabled ? "line-through decoration-muted/60" : ""
                        }`}
                      >
                        {opt.label}
                      </span>
                      {opt.badge && (
                        <span className="shrink-0 rounded border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-2">
                          {opt.badge}
                        </span>
                      )}
                      {opt.sublabel && (
                        <span className="truncate font-mono text-[11px] text-muted">
                          {opt.sublabel}
                        </span>
                      )}
                    </span>

                    {opt.disabled ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-hairline bg-well px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted">
                        <Lock className="size-2.5" />
                        {opt.disabledReason || "Unavailable"}
                      </span>
                    ) : isSelected ? (
                      <Check className="size-3.5 shrink-0 text-accent" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

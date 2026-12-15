"use client";

import React, { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

interface SlideOverProps {
  open: boolean;
  onClose: () => void;
  eyebrow: string;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * Right slide-over built on the native <dialog> top layer:
 * focus trap, Esc to close, inert background and ::backdrop come for free.
 */
export function SlideOver({ open, onClose, eyebrow, title, children, footer }: SlideOverProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    try {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) sel.removeAllRanges();
    } catch {
      // Ignore selection clear errors
    }
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="slide-over"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Light dismiss: a click on the backdrop targets the <dialog> itself.
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open ? (
        <div className="flex h-full flex-col pb-[env(safe-area-inset-bottom)]">
          <header className="flex items-start justify-between gap-4 border-b border-hairline px-5 py-4">
            <div className="min-w-0">
              <p className="font-mono text-[11px] font-semibold uppercase text-accent">{eyebrow}</p>
              <h2 id={titleId} className="font-display text-xl font-bold text-balance text-ink">
                {title}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={`Close ${title}`}
              className="flex size-11 shrink-0 items-center justify-center rounded-full border border-hairline text-ink-2 transition-colors hover:text-ink"
            >
              <X className="size-4" />
            </button>
          </header>
          <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <footer className="border-t border-hairline px-5 py-3">{footer}</footer>}
        </div>
      ) : null}
    </dialog>
  );
}

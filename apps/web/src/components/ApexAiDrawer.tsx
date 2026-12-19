"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, SendHorizontal, Sparkles } from "lucide-react";
import { AiActionItem, apexApi } from "@/lib/api";
import { useAppUi, usePageContext } from "@/components/AppProviders";
import { SlideOver } from "@/components/SlideOver";

interface Turn {
  id: number;
  query: string;
  status: "pending" | "ok" | "error";
  response?: string;
  cited?: Record<string, unknown>;
  actions?: AiActionItem[];
  source?: string;
  fallbackReason?: string | null;
  error?: string;
  httpStatus?: number;
  ms?: number;
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="rounded bg-surface px-1 py-0.5 font-mono text-xs text-ink">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedAiResponse({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listType: "ul" | "ol" | null = null;
  let listItems: string[] = [];

  const flushList = (keyPrefix: number) => {
    if (!listType || listItems.length === 0) return;
    if (listType === "ul") {
      nodes.push(
        <ul key={`list-${keyPrefix}`} className="list-disc space-y-1 pl-4 text-sm leading-relaxed text-ink">
          {listItems.map((item, i) => (
            <li key={i}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>
      );
    } else {
      nodes.push(
        <ol key={`list-${keyPrefix}`} className="list-decimal space-y-1 pl-4 text-sm leading-relaxed text-ink">
          {listItems.map((item, i) => (
            <li key={i}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>
      );
    }
    listType = null;
    listItems = [];
  };

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(idx);
      return;
    }

    const headingMatch = line.match(/^#{1,4}\s+(.*)$/);
    if (headingMatch) {
      flushList(idx);
      nodes.push(
        <h4 key={`h-${idx}`} className="mt-1 font-display text-sm font-bold text-ink text-balance">
          {renderInlineMarkdown(headingMatch[1])}
        </h4>
      );
      return;
    }

    const ulMatch = line.match(/^[-*]\s+(.*)$/);
    if (ulMatch) {
      if (listType !== "ul") {
        flushList(idx);
        listType = "ul";
      }
      listItems.push(ulMatch[1]);
      return;
    }

    const olMatch = line.match(/^\d+\.\s+(.*)$/);
    if (olMatch) {
      if (listType !== "ol") {
        flushList(idx);
        listType = "ol";
      }
      listItems.push(olMatch[1]);
      return;
    }

    flushList(idx);
    nodes.push(
      <p key={`p-${idx}`} className="text-sm leading-relaxed text-ink text-pretty">
        {renderInlineMarkdown(line)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="flex flex-col gap-2">{nodes}</div>;
}

const DEFAULT_CHIPS = [
  "What am I looking at on this page?",
  "What is the single most important number here?",
  "What should I try next?",
];

export function ApexAiDrawer() {
  const { aiOpen, closeAi, aiPrompt } = useAppUi();
  const pageContext = usePageContext();
  const [input, setInput] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const idRef = useRef(0);
  const lastNonce = useRef<number | null>(null);

  const payloadContext = pageContext
    ? { route: pageContext.route, view: pageContext.label, ...pageContext.summary }
    : { route: "none", view: "No page context registered" };

  const ask = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed) return;
      const id = ++idRef.current;
      setTurns((prev) => [...prev, { id, query: trimmed, status: "pending" }]);
      setInput("");
      const res = await apexApi.diagnoseAI({ query: trimmed, context: payloadContext });
      setTurns((prev) =>
        prev.map((t) =>
          t.id !== id
            ? t
            : res.ok && res.data
              ? {
                  ...t,
                  status: "ok",
                  response: res.data.response,
                  cited: res.data.cited_metrics,
                  actions: res.data.actions ?? [],
                  source: res.data.source,
                  fallbackReason: res.data.fallback_reason ?? null,
                  httpStatus: res.status,
                  ms: res.measured_roundtrip_ms,
                }
              : {
                  ...t,
                  status: "error",
                  error: res.error ?? "ApexAI returned no answer.",
                  httpStatus: res.status,
                  ms: res.measured_roundtrip_ms,
                }
        )
      );
    },
    // payloadContext is derived from pageContext
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pageContext]
  );

  // A page can launch the drawer with a ready-made question.
  useEffect(() => {
    if (aiOpen && aiPrompt && aiPrompt.nonce !== lastNonce.current) {
      lastNonce.current = aiPrompt.nonce;
      void ask(aiPrompt.text);
    }
  }, [aiOpen, aiPrompt, ask]);

  const chips = pageContext?.chips?.length ? pageContext.chips : DEFAULT_CHIPS;

  return (
    <SlideOver
      open={aiOpen}
      onClose={closeAi}
      eyebrow="Race engineer"
      title="ApexAI"
      footer={
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void ask(input);
          }}
          className="flex items-center gap-2"
        >
          <label htmlFor="apexai-input" className="sr-only">
            Ask ApexAI a question
          </label>
          <input
            id="apexai-input"
            name="apexai_query"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about this page…"
            className="min-w-0 flex-1 rounded-full border border-hairline-strong bg-well px-4 py-2.5 text-sm text-ink placeholder:text-muted"
          />
          <button
            type="submit"
            aria-label="Send question"
            disabled={!input.trim()}
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-transform active:scale-95 disabled:opacity-40"
          >
            <SendHorizontal className="size-4" />
          </button>
        </form>
      }
    >
      <div className="flex flex-col gap-5">
        <section aria-label="Grounding context" className="rounded-2xl border border-hairline bg-well p-3">
          <p className="text-xs text-ink-2 text-pretty">
            {pageContext
              ? `Grounded on: ${pageContext.label}. ApexAI answers from this view's live numbers.`
              : "Open a feature page so ApexAI can ground its answers on what you are looking at."}
          </p>
        </section>

        <section aria-label="Suggested questions" className="flex flex-col gap-2">
          <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">Try one tap</h3>
          <div className="flex flex-col gap-2">
            {chips.slice(0, 3).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void ask(chip)}
                className="flex items-center gap-2 rounded-2xl border border-hairline px-3 py-2.5 text-left text-sm text-ink transition-colors hover:border-hairline-strong hover:bg-well"
              >
                <Sparkles className="size-4 shrink-0 text-accent" aria-hidden="true" />
                <span className="text-pretty">{chip}</span>
              </button>
            ))}
          </div>
        </section>

        <section aria-label="Conversation" aria-live="polite" className="flex flex-col gap-4">
          {turns.length === 0 && (
            <p className="text-sm text-ink-2">Pick a question above or type your own.</p>
          )}
          {turns.map((t) => (
            <article key={t.id} className="flex flex-col gap-2">
              <p className="self-end rounded-2xl rounded-br-md bg-ink px-3 py-2 text-sm text-canvas">
                {t.query}
              </p>
              {t.status === "pending" && (
                <div className="flex flex-col gap-1.5" aria-label="ApexAI is thinking">
                  <span className="h-3 w-3/4 rounded bg-well motion-safe:animate-pulse" />
                  <span className="h-3 w-1/2 rounded bg-well motion-safe:animate-pulse" />
                </div>
              )}
              {t.status === "ok" && (
                <div className="rounded-2xl rounded-bl-md border border-hairline bg-well px-3 py-2.5">
                  <FormattedAiResponse text={t.response ?? ""} />
                  {t.actions && t.actions.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Recommended actions">
                      {t.actions.map((act) => (
                        <Link
                          key={`${act.kind}-${act.href}`}
                          href={act.href}
                          onClick={closeAi}
                          className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
                        >
                          <span>{act.label}</span>
                          <ArrowUpRight className="size-3 shrink-0" aria-hidden="true" />
                        </Link>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-muted">
                    {t.ms !== undefined && <span className="tabular-nums">Answered in {t.ms}ms</span>}
                    <span
                      className={
                        t.source === "gemini_llm"
                          ? "rounded-full border border-gain/40 bg-gain/10 px-2 py-0.5 text-[10px] font-semibold text-gain"
                          : "rounded-full border border-hairline bg-surface px-2 py-0.5 text-[10px] font-medium text-muted"
                      }
                    >
                      {t.source === "gemini_llm" ? "Gemini Live" : "Offline Engine"}
                    </span>
                  </div>
                  {t.source !== "gemini_llm" && t.fallbackReason && (
                    <p className="mt-1 font-mono text-[10px] text-muted break-words">
                      Fallback: {t.fallbackReason}
                    </p>
                  )}
                </div>
              )}
              {t.status === "error" && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-3 py-2.5 text-sm text-warn"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">ApexAI could not answer.</p>
                    <p className="text-pretty">{t.error}</p>
                  </div>
                </div>
              )}
            </article>
          ))}
        </section>
      </div>
    </SlideOver>
  );
}

"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, SendHorizontal, Sparkles } from "lucide-react";
import { AiActionItem, apexApi } from "@/lib/api";
import { useAppUi, useUnderTheHood } from "@/components/AppProviders";
import { SlideOver } from "@/components/SlideOver";

interface Turn {
  id: number;
  query: string;
  status: "pending" | "ok" | "error";
  response?: string;
  cited?: Record<string, unknown>;
  actions?: AiActionItem[];
  error?: string;
  httpStatus?: number;
  ms?: number;
}

const DEFAULT_CHIPS = [
  "What am I looking at on this page?",
  "What is the single most important number here?",
  "What should I try next?",
];

export function ApexAiDrawer() {
  const { aiOpen, closeAi, aiPrompt, pageContext } = useAppUi();
  const { underTheHood } = useUnderTheHood();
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
                  <span className="h-3 w-3/4 rounded bg-well" />
                  <span className="h-3 w-1/2 rounded bg-well" />
                </div>
              )}
              {t.status === "ok" && (
                <div className="rounded-2xl rounded-bl-md border border-hairline bg-well px-3 py-2.5">
                  <p className="text-sm text-ink text-pretty">{t.response}</p>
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
                  <p className="mt-2 font-mono text-[11px] tabular-nums text-muted">
                    HTTP {t.httpStatus} · {t.ms}ms
                  </p>
                  {underTheHood && t.cited && (
                    <pre className="thin-scroll mt-2 max-h-40 overflow-auto rounded-lg bg-canvas p-2 font-mono text-[11px] text-ink-2">
                      {JSON.stringify(t.cited, null, 2)}
                    </pre>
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
                    <p className="mt-1 font-mono text-[11px] tabular-nums">
                      HTTP {t.httpStatus || "—"} · {t.ms}ms
                    </p>
                  </div>
                </div>
              )}
            </article>
          ))}
        </section>

        {underTheHood && (
          <section aria-label="Grounded payload" className="animate-reveal flex flex-col gap-2">
            <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">
              Grounded JSON sent to POST /api/v1/ai/diagnose
            </h3>
            <pre className="thin-scroll max-h-56 overflow-auto rounded-2xl border border-hairline bg-well p-3 font-mono text-[11px] text-ink-2">
              {JSON.stringify({ query: input || "<your question>", context: payloadContext }, null, 2)}
            </pre>
          </section>
        )}
      </div>
    </SlideOver>
  );
}

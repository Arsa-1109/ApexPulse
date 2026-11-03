"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Check, Edit2, MapPin, Plus, RefreshCw, Trash2 } from "lucide-react";
import {
  apexApi,
  RaceStrategyRead,
  StintConfig,
  TelemetryBookmarkRead,
} from "@/lib/api";
import { useAppUi } from "@/components/AppProviders";
import { SlideOver } from "@/components/SlideOver";
import { TyreRing } from "@/components/visual/TyreRing";
import {
  CIRCUIT_DEFAULTS,
  Compound3,
  DRIVER_LIST,
  GRAND_PRIX_LIST,
  STRATEGIST_ID,
} from "@/lib/racing";

interface Meta {
  action: string;
  status: number;
  ms: number;
}

const FIELD =
  "w-full rounded-xl border border-hairline-strong bg-well px-3 py-2 text-sm text-ink placeholder:text-muted";

export function StrategyCrudDrawer() {
  const { crudOpen, closeCrud, crudDraft } = useAppUi();

  const [activeTab, setActiveTab] = useState<"strategies" | "bookmarks">("strategies");

  // Strategy state
  const [items, setItems] = useState<RaceStrategyRead[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editingStrategyId, setEditingStrategyId] = useState<string | null>(null);
  const [editStrategyName, setEditStrategyName] = useState("");
  const [editStrategyNotes, setEditStrategyNotes] = useState("");

  const [name, setName] = useState("");
  const [driver, setDriver] = useState("PIA");
  const [grandPrix, setGrandPrix] = useState<string>("Monza");
  const [notes, setNotes] = useState("");
  const [stints, setStints] = useState<StintConfig[]>(CIRCUIT_DEFAULTS.Monza.actualStints);
  const [projected, setProjected] = useState<number | undefined>(undefined);

  // Bookmark state
  const [bookmarks, setBookmarks] = useState<TelemetryBookmarkRead[]>([]);
  const [bmLoading, setBmLoading] = useState(false);
  const [bmError, setBmError] = useState<string | null>(null);
  const [bmCorner, setBmCorner] = useState("");
  const [bmDriver1, setBmDriver1] = useState("LEC");
  const [bmDriver2, setBmDriver2] = useState("PIA");
  const [bmSession, setBmSession] = useState("2024-Monza-R");
  const [bmNotes, setBmNotes] = useState("");
  const [bmSaving, setBmSaving] = useState(false);
  const [editingBookmarkId, setEditingBookmarkId] = useState<string | null>(null);
  const [editBookmarkCorner, setEditBookmarkCorner] = useState("");
  const [editBookmarkNotes, setEditBookmarkNotes] = useState("");

  const loadStrategies = useCallback(async () => {
    setLoading(true);
    const res = await apexApi.listStrategies();
    setLoading(false);
    setMeta({ action: "GET /strategies", status: res.status, ms: res.measured_roundtrip_ms });
    if (res.ok && res.data) {
      setItems(res.data);
      setListError(null);
    } else {
      setListError(res.error ?? "Could not load saved strategies.");
    }
  }, []);

  const loadBookmarks = useCallback(async () => {
    setBmLoading(true);
    const res = await apexApi.listBookmarks();
    setBmLoading(false);
    setMeta({ action: "GET /bookmarks", status: res.status, ms: res.measured_roundtrip_ms });
    if (res.ok && res.data) {
      setBookmarks(res.data);
      setBmError(null);
    } else {
      setBmError(res.error ?? "Could not load telemetry bookmarks.");
    }
  }, []);

  useEffect(() => {
    if (crudOpen) {
      void loadStrategies();
      void loadBookmarks();
    }
  }, [crudOpen, loadStrategies, loadBookmarks]);

  // Prefill the form when a page hands over a draft.
  useEffect(() => {
    if (!crudOpen || !crudDraft) return;
    if (crudDraft.defaultTab) setActiveTab(crudDraft.defaultTab);
    if (crudDraft.name) setName(crudDraft.name);
    if (crudDraft.driver) setDriver(crudDraft.driver);
    if (crudDraft.grand_prix) setGrandPrix(crudDraft.grand_prix);
    if (crudDraft.notes !== undefined) setNotes(crudDraft.notes);
    if (crudDraft.stints?.length) setStints(crudDraft.stints);
    setProjected(crudDraft.projected_delta_s);
    if (crudDraft.bookmarkCorner) setBmCorner(crudDraft.bookmarkCorner);
    if (crudDraft.bookmarkDriver1) setBmDriver1(crudDraft.bookmarkDriver1);
    if (crudDraft.bookmarkDriver2) setBmDriver2(crudDraft.bookmarkDriver2);
    if (crudDraft.bookmarkSession) setBmSession(crudDraft.bookmarkSession);
    if (crudDraft.bookmarkNotes !== undefined) setBmNotes(crudDraft.bookmarkNotes);
  }, [crudOpen, crudDraft]);

  const onCreateStrategy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError("Give the plan a name first.");
      return;
    }
    setSaving(true);
    setFormError(null);
    const res = await apexApi.createStrategy(STRATEGIST_ID, {
      name: name.trim(),
      driver,
      grand_prix: grandPrix,
      year: 2024,
      stints,
      total_laps: CIRCUIT_DEFAULTS[grandPrix]?.totalLaps,
      pit_laps: stints.slice(0, -1).map((s) => s.end_lap),
      projected_delta_s: projected,
      notes: notes.trim() || undefined,
    });
    setSaving(false);
    setMeta({ action: "POST /strategies", status: res.status, ms: res.measured_roundtrip_ms });
    if (res.ok) {
      setName("");
      setNotes("");
      await loadStrategies();
    } else {
      setFormError(
        `${res.error ?? "Save failed."} Your draft is still here, nothing was lost.`
      );
    }
  };

  const onUpdateStrategy = async (id: string) => {
    const res = await apexApi.updateStrategy(id, {
      name: editStrategyName.trim() || undefined,
      tyre_deg_notes: editStrategyNotes.trim() || undefined,
    });
    setMeta({ action: "PUT /strategies", status: res.status, ms: res.measured_roundtrip_ms });
    setEditingStrategyId(null);
    if (res.ok && res.data) {
      setItems((prev) => prev.map((s) => (s.id === id ? res.data! : s)));
      setListError(null);
    } else {
      setListError(res.error ?? "Update failed.");
    }
  };

  const onDeleteStrategy = async (id: string) => {
    const res = await apexApi.deleteStrategy(id);
    setMeta({ action: "DELETE /strategies", status: res.status, ms: res.measured_roundtrip_ms });
    setConfirmId(null);
    if (res.ok) {
      setItems((prev) => prev.filter((s) => s.id !== id));
      setListError(null);
    } else {
      setListError(res.error ?? "Delete failed.");
    }
  };

  const onCreateBookmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bmCorner.trim()) {
      setBmError("Specify a corner or sector name.");
      return;
    }
    setBmSaving(true);
    setBmError(null);
    const res = await apexApi.createBookmark(STRATEGIST_ID, {
      session_id: bmSession,
      driver1: bmDriver1,
      driver2: bmDriver2,
      corner_or_sector: bmCorner.trim(),
      notes: bmNotes.trim() || undefined,
    });
    setBmSaving(false);
    setMeta({ action: "POST /bookmarks", status: res.status, ms: res.measured_roundtrip_ms });
    if (res.ok) {
      setBmCorner("");
      setBmNotes("");
      await loadBookmarks();
    } else {
      setBmError(res.error ?? "Failed to save telemetry bookmark.");
    }
  };

  const onUpdateBookmark = async (id: string) => {
    const res = await apexApi.updateBookmark(id, {
      corner_or_sector: editBookmarkCorner.trim() || undefined,
      notes: editBookmarkNotes.trim() || undefined,
    });
    setMeta({ action: "PUT /bookmarks", status: res.status, ms: res.measured_roundtrip_ms });
    setEditingBookmarkId(null);
    if (res.ok && res.data) {
      setBookmarks((prev) => prev.map((b) => (b.id === id ? res.data! : b)));
      setBmError(null);
    } else {
      setBmError(res.error ?? "Update failed.");
    }
  };

  const onDeleteBookmark = async (id: string) => {
    const res = await apexApi.deleteBookmark(id);
    setMeta({ action: "DELETE /bookmarks", status: res.status, ms: res.measured_roundtrip_ms });
    if (res.ok) {
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } else {
      setBmError(res.error ?? "Delete failed.");
    }
  };

  const offline = (listError !== null || bmError !== null) && meta?.status === 0;

  return (
    <SlideOver
      open={crudOpen}
      onClose={closeCrud}
      eyebrow="Saved Artifacts"
      title="Strategies & Pins"
      footer={
        <p className="font-mono text-[11px] tabular-nums text-muted">
          {meta ? `${meta.action} · HTTP ${meta.status || "—"} · ${meta.ms}ms` : "No request yet"}
        </p>
      }
    >
      <div className="flex flex-col gap-5">
        {/* Tab Switcher */}
        <div className="flex rounded-full border border-hairline bg-well p-1">
          <button
            type="button"
            onClick={() => setActiveTab("strategies")}
            className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "strategies"
                ? "bg-ink text-canvas shadow"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            Race Strategies ({items.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("bookmarks")}
            className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "bookmarks"
                ? "bg-ink text-canvas shadow"
                : "text-ink-2 hover:text-ink"
            }`}
          >
            Telemetry Pins ({bookmarks.length})
          </button>
        </div>

        {offline && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl border border-warn/40 bg-warn/10 px-3 py-2.5 text-sm text-warn"
          >
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p className="text-pretty">
              FastAPI on :8000 is not reachable, so artifacts cannot be saved or loaded right now.
            </p>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 1: RACE STRATEGIES CRUD                              */}
        {/* ======================================================== */}
        {activeTab === "strategies" && (
          <div className="flex flex-col gap-6">
            <form onSubmit={onCreateStrategy} className="flex flex-col gap-3" aria-label="Save a new strategy">
              <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">Save a plan</h3>
              <label htmlFor="strategy-plan-name" className="flex flex-col gap-1 text-xs text-ink-2">
                Plan name
                <input
                  id="strategy-plan-name"
                  name="strategy_name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Monza one-stop, pit lap 16"
                  className={FIELD}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label htmlFor="strategy-grand-prix" className="flex flex-col gap-1 text-xs text-ink-2">
                  Grand Prix
                  <select
                    id="strategy-grand-prix"
                    name="grand_prix"
                    value={grandPrix}
                    onChange={(e) => {
                      setGrandPrix(e.target.value);
                      setStints(CIRCUIT_DEFAULTS[e.target.value].actualStints);
                    }}
                    className={FIELD}
                  >
                    {GRAND_PRIX_LIST.map((gp) => (
                      <option key={gp} value={gp}>
                        {gp}
                      </option>
                    ))}
                  </select>
                </label>
                <label htmlFor="strategy-driver" className="flex flex-col gap-1 text-xs text-ink-2">
                  Driver
                  <select
                    id="strategy-driver"
                    name="driver"
                    value={driver}
                    onChange={(e) => setDriver(e.target.value)}
                    className={FIELD}
                  >
                    {DRIVER_LIST.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center gap-2" aria-label="Stints in this plan">
                {stints.map((s) => (
                  <span
                    key={s.stint_number}
                    className="flex items-center gap-1.5 rounded-full border border-hairline bg-well py-1 pl-1 pr-2.5 text-[11px] text-ink-2"
                  >
                    <TyreRing compound={s.compound as Compound3} size={20} />
                    <span className="tabular-nums">
                      L{s.start_lap}–{s.end_lap}
                    </span>
                  </span>
                ))}
                {projected !== undefined && (
                  <span className="rounded-full bg-gain/10 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-gain">
                    {projected > 0 ? "+" : ""}
                    {projected.toFixed(2)}s vs actual
                  </span>
                )}
              </div>
              <label htmlFor="strategy-notes" className="flex flex-col gap-1 text-xs text-ink-2">
                Notes (optional)
                <textarea
                  id="strategy-notes"
                  name="strategy_notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  rows={2}
                  className={FIELD}
                />
              </label>
              {formError && (
                <p role="alert" className="text-sm text-warn text-pretty">
                  {formError}
                </p>
              )}
              <button
                type="submit"
                disabled={saving}
                className="flex items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-50"
              >
                <Plus className="size-4" aria-hidden="true" />
                {saving ? "Saving…" : "Save strategy"}
              </button>
            </form>

            <section aria-label="Saved strategies" className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">
                  Saved Plans ({items.length})
                </h3>
                <button
                  type="button"
                  onClick={() => void loadStrategies()}
                  aria-label="Reload saved strategies"
                  className="flex size-8 items-center justify-center rounded-full border border-hairline text-ink-2 hover:text-ink"
                >
                  <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>

              {listError && !offline && (
                <p role="alert" className="text-sm text-warn text-pretty">
                  {listError}
                </p>
              )}

              {loading && items.length === 0 && (
                <div className="flex flex-col gap-2" aria-label="Loading saved strategies">
                  <span className="h-16 rounded-2xl bg-well" />
                  <span className="h-16 rounded-2xl bg-well" />
                </div>
              )}

              {!loading && !listError && items.length === 0 && (
                <div className="rounded-2xl border border-dashed border-hairline-strong p-4 text-sm text-ink-2">
                  No saved plans yet. Fill in the form above and tap Save strategy.
                </div>
              )}

              <ul className="flex flex-col gap-2">
                {items.map((s) => (
                  <li key={s.id} className="rounded-2xl border border-hairline bg-well p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {editingStrategyId === s.id ? (
                          <div className="flex flex-col gap-2">
                            <input
                              type="text"
                              value={editStrategyName}
                              onChange={(e) => setEditStrategyName(e.target.value)}
                              aria-label="Edit strategy name"
                              className={FIELD}
                            />
                            <input
                              type="text"
                              value={editStrategyNotes}
                              onChange={(e) => setEditStrategyNotes(e.target.value)}
                              placeholder="Notes"
                              aria-label="Edit strategy notes"
                              className={FIELD}
                            />
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => void onUpdateStrategy(s.id)}
                                className="flex items-center gap-1 rounded-full bg-gain px-3 py-1 text-xs font-semibold text-white"
                              >
                                <Check className="size-3.5" /> Save update
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingStrategyId(null)}
                                className="rounded-full border border-hairline-strong px-3 py-1 text-xs font-semibold text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="truncate text-sm font-semibold text-ink">{s.name}</p>
                            <p className="text-xs text-ink-2">
                              {s.grand_prix} {s.year} · {s.driver}
                              {s.pit_laps?.length ? ` · pit L${s.pit_laps.join(", L")}` : ""}
                            </p>
                            {s.notes && (
                              <p className="mt-1 text-xs text-muted italic">“{s.notes}”</p>
                            )}
                          </>
                        )}
                      </div>
                      {confirmId !== s.id && editingStrategyId !== s.id && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStrategyId(s.id);
                              setEditStrategyName(s.name || "");
                              setEditStrategyNotes(s.notes || "");
                            }}
                            aria-label={`Edit ${s.name}`}
                            className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
                          >
                            <Edit2 className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmId(s.id)}
                            aria-label={`Delete ${s.name}`}
                            className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-warn/10 hover:text-warn"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="mt-2 flex items-center gap-1.5">
                      {s.stints?.map((st) => (
                        <TyreRing key={st.stint_number} compound={st.compound as Compound3} size={18} />
                      ))}
                      {typeof s.projected_delta_s === "number" && (
                        <span
                          className={`ml-auto font-mono text-xs font-semibold tabular-nums ${
                            s.projected_delta_s < 0 ? "text-gain" : "text-warn"
                          }`}
                        >
                          {s.projected_delta_s > 0 ? "+" : ""}
                          {s.projected_delta_s.toFixed(2)}s
                        </span>
                      )}
                    </div>
                    {confirmId === s.id && (
                      <div
                        role="alertdialog"
                        aria-label={`Confirm deleting ${s.name}`}
                        className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-warn/40 bg-warn/10 p-2"
                      >
                        <p className="text-xs text-warn">Delete this plan for good?</p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmId(null)}
                            className="rounded-full border border-hairline-strong px-3 py-1 text-xs font-semibold text-ink"
                          >
                            Keep
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteStrategy(s.id)}
                            className="rounded-full bg-accent px-3 py-1 text-xs font-semibold text-white"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: TELEMETRY BOOKMARKS CRUD                          */}
        {/* ======================================================== */}
        {activeTab === "bookmarks" && (
          <div className="flex flex-col gap-6">
            <form onSubmit={onCreateBookmark} className="flex flex-col gap-3" aria-label="Pin a corner bookmark">
              <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">Pin a Corner / Sector</h3>
              <label htmlFor="bm-corner" className="flex flex-col gap-1 text-xs text-ink-2">
                Corner or Sector
                <input
                  id="bm-corner"
                  name="corner"
                  value={bmCorner}
                  onChange={(e) => setBmCorner(e.target.value)}
                  placeholder="e.g. Variante del Rettifilo (Turn 1)"
                  className={FIELD}
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label htmlFor="bm-driver1" className="flex flex-col gap-1 text-xs text-ink-2">
                  Driver 1
                  <input
                    id="bm-driver1"
                    name="driver1"
                    value={bmDriver1}
                    onChange={(e) => setBmDriver1(e.target.value.toUpperCase())}
                    maxLength={3}
                    className={FIELD}
                  />
                </label>
                <label htmlFor="bm-driver2" className="flex flex-col gap-1 text-xs text-ink-2">
                  Driver 2
                  <input
                    id="bm-driver2"
                    name="driver2"
                    value={bmDriver2}
                    onChange={(e) => setBmDriver2(e.target.value.toUpperCase())}
                    maxLength={3}
                    className={FIELD}
                  />
                </label>
              </div>
              <label htmlFor="bm-session" className="flex flex-col gap-1 text-xs text-ink-2">
                Session
                <input
                  id="bm-session"
                  name="session"
                  value={bmSession}
                  onChange={(e) => setBmSession(e.target.value)}
                  placeholder="e.g. 2024-Monza-R"
                  className={FIELD}
                />
              </label>
              <label htmlFor="bm-notes" className="flex flex-col gap-1 text-xs text-ink-2">
                Engineering Notes
                <textarea
                  id="bm-notes"
                  name="notes"
                  value={bmNotes}
                  onChange={(e) => setBmNotes(e.target.value)}
                  rows={2}
                  placeholder="e.g. Leclerc brakes 14m deeper and carries 8km/h more apex speed."
                  className={FIELD}
                />
              </label>
              {bmError && (
                <p role="alert" className="text-sm text-warn text-pretty">
                  {bmError}
                </p>
              )}
              <button
                type="submit"
                disabled={bmSaving}
                className="flex items-center justify-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-transform active:scale-[0.98] disabled:opacity-50"
              >
                <MapPin className="size-4" aria-hidden="true" />
                {bmSaving ? "Pinning…" : "Pin corner bookmark"}
              </button>
            </form>

            <section aria-label="Pinned telemetry bookmarks" className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-[11px] font-semibold uppercase text-muted">
                  Pinned Corners ({bookmarks.length})
                </h3>
                <button
                  type="button"
                  onClick={() => void loadBookmarks()}
                  aria-label="Reload bookmarks"
                  className="flex size-8 items-center justify-center rounded-full border border-hairline text-ink-2 hover:text-ink"
                >
                  <RefreshCw className={`size-3.5 ${bmLoading ? "animate-spin" : ""}`} />
                </button>
              </div>

              {bmLoading && bookmarks.length === 0 && (
                <div className="flex flex-col gap-2">
                  <span className="h-16 rounded-2xl bg-well" />
                  <span className="h-16 rounded-2xl bg-well" />
                </div>
              )}

              {!bmLoading && bookmarks.length === 0 && (
                <div className="rounded-2xl border border-dashed border-hairline-strong p-4 text-sm text-ink-2">
                  No corner bookmarks saved yet. Pin your first corner above.
                </div>
              )}

              <ul className="flex flex-col gap-2">
                {bookmarks.map((b) => (
                  <li key={b.id} className="rounded-2xl border border-hairline bg-well p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        {editingBookmarkId === b.id ? (
                          <div className="flex flex-col gap-2">
                            <input
                              type="text"
                              value={editBookmarkCorner}
                              onChange={(e) => setEditBookmarkCorner(e.target.value)}
                              aria-label="Edit bookmark corner"
                              className={FIELD}
                            />
                            <input
                              type="text"
                              value={editBookmarkNotes}
                              onChange={(e) => setEditBookmarkNotes(e.target.value)}
                              placeholder="Engineering notes"
                              aria-label="Edit bookmark notes"
                              className={FIELD}
                            />
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => void onUpdateBookmark(b.id)}
                                className="flex items-center gap-1 rounded-full bg-gain px-3 py-1 text-xs font-semibold text-white"
                              >
                                <Check className="size-3.5" /> Save update
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingBookmarkId(null)}
                                className="rounded-full border border-hairline-strong px-3 py-1 text-xs font-semibold text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                              <MapPin className="size-3.5 text-accent shrink-0" />
                              <span className="truncate">{b.corner_or_sector}</span>
                            </p>
                            <p className="text-xs text-ink-2">
                              {b.driver1} vs {b.driver2} · {b.session_id}
                            </p>
                            {b.notes && (
                              <p className="mt-1 text-xs text-muted italic">“{b.notes}”</p>
                            )}
                          </>
                        )}
                      </div>
                      {editingBookmarkId !== b.id && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingBookmarkId(b.id);
                              setEditBookmarkCorner(b.corner_or_sector || "");
                              setEditBookmarkNotes(b.notes || "");
                            }}
                            aria-label={`Edit bookmark ${b.corner_or_sector}`}
                            className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-surface hover:text-ink"
                          >
                            <Edit2 className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteBookmark(b.id)}
                            aria-label={`Delete bookmark ${b.corner_or_sector}`}
                            className="flex size-8 items-center justify-center rounded-full text-ink-2 hover:bg-warn/10 hover:text-warn"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        )}
      </div>
    </SlideOver>
  );
}

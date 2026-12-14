"use client";

/**
 * Saved run templates — load a named spec into the submit form, or save
 * the form as one. No auth: templates are shared by everyone using this
 * deployment (same as task presets).
 */
import { useEffect, useState } from "react";
import {
  ApiError,
  deleteRunTemplate,
  listRunTemplates,
  saveRunTemplate,
  type RunTemplate,
} from "@/lib/api";
import { validSpec, type ResubmitSpec } from "@/lib/resubmit";
import { ErrorNote, InfoNote } from "@/components/ui";

interface Props {
  /** Snapshot of the form as it stands (called at save time). */
  currentSpec: () => ResubmitSpec;
  onLoad: (spec: ResubmitSpec) => void;
}

function errText(err: unknown): string {
  if (err instanceof ApiError) {
    const raw = err.rawDetail as { message?: unknown } | undefined;
    return typeof raw?.message === "string" ? raw.message : err.detail;
  }
  return err instanceof Error ? err.message : "Request failed.";
}

export function RunTemplatesBar({ currentSpec, onLoad }: Props) {
  const [templates, setTemplates] = useState<RunTemplate[]>([]);
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** Name that hit a 409 — the next save of the same name overwrites. */
  const [conflict, setConflict] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listRunTemplates()
      .then((ts) => {
        if (!cancelled) setTemplates(ts);
      })
      .catch(() => {
        /* api down — the bar just shows no templates */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const current = templates.find((t) => t.id === selected);

  function load(id: string) {
    setSelected(id);
    setError(null);
    setNotice(null);
    const t = templates.find((x) => x.id === id);
    if (!t) return;
    const spec = validSpec(t.spec);
    if (!spec) {
      setError(`Template "${t.name}" is not a usable run spec.`);
      return;
    }
    onLoad(spec);
    setNotice(`Loaded template "${t.name}".`);
  }

  async function save() {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveRunTemplate({
        name: trimmed,
        spec: currentSpec(),
        overwrite: conflict === trimmed.toLowerCase(),
      });
      setTemplates((ts) => [saved, ...ts.filter((t) => t.id !== saved.id)]);
      setSelected(saved.id);
      setSaving(false);
      setConflict(null);
      setName("");
      setNotice(`Saved template "${saved.name}".`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setConflict(trimmed.toLowerCase());
        setError(
          `A template named "${trimmed}" already exists — save again to replace it, or pick another name.`,
        );
      } else {
        setError(errText(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!current || busy) return;
    if (!window.confirm(`Delete template "${current.name}"?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await deleteRunTemplate(current.id);
      setTemplates((ts) => ts.filter((t) => t.id !== current.id));
      setSelected("");
      setNotice(`Deleted template "${current.name}".`);
    } catch (err) {
      setError(errText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" data-testid="run-templates">
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <label htmlFor="run-template-select" style={{ fontWeight: 600 }}>
          Template
        </label>
        <select
          id="run-template-select"
          value={selected}
          onChange={(e) => load(e.target.value)}
          style={{ flex: "1 1 220px", minWidth: 0 }}
        >
          <option value="">
            {templates.length ? "Load a saved template…" : "No saved templates yet"}
          </option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        {current && (
          <button type="button" className="btn btn--ghost" onClick={remove} disabled={busy}>
            Delete
          </button>
        )}
        {!saving && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSaving(true);
              setName(current?.name ?? "");
              setConflict(null);
              setError(null);
            }}
          >
            Save as template
          </button>
        )}
      </div>
      {saving && (
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <input
            aria-label="Template name"
            placeholder="Template name"
            value={name}
            maxLength={128}
            autoFocus
            onChange={(e) => {
              setName(e.target.value);
              setConflict(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void save();
              }
            }}
            style={{ flex: "1 1 220px", minWidth: 0 }}
          />
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => void save()}
            disabled={busy || !name.trim()}
          >
            {conflict === name.trim().toLowerCase() ? "Replace" : "Save"}
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              setSaving(false);
              setConflict(null);
              setError(null);
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {error && <ErrorNote title="Template">{error}</ErrorNote>}
      {notice && !error && <InfoNote>{notice}</InfoNote>}
    </div>
  );
}

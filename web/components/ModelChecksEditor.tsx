"use client";

import { useId, useState } from "react";
import { checkExamples, formatModelChecks, parseModelChecks } from "@/lib/modelChecks";

interface Props {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  onReset?: () => void;
  usingPreset?: boolean;
}

export function ModelChecksEditor({ value, onChange, disabled, onReset, usingPreset }: Props) {
  const id = useId();
  const [example, setExample] = useState("Contains text");
  let issue: string | null = null;
  let checks: ReturnType<typeof parseModelChecks> = [];
  try {
    checks = parseModelChecks(value);
  } catch (err) {
    issue = err instanceof Error ? err.message : "Invalid checks.";
  }

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        Model grading checks <span className="faint">(optional)</span>
      </label>
      <p className="field__hint" id={`${id}-help`}>
        Pass/fail checks on each cell&apos;s final output, separate from rubric scores.
        Prompt cells use their response; harness cells use <code>output.txt</code>.
        Add an example and edit its JSON to set your criteria.
        {usingPreset ? " Editing replaces the preset defaults for this run." : ""}
      </p>
      <div className="row">
        <select
          className="input"
          aria-label="Example check"
          value={example}
          onChange={(event) => setExample(event.target.value)}
          disabled={disabled}
        >
          {Object.keys(checkExamples).map((name) => <option key={name}>{name}</option>)}
        </select>
        <button
          type="button"
          className="btn btn--sm"
          disabled={disabled || !!issue || checks.length >= 30}
          onClick={() => onChange(formatModelChecks([...checks, checkExamples[example]]))}
        >
          Add example
        </button>
        {onReset ? (
          <button type="button" className="btn btn--sm" onClick={onReset} disabled={disabled}>
            Use preset defaults
          </button>
        ) : null}
      </div>
      <textarea
        id={id}
        className="textarea input--mono"
        rows={Math.min(12, Math.max(3, value.split("\n").length))}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        spellCheck={false}
        aria-describedby={`${id}-help${issue ? ` ${id}-error` : ""}`}
        aria-invalid={!!issue}
      />
      {issue ? <span className="field__error" id={`${id}-error`}>{issue}</span> : null}
    </div>
  );
}

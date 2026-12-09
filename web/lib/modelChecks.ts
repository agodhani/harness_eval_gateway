type NamedCheck = { name: string };

export type ModelCheck = NamedCheck & (
  | { check: "contains" | "not_contains"; text: string }
  | { check: "regex"; pattern: string }
  | { check: "json" | "a2ui" }
  | { check: "json_schema"; schema: Record<string, unknown> }
  | { check: "length"; min_chars?: number; max_chars?: number }
  | { check: "required_sections"; headings: string[] }
  | {
      check: "grounding";
      sources: Record<string, string>;
      required_claims?: string[];
      require_citations?: boolean;
      require_quotes?: boolean;
      judge?: boolean;
    }
  | {
      check: "style";
      max_sentence_words?: number;
      min_readability?: number;
      banned_phrases?: string[];
      max_passive_sentences?: number;
      tone?: "formal" | "neutral";
    }
);

export const checkExamples: Record<string, ModelCheck> = {
  "Contains text": { name: "Includes greeting", check: "contains", text: "Hello" },
  "Excludes text": { name: "No placeholder", check: "not_contains", text: "TODO" },
  "Regular expression": { name: "Has ticket ID", check: "regex", pattern: "TICKET-[0-9]+" },
  "Valid JSON": { name: "Valid JSON", check: "json" },
  "JSON Schema": {
    name: "Summary object",
    check: "json_schema",
    schema: { type: "object", required: ["summary"], properties: { summary: { type: "string" } } },
  },
  "Character count": { name: "Short response", check: "length", min_chars: 1, max_chars: 500 },
  "Markdown headings": { name: "Required sections", check: "required_sections", headings: ["Summary"] },
  "A2UI structure": { name: "A2UI v0.8 surface", check: "a2ui" },
  "Grounding": {
    name: "Supported evidence",
    check: "grounding",
    sources: { source: "Replace this with the source material." },
    require_citations: true,
    require_quotes: true,
    judge: false,
  },
  "Writing style": {
    name: "Plain writing",
    check: "style",
    max_sentence_words: 25,
    min_readability: 60,
    banned_phrases: ["in order to"],
    max_passive_sentences: 1,
    tone: "neutral",
  },
};

const checkKinds = new Set<string>(Object.values(checkExamples).map((example) => example.check));

export function parseModelChecks(text: string): ModelCheck[] {
  let value: unknown;
  try {
    value = text.trim() ? JSON.parse(text) : [];
  } catch {
    throw new Error("Model grading checks must be valid JSON.");
  }
  if (!Array.isArray(value) || value.length > 30) {
    throw new Error("Model grading checks must be a JSON array of up to 30 checks.");
  }
  value.forEach((check, index) => {
    if (!check || typeof check !== "object" || typeof check.name !== "string"
        || !check.name.trim() || !checkKinds.has(check.check)) {
      throw new Error(`Check ${index + 1} needs a name and a supported check type.`);
    }
  });
  return value as ModelCheck[];
}

export function formatModelChecks(checks: ModelCheck[]): string {
  return JSON.stringify(checks, null, 2);
}

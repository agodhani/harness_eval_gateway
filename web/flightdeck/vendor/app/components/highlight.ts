export type Token = {
  text: string;
  kind?: 'kw' | 'str' | 'num' | 'com' | 'fn';
};

const KEYWORDS = new Set(
  (
    'async await break case catch class const continue default delete do else ' +
    'export extends false finally for from function if import in instanceof ' +
    'interface let new null of return static super switch this throw true try ' +
    'type typeof undefined var void while yield'
  ).split(' '),
);
const PATTERN =
  /(\/\/.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|(\b\d[\d_]*(?:\.\d+)?\b)|([A-Za-z_$][\w$]*)(?=\s*\()|([A-Za-z_$][\w$]*)/gm;

/** Minimal, dependency-free TypeScript/JavaScript tokenizer for diff previews. */
export function highlight(source: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const match of source.matchAll(PATTERN)) {
    const index = match.index ?? 0;
    if (index > last) tokens.push({ text: source.slice(last, index) });
    const [text, comment, string, number, call, word] = match;
    tokens.push({
      text,
      kind: comment
        ? 'com'
        : string
          ? 'str'
          : number
            ? 'num'
            : call
              ? KEYWORDS.has(call)
                ? 'kw'
                : 'fn'
              : word && KEYWORDS.has(word)
                ? 'kw'
                : undefined,
    });
    last = index + text.length;
  }
  if (last < source.length) tokens.push({ text: source.slice(last) });
  return tokens;
}

/** Parses "@@ -a,b +c,d @@" into starting line numbers. */
export function hunkStart(header: string) {
  const match = /@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(header);
  return { old: Number(match?.[1] ?? 1), new: Number(match?.[2] ?? 1) };
}

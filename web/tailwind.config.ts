import type { Config } from "tailwindcss";

/** Scoped to the vendored Flightdeck UI; Harness Eval stays plain CSS. */
export default {
  content: ["./flightdeck/**/*.{ts,tsx}"],
  theme: { extend: {} },
  plugins: [],
} satisfies Config;

/**
 * Which backend the Flightdeck tab talks to.
 *
 * - "live": the real Flightdeck server, through this app's /flightdeck-api proxy.
 * - "demo": no server; the vendored mock service worker answers from fixtures.
 *
 * NEXT_PUBLIC_FLIGHTDECK_MODE pins one; unset ("auto") probes the server and
 * falls back to demo data, saying so on screen.
 */
export type FlightdeckMode = "live" | "demo";
export type FlightdeckModeSetting = FlightdeckMode | "auto";

export const FLIGHTDECK_BASE = "/flightdeck";
export const FLIGHTDECK_PROXY = "/flightdeck-api";

export function modeSetting(raw: string | undefined): FlightdeckModeSetting {
  return raw === "live" || raw === "demo" ? raw : "auto";
}

export async function resolveMode(
  setting: FlightdeckModeSetting,
  probe: () => Promise<boolean>,
): Promise<FlightdeckMode> {
  if (setting !== "auto") return setting;
  try {
    return (await probe()) ? "live" : "demo";
  } catch {
    return "demo";
  }
}

/**
 * Upstream URL for a proxied request, or null when the path could escape the
 * Flightdeck server's root.
 */
export function upstreamUrl(
  base: string,
  segments: readonly string[],
  search: string,
): string | null {
  if (segments.length === 0) return null;
  for (const s of segments) {
    if (s === "" || s === "." || s === ".." || /[\\/]/.test(s)) return null;
  }
  const root = base.replace(/\/+$/, "");
  return `${root}/${segments.map(encodeURIComponent).join("/")}${search}`;
}

/**
 * Whether the proxy may forward a request. The Flightdeck server rejects
 * cross-origin mutations by comparing Origin with its own host; behind the
 * proxy that comparison is made here, against this app's host.
 */
export function sameOriginRequest(req: {
  method: string;
  origin: string | null;
  host: string | null;
  fetchSite: string | null;
}): boolean {
  if (req.origin !== null) {
    if (!req.host) return false;
    try {
      return new URL(req.origin).host === req.host;
    } catch {
      return false;
    }
  }
  if (["GET", "HEAD", "OPTIONS"].includes(req.method.toUpperCase())) return true;
  return (
    req.fetchSite === null ||
    req.fetchSite === "same-origin" ||
    req.fetchSite === "none"
  );
}

"use client";

import { useEffect, useState, type ComponentType } from "react";
import {
  FLIGHTDECK_PROXY,
  modeSetting,
  resolveMode,
  type FlightdeckMode,
} from "@/lib/flightdeckMode";
import "./vendor/app/styles.css";
import "./embed.css";

const WORKER_URL = "/flightdeck/mockServiceWorker.js";
const WORKER_SCOPE = "/flightdeck/";

async function serverReachable(): Promise<boolean> {
  const res = await fetch(`${FLIGHTDECK_PROXY}/healthz`, {
    cache: "no-store",
    signal: AbortSignal.timeout(4000),
  });
  return res.ok;
}

async function removeMockWorker() {
  if (!("serviceWorker" in navigator)) return;
  for (const reg of await navigator.serviceWorker.getRegistrations()) {
    const url =
      reg.active?.scriptURL ?? reg.waiting?.scriptURL ?? reg.installing?.scriptURL;
    if (url?.endsWith(WORKER_URL)) await reg.unregister();
  }
}

/**
 * The vendored app reads its mock flag at module load, so the mode is settled
 * first and the app imported afterwards.
 */
async function boot(): Promise<{ mode: FlightdeckMode; Root: ComponentType }> {
  const mode = await resolveMode(
    modeSetting(process.env.NEXT_PUBLIC_FLIGHTDECK_MODE),
    serverReachable,
  );
  (globalThis as { __FLIGHTDECK_MOCK__?: boolean }).__FLIGHTDECK_MOCK__ =
    mode === "demo";
  if (mode === "demo") {
    const { worker } = await import("./vendor/app/mocks/browser");
    await worker.start({
      onUnhandledRequest: "bypass",
      quiet: true,
      serviceWorker: { url: WORKER_URL, options: { scope: WORKER_SCOPE } },
    });
  } else {
    await removeMockWorker();
  }
  const { default: Root } = await import("./FlightdeckRoot");
  return { mode, Root };
}

export default function FlightdeckApp() {
  const [state, setState] = useState<
    | { status: "booting" }
    | { status: "ready"; mode: FlightdeckMode; Root: ComponentType }
    | { status: "failed"; message: string }
  >({ status: "booting" });

  useEffect(() => {
    let cancelled = false;
    boot().then(
      (ready) => {
        if (!cancelled) setState({ status: "ready", ...ready });
      },
      (err: unknown) => {
        if (!cancelled)
          setState({
            status: "failed",
            message: err instanceof Error ? err.message : String(err),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "booting")
    return <p className="fd-status">Loading Flightdeck…</p>;
  if (state.status === "failed")
    return (
      <p className="fd-status" role="alert">
        Flightdeck could not start: {state.message}
      </p>
    );
  const { Root, mode } = state;
  return (
    <div className={mode === "demo" ? "fd-embed fd-embed--demo" : "fd-embed"}>
      {mode === "demo" && (
        <p className="fd-demo-banner" role="status">
          Demo data — no Flightdeck server is connected, so these pages show
          built-in fixtures. Start one and set FLIGHTDECK_URL to see live data.
        </p>
      )}
      <Root />
    </div>
  );
}

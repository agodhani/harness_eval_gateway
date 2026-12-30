"use client";

import dynamic from "next/dynamic";

/** Flightdeck is a browser-only SPA (router, localStorage, service worker). */
const FlightdeckApp = dynamic(() => import("./FlightdeckApp"), {
  ssr: false,
  loading: () => <p className="fd-status">Loading Flightdeck…</p>,
});

export default function FlightdeckMount() {
  return <FlightdeckApp />;
}

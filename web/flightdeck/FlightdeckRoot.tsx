"use client";

import { useState } from "react";
import { BrowserRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { FLIGHTDECK_BASE } from "@/lib/flightdeckMode";
import { App } from "./vendor/app/app";
import { retryPolicy } from "./vendor/app/api/retry";
import { PersonaProvider } from "./vendor/app/persona";

/** Mirrors the upstream entry point (apps/web/src/main.tsx), mounted under /flightdeck. */
export default function FlightdeckRoot() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { ...retryPolicy(1), staleTime: 15_000 } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={FLIGHTDECK_BASE}>
        <PersonaProvider>
          <App />
        </PersonaProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

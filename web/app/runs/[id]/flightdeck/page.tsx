import { Suspense } from "react";
import FlightdeckClient from "./FlightdeckClient";
import { Loading } from "@/components/ui";

/** /runs/[id]/flightdeck — optional Flightdeck bridge for one run. */
export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense
      fallback={
        <main className="container">
          <Loading label="Loading Flightdeck…" />
        </main>
      }
    >
      <FlightdeckLoader params={params} />
    </Suspense>
  );
}

async function FlightdeckLoader({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <FlightdeckClient runId={id} />;
}

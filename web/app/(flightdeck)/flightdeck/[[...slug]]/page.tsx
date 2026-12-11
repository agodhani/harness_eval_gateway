import { Suspense } from "react";
import FlightdeckMount from "@/flightdeck/FlightdeckMount";

/** Every /flightdeck/* URL is routed client-side by the Flightdeck app. */
export default function FlightdeckPage() {
  return (
    <Suspense fallback={null}>
      <FlightdeckMount />
    </Suspense>
  );
}

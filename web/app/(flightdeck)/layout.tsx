import type { Metadata } from "next";
import ProductTabs from "@/components/ProductTabs";

export const metadata: Metadata = {
  title: "Flightdeck · Gateway",
  description: "Policy, approvals and audit for coding agents",
};

/**
 * Root layout of the Flightdeck application. Separate from the Harness Eval
 * root layout on purpose: Flightdeck ships its own stylesheet (Tailwind
 * preflight, its own theme variables and class names), and a second root
 * layout keeps the two apps' CSS from meeting.
 */
export default function FlightdeckRootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ProductTabs active="flightdeck" />
        {children}
      </body>
    </html>
  );
}

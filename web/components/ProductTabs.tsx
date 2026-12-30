"use client";

/**
 * Product bar shared by both applications: Harness Eval (this Next.js app's
 * own pages) and Flightdeck (the vendored UI under /flightdeck). The two
 * live under separate root layouts, so the tabs are plain anchors: switching
 * application is a full page load and neither app's CSS reaches the other.
 */
import "./product-tabs.css";

export type Product = "eval" | "flightdeck";

const TABS: { id: Product; href: string; label: string }[] = [
  { id: "eval", href: "/dashboard", label: "Harness Eval" },
  { id: "flightdeck", href: "/flightdeck/tower", label: "Flightdeck" },
];

export default function ProductTabs({ active }: { active: Product }) {
  return (
    <nav className="gw-bar" aria-label="Applications" data-product={active}>
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- crosses root layouts */}
      <a className="gw-bar__brand" href="/">
        <span className="gw-bar__mark" aria-hidden>
          G
        </span>
        Gateway
      </a>
      <div className="gw-bar__tabs">
        {TABS.map((tab) => (
          <a
            key={tab.id}
            href={tab.href}
            className={`gw-bar__tab gw-bar__tab--${tab.id}`}
            aria-current={tab.id === active ? "page" : undefined}
          >
            {tab.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

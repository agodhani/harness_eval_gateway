import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async redirects() {
    // The Flightdeck mock service worker is scoped to /flightdeck/, which
    // does not cover the bare /flightdeck URL.
    return [
      { source: "/flightdeck", destination: "/flightdeck/tower", permanent: false },
    ];
  },
};

export default nextConfig;

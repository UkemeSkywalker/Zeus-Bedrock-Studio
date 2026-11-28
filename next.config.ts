import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // We serve generated images ourselves and never use next/image,
  // so the image optimizer (the source of several 2026 CVEs) is switched off.
  images: { unoptimized: true },
  poweredByHeader: false,
};

export default nextConfig;

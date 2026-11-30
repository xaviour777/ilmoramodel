import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // B-form photos go to a server action (about 0.3 to 1 MB); the default limit is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "2mb" } },
};

export default nextConfig;

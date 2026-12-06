import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    serverActions: {
      allowedOrigins: [
        "localhost:3000",
        "127.0.0.1",
        "[::1]:3000",
        "10.*.*.*",
        "172.16.*.*",
        "172.17.*.*",
        "172.18.*.*",
        "172.19.*.*",
        "172.20.*.*",
        "172.21.*.*",
        "172.22.*.*",
        "172.23.*.*",
        "172.24.*.*",
        "172.25.*.*",
        "172.26.*.*",
        "172.27.*.*",
        "172.28.*.*",
        "172.29.*.*",
        "172.30.*.*",
        "172.31.*.*",
        "192.168.*.*",
      ],
    },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

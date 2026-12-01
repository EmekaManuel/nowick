import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // src/chain, src/data and src/engine are shared with the CLI scripts (run via tsx, whose
  // loader rewrites `.js` specifiers to `.ts` on disk — standard Node-ESM style). Webpack
  // doesn't do that rewriting by default, so without this, any such import fails to resolve
  // when bundled for the Next.js app.
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;

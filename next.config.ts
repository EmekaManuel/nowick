import type { NextConfig } from "next";
import { ACTION_HEADERS } from "./src/chain/actions";

const nextConfig: NextConfig = {
  // Lets a production build go to a separate directory so it can't clobber a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",

  // The Jupiter Perps IDL is read from disk at runtime (src/chain/idl.ts). Serverless bundles only
  // include files they can statically trace, so without this the deployed functions would not have it.
  outputFileTracingIncludes: {
    "/**/*": ["./src/idl/perpetuals-onchain.json"],
  },

  // Blink clients fetch public/actions.json cross-origin, so it needs the Actions headers too.
  async headers() {
    return [{ source: "/actions.json", headers: Object.entries(ACTION_HEADERS).map(([key, value]) => ({ key, value })) }];
  },

  // src/chain, src/data and src/engine are shared with the CLI scripts (run via tsx, whose loader
  // rewrites `.js` specifiers to `.ts` on disk — standard Node-ESM style). Webpack doesn't do that
  // rewriting by default, so without this any such import fails to resolve when bundled.
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
};

export default nextConfig;

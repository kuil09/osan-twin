import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/*": ["./data/**/*", "./migrations/*.sql"] },
  async rewrites() {
    // Resolve ?place=… before matching the prerendered root. Invalid and
    // repeated codes still go through the public directory's 404 checks.
    return {
      beforeFiles: [{source: "/", has: [{type: "query", key: "place"}], destination: "/shared-place"}],
      afterFiles: [],
      fallback: [],
    };
  },
  async headers() {
    // Unversioned artwork may change at the next release. Keep the local
    // cache short enough for corrections without revalidating every pin.
    const artwork=["/clay/:file*", "/favicon.ico"].map(source => ({
      source, headers: [{key: "Cache-Control", value: "public, max-age=86400"}],
    }));
    return [...artwork,{source:"/fonts/gaegu-qr-:hash.woff2",headers:[
      {key:"Cache-Control",value:"public, max-age=31536000, immutable"},
    ]}];
  },
  transpilePackages: ["claymation"],
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: { "/*": ["./data/**/*", "./migrations/*.sql"] },
  transpilePackages: ["claymation"],
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;

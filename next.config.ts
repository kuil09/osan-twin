import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["claymation"],
  serverExternalPackages: ["@electric-sql/pglite"],
};

export default nextConfig;

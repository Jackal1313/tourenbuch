import type { MetadataRoute } from "next";

/** Private App: Suchmaschinen sollen nichts crawlen oder indexieren. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}

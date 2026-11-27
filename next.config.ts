import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Files read from disk at request time: the committed samples, the eval results the trust pages show, and
  // the spec served at /spec.
  outputFileTracingIncludes: {
    "/*": ["./samples/*/result.json", "./evals/results/*.json", "./docs/specs/*.md"],
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

// withWorkflow compiles the "use workflow" / "use step" directives (Vercel Workflows).
export default withWorkflow(nextConfig);

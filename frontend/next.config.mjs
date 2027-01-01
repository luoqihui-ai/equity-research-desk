const api = process.env.RESEARCH_API || "http://127.0.0.1:8216";
const config = {
  devIndicators: false,
  poweredByHeader: false,
  experimental: { proxyClientMaxBodySize: "22mb" },
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: api + "/api/v1/:path*" }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};
export default process.env.NEXT_PUBLIC_RESEARCH_DEMO === "1"
  ? { output: "export", basePath: "/equity-research-desk", trailingSlash: true, devIndicators: false }
  : config;

/** @type {import('next').NextConfig} */
const securityHeaders = [
  // Only Sevrii itself may frame its pages (the dashboard previews /site/... in an iframe).
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Store photo uploads go through a server action (max 4 MB per photo).
  experimental: { serverActions: { bodySizeLimit: "4.5mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      // The job-seeker page was renamed ("Ofrecer mi trabajo" → "Consigue trabajo").
      { source: "/ofrecermitrabajo", destination: "/consiguetrabajo", permanent: true },
      { source: "/en/ofrecermitrabajo", destination: "/en/consiguetrabajo", permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: "/", destination: "/index.html" },
      // MCP connector ("Añadir Sevrii a Claude") and its OAuth discovery documents.
      { source: "/mcp", destination: "/api/mcp" },
      { source: "/.well-known/oauth-protected-resource", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-protected-resource/:path*", destination: "/api/oauth/resource" },
      { source: "/.well-known/oauth-authorization-server", destination: "/api/oauth/metadata" },
      { source: "/.well-known/oauth-authorization-server/:path*", destination: "/api/oauth/metadata" },
      { source: "/en", destination: "/en/index.html" },
      // Static marketing pages in public/ (don't rely only on Vercel's cleanUrls).
      { source: "/:page(ofrecerservicios|terminos|privacidad|matheus-credito|sevriirobotics|afiliados|agentes|agentes-de-servicios|precios|claude|work|consiguetrabajo)", destination: "/:page.html" },
      { source: "/en/:page(ofrecerservicios|terminos|privacidad|matheus-credito|sevriirobotics|afiliados|agentes|agentes-de-servicios|precios|claude|work|consiguetrabajo)", destination: "/en/:page.html" },
    ];
  },
};

module.exports = nextConfig;

import type { RequestHandler } from "express";
import helmet from "helmet";

/**
 * The content security policy, written out in full (no helmet defaults merged in) so that what the
 * browser enforces is what is read here. The game is one same-origin bundle: Vite emits module
 * scripts and one stylesheet, the fonts are bundled woff2 files, the 3D view is WebGL on a canvas
 * (no directive governs WebGL), sound is synthesised with WebAudio (no media is fetched), and the
 * API and the Socket.IO WebSocket are on the page's own origin.
 */
const CONTENT_SECURITY_POLICY = {
  "default-src": ["'self'"],
  "base-uri": ["'self'"],
  // fetch to /api and the WebSocket to /socket.io on the same origin ('self' covers ws: and wss:).
  "connect-src": ["'self'"],
  // Bundled fonts; Vite may inline a small asset as a data: URL.
  "font-src": ["'self'", "data:"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
  // The pictures are bundled WebP files and the favicon is a file. An image small enough for Vite to
  // inline it as a data: URL (assetsInlineLimit, 4 KB) would be refused.
  "img-src": ["'self'"],
  "object-src": ["'none'"],
  "script-src": ["'self'"],
  "script-src-attr": ["'none'"],
  // React sets inline styles through the CSSOM (element.style), which CSP does not restrict.
  "style-src": ["'self'"],
  // The app starts no web worker.
  "worker-src": ["'none'"],
  // helmet's default, kept: everything is same-origin, so behind HTTPS it changes nothing, and
  // Chromium does not upgrade loopback addresses (http://localhost and 127.0.0.1 still load).
  "upgrade-insecure-requests": [],
};

/**
 * helmet's security headers with the game's own content security policy. HSTS keeps helmet's one
 * year but without `includeSubDomains`: browsers that once loaded the game over HTTPS will refuse
 * plain HTTP to its host name for a year, which the game needs, but a host on an apex domain
 * (example.org) would otherwise also force every other subdomain of that domain to HTTPS, which is
 * not the game's decision to make. Browsers ignore HSTS received over plain HTTP.
 */
export function securityHeaders(): RequestHandler {
  return helmet({
    contentSecurityPolicy: { useDefaults: false, directives: CONTENT_SECURITY_POLICY },
    frameguard: { action: "deny" },
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false },
  });
}

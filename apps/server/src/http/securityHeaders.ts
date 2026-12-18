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
  // Model icons and chef portraits are rendered to PNG data: URLs.
  "img-src": ["'self'", "data:"],
  "object-src": ["'none'"],
  "script-src": ["'self'"],
  "script-src-attr": ["'none'"],
  // React sets inline styles through the CSSOM (element.style), which CSP does not restrict.
  "style-src": ["'self'"],
  // The app starts no web worker.
  "worker-src": ["'none'"],
};

/**
 * helmet's security headers with the game's own content security policy. No
 * `upgrade-insecure-requests`: every resource is same-origin, so it adds nothing behind HTTPS and
 * breaks the page on a plain-HTTP address (a LAN address, or the local port before the proxy).
 */
export function securityHeaders(): RequestHandler {
  return helmet({
    contentSecurityPolicy: { useDefaults: false, directives: CONTENT_SECURITY_POLICY },
    frameguard: { action: "deny" },
  });
}

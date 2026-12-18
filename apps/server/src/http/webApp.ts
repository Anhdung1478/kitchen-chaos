import { existsSync } from "node:fs";
import { STATUS_CODES } from "node:http";
import { join, relative, sep } from "node:path";
import express, { Router, type NextFunction, type Request, type Response } from "express";

/** Vite puts every content-hashed file under assets/: a new build never reuses a name. */
const HASHED_DIR = "assets";
const HASHED_CACHE = "public, max-age=31536000, immutable";
/** Everything else (index.html, favicon.svg) keeps its name across builds: revalidate each time. */
const REVALIDATE = "no-cache";

/** Paths the web app never answers, even when nothing else did. */
const RESERVED_PREFIXES = ["/api/", "/socket.io/", `/${HASHED_DIR}/`];

/** A page of the app (an SPA route), as opposed to a request for a file such as /missing.png. */
function isNavigation(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const path = req.path;
  if (path === "/api" || path === "/socket.io") return false;
  if (RESERVED_PREFIXES.some((prefix) => path.startsWith(prefix))) return false;
  const lastSegment = path.slice(path.lastIndexOf("/") + 1);
  return !decodeOrSelf(lastSegment).includes(".");
}

/** The percent-decoded text (so `%2eenv` counts as a file name), or the text itself if malformed. */
function decodeOrSelf(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The 4xx status of an error from `send` (an http-errors object), or undefined for anything else. */
function clientErrorStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const { status } = error as { status?: unknown };
  return typeof status === "number" && Number.isInteger(status) && status >= 400 && status <= 499
    ? status
    : undefined;
}

function notFound(res: Response): void {
  res.status(404).type("text/plain").send("Not found");
}

/**
 * Serves the built web app from `webDistDir`: its files, and `index.html` for any other page
 * navigation so that deep links such as /profile load the app. A missing file is a plain 404, never
 * the HTML page. Mount it after the API routes. Throws when the directory has no `index.html`.
 */
export function createWebAppRouter(webDistDir: string): Router {
  const indexFile = join(webDistDir, "index.html");
  if (!existsSync(indexFile)) {
    throw new Error(`WEB_DIST_DIR has no index.html: ${webDistDir}`);
  }
  const router = Router();
  router.use(
    express.static(webDistDir, {
      index: false,
      cacheControl: false,
      setHeaders: (res, filePath) => {
        const top = relative(webDistDir, filePath).split(sep)[0];
        res.setHeader("Cache-Control", top === HASHED_DIR ? HASHED_CACHE : REVALIDATE);
      },
    }),
  );
  router.use((req, res, next) => {
    if (!isNavigation(req)) {
      notFound(res);
      return;
    }
    res.sendFile(
      indexFile,
      { cacheControl: false, headers: { "Cache-Control": REVALIDATE } },
      (error?: Error) => {
        // A client that went away mid-response is not an error worth reporting.
        if (error !== undefined && !res.headersSent) next(error);
      },
    );
  });
  // A client error from sending a file (an unsatisfiable Range, a malformed path) is a plain
  // status here: the app's error handler would turn it into the API's JSON error shape.
  router.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    const status = clientErrorStatus(error);
    if (status === undefined || res.headersSent) {
      next(error);
      return;
    }
    res
      .status(status)
      .type("text/plain")
      .send(STATUS_CODES[status] ?? "Error");
  });
  return router;
}

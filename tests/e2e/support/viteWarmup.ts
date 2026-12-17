// Warms the Vite dev server's dependency pre-bundling before any test opens a page.
//
// With a cold or invalidated cache (a new dependency, a lockfile change), Vite discovers some
// dependencies only when the lazily loaded match scene is first transformed, re-bundles, and
// answers the requests already in flight with "504 Outdated Optimize Dep": the first page to open
// a match then fails to load the scene (SceneErrorBoundary). Requesting the whole module graph
// once here, from the entry and through dynamic imports, lets that discovery and re-bundle happen
// before the tests; a pass that meets no outdated dependency ends the warm-up.

const ENTRY = "/src/main.tsx";

const IMPORT_PATTERN =
  /(?:\bimport|\bexport)\s*(?:[^'"()]*?\sfrom\s*)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;

/**
 * Fewer modules than this means the crawl did not reach the app: the web app's own sources alone
 * are well over a hundred modules (478 with dependencies when this was written, 2026-12-17).
 */
const MIN_MODULES = 100;

/** One request may wait this long: a cold dependency re-bundle answers within seconds. */
const REQUEST_TIMEOUT_MS = 60_000;

/** The whole warm-up, every pass, must end within this (global setup has no timeout of its own). */
const WARMUP_DEADLINE_MS = 180_000;

/** One pass over the module graph from the entry; `outdated` when a dependency answered 504. */
async function crawl(
  base: string,
  deadline: AbortSignal,
): Promise<{ outdated: boolean; modules: number }> {
  const seen = new Set<string>([ENTRY]);
  const queue = [ENTRY];
  let outdated = false;
  while (queue.length > 0) {
    const batch = queue.splice(0, 16);
    await Promise.all(
      batch.map(async (path) => {
        const url = new URL(path, base);
        const signal = AbortSignal.any([deadline, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
        let response: Response;
        try {
          response = await fetch(url, { signal });
        } catch (error) {
          if (deadline.aborted) {
            throw new Error(`Vite warm-up passed its ${WARMUP_DEADLINE_MS / 1000} s deadline`, {
              cause: error,
            });
          }
          throw new Error(
            `Vite warm-up: ${url.href} failed or took over ${REQUEST_TIMEOUT_MS / 1000} s`,
            {
              cause: error,
            },
          );
        }
        if (response.status === 504) {
          outdated = true;
          return;
        }
        if (path === ENTRY && !response.ok) {
          throw new Error(`Vite warm-up: the entry ${url.href} answered ${response.status}`);
        }
        // A 5xx is a transform or server error, which a page would meet too: never silent.
        if (response.status >= 500) {
          const body = (await response.text()).slice(0, 500);
          throw new Error(`Vite warm-up: ${url.href} answered ${response.status}: ${body}`);
        }
        if (!response.ok) return;
        const type = response.headers.get("content-type") ?? "";
        if (!type.includes("javascript")) return;
        const code = await response.text();
        for (const match of code.matchAll(IMPORT_PATTERN)) {
          const spec = match[1] ?? match[2];
          if (spec === undefined || !spec.startsWith("/") || spec.startsWith("//")) continue;
          if (!seen.has(spec)) {
            seen.add(spec);
            queue.push(spec);
          }
        }
      }),
    );
  }
  return { outdated, modules: seen.size };
}

/** Crawls until a pass meets no outdated pre-bundled dependency (at most `maxPasses`). */
export async function warmViteDependencies(base: string, maxPasses = 5): Promise<void> {
  const deadline = AbortSignal.timeout(WARMUP_DEADLINE_MS);
  for (let pass = 1; pass <= maxPasses; pass += 1) {
    const { outdated, modules } = await crawl(base, deadline);
    if (!outdated) {
      if (modules < MIN_MODULES) {
        throw new Error(
          `Vite warm-up reached only ${modules} modules (at least ${MIN_MODULES} expected): the import scan no longer matches Vite's output`,
        );
      }
      console.log(`[e2e] Vite warm-up: ${modules} modules, pass ${pass}`);
      return;
    }
  }
  throw new Error(`Vite kept re-bundling its dependencies over ${maxPasses} warm-up passes`);
}

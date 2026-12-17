// Warms the Vite dev server's dependency pre-bundling before any test opens a page.
//
// With a cold or invalidated cache (a new dependency, a lockfile change), Vite discovers some
// dependencies only when the lazily loaded match scene is first transformed, re-bundles, and
// answers the requests already in flight with "504 Outdated Optimize Dep": the first page to open
// a match then fails to load the scene (SceneErrorBoundary). Requesting the whole module graph
// once here, from the entry and through dynamic imports, lets that discovery and re-bundle happen
// before the tests; a pass that meets no outdated dependency ends the warm-up.

const IMPORT_PATTERN =
  /(?:\bimport|\bexport)\s*(?:[^'"()]*?\sfrom\s*)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;

/** One pass over the module graph from `entry`; true when a dependency answered as outdated. */
async function crawl(base: string, entry: string): Promise<{ outdated: boolean; modules: number }> {
  const seen = new Set<string>([entry]);
  const queue = [entry];
  let outdated = false;
  while (queue.length > 0) {
    const batch = queue.splice(0, 16);
    await Promise.all(
      batch.map(async (path) => {
        const response = await fetch(new URL(path, base));
        if (response.status === 504) {
          outdated = true;
          return;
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
  for (let pass = 1; pass <= maxPasses; pass += 1) {
    const { outdated, modules } = await crawl(base, "/src/main.tsx");
    if (!outdated) {
      console.log(`[e2e] Vite warm-up: ${modules} modules, pass ${pass}`);
      return;
    }
  }
  throw new Error(`Vite kept re-bundling its dependencies over ${maxPasses} warm-up passes`);
}

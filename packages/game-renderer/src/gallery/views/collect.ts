import type { GalleryView } from "./types";

function isView(value: unknown): value is GalleryView {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v["name"] === "string" && Array.isArray(v["presets"]) && typeof v["build"] === "function"
  );
}

/**
 * Turns the modules matched by `./*.view.ts` into the list of views: each must export a `GalleryView` named `view`.
 * View names and preset names must be unique across all of them. The grid comes first, the rest sorted by name.
 * Throws with the offending file or name.
 */
export function collectViews(modules: Readonly<Record<string, unknown>>): readonly GalleryView[] {
  const views: GalleryView[] = [];
  const viewFiles = new Map<string, string>();
  const presetOwners = new Map<string, string>();
  for (const [path, module] of Object.entries(modules).sort(([a], [b]) => a.localeCompare(b))) {
    const exported = (module as Record<string, unknown> | null)?.["view"];
    if (!isView(exported)) {
      throw new Error(
        `gallery: ${path} must export a GalleryView named "view" (export const view: GalleryView = { name, presets, build })`,
      );
    }
    const clash = viewFiles.get(exported.name);
    if (clash !== undefined) {
      throw new Error(`gallery: view name "${exported.name}" is used by both ${clash} and ${path}`);
    }
    viewFiles.set(exported.name, path);
    for (const p of exported.presets) {
      const owner = presetOwners.get(p.name);
      if (owner !== undefined) {
        throw new Error(`gallery: preset name "${p.name}" is used by both ${owner} and ${path}`);
      }
      presetOwners.set(p.name, path);
    }
    views.push(exported);
  }
  return views.sort((a, b) => {
    if (a.name === "grid" || b.name === "grid") return a.name === "grid" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
}

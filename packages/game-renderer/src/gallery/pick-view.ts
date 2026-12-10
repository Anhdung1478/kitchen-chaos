import type { GalleryView } from "./views/types";

/** The view called `name`, else the first (the grid). Views is never empty. */
export function pickView(views: readonly GalleryView[], name: string): GalleryView {
  const found = views.find((view) => view.name === name);
  if (found !== undefined) return found;
  const first = views[0];
  if (first === undefined) throw new Error("gallery: no views registered");
  return first;
}

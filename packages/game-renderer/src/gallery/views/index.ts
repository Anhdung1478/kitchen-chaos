import { collectViews } from "./collect";

/**
 * Every gallery view, found automatically: each `src/gallery/views/*.view.ts` exports a `GalleryView` named `view`.
 * Add a view by adding a file; no shared file changes.
 */
export const GALLERY_VIEWS = collectViews(import.meta.glob("./*.view.ts", { eager: true }));

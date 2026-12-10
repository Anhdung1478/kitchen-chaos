import type { GalleryView } from "./types";
import { gridView } from "./grid";
// ADD A NEW VIEW'S IMPORT ON THE LINE ABOVE THIS ONE: `import { fooView } from "./foo";`

/** Every gallery view. A later task adds one import line above and one entry below, and touches nothing else. */
export const GALLERY_VIEWS: readonly GalleryView[] = [
  gridView,
  // ADD A NEW VIEW'S ENTRY ON THE LINE ABOVE THIS ONE: `fooView,`
];

import type { CSSProperties, ReactNode } from "react";
import styles from "./ModelIcon.module.css";
import { usePicture } from "./pictures";
import { SheetImage } from "./SheetImage";

/**
 * A small picture of a model (`dish:<id>`, `ingredient:<id>:<state>`). `fallback` shows
 * until the pictures have loaded, and for good when they cannot: it must carry its own accessible label. The image's `alt` is `alt`.
 */
export function ModelIcon({
  modelKey,
  size,
  fallback,
  alt,
}: {
  modelKey: string;
  /** In CSS pixels. Without one the picture fills the box it is in. */
  size?: number;
  fallback: ReactNode;
  alt: string;
}) {
  const picture = usePicture(modelKey);
  const box: CSSProperties = { width: size ?? "100%", height: size ?? "100%" };
  if (picture === null)
    return (
      <span className={styles.icon} style={box}>
        {fallback}
      </span>
    );
  return (
    <span className={styles.icon} style={box} data-model={modelKey}>
      <SheetImage picture={picture} alt={alt} />
    </span>
  );
}

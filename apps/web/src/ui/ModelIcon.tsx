import type { CSSProperties, ReactNode } from "react";
import { renderSizeFor } from "../scene/thumbnails";
import { useThumbnail } from "../scene/useThumbnail";
import styles from "./ModelIcon.module.css";

/**
 * A small picture of a model (`dish:<id>`, `ingredient:<id>:<state>`, `chef:<id>`). `fallback` shows
 * until the image is ready, and for good where the browser cannot render it: it must carry its own
 * accessible label. The image's `alt` is `alt`.
 */
export function ModelIcon({
  modelKey,
  size,
  fallback,
  alt,
}: {
  modelKey: string;
  size: number;
  fallback: ReactNode;
  alt: string;
}) {
  const url = useThumbnail(modelKey, renderSizeFor(modelKey));
  const box: CSSProperties = { width: size, height: size };
  if (url === null)
    return (
      <span className={styles.icon} style={box}>
        {fallback}
      </span>
    );
  return (
    <span className={styles.icon} style={box} data-model={modelKey}>
      <img className={styles.image} src={url} alt={alt} draggable={false} />
    </span>
  );
}

import type { Picture } from "./pictures";
import styles from "./SheetImage.module.css";

/** One picture of a sheet: the whole sheet as an image, moved so that only this picture shows. */
export function SheetImage({ picture, alt }: { picture: Picture; alt: string }) {
  const { url, column, row, columns, rows } = picture;
  return (
    <span className={styles.window}>
      <img
        className={styles.sheet}
        src={url}
        alt={alt}
        draggable={false}
        style={{
          width: `${columns * 100}%`,
          height: `${rows * 100}%`,
          left: `${column * -100}%`,
          top: `${row * -100}%`,
        }}
      />
    </span>
  );
}

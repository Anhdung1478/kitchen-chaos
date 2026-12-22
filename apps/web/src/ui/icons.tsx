import type { CSSProperties, ReactNode } from "react";
import styles from "./icons.module.css";

export type IconName =
  | "knife"
  | "flame"
  | "pot"
  | "pan"
  | "grill"
  | "steamer"
  | "plate"
  | "bowl"
  | "star"
  | "crown"
  | "copy"
  | "gear"
  | "check"
  | "cross"
  | "wifi"
  | "wifiOff"
  | "back"
  | "door"
  | "trophy"
  | "clock"
  | "sound"
  | "image"
  | "keyboard"
  | "globe"
  | "fullscreen"
  | "eye"
  | "eyeOff"
  | "lock"
  | "info"
  | "alert";

/**
 * A cog's outline about the centre of the 24x24 box, computed for this project: `teeth` trapezoids on
 * a ring of radius `root`, each reaching `tip`, joined by arcs of the ring. The first tooth points up.
 */
function cogOutline(teeth: number, root: number, tip: number): string {
  const pitch = (2 * Math.PI) / teeth;
  /** Half the angle of a tooth at its foot and at its top, as shares of the pitch. */
  const foot = pitch * 0.3;
  const top = pitch * 0.17;
  const at = (radius: number, angle: number) =>
    `${(12 + radius * Math.sin(angle)).toFixed(2)} ${(12 - radius * Math.cos(angle)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < teeth; i += 1) {
    const a = i * pitch;
    d += i === 0 ? `M${at(root, a - foot)}` : `A${root} ${root} 0 0 1 ${at(root, a - foot)}`;
    d += `L${at(tip, a - top)}L${at(tip, a + top)}L${at(root, a + foot)}`;
  }
  return `${d}A${root} ${root} 0 0 1 ${at(root, -foot)}z`;
}

const SHAPES: Record<IconName, ReactNode> = {
  knife: <path d="M4 20 15 9c2-2 4-5 5-6-1 5-3 8-5 10l-2 2-3-3M7 17l-3 3" />,
  flame: <path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 3-6 1 1 1 2 2 2 1-2 1-5 1-8z" />,
  pot: (
    <>
      <path d="M5 9h14v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" />
      <path d="M2 11h3M19 11h3M8 6h8" />
    </>
  ),
  pan: (
    <>
      <circle cx="9" cy="14" r="6" />
      <path d="M15 11l7-5" />
    </>
  ),
  grill: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M8 6v12M12 6v12M16 6v12" />
    </>
  ),
  steamer: (
    <>
      <rect x="4" y="12" width="16" height="8" rx="2" />
      <path d="M8 9c0-2 2-2 2-4M13 9c0-2 2-2 2-4" />
    </>
  ),
  plate: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
    </>
  ),
  bowl: <path d="M3 10h18a9 9 0 0 1-18 0zM8 20h8" />,
  star: <path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z" />,
  crown: <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5zM5 19h14" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
    </>
  ),
  gear: (
    <>
      <path d={cogOutline(7, 6.3, 9.7)} />
      <circle cx="12" cy="12" r="2.4" />
    </>
  ),
  check: <path d="m4 12.5 5 5L20 6.5" />,
  cross: <path d="M5 5l14 14M19 5 5 19" />,
  wifi: (
    <>
      <path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.5 16a5 5 0 0 1 7 0" />
      <circle cx="12" cy="19.5" r="1" />
    </>
  ),
  wifiOff: (
    <>
      <path d="M5.5 12.5a9.5 9.5 0 0 1 4-2.3M8.5 16a5 5 0 0 1 7 0M2.5 9a14 14 0 0 1 4-2.7M11.5 5.2a14 14 0 0 1 10 3.8M15.6 10.7a9.5 9.5 0 0 1 2.9 1.8" />
      <circle cx="12" cy="19.5" r="1" />
      <path d="M3 3l18 18" />
    </>
  ),
  back: <path d="M10 5 3 12l7 7M3 12h18" />,
  door: (
    <>
      <path d="M10 4H5v16h5" />
      <path d="M10 12h11M17 8l4 4-4 4" />
    </>
  ),
  trophy: (
    <path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H3c0 4 2 5 4 5M17 6h4c0 4-2 5-4 5M12 15v4M8 20h8" />
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  sound: <path d="M4 9v6h4l5 4V5L8 9zM17 8a5 5 0 0 1 0 8M19.5 5.5a9 9 0 0 1 0 13" />,
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="m3 18 6-5 4 3 3-3 5 4" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2" y="6" width="20" height="12" rx="2" />
      <path d="M6 10h1M10 10h1M14 10h1M18 10h1M7 14h10" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
    </>
  ),
  fullscreen: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  eye: (
    <>
      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5.5M12 7.5v.1" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5 2.5 20h19z" />
      <path d="M12 10v4.5M12 17.2v.1" />
    </>
  ),
  eyeOff: (
    <>
      <path d="M9.5 5.4A9.5 9.5 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.8M6 7.2C3.5 9 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.2-1M10 10a3 3 0 0 0 4 4" />
      <path d="M3 3l18 18" />
    </>
  ),
};

/** A 24x24 line icon drawn in `currentColor`. Decorative unless `title` is given. */
export function Icon({
  name,
  size = 24,
  title,
}: {
  name: IconName;
  size?: number;
  title?: string;
}) {
  return (
    <svg
      className={styles.icon}
      style={{ "--kc-icon-size": size } as CSSProperties}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
      data-icon={name}
    >
      {title ? <title>{title}</title> : null}
      {SHAPES[name]}
    </svg>
  );
}

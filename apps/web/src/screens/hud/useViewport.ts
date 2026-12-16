import { useEffect, useState } from "react";
import type { Viewport } from "../../ui/hudLayout";

function read(): Viewport {
  return { width: window.innerWidth, height: window.innerHeight };
}

/** The window's size; changes (and re-renders) only when the window is resized. */
export function useViewport(): Viewport {
  const [size, setSize] = useState(read);
  useEffect(() => {
    const onResize = () => {
      const next = read();
      setSize((s) => (s.width === next.width && s.height === next.height ? s : next));
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return size;
}

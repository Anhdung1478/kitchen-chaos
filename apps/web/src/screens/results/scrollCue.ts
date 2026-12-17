import { useEffect, useState, type RefObject } from "react";

/** True while a scroll area has more content below what it shows (1 px of slack for rounding). */
export function moreBelow(scrollHeight: number, scrollTop: number, clientHeight: number): boolean {
  return scrollHeight - scrollTop - clientHeight > 1;
}

/**
 * Whether the element has more to scroll to below. Re-read on scroll, on resize of the element or
 * of its content, and whenever `rows` changes. Works on every platform, unlike a scrollbar style.
 */
export function useMoreBelow(ref: RefObject<HTMLElement | null>, rows: number): boolean {
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null) return undefined;
    const read = () => setMore(moreBelow(el.scrollHeight, el.scrollTop, el.clientHeight));
    read();
    el.addEventListener("scroll", read, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(read);
      observer.observe(el);
      if (el.firstElementChild !== null) observer.observe(el.firstElementChild);
    }
    window.addEventListener("resize", read);
    return () => {
      el.removeEventListener("scroll", read);
      window.removeEventListener("resize", read);
      observer?.disconnect();
    };
  }, [ref, rows]);
  return more;
}

import { useLayoutEffect, useState, type RefObject } from "react";

/** True while a scroll area has more content below what it shows (1 px of slack for rounding). */
export function moreBelow(contentHeight: number, scrollTop: number, clientHeight: number): boolean {
  return contentHeight - scrollTop - clientHeight > 1;
}

/**
 * Whether the element has more of its content (its one child) to scroll to below. Read before the
 * first paint, on scroll, on resize of the element or of the content, and whenever `rows` changes.
 * The content's own layout height is read, not `scrollHeight`: that one also counts where a row is
 * drawn while it moves in, and nothing reports when that is over. Works on every platform, unlike a
 * scrollbar style.
 */
export function useMoreBelow(ref: RefObject<HTMLElement | null>, rows: number): boolean {
  const [more, setMore] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    const content = el?.firstElementChild;
    if (el === null || !(content instanceof HTMLElement)) {
      setMore(false);
      return undefined;
    }
    const read = () => setMore(moreBelow(content.offsetHeight, el.scrollTop, el.clientHeight));
    read();
    el.addEventListener("scroll", read, { passive: true });
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(read);
      observer.observe(el);
      observer.observe(content);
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

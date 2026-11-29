/** Ruft `cb` einmalig, sobald `el` (fast) sichtbar wird oder den Fokus bekommt. Ohne IntersectionObserver sofort. */
export function onceVisible(el: Element, cb: () => void): () => void {
  let done = false;
  const fire = () => {
    if (done) return;
    done = true;
    cleanup();
    cb();
  };
  let io: IntersectionObserver | undefined;
  const cleanup = () => {
    io?.disconnect();
    el.removeEventListener("focusin", fire);
  };
  el.addEventListener("focusin", fire);
  if (typeof IntersectionObserver === "undefined") {
    fire();
  } else {
    io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && fire(), {
      rootMargin: "300px",
    });
    io.observe(el);
  }
  return cleanup;
}

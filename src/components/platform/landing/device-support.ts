/** The screen the WebGL scenes are laid out for. */
export const sceneScreen = "(min-width: 1000px) and (min-height: 560px) and (prefers-reduced-motion: no-preference)";

/** Whether this visit gets the WebGL scenes: a wide screen, a mouse-class computer, and no wish for less motion or data. */
export function canRender3d() {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData || (navigator.hardwareConcurrency ?? 4) < 4) return false;
  if (!window.matchMedia(sceneScreen).matches) return false;
  try {
    // Refused when the browser would draw in software: the CSS picture is faster there.
    const context = document.createElement("canvas").getContext("webgl2", { failIfMajorPerformanceCaveat: true });
    context?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

/** Calls `frame` on every animation frame while `target` is on screen, the tab is open and motion is not stopped (data-still). */
export function runWhileVisible(target: Element, frame: (seconds: number, delta: number) => void) {
  const page = target.closest("#platform-home");
  let visible = false;
  let handle = 0;
  let last = 0;
  let elapsed = 0;
  const tick = (now: number) => {
    const delta = Math.min((now - last) / 1000, 0.1);
    last = now;
    elapsed += delta;
    frame(elapsed, delta);
    handle = requestAnimationFrame(tick);
  };
  const update = () => {
    const run = visible && !document.hidden && !page?.hasAttribute("data-still");
    if (run && !handle) { last = performance.now(); handle = requestAnimationFrame(tick); }
    if (!run && handle) { cancelAnimationFrame(handle); handle = 0; }
  };
  const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; update(); });
  seen.observe(target);
  const still = new MutationObserver(update);
  if (page) still.observe(page, { attributeFilter: ["data-still"] });
  document.addEventListener("visibilitychange", update);
  return () => {
    seen.disconnect();
    still.disconnect();
    document.removeEventListener("visibilitychange", update);
    cancelAnimationFrame(handle);
  };
}

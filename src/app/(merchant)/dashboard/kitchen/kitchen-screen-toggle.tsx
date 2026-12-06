"use client";

import { useEffect, useSyncExternalStore } from "react";

const subscribeFullscreen = (onChange: () => void) => {
  document.addEventListener("fullscreenchange", onChange);
  return () => document.removeEventListener("fullscreenchange", onChange);
};
const subscribeNothing = () => () => {};

/**
 * Shows the kitchen board full screen on a tablet and, while it is, asks the browser to keep the
 * screen on (Screen Wake Lock). Both are optional browser features: without them the button hides
 * or the screen simply follows the device's sleep setting.
 */
export default function KitchenScreenToggle({ targetId }: { targetId: string }) {
  const supported = useSyncExternalStore(subscribeNothing, () => document.fullscreenEnabled, () => false);
  const active = useSyncExternalStore(subscribeFullscreen, () => Boolean(document.fullscreenElement), () => false);

  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let disposed = false;
    async function keepAwake() {
      if (disposed || lock || document.hidden) return;
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        if (disposed) { void sentinel.release(); return; }
        lock = sentinel;
        lock.addEventListener("release", () => { lock = null; });
      } catch {
        // Refused (battery saver, permissions policy): the board still works.
      }
    }
    // The browser drops the lock when the tab is hidden; take it again on return.
    const onVisible = () => { if (!document.hidden) void keepAwake(); };
    void keepAwake();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisible);
      void lock?.release();
    };
  }, [active]);

  if (!supported) return null;

  function toggle() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.getElementById(targetId)?.requestFullscreen().catch(() => {});
  }

  return (
    <button type="button" className="to-ghost" onClick={toggle} aria-pressed={active}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={active ? "M9 3v6H3 M15 3v6h6 M9 21v-6H3 M15 21v-6h6" : "M3 9V3h6 M21 9V3h-6 M3 15v6h6 M21 15v6h-6"} />
      </svg>
      {active ? "Thoát toàn màn hình" : "Toàn màn hình"}
    </button>
  );
}

"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { canRender3d } from "./device-support";
import { ShopContext, useWorkingShop } from "./live-shop";

/**
 * Holds the hero. data-webgl: absent = the CSS devices, "wait" = Three.js is loading, "on" = the 3D scene draws the
 * devices around the same HTML screens. Any failure falls back to the CSS devices. The shop on the screens is at work.
 */
export default function HeroStage({ children }: { children: ReactNode }) {
  const root = useRef<HTMLElement>(null);
  const shop = useWorkingShop(root);
  useEffect(() => {
    const hero = root.current;
    // Someone who arrives further down the page keeps the still hero: it must not change height above them.
    if (!hero || window.scrollY > window.innerHeight * 0.5 || !canRender3d()) return;
    let stop: (() => void) | undefined;
    let left = false;
    const giveUp = () => { left = true; stop?.(); stop = undefined; hero.removeAttribute("data-webgl"); };
    hero.dataset.webgl = "wait";
    const patience = window.setTimeout(giveUp, 5000);
    import("./monitor-scene").then(({ startMonitorScene }) => {
      if (left) return;
      window.clearTimeout(patience);
      stop = startMonitorScene(hero, giveUp);
      hero.dataset.webgl = "on";
    }).catch(giveUp);
    return () => { window.clearTimeout(patience); giveUp(); };
  }, []);
  return <section id="tong-quan" className="ld-hero" ref={root} aria-labelledby="ld-hero-title"><ShopContext value={shop}>{children}</ShopContext></section>;
}

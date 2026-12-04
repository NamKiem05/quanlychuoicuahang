"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * For a dropdown anchored under a trigger: adds `upClass` to the open menu when it would not fit
 * below the trigger but does fit above it (e.g. the last rows of a list), so CSS can open it upwards.
 * Runs before paint, so the menu never flashes in the wrong place.
 */
export function useMenuPlacement(open: boolean, trigger: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, upClass = "is-up", gap = 12) {
  useLayoutEffect(() => {
    const element = menu.current;
    if (!open || !trigger.current || !element) return;
    const rect = trigger.current.getBoundingClientRect();
    const needed = element.offsetHeight + gap;
    element.classList.toggle(upClass, window.innerHeight - rect.bottom < needed && rect.top > needed);
  }, [open, trigger, menu, upClass, gap]);
}

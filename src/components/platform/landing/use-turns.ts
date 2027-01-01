"use client";

import { useEffect, useState, type RefObject } from "react";

/** One turn of a device in milliseconds; the same time is in landing.css (--turning). */
const turning = 1200;

/**
 * A section that holds still while the page scrolls, with a device that turns once around at each mark it passes.
 * `.ld-turn-marks > i` inside `area` divide the scroll; the one crossing the middle of the screen is the step.
 * `shown` follows half a turn later, while the back of the device is showing: swap its screen by that.
 */
export function useTurns(area: RefObject<HTMLElement | null>) {
  const [step, setStep] = useState(0);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const marks = [...(area.current?.querySelectorAll(".ld-turn-marks > i") ?? [])];
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) if (isIntersecting) setStep(marks.indexOf(target));
    }, { rootMargin: "-50% 0px" });
    for (const mark of marks) observer.observe(mark);
    return () => observer.disconnect();
  }, [area]);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => setShown(step), still ? 0 : turning / 2);
    return () => window.clearTimeout(timer);
  }, [step]);
  return { step, shown };
}

"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { landingPages, navigation, signupHref } from "./landing-content";
import { landingFont } from "./landing-font";
import { Icon } from "./landing-icons";

/** Whether this page was reached by reload, Back or Forward: the browser then returns to where the reader was. */
let firstPage = true;
let lastTraversal = -Infinity;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { lastTraversal = performance.now(); });
function returning() {
  if (!firstPage) return performance.now() - lastTraversal < 3000;
  const [entry] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return entry !== undefined && entry.type !== "navigate";
}

/**
 * Opens the page at the section named in its address (/#bang-gia). The browser starts to scroll there by itself, but
 * the page is still growing and the motion measures it again, which ends that scroll half way. So the section is held
 * in place until the page is still, or until the reader does anything.
 */
function holdLinkedSection(root: HTMLElement) {
  let id = window.location.hash.slice(1);
  try { id = decodeURIComponent(id); } catch { /* not an encoded address: use it as it is */ }
  const target = id ? document.getElementById(id) : null;
  if (!target || !root.contains(target)) return;
  const place = () => target.scrollIntoView({ behavior: "instant", block: "start" });
  const signs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const growth = new ResizeObserver(place);
  const release = () => {
    growth.disconnect();
    window.clearTimeout(timer);
    for (const sign of signs) window.removeEventListener(sign, release);
  };
  const timer = window.setTimeout(release, 3000);
  for (const sign of signs) window.addEventListener(sign, release, { passive: true });
  place();
  growth.observe(root);
  return release;
}

/** `motion`: load the scroll motion of the homepage (GSAP) once the page is on screen. */
export function LandingTheme({ children, motion = false }: { children: ReactNode; motion?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const desktop = window.matchMedia("(pointer: fine)");

    const syncLayoutBounds = () => {
      const { innerWidth, innerHeight, outerWidth } = window;
      // Desktop Chromium keeps the outer window width in unzoomed pixels.
      // Allow for window borders and leave other viewport behavior to the browser.
      if (!desktop.matches || outerWidth < 1100 || innerWidth <= outerWidth * 1.02) {
        element.style.removeProperty("--gd-layout-width");
        element.style.removeProperty("--gd-layout-height");
        element.style.removeProperty("--gd-layout-unit");
        return;
      }
      element.style.setProperty("--gd-layout-width", `${outerWidth}px`);
      element.style.setProperty("--gd-layout-height", `${Math.round(innerHeight * outerWidth / innerWidth)}px`);
      element.style.setProperty("--gd-layout-unit", `${outerWidth / 100}px`);
    };

    syncLayoutBounds();
    window.addEventListener("resize", syncLayoutBounds);
    desktop.addEventListener("change", syncLayoutBounds);
    return () => {
      window.removeEventListener("resize", syncLayoutBounds);
      desktop.removeEventListener("change", syncLayoutBounds);
    };
  }, []);
  useEffect(() => {
    const back = returning();
    firstPage = false;
    if (root.current && !back) return holdLinkedSection(root.current);
  }, []);
  useEffect(() => {
    const element = root.current;
    if (!motion || !element || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let stop: (() => void) | undefined;
    let left = false;
    import("./landing/landing-motion").then(({ startLandingMotion }) => {
      if (!left) stop = startLandingMotion(element);
    }).catch(() => element.setAttribute("data-motion", "off")); // the page then keeps its still layout
    return () => { left = true; stop?.(); };
  }, [motion]);
  return <div ref={root} id="platform-home" className={landingFont.variable}>{children}</div>;
}

/** `page`: the path of a page of its own (/tinh-nang); its menu leads back to the sections of the homepage. */
export function LandingNavigation({ children, page }: { children: ReactNode; page?: string }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [current, setCurrent] = useState(page ? "" : navigation[0][1]);
  const toggle = useRef<HTMLButtonElement>(null);

  // Once the page moves, the bar lifts off the content with a shadow.
  useEffect(() => {
    const update = () => setScrolled(window.scrollY > 8);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  // The menu marks the section crossing the middle of the screen ("Tổng quan" is the hero).
  useEffect(() => {
    if (page || !("IntersectionObserver" in window)) return;
    const sections = navigation.flatMap(([, href]) => {
      const element = document.querySelector(href === "#platform-home" ? ".ld-hero" : href);
      return element ? [{ href, element }] : [];
    });
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const section = sections.find(({ element }) => element === entry.target);
        if (section) setCurrent(section.href);
      }
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach(({ element }) => observer.observe(element));
    return () => observer.disconnect();
  }, [page]);

  return <header className="gd-header" data-scrolled={scrolled} data-menu-open={open} onKeyDown={(event) => {
    if (event.key === "Escape" && open) {
      setOpen(false);
      toggle.current?.focus();
    }
  }}>
    <div className="landing-container gd-header-inner">
      {children}
      <nav id="gd-navigation" aria-label="Điều hướng chính" data-open={open}>
        {page ? navigation.map(([label, href]) => {
          const target = landingPages[href] ?? (href === "#platform-home" ? "/" : `/${href}`);
          return <Link href={target} key={href} aria-current={target === page ? "page" : undefined} onClick={() => setOpen(false)}>{label}</Link>;
        }) : navigation.map(([label, href]) => <a href={href} key={href} aria-current={current === href ? "location" : undefined}
          onClick={() => { setOpen(false); setCurrent(href); }}>{label}</a>)}
        <div className="gd-mobile-actions">
          <Link className="gd-button gd-button--outline" href="/login">Đăng nhập</Link>
          <Link className="gd-button gd-button--primary" href={signupHref}>Đăng ký</Link>
        </div>
      </nav>
      <div className="gd-header-actions">
        <Link className="gd-login" href="/login">Đăng nhập</Link>
        <Link className="gd-button gd-button--primary" href={signupHref}>Đăng ký</Link>
      </div>
      <button ref={toggle} className="gd-menu-toggle" type="button" aria-expanded={open} aria-controls="gd-navigation"
        aria-label={open ? "Đóng menu" : "Mở menu"} onClick={() => setOpen(!open)}><Icon name={open ? "close" : "hamburger"} /></button>
    </div>
    {/* Phones: the page behind the open menu is dimmed; tapping it closes the menu. */}
    {open && <div className="gd-nav-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
  </header>;
}

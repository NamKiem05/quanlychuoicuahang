"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { landingPages, navigation, signupHref } from "./landing-content";
import { DashboardPreview, Icon, views } from "./landing-preview";

export function LandingTheme({ children }: { children: ReactNode }) {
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
    // Content is hidden for its entrance only once this runs (data-motion), so the page stays fully
    // readable without JavaScript or with reduced motion.
    const element = root.current;
    if (!element || window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        target.setAttribute("data-landing-reveal", "visible");
        observer.unobserve(target);
      }
    }, { threshold: 0.15, rootMargin: "0px 0px -6% 0px" });
    element.querySelectorAll("[data-landing-reveal]").forEach((section) => observer.observe(section));
    element.setAttribute("data-motion", "");
    return () => {
      observer.disconnect();
      element.removeAttribute("data-motion");
    };
  }, []);
  // The floating hero tiles drift in a slow loop; it pauses while the hero is off screen.
  useEffect(() => {
    const element = root.current;
    const hero = element?.querySelector(".gd-hero");
    if (!element || !hero || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => element.toggleAttribute("data-hero-hidden", !entry.isIntersecting));
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);
  return <div ref={root} id="platform-home">{children}</div>;
}

/** `page`: the path of a page of its own (/tinh-nang); its menu leads back to the sections of the homepage. */
export function LandingNavigation({ children, signupLabel, page }: { children: ReactNode; signupLabel: string; page?: string }) {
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

  // The menu marks the section crossing the middle of the screen ("Trang chủ" is the hero).
  useEffect(() => {
    if (page || !("IntersectionObserver" in window)) return;
    const sections = navigation.flatMap(([, href]) => {
      const element = document.querySelector(href === "#platform-home" ? ".gd-hero" : href);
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
          <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}</Link>
        </div>
      </nav>
      <div className="gd-header-actions">
        <Link className="gd-login" href="/login">Đăng nhập</Link>
        <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}</Link>
      </div>
      <button ref={toggle} className="gd-menu-toggle" type="button" aria-expanded={open} aria-controls="gd-navigation"
        aria-label={open ? "Đóng menu" : "Mở menu"} onClick={() => setOpen(!open)}><Icon name={open ? "close" : "hamburger"} /></button>
    </div>
    {/* Phones: the page behind the open menu is dimmed; tapping it closes the menu. */}
    {open && <div className="gd-nav-backdrop" aria-hidden="true" onClick={() => setOpen(false)} />}
  </header>;
}

export function ProductShowcase() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  return <>
    <div className="gd-tabs" role="tablist" aria-label="Khu vực quản lý">
      {views.map(({ title, icon }, index) => <button key={title} id={`${id}-tab-${index}`} ref={(node) => { tabs.current[index] = node; }}
        type="button" role="tab" aria-selected={active === index} aria-controls={`${id}-panel-${index}`}
        tabIndex={active === index ? 0 : -1} onClick={() => setActive(index)}
        onKeyDown={(event) => {
          const destinations: Record<string, number> = {
            ArrowRight: (index + 1) % views.length, ArrowLeft: (index + views.length - 1) % views.length,
            Home: 0, End: views.length - 1,
          };
          const next = destinations[event.key];
          if (next === undefined) return;
          event.preventDefault();
          setActive(next);
          tabs.current[next]?.focus();
        }}><Icon name={icon} size={16} />{title}</button>)}
    </div>
    <div className="gd-showcase-stage" data-landing-reveal data-reveal-from="scale">
      <span className="gd-showcase-tile gd-showcase-tile--store" aria-hidden="true"><Icon name="store" size={38} /></span>
      <span className="gd-showcase-tile gd-showcase-tile--chart" aria-hidden="true"><Icon name="chart" size={38} /></span>
      {views.map(({ title }, index) => <div key={title} id={`${id}-panel-${index}`} role="tabpanel"
        aria-labelledby={`${id}-tab-${index}`} tabIndex={0} hidden={active !== index}>
        {active === index && <DashboardPreview view={index} />}
      </div>)}
    </div>
  </>;
}

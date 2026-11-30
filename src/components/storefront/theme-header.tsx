import type { CSSProperties, ReactNode } from "react";
import type { RetailBrandAppearance } from "@/lib/theme-pages";
import "./theme-header.css";

/**
 * Colors, bottom line and sticky behaviour. Applied to the new layout header and to the
 * legacy header markup, so these options work even before a layout is chosen.
 */
export function themeHeaderProps(settings?: RetailBrandAppearance) {
  return {
    style: {
      "--theme-header-bg": settings?.headerBackground,
      "--theme-header-text": settings?.headerText,
    } as CSSProperties,
    "data-header-border": settings?.headerBorder === false ? "none" : undefined,
    "data-header-sticky": settings?.headerSticky ? true : undefined,
    "data-header-colors": settings?.headerBackground || settings?.headerText ? true : undefined,
  };
}

/** True when the theme chose a header layout; otherwise callers keep the legacy markup. */
export function usesThemeHeaderLayout(settings?: RetailBrandAppearance) {
  return Boolean(settings?.headerLayout);
}

/**
 * Header with brand, menu and actions arranged by the theme's layout:
 * stacked (menu below), inline (one row) or centered (brand centered, menu below).
 * Below 768px every layout stacks; the menu keeps its own mobile toggle.
 */
export default function ThemeHeader({ settings, brand, navigation, search, catalogLink, cart, className, children }: {
  settings?: RetailBrandAppearance;
  brand: ReactNode;
  navigation?: ReactNode;
  /** Optional search form (retail catalog, product and cart pages). */
  search?: ReactNode;
  catalogLink?: ReactNode;
  cart: ReactNode;
  className?: string;
  /** Extra overlay content, e.g. the Studio settings button. */
  children?: ReactNode;
}) {
  return <header className={`theme-header${className ? ` ${className}` : ""}`} data-header-layout={settings?.headerLayout ?? "stacked"}
    data-header-search={search ? true : undefined} {...themeHeaderProps(settings)}>
    <div className="theme-header-brand">{brand}</div>
    {navigation && <div className="theme-header-menu">{navigation}</div>}
    {search && <div className="theme-header-search">{search}</div>}
    <div className="theme-header-actions">{settings?.catalogLink === false ? null : catalogLink}{cart}</div>
    {children}
  </header>;
}

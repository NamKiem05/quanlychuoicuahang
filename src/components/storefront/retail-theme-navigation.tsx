import type { CSSProperties } from "react";
import type { RetailMenu, RetailMenuLink } from "@/lib/theme-pages";
import "./retail-theme-navigation.css";

export type RetailNavigation = { align?: RetailMenu["align"]; colors?: RetailMenu["colors"]; links: RetailMenuLink[] };

export default function RetailThemeNavigation({ navigation, onSelect, selected, preview = false }: {
  navigation: RetailNavigation; onSelect?: () => void; selected?: boolean; preview?: boolean;
}) {
  const { align, colors, links } = navigation;
  if (!links.length && !onSelect) return null;
  const style = {
    "--retail-menu-text": colors?.text, "--retail-menu-hover": colors?.hover, "--retail-menu-active": colors?.active,
  } as CSSProperties;
  function renderLinks() {
    return links.map(({ label, href, active }, index) => preview
      ? <span key={`${index}:${href}`} className="retail-theme-nav-item" aria-current={active ? "page" : undefined}>{label}</span>
      : <a key={`${index}:${href}`} className="retail-theme-nav-item" href={href} aria-current={active ? "page" : undefined}>{label}</a>);
  }
  return <div className="retail-theme-navigation" data-menu-align={align} style={style}>
    <div inert={Boolean(onSelect) || undefined}>
      <nav className="retail-theme-nav-links" aria-label="Điều hướng cửa hàng">{renderLinks()}</nav>
      <details className="retail-theme-nav-mobile">
        <summary>Mở menu</summary>
        <nav aria-label="Điều hướng cửa hàng">{renderLinks()}</nav>
      </details>
      {!links.length && <p>Chưa có mục menu hiển thị.</p>}
    </div>
    {onSelect && <button type="button" className="retail-theme-nav-select" aria-label="Chỉnh menu đầu trang" aria-pressed={Boolean(selected)} onClick={onSelect} />}
  </div>;
}

"use client";

import { useEffect, useState, type CSSProperties } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { RetailCartIconAppearance } from "@/lib/theme-pages";
import "./retail-header-cart.css";

export default function RetailHeaderCart({ count, appearance, onClick, href, storeId, selected, unit = "sản phẩm" }: {
  count?: number; appearance?: RetailCartIconAppearance; onClick?: (trigger: HTMLButtonElement) => void;
  href?: string; storeId?: string; selected?: boolean; unit?: string;
}) {
  const [storedCount, setStoredCount] = useState(0);
  useEffect(() => {
    if (count !== undefined || !storeId) return;
    const frame = requestAnimationFrame(() => {
      try {
        const lines: unknown = JSON.parse(sessionStorage.getItem(`growdesk-cart:${storeId}`) ?? "[]");
        if (Array.isArray(lines)) setStoredCount(lines.reduce((sum, line) => {
          const quantity = line?.quantity;
          return Number.isInteger(quantity) && quantity >= 1 && quantity <= 20 ? sum + quantity : sum;
        }, 0));
      } catch { /* The browser may disable session storage. */ }
    });
    return () => cancelAnimationFrame(frame);
  }, [count, storeId]);
  const quantity = count ?? storedCount;
  const style = {
    "--retail-header-cart-size": appearance?.iconSize === undefined ? undefined : `${appearance.iconSize}px`,
    "--retail-header-cart-color": appearance?.iconColor,
    "--retail-header-cart-badge": appearance?.badgeColor,
    "--retail-header-cart-badge-text": appearance?.badgeText,
  } as CSSProperties;
  const props = { className: "retail-header-cart", style, "data-badge-style": appearance?.badgeStyle,
    "data-cart-show-label": appearance?.showLabel === true ? true : undefined,
    "aria-label": selected === undefined ? `Giỏ hàng, ${quantity} ${unit}` : "Chỉnh biểu tượng Giỏ hàng",
  };
  const content = <>
    <span className="retail-header-cart-icon"><SidebarIcon name="cart" />
      {quantity > 0 && <b aria-hidden="true">{quantity > 99 ? "99+" : quantity}</b>}
    </span>
    {appearance?.showLabel !== false && <span className="retail-header-cart-label">Giỏ hàng</span>}
  </>;
  if (href) return <a {...props} href={href}>{content}</a>;
  if (onClick) return <button {...props} type="button" aria-pressed={selected} onClick={event => onClick(event.currentTarget)}>{content}</button>;
  return <span {...props}>{content}</span>;
}

import Image from "next/image";
import type { CSSProperties } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import type { RetailBrandAppearance, RetailBrandPart } from "@/lib/theme-pages";
import "./retail-theme-brand.css";

export default function RetailThemeBrand({ name, logoUrl, appearance, home, preview = false, selected, onSelect, onHome }: {
  name: string; logoUrl?: string | null; appearance?: RetailBrandAppearance; home: string;
  preview?: boolean; selected?: RetailBrandPart; onSelect?: (part: RetailBrandPart) => void; onHome?: () => void;
}) {
  const style = {
    "--retail-logo-width": appearance?.logoWidth === undefined ? undefined : `${appearance.logoWidth}px`,
    "--retail-brand-gap": appearance?.gap === undefined ? undefined : `${appearance.gap}px`,
    "--retail-brand-name-size": appearance?.nameSize === undefined ? undefined : `${appearance.nameSize}px`,
    "--retail-brand-name-color": appearance?.nameColor,
  } as CSSProperties;
  const logo = <span className="retail-theme-brand-logo" aria-hidden="true">
    {logoUrl ? <Image src={logoUrl} alt="" width={96} height={96} unoptimized /> : <SidebarIcon name="store" />}
  </span>;
  const title = <strong className="retail-theme-brand-name">{name}</strong>;
  const showName = appearance?.showName !== false;
  if (preview || onSelect) return <div className="retail-theme-brand" data-brand-align={appearance?.align} style={style}>
    {onSelect ? <>
      <button type="button" className="retail-brand-editor-part" aria-label="Chỉnh logo cửa hàng" aria-pressed={selected === "logo"} onClick={() => onSelect("logo")}>{logo}</button>
      <button type="button" className="retail-brand-editor-part" aria-label="Chỉnh tên cửa hàng" aria-pressed={selected === "name"}
        onClick={() => onSelect("name")}>{showName ? title : <small>Tên đang ẩn</small>}</button>
    </> : <>{logo}{showName && title}</>}
  </div>;
  return <a className="retail-theme-brand" data-brand-align={appearance?.align} style={style}
    href={home} onClick={onHome} aria-label={`Trang chủ ${name}`}>{logo}{showName && title}</a>;
}

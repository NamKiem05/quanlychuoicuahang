import Link from "next/link";
import type { ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { legalAdminBase, legalAdminPath } from "@/lib/legal/admin";
import { legalDocumentTypeLabels, legalDocumentTypes, type LegalDocumentType } from "@/lib/legal/documents";

/** Breadcrumb, title and the module's tabs, shared by every /admin/legal page. */
export default function LegalAdminHeader({ title, description, current, crumbs = [], actions }: {
  title: string;
  description?: ReactNode;
  current: "overview" | "acceptances" | LegalDocumentType;
  crumbs?: { label: string; href?: string }[];
  actions?: ReactNode;
}) {
  const tabs = [
    { key: "overview", label: "Tổng quan", href: legalAdminBase },
    ...legalDocumentTypes.map((type) => ({ key: type, label: legalDocumentTypeLabels[type], href: legalAdminPath(type) })),
    { key: "acceptances", label: "Lịch sử chấp thuận", href: `${legalAdminBase}/chap-thuan` },
  ];
  return (
    <header className="la-header">
      <nav className="la-breadcrumb" aria-label="Vị trí trang">
        <Link href="/admin">Quản trị</Link>
        <span aria-hidden="true">/</span>
        <Link href={legalAdminBase}>Pháp lý & chính sách</Link>
        {crumbs.map((crumb) => (
          <span key={crumb.label} className="la-crumb">
            <span aria-hidden="true">/</span>
            {crumb.href ? <Link href={crumb.href}>{crumb.label}</Link> : <span aria-current="page">{crumb.label}</span>}
          </span>
        ))}
      </nav>
      <div className="la-header-main">
        <span className="la-header-icon" aria-hidden="true"><SidebarIcon name="orders" /></span>
        <div>
          <h1>{title}</h1>
          {description && <p>{description}</p>}
        </div>
        {actions && <div className="la-header-actions">{actions}</div>}
      </div>
      <nav className="la-tabs" aria-label="Tài liệu pháp lý">
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={tab.key === current ? "page" : undefined}>{tab.label}</Link>
        ))}
      </nav>
    </header>
  );
}

import Link from "next/link";
import type { ReactNode } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import TabsNav from "@/components/ui/tabs-nav";
import { legalAdminBase, legalAdminPath } from "@/lib/legal/admin";
import { legalDocumentTypes, type LegalDocumentType } from "@/lib/legal/documents";

// Short names: all the tabs fit on one line. The page title has the full name.
const tabLabels: Record<LegalDocumentType, string> = {
  terms_of_service: "Điều khoản",
  privacy_policy: "Bảo mật",
  payment_policy: "Thanh toán",
  cookie_policy: "Cookie",
  theme_license: "Giấy phép giao diện",
  operating_rules: "Quy chế",
  dispute_resolution: "Tranh chấp",
};
const tabs = [
  { label: "Tổng quan", href: legalAdminBase },
  ...legalDocumentTypes.map((type) => ({ label: tabLabels[type], href: legalAdminPath(type) })),
  { label: "Lịch sử chấp thuận", href: `${legalAdminBase}/chap-thuan` },
];

/** Title of an /admin/legal page, with the module's tabs. A page inside a document has a way back instead of the tabs. */
export default function LegalAdminHeader({ title, description, active, back, actions }: {
  title: string;
  description?: ReactNode;
  /** Address of the current tab. */
  active?: string;
  back?: { label: string; href: string };
  actions?: ReactNode;
}) {
  return (
    <>
      {back && <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href={back.href}><SidebarIcon name="arrowLeft" />{back.label}</Link>}
      <header className="ui-page-head">
        <div>
          <h1>{title}</h1>
          {description && <p className="ui-page-meta"><span>{description}</span></p>}
        </div>
        {actions && <div className="ui-page-actions">{actions}</div>}
      </header>
      {active && <TabsNav label="Tài liệu pháp lý" tabs={tabs} active={active} />}
    </>
  );
}

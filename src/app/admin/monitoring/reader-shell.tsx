"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import MenuLinkPending from "@/components/ui/menu-link-pending";
import SessionTimeout from "@/components/ui/session-timeout";
import { monitoringReaderMenu } from "@/lib/monitoring/menu";

/**
 * Frame for accounts that hold only a monitoring read grant (admin/layout.tsx checks it in the database):
 * the monitoring pages open here, every other admin address shows "no access". This only picks the frame;
 * each page checks the caller's access itself.
 */
export default function MonitoringReaderShell({ denied, children }: { denied: ReactNode; children: ReactNode }) {
  if (!usePathname().startsWith("/admin/monitoring/")) return denied;
  return (
    <div className="admin-app-shell admin-platform-shell">
      <aside className="admin-sidebar"><h2>Giám sát hệ thống</h2>
        <nav>{monitoringReaderMenu.map((item) => <Link className="admin-sidebar-link" key={item.href} href={item.href}>{item.label}<MenuLinkPending /></Link>)}</nav>
      </aside>
      <div className="admin-workspace"><SessionTimeout />{children}</div>
    </div>
  );
}

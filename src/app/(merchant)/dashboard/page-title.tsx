"use client";

import { usePathname } from "next/navigation";
import type { MerchandiseMode } from "@/lib/merchandise-mode";
import { dashboardPageTitle } from "./dashboard-sidebar";

/** Header, next to the menu button: the name of the menu item being viewed (Tổng quan, Đơn hàng Online…). */
export default function PageTitle({ mode }: { mode: MerchandiseMode }) {
  const title = dashboardPageTitle(usePathname(), mode);
  return title ? <span className="merchant-topbar-title">{title}</span> : null;
}

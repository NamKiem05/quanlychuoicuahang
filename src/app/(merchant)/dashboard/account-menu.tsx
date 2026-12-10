"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { signOut } from "./actions";
import SidebarIcon from "@/components/ui/sidebar-icon";
import AccountAvatar from "@/components/ui/account-avatar";
import { staffRoleLabels, type StaffRole } from "@/lib/store-permissions";
import "./account-menu.css";

export default function DashboardAccountMenu({ storeName, email, role, staffRole = null, avatarUrl, displayName }: {
  storeName: string | null;
  email: string | null;
  role: string | null;
  /** Staff role in the store (manager, cashier, waiter, kitchen); null for the owner. */
  staffRole?: StaffRole | null;
  avatarUrl: string | null;
  displayName: string | null;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const name = displayName || storeName || "Tài khoản";
  const roleLabel = role === "owner" ? "Chủ cửa hàng" : role === "staff" ? (staffRole ? staffRoleLabels[staffRole] : "Nhân viên") : "Tài khoản cửa hàng";
  const initial = (displayName || storeName || email || "G").trim().charAt(0).toLocaleUpperCase("vi-VN");

  useEffect(() => {
    if (!open) return;
    function dismissOutside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [open]);

  return (
    <div className="dashboard-account" ref={root}>
      <button className="dashboard-account-trigger" type="button" ref={trigger} aria-label={`Tài khoản · ${name}`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}>
        <AccountAvatar className="dashboard-account-avatar" initial={initial} url={avatarUrl} />
        <span className="dashboard-account-trigger-copy"><b>{name}</b><small>{roleLabel}</small></span>
        <span className="dashboard-account-chevron" aria-hidden="true"><SidebarIcon name="chevronDown" /></span>
      </button>
      <div className="dashboard-account-panel" id={panelId} hidden={!open}>
        <div className="dashboard-account-info">
          <AccountAvatar className="dashboard-account-avatar" initial={initial} url={avatarUrl} />
          <div><strong>{name}</strong>{email && <span>{email}</span>}<small>{roleLabel}</small></div>
        </div>
        <div className="dashboard-account-group">
          <Link href="/dashboard/account/profile" onClick={() => setOpen(false)}><SidebarIcon name="accounts" />Tài khoản của tôi</Link>
          <Link href="/dashboard/account" onClick={() => setOpen(false)}><SidebarIcon name="key" />Đổi mật khẩu</Link>
        </div>
        <div className="dashboard-account-group">
          {storeName && role === "owner" && <Link href="/merchant-plan" onClick={() => setOpen(false)}><SidebarIcon name="layers" />Gói dịch vụ</Link>}
          {storeName && <Link href="/select-store" onClick={() => setOpen(false)}><SidebarIcon name="swap" />Chuyển cửa hàng</Link>}
          <Link href="/staff-invitations" onClick={() => setOpen(false)}><SidebarIcon name="mail" />Lời mời cửa hàng</Link>
        </div>
        <form action={signOut} className="dashboard-account-group"><button type="submit" className="dashboard-account-signout"><SidebarIcon name="logout" />Đăng xuất</button></form>
      </div>
    </div>
  );
}

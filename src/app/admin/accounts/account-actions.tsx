"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useMenuPlacement } from "@/components/ui/use-menu-placement";
import { setAccountAccessStatus } from "./actions";
import type { AccountFilters } from "./filters";
import "../stores/store-actions.css";

export default function AccountActions({ userId, name, email, suspended, filters, page, canManage }: { userId: string; name: string; email: string | null; suspended: boolean; filters: AccountFilters; page: number; canManage: boolean }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  useMenuPlacement(open, trigger, menu);

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") { setOpen(false); trigger.current?.focus(); }
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied("Không sao chép được");
    }
    setOpen(false);
  }

  // The account and where the server action returns to (this list, same filters and page).
  const returnFields = <>
    <input type="hidden" name="user_id" value={userId} />
    <input type="hidden" name="filter_q" value={filters.search} />
    <input type="hidden" name="filter_status" value={filters.status} />
    <input type="hidden" name="filter_role" value={filters.role} />
    <input type="hidden" name="filter_sort" value={filters.sort} />
    <input type="hidden" name="filter_page" value={page} />
  </>;

  const confirmation = suspended
    ? `Mở khóa tài khoản "${name}" để người dùng có thể đăng nhập lại?`
    : `Khóa tài khoản "${name}"? Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.`;

  return <div className="store-actions" ref={container}>
    <button ref={trigger} className="store-actions-trigger" type="button" aria-label={`Thao tác với tài khoản ${name}`} aria-expanded={open} aria-controls={`account-actions-${userId}`} onClick={() => setOpen((current) => !current)}>⋯</button>
    {copied && <span className="account-actions-copied" role="status">{copied}</span>}
    {open && <div ref={menu} className="store-actions-menu" id={`account-actions-${userId}`}>
      <Link href={`/admin/accounts/${userId}`} onClick={() => setOpen(false)}>{canManage ? "Xem và sửa hồ sơ" : "Xem hồ sơ"}</Link>
      {email && <button type="button" onClick={() => copy(email, "Đã sao chép email")}>Sao chép email</button>}
      <button type="button" onClick={() => copy(userId, "Đã sao chép mã tài khoản")}>Sao chép mã tài khoản</button>
      {canManage && <form action={setAccountAccessStatus}>
        {returnFields}
        <input type="hidden" name="account_action" value={suspended ? "reactivate" : "suspend"} />
        <button type="submit" className={suspended ? undefined : "store-action-danger"} onClick={(event) => { if (!window.confirm(confirmation)) event.preventDefault(); }}>{suspended ? "Mở khóa tài khoản" : "Khóa tài khoản"}</button>
      </form>}
    </div>}
  </div>;
}

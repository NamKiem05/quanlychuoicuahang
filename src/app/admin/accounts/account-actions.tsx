"use client";

import Link from "next/link";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import { ResultToast } from "@/components/ui/toast";
import { useState } from "react";
import RowMenu from "../row-menu";
import { setAccountAccessStatus } from "./actions";
import type { AccountFilters } from "./filters";

export default function AccountActions({ userId, name, email, suspended, filters, page, canManage }: { userId: string; name: string; email: string | null; suspended: boolean; filters: AccountFilters; page: number; canManage: boolean }) {
  const [copied, setCopied] = useState<{ text: string; failed?: boolean } | null>(null);

  async function copy(value: string, text: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied({ text });
    } catch {
      setCopied({ text: "Không sao chép được", failed: true });
    }
  }

  return <>
    <ResultToast result={copied} message={copied?.text} error={copied?.failed} />
    <RowMenu label={`Thao tác với tài khoản ${name}`}>
      <Link href={`/admin/accounts/${userId}`}>{canManage ? "Xem và sửa hồ sơ" : "Xem hồ sơ"}</Link>
      {email && <button type="button" onClick={() => void copy(email, "Đã sao chép email")}>Sao chép email</button>}
      <button type="button" onClick={() => void copy(userId, "Đã sao chép mã tài khoản")}>Sao chép mã tài khoản</button>
      {canManage && <hr />}
      {canManage && <form action={setAccountAccessStatus}>
        {/* The account and where the server action returns to (this list, same filters and page). */}
        <input type="hidden" name="user_id" value={userId} />
        <input type="hidden" name="filter_q" value={filters.search} />
        <input type="hidden" name="filter_status" value={filters.status} />
        <input type="hidden" name="filter_role" value={filters.role} />
        <input type="hidden" name="filter_sort" value={filters.sort} />
        <input type="hidden" name="filter_page" value={page} />
        <input type="hidden" name="account_action" value={suspended ? "reactivate" : "suspend"} />
        {suspended
          ? <ConfirmSubmit message={`Mở khóa tài khoản "${name}"? Người dùng sẽ đăng nhập lại được.`} confirmLabel="Mở khóa">Mở khóa tài khoản</ConfirmSubmit>
          : <ConfirmSubmit className="is-danger" danger message={`Khóa tài khoản "${name}"? Người dùng sẽ không thể đăng nhập cho đến khi được mở khóa.`}>Khóa tài khoản</ConfirmSubmit>}
      </form>}
    </RowMenu>
  </>;
}

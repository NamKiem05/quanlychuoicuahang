"use client";

import { useActionState, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import AvatarEditor from "@/components/ui/avatar-editor";
import Toast, { ResultToast } from "@/components/ui/toast";
import { maxDisplayNameLength } from "@/lib/account-profile";
import { updateAccountProfile } from "../actions";

type IconName = Parameters<typeof SidebarIcon>[0]["name"];
export type InfoRow = { icon: IconName; label: string; value: string };

/**
 * "Thông tin cá nhân" card (account page on computers, account/info on phones): read-only rows, and
 * "Chỉnh sửa" turns the name and phone rows into inputs saved by updateAccountProfile. The other
 * rows (email, store, role, join date) cannot be changed here.
 */
export default function ProfileInfoCard({ name, phone, rows, loadError, avatar }: {
  /** Shown name and the values the form starts from. */
  name: string | null;
  phone: string | null;
  /** Rows after name and phone. */
  rows: InfoRow[];
  loadError: boolean;
  /** The account's own picture, changed here (uploaded avatar, else Google/Facebook picture). */
  avatar: { url: string | null; initial: string; hasUploaded: boolean };
}) {
  const [state, action, pending] = useActionState(updateAccountProfile, {});
  // Editing since this click; a save made after it closes the form (no effect needed).
  const [editingSince, setEditingSince] = useState<number | null>(null);
  const editing = editingSince !== null && !(state.savedAt && state.savedAt > editingSince);
  const saved = !editing && editingSince !== null && !!state.savedAt;

  return (
    <section className="account-desk-card account-info-card" aria-labelledby="account-info-title">
      <div className="account-info-head">
        <h2 className="account-desk-title" id="account-info-title"><SidebarIcon name="accounts" />Thông tin cá nhân</h2>
        {!editing && <button type="button" className="account-info-edit" onClick={() => setEditingSince(Date.now())}><SidebarIcon name="pencil" />Chỉnh sửa</button>}
      </div>
      {loadError && <p className="account-info-message is-error" role="alert">Chưa tải được họ tên và số điện thoại.</p>}
      {saved && <Toast key={state.savedAt} message="Đã lưu thông tin." />}
      {editing ? (
        <form className="account-info-form" action={action}>
          <label><span><SidebarIcon name="accounts" />Họ và tên</span>
            <input name="display_name" defaultValue={name ?? ""} required maxLength={maxDisplayNameLength} autoComplete="name" autoFocus />
          </label>
          <label><span><SidebarIcon name="mobile" />Số điện thoại</span>
            <input name="phone" type="tel" defaultValue={phone ?? ""} maxLength={30} autoComplete="tel" placeholder="Ví dụ 090 123 4567" />
          </label>
          <ResultToast result={state} message={state.error} error />
          <div className="account-info-actions">
            <button type="button" className="account-info-cancel" disabled={pending} onClick={() => setEditingSince(null)}>Hủy</button>
            <button type="submit" className="account-info-save" disabled={pending}>{pending ? "Đang lưu…" : "Lưu thay đổi"}</button>
          </div>
        </form>
      ) : null}
      <dl className="account-desk-details">
        <div className="account-info-avatar-row"><dt><SidebarIcon name="accounts" />Ảnh đại diện</dt>
          <dd><AvatarEditor className="account-info-avatar" initial={avatar.initial} url={avatar.url} hasUploaded={avatar.hasUploaded} inline /></dd></div>
        {!editing && <div><dt><SidebarIcon name="accounts" />Họ và tên</dt><dd>{name || "Chưa cập nhật"}</dd></div>}
        {!editing && <div><dt><SidebarIcon name="mobile" />Số điện thoại</dt><dd>{phone || "Chưa cập nhật"}</dd></div>}
        {rows.map((row) => <div key={row.label}><dt><SidebarIcon name={row.icon} />{row.label}</dt><dd>{row.value}</dd></div>)}
      </dl>
    </section>
  );
}

"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { changeAccountPassword } from "../actions";
import "./account.css";
import { ResultToast } from "@/components/ui/toast";

type Field = { name: string; label: string; autoComplete: string; minLength?: number };
const fields: Field[] = [
  { name: "current_password", label: "Mật khẩu hiện tại", autoComplete: "current-password" },
  { name: "new_password", label: "Mật khẩu mới", autoComplete: "new-password", minLength: 8 },
  { name: "confirm_password", label: "Nhập lại mật khẩu mới", autoComplete: "new-password", minLength: 8 },
];

/**
 * Change password (the signed-in member's own): current password, new one twice. The rules the
 * server applies (changeAccountPassword, and Supabase's own password policy) are listed in the note.
 */
export default function DashboardAccountPage() {
  const [state, action, pending] = useActionState(changeAccountPassword, {});
  const [shown, setShown] = useState<Record<string, boolean>>({});

  return (
    <main className="admin-content ui-page ac-page">
      <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/dashboard/account/profile"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
      <header className="ui-page-head"><div>
        <h1>Đổi mật khẩu</h1>
        <p className="ui-page-meta">Sau khi đổi, dùng mật khẩu mới cho những lần đăng nhập tới.</p>
      </div></header>
      <div className="ac-task">
        <form className="ui-card ac-form" action={action} aria-label="Mật khẩu">
          {fields.map((field) => (
            <label key={field.name} className="ui-field">{field.label}
              <span className="ui-group">
                <input name={field.name} type={shown[field.name] ? "text" : "password"} autoComplete={field.autoComplete} minLength={field.minLength} required />
                <button type="button" className="ui-btn ui-btn-ghost ui-btn-icon ui-btn-sm" aria-label={shown[field.name] ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={!!shown[field.name]}
                  onClick={() => setShown((current) => ({ ...current, [field.name]: !current[field.name] }))}>
                  <SidebarIcon name={shown[field.name] ? "eye" : "eyeOff"} />
                </button>
              </span>
            </label>
          ))}
          <ResultToast result={state} message={state.error ?? (state.success ? "Đã cập nhật mật khẩu." : null)} error={!!state.error} />
          <button className="ui-btn ui-btn-primary" type="submit" disabled={pending} aria-busy={pending}>{pending ? "Đang lưu…" : "Cập nhật mật khẩu"}</button>
        </form>
        <aside className="ac-tips">
          <h2>Mật khẩu an toàn</h2>
          <ul>
            <li>Có ít nhất 8 ký tự và khác mật khẩu hiện tại.</li>
            <li>Nên kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt.</li>
            <li>Tránh mật khẩu dễ đoán như 123456 hoặc password.</li>
          </ul>
        </aside>
      </div>
    </main>
  );
}

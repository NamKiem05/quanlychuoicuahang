"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { changeAccountPassword } from "../actions";
import "./change-password.css";

type Field = { name: string; label: string; placeholder: string; autoComplete: string; minLength?: number };
const fields: Field[] = [
  { name: "current_password", label: "Mật khẩu hiện tại", placeholder: "Nhập mật khẩu hiện tại", autoComplete: "current-password" },
  { name: "new_password", label: "Mật khẩu mới", placeholder: "Nhập mật khẩu mới", autoComplete: "new-password", minLength: 8 },
  { name: "confirm_password", label: "Xác nhận mật khẩu mới", placeholder: "Nhập lại mật khẩu mới", autoComplete: "new-password", minLength: 8 },
];

/** Lock with a refresh badge on soft blue shapes: decoration of the change-password page. */
function LockArt() {
  return (
    <svg className="pw-art" viewBox="0 0 320 200" aria-hidden="true">
      <defs>
        <linearGradient id="pw-lock" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#38bdf8" /><stop offset="1" stopColor="#1d4ed8" /></linearGradient>
        <linearGradient id="pw-shackle" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b82f6" /><stop offset="1" stopColor="#1e40af" /></linearGradient>
      </defs>
      <path d="M44 120c-22-38 10-78 58-76 30 1 44-20 82-18 52 3 96 34 88 80-7 40-52 56-104 54-58-2-104-6-124-40z" fill="#dbeafe" opacity=".8" />
      <ellipse cx="238" cy="30" rx="30" ry="9" fill="#dbeafe" />
      <ellipse cx="84" cy="168" rx="40" ry="11" fill="#e0ecff" />
      <path d="M128 86V64a32 32 0 0 1 64 0v22" fill="none" stroke="url(#pw-shackle)" strokeWidth="16" strokeLinecap="round" />
      <rect x="104" y="82" width="112" height="92" rx="16" fill="url(#pw-lock)" />
      <circle cx="160" cy="118" r="12" fill="#fff" />
      <rect x="154" y="122" width="12" height="28" rx="6" fill="#fff" />
      <circle cx="218" cy="160" r="30" fill="#2563eb" stroke="#fff" strokeWidth="6" />
      <path d="M205 155a14 14 0 0 1 24-6l3 3m0-9v9h-9 M231 165a14 14 0 0 1-24 6l-3-3m0 9v-9h9" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Change password (the signed-in member's own): current password, new one twice. The rules the
 * server applies (changeAccountPassword, and Supabase's own password policy) are listed in the note.
 */
export default function DashboardAccountPage() {
  const [state, action, pending] = useActionState(changeAccountPassword, {});
  const [shown, setShown] = useState<Record<string, boolean>>({});

  return (
    <main className="admin-content pw-page">
      <Link className="pw-back" href="/dashboard/account/profile">← Về tài khoản</Link>
      <nav className="pw-crumbs" aria-label="Đường dẫn">
        <Link href="/dashboard" aria-label="Tổng quan"><SidebarIcon name="overview" /></Link>
        <span aria-hidden="true">›</span>
        <Link href="/dashboard/account/profile">Tài khoản</Link>
        <span aria-hidden="true">›</span>
        <b aria-current="page">Đổi mật khẩu</b>
      </nav>
      <header className="pw-head">
        <span className="pw-head-icon"><SidebarIcon name="lock" /></span>
        <div>
          <h1>Đổi mật khẩu</h1>
          <p>Cập nhật mật khẩu mới để bảo mật tài khoản của bạn tốt hơn.</p>
        </div>
      </header>
      <div className="pw-grid">
        <section className="pw-card pw-form-card" aria-label="Mật khẩu">
          <form className="pw-form" action={action}>
            <div className="pw-fields">
              {fields.map((field) => (
                <label key={field.name}>
                  <span className="pw-label">{field.label} <i aria-hidden="true">*</i></span>
                  <span className="pw-input">
                    <SidebarIcon name="lock" />
                    <input name={field.name} type={shown[field.name] ? "text" : "password"} autoComplete={field.autoComplete}
                      minLength={field.minLength} required placeholder={field.placeholder} />
                    <button type="button" aria-label={shown[field.name] ? "Ẩn mật khẩu" : "Hiện mật khẩu"} aria-pressed={!!shown[field.name]}
                      onClick={() => setShown((current) => ({ ...current, [field.name]: !current[field.name] }))}>
                      <SidebarIcon name={shown[field.name] ? "eye" : "eyeOff"} />
                    </button>
                  </span>
                </label>
              ))}
            </div>
            {state.error && <p className="pw-message is-error" role="alert">{state.error}</p>}
            {state.success && <p className="pw-message is-success" role="status">Đã cập nhật mật khẩu.</p>}
            <button className="pw-submit" type="submit" disabled={pending}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 0 1-14.3 4.9M4 12a8 8 0 0 1 14.3-4.9M18.5 3v4.3h-4.3M5.5 21v-4.3h4.3" /></svg>
              {pending ? "Đang lưu…" : "Cập nhật mật khẩu"}
            </button>
          </form>
        </section>
        <aside className="pw-card pw-aside">
          <LockArt />
          <div className="pw-note">
            <b><SidebarIcon name="shield" />Lưu ý:</b>
            <ul>
              <li>Mật khẩu phải có ít nhất 8 ký tự và khác mật khẩu hiện tại.</li>
              <li>Nên kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt.</li>
              <li>Không dùng mật khẩu dễ đoán (ví dụ: 123456, password, …).</li>
            </ul>
          </div>
        </aside>
      </div>
    </main>
  );
}

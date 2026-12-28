"use client";

import { useState } from "react";
import { CODE_LENGTH, CODE_VALID_MINUTES } from "@/lib/auth/otp";

/**
 * Helps an admin talk a shop owner through password recovery. The admin never sends the email or
 * sets a password: the owner requests the code on /forgot-password from their own browser, which the
 * recovery flow requires (the code and link are bound to the browser that asked for them).
 */
export default function PasswordHelp({ email }: { email: string | null }) {
  const [copied, setCopied] = useState<string | null>(null);
  const link = () => new URL("/forgot-password", window.location.origin).href;
  const steps = (url: string) => [
    "Chào bạn, để đặt lại mật khẩu đăng nhập, bạn làm theo các bước sau:",
    `1. Mở ${url}`,
    `2. Nhập email ${email ?? "bạn dùng để đăng nhập"} rồi bấm "Gửi mã khôi phục".`,
    `3. Mở hộp thư, nhập mã ${CODE_LENGTH} chữ số trong email (mã có hiệu lực ${CODE_VALID_MINUTES} phút).`,
    "4. Đặt mật khẩu mới.",
    "Nếu không thấy email, bạn xem thêm mục Spam hoặc Quảng cáo nhé.",
  ].join("\n");

  async function copy(value: () => string, label: string) {
    try {
      await navigator.clipboard.writeText(value());
      setCopied(label);
    } catch {
      setCopied("Chưa sao chép được, hãy thử lại.");
    }
    window.setTimeout(() => setCopied(null), 2500);
  }

  return <section className="ui-card" id="dat-lai-mat-khau" aria-labelledby="password-help-title">
    <div className="ui-card-head"><div><h2 id="password-help-title">Đặt lại mật khẩu</h2><p>Hướng dẫn chủ quán tự lấy lại mật khẩu</p></div></div>
    <ol className="al-steps">
      <li>Chủ quán mở trang <b>Quên mật khẩu</b> trên máy của họ.</li>
      <li>Nhập email {email ? <b>{email}</b> : "đăng nhập"} và bấm gửi mã.</li>
      <li>Nhập mã {CODE_LENGTH} số trong email (hiệu lực {CODE_VALID_MINUTES} phút), rồi đặt mật khẩu mới.</li>
    </ol>
    <p className="ui-note">Admin không gửi mã hộ được: mã chỉ dùng được trên trình duyệt đã bấm gửi.</p>
    <div className="al-form-actions al-copy">
      <button className="ui-btn ui-btn-sm" type="button" onClick={() => void copy(() => steps(link()), "Đã sao chép hướng dẫn")}>Sao chép hướng dẫn</button>
      <button className="ui-btn ui-btn-sm" type="button" onClick={() => void copy(link, "Đã sao chép link")}>Sao chép link</button>
      {email && <button className="ui-btn ui-btn-sm" type="button" onClick={() => void copy(() => email, "Đã sao chép email")}>Sao chép email</button>}
      <span className="al-muted" role="status">{copied}</span>
    </div>
  </section>;
}

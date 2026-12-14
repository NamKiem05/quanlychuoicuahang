"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { AuthMFAListFactorsResponse } from "@supabase/supabase-js";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/client";
import "../change-password.css";
import "./two-factor.css";

type Setup = { factorId: string; qr: string; secret: string };
type View =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "off" }
  | { kind: "setup"; setup: Setup }
  | { kind: "on"; factorId: string; since: string | null; disabling: boolean };

/** The page state for the account's factors: on when one authenticator app is verified. */
function viewFrom({ data, error }: AuthMFAListFactorsResponse): View {
  if (error || !data) return { kind: "error" };
  const verified = data.totp.find((factor) => factor.status === "verified");
  return verified ? { kind: "on", factorId: verified.id, since: verified.created_at ?? null, disabling: false } : { kind: "off" };
}

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });

/**
 * Two-step sign-in for the signed-in store account (202612140004): an authenticator app (TOTP) adds a
 * 6-digit code after the password. Turning it on: scan the QR code (or type the key), then confirm one
 * code. Turning it off asks for a current code too. Store data stays closed to a session that has not
 * entered the code, in the database (growdesk_mfa_pending), not only on these pages.
 */
export default function TwoFactorPage() {
  const supabase = useMemo(() => createClient(), []);
  const [view, setView] = useState<View>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const load = useCallback(async () => { setView(viewFrom(await supabase.auth.mfa.listFactors())); }, [supabase]);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.mfa.listFactors().then((result) => { if (!cancelled) setView(viewFrom(result)); });
    return () => { cancelled = true; };
  }, [supabase]);

  function codeError(status?: number) {
    return status === 429
      ? "Bạn đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại."
      : "Mã không đúng hoặc đã hết hạn. Hãy nhập mã đang hiện trong ứng dụng (mã đổi mỗi 30 giây).";
  }

  async function startSetup() {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      // A setup left half-way leaves an unverified factor behind; remove it so the name is free again.
      const { data: existing } = await supabase.auth.mfa.listFactors();
      for (const factor of existing?.all ?? []) {
        if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "GrowDesk", issuer: "GrowDesk" });
      if (error || !data) { setMessage({ text: "Chưa tạo được mã thiết lập. Hãy thử lại.", error: true }); return; }
      setCode("");
      setView({ kind: "setup", setup: { factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret } });
    } catch {
      setMessage({ text: "Chưa tạo được mã thiết lập. Hãy kiểm tra kết nối và thử lại.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function cancelSetup() {
    if (busy || view.kind !== "setup") return;
    setBusy(true);
    try { await supabase.auth.mfa.unenroll({ factorId: view.setup.factorId }); } catch { /* removed on the next setup */ }
    setBusy(false);
    setMessage(null);
    setView({ kind: "off" });
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (view.kind !== "setup" && view.kind !== "on")) return;
    if (!/^\d{6}$/.test(code)) { setMessage({ text: "Hãy nhập đủ 6 chữ số trong ứng dụng xác thực.", error: true }); return; }
    setBusy(true);
    setMessage(null);
    try {
      const factorId = view.kind === "setup" ? view.setup.factorId : view.factorId;
      const verified = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (verified.error) { setCode(""); setMessage({ text: codeError(verified.error.status), error: true }); return; }
      if (view.kind === "on") {
        const removed = await supabase.auth.mfa.unenroll({ factorId });
        if (removed.error) { setMessage({ text: "Chưa tắt được xác thực hai lớp. Hãy thử lại.", error: true }); return; }
        setCode("");
        setView({ kind: "off" });
        setMessage({ text: "Đã tắt xác thực hai lớp. Lần đăng nhập sau chỉ cần mật khẩu.", error: false });
        return;
      }
      setCode("");
      await load();
      setMessage({ text: "Đã bật xác thực hai lớp. Từ giờ, mỗi lần đăng nhập bạn sẽ nhập thêm mã 6 số trong ứng dụng.", error: false });
    } catch {
      setMessage({ text: "Không thể xác minh mã. Hãy kiểm tra kết nối và thử lại.", error: true });
    } finally {
      setBusy(false);
    }
  }

  const codeField = (label: string) => (
    <label className="tf-code">
      <span className="pw-label">{label}</span>
      <span className="pw-input">
        <SidebarIcon name="lock" />
        <input value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setMessage(null); }}
          inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="6 chữ số" />
      </span>
    </label>
  );

  return (
    <main className="admin-content pw-page tf-page">
      <Link className="pw-back" href="/dashboard/account/profile">← Về tài khoản</Link>
      <nav className="pw-crumbs" aria-label="Đường dẫn">
        <Link href="/dashboard" aria-label="Tổng quan"><SidebarIcon name="overview" /></Link>
        <span aria-hidden="true">›</span>
        <Link href="/dashboard/account/profile">Tài khoản</Link>
        <span aria-hidden="true">›</span>
        <b aria-current="page">Xác thực hai lớp</b>
      </nav>
      <header className="pw-head">
        <span className="pw-head-icon"><SidebarIcon name="shield" /></span>
        <div>
          <h1>Xác thực hai lớp</h1>
          <p>Ngoài mật khẩu, mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng trên điện thoại của bạn.</p>
        </div>
      </header>

      <section className="tf-card" aria-live="polite">
        {view.kind === "loading" && <p className="tf-muted" role="status">Đang tải…</p>}

        {view.kind === "error" && <>
          <p className="pw-message is-error" role="alert">Chưa tải được trạng thái xác thực hai lớp.</p>
          <button className="tf-secondary" type="button" onClick={() => { setView({ kind: "loading" }); void load(); }}>Thử lại</button>
        </>}

        {view.kind === "off" && <>
          <div className="tf-status"><span className="tf-badge">Chưa bật</span></div>
          <p>Nếu ai đó biết mật khẩu của bạn, họ vẫn không vào được tài khoản khi không có điện thoại của bạn.</p>
          <ol className="tf-steps">
            <li>Cài ứng dụng <b>Google Authenticator</b> hoặc <b>Microsoft Authenticator</b> trên điện thoại.</li>
            <li>Bấm nút bên dưới, rồi quét mã QR bằng ứng dụng đó.</li>
            <li>Nhập mã 6 số ứng dụng hiện ra để hoàn tất.</li>
          </ol>
          {message && <p className={`pw-message ${message.error ? "is-error" : "is-success"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
          <button className="pw-submit" type="button" disabled={busy} onClick={() => void startSetup()}>{busy ? "Đang chuẩn bị…" : "Bật xác thực hai lớp"}</button>
        </>}

        {view.kind === "setup" && <form className="tf-setup" onSubmit={confirm} noValidate>
          <div className="tf-qr">
            {/* eslint-disable-next-line @next/next/no-img-element -- data: SVG from Supabase, nothing to optimise */}
            <img src={view.setup.qr} alt="Mã QR để thêm GrowDesk vào ứng dụng xác thực" width={200} height={200} />
          </div>
          <div className="tf-setup-text">
            <p><b>1.</b> Trong ứng dụng xác thực, bấm <b>+</b> › <b>Quét mã QR</b> và quét mã QR của trang này.</p>
            <p className="tf-muted">Không quét được? Chọn <b>Nhập mã thiết lập</b>, tên tài khoản gõ <b>GrowDesk</b>, khóa gõ dãy dưới đây (bàn phím để chế độ tiếng Anh):</p>
            <code className="tf-secret">{view.setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
            <p><b>2.</b> Nhập mã 6 số ứng dụng hiện ra cho GrowDesk.</p>
            {codeField("Mã 6 số")}
            {message && <p className={`pw-message ${message.error ? "is-error" : "is-success"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
            <div className="tf-actions">
              <button className="pw-submit" type="submit" disabled={busy}>{busy ? "Đang xác minh…" : "Xác nhận và bật"}</button>
              <button className="tf-secondary" type="button" disabled={busy} onClick={() => void cancelSetup()}>Hủy</button>
            </div>
            <p className="tf-muted">Khóa này là bí mật: đừng chụp màn hình hay gửi cho ai.</p>
          </div>
        </form>}

        {view.kind === "on" && <>
          <div className="tf-status">
            <span className="tf-badge is-on">Đang bật</span>
            {view.since && <span className="tf-muted">từ {dateFormat.format(new Date(view.since))}</span>}
          </div>
          <p>Mỗi lần đăng nhập, sau mật khẩu bạn nhập thêm mã 6 số trong ứng dụng xác thực.</p>
          <p className="tf-muted">Mất điện thoại hoặc xóa ứng dụng thì không đăng nhập được. Khi đó hãy liên hệ hỗ trợ GrowDesk: sau khi xác minh đúng chủ tài khoản, GrowDesk sẽ gỡ xác thực hai lớp để bạn đăng nhập lại.</p>
          {message && <p className={`pw-message ${message.error ? "is-error" : "is-success"}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
          {view.disabling
            ? <form className="tf-disable" onSubmit={confirm} noValidate>
                {codeField("Nhập mã hiện tại để tắt")}
                <div className="tf-actions">
                  <button className="tf-danger" type="submit" disabled={busy}>{busy ? "Đang tắt…" : "Tắt xác thực hai lớp"}</button>
                  <button className="tf-secondary" type="button" disabled={busy} onClick={() => { setCode(""); setMessage(null); setView({ ...view, disabling: false }); }}>Hủy</button>
                </div>
              </form>
            : <button className="tf-secondary" type="button" onClick={() => { setMessage(null); setView({ ...view, disabling: true }); }}>Tắt xác thực hai lớp</button>}
        </>}
      </section>
    </main>
  );
}

"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import type { AuthMFAListFactorsResponse } from "@supabase/supabase-js";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { createClient } from "@/lib/supabase/client";
import "../account.css";
import Toast from "@/components/ui/toast";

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
    <label className="ui-field ac-code">{label}
      <input className="ui-input" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setMessage(null); }}
        inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="6 chữ số" />
    </label>
  );
  const notice = message && (message.error
    ? <p className="ui-alert ui-alert-danger" role="alert">{message.text}</p>
    : <Toast message={message.text} />);

  return (
    <main className="admin-content ui-page ac-page">
      <Link className="ui-btn ui-btn-ghost ui-btn-sm ui-back" href="/dashboard/account/profile"><SidebarIcon name="arrowLeft" />Tài khoản</Link>
      <header className="ui-page-head"><div>
        <h1>Xác thực hai lớp</h1>
        <p className="ui-page-meta">Ngoài mật khẩu, mỗi lần đăng nhập cần thêm mã 6 số từ ứng dụng trên điện thoại của bạn.</p>
      </div></header>

      <div className="ac-task">
        <section className="ui-card ac-form" aria-live="polite">
          {view.kind === "loading" && <p className="ui-empty" role="status">Đang tải…</p>}

          {view.kind === "error" && <>
            <p className="ui-empty" role="alert">Chưa tải được trạng thái xác thực hai lớp.</p>
            <button className="ui-btn" type="button" onClick={() => { setView({ kind: "loading" }); void load(); }}>Thử lại</button>
          </>}

          {(view.kind === "off" || view.kind === "on") && <header className="ac-state">
            <h2>Ứng dụng xác thực</h2>
            <span className={`ui-badge${view.kind === "on" ? " ui-badge-success" : ""}`}>{view.kind === "on" ? "Đang bật" : "Chưa bật"}</span>
            {view.kind === "on" && view.since && <small>từ {dateFormat.format(new Date(view.since))}</small>}
          </header>}

          {view.kind === "off" && <>
            <p>Nếu ai đó biết mật khẩu của bạn, họ vẫn không vào được tài khoản khi không có điện thoại của bạn.</p>
            <ol className="ac-steps">
              <li>Cài ứng dụng <b>Google Authenticator</b> hoặc <b>Microsoft Authenticator</b> trên điện thoại.</li>
              <li>Bấm nút bên dưới, rồi quét mã QR bằng ứng dụng đó.</li>
              <li>Nhập mã 6 số ứng dụng hiện ra để hoàn tất.</li>
            </ol>
            {notice}
            <button className="ui-btn ui-btn-primary" type="button" disabled={busy} aria-busy={busy} onClick={() => void startSetup()}>{busy ? "Đang chuẩn bị…" : "Bật xác thực hai lớp"}</button>
          </>}

          {view.kind === "setup" && <form className="ac-setup" onSubmit={confirm} noValidate>
            <ol className="ac-steps">
              <li>
                <p>Trong ứng dụng xác thực, chọn thêm tài khoản, chọn <b>Quét mã QR</b> rồi quét mã dưới đây.</p>
                <div className="ac-qr">
                  {/* eslint-disable-next-line @next/next/no-img-element -- data: SVG from Supabase, nothing to optimise */}
                  <img src={view.setup.qr} alt="Mã QR để thêm GrowDesk vào ứng dụng xác thực" width={176} height={176} />
                </div>
                <p className="ui-note">Không quét được? Chọn <b>Nhập mã thiết lập</b>, tên tài khoản gõ <b>GrowDesk</b>, khóa gõ dãy dưới đây (bàn phím để chế độ tiếng Anh):</p>
                <code className="ac-secret">{view.setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
              </li>
              <li>
                <p>Nhập mã 6 số ứng dụng hiện ra cho GrowDesk.</p>
                {codeField("Mã 6 số")}
              </li>
            </ol>
            {notice}
            <div className="ac-actions">
              <button className="ui-btn" type="button" disabled={busy} onClick={() => void cancelSetup()}>Hủy</button>
              <button className="ui-btn ui-btn-primary" type="submit" disabled={busy} aria-busy={busy}>{busy ? "Đang xác minh…" : "Xác nhận và bật"}</button>
            </div>
          </form>}

          {view.kind === "on" && <>
            <p>Mỗi lần đăng nhập, sau mật khẩu bạn nhập thêm mã 6 số trong ứng dụng xác thực.</p>
            {notice}
            {view.disabling
              ? <form className="ac-setup" onSubmit={confirm} noValidate>
                  {codeField("Nhập mã hiện tại để tắt")}
                  <div className="ac-actions">
                    <button className="ui-btn" type="button" disabled={busy} onClick={() => { setCode(""); setMessage(null); setView({ ...view, disabling: false }); }}>Hủy</button>
                    <button className="ui-btn ui-btn-danger" type="submit" disabled={busy} aria-busy={busy}>{busy ? "Đang tắt…" : "Tắt xác thực hai lớp"}</button>
                  </div>
                </form>
              : <button className="ui-btn ui-btn-danger-quiet" type="button" onClick={() => { setMessage(null); setView({ ...view, disabling: true }); }}>Tắt xác thực hai lớp</button>}
          </>}
        </section>

        <aside className="ac-tips">
          <h2>Cần biết</h2>
          <ul>
            <li>Mất điện thoại hoặc xóa ứng dụng thì không đăng nhập được. Khi đó hãy liên hệ hỗ trợ GrowDesk: sau khi xác minh đúng chủ tài khoản, GrowDesk sẽ gỡ xác thực hai lớp để bạn đăng nhập lại.</li>
            <li>Khóa thiết lập và mã 6 số là bí mật: đừng chụp màn hình hay gửi cho ai.</li>
            <li>Mã báo sai liên tục? Hãy bật chế độ giờ tự động trên điện thoại.</li>
            <li>Các máy khác đang đăng nhập tài khoản này (ví dụ máy ở bếp) cũng sẽ hỏi mã một lần.</li>
          </ul>
        </aside>
      </div>
    </main>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { resolveLoginDestination } from "@/lib/auth/login-destination";
import { AuthIcon } from "../../auth-icon";
import { checkTwoFactor, reportSignOut, reportTwoFactor } from "../security-actions";
import { LockDialog } from "../../lock-dialog";

const atMost3s = (work: Promise<unknown>) => Promise.race([work.catch(() => undefined), new Promise((done) => setTimeout(done, 3000))]);
/** Seconds to wait from a lock check or a logged failure; 0 if it is slow or fails. */
const lockWait = (work: Promise<number>) => Promise.race([work.catch(() => 0), new Promise<number>((done) => setTimeout(() => done(0), 3000))]);

/** Asks for the 6-digit code of the account's authenticator app and upgrades the session to aal2. */
export default function TwoFactorForm({ nextPath }: { nextPath: string | null }) {
  const supabase = useMemo(() => createClient(), []);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [lock, setLock] = useState<{ seconds: number; id: number } | null>(null);
  const lockFor = (seconds: number) => { setCode(""); setErrorMessage(""); setLock((current) => ({ seconds, id: (current?.id ?? 0) + 1 })); };
  const inFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void supabase.auth.mfa.listFactors().then(({ data, error }) => {
      if (cancelled) return;
      const factor = data?.totp.find((item) => item.status === "verified");
      if (error || !factor) { setLoadError(true); return; }
      setFactorId(factor.id);
    });
    return () => { cancelled = true; };
  }, [supabase]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || !factorId) return;
    if (!/^\d{6}$/.test(code)) { setErrorMessage("Hãy nhập đủ 6 chữ số trong ứng dụng xác thực."); return; }
    inFlight.current = true;
    setSubmitting(true);
    setErrorMessage("");
    try {
      // Too many wrong codes: wait before trying again (0 if the check is slow or fails).
      const wait = await lockWait(checkTwoFactor());
      if (wait > 0) { lockFor(wait); return; }
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) {
        const locked = await lockWait(reportTwoFactor("failed"));
        if (locked > 0) { lockFor(locked); return; }
        setCode("");
        setErrorMessage(error.status === 429
          ? "Bạn đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại."
          : "Mã không đúng hoặc đã hết hạn. Hãy nhập mã đang hiện trong ứng dụng (mã đổi mỗi 30 giây).");
        return;
      }
      await atMost3s(reportTwoFactor("success"));
      const { data } = await supabase.auth.getUser();
      const destination = nextPath ?? (data.user ? await resolveLoginDestination(supabase, data.user.id, {}) : null) ?? "/dashboard";
      window.location.replace(destination);
    } catch {
      setErrorMessage("Không thể xác minh mã. Bạn hãy kiểm tra kết nối và thử lại.");
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  async function signOut() {
    if (leaving) return;
    setLeaving(true);
    try { await atMost3s(reportSignOut()); await supabase.auth.signOut({ scope: "local" }); } finally { window.location.replace("/login"); }
  }

  return <>
    <div className="store-auth-recovery-icon"><AuthIcon name="lock" /></div>
    <h1 className="store-auth-recovery-title">Nhập mã xác thực</h1>
    <p id="two-factor-help" className="store-auth-recovery-intro">Mở ứng dụng xác thực (ví dụ Google Authenticator) trên điện thoại và nhập mã 6 số của GrowDesk.</p>
    {loadError
      ? <p className="store-auth-message" role="alert">Chưa tải được thông tin xác thực hai lớp của tài khoản. Hãy tải lại trang hoặc đăng nhập lại.</p>
      : <form className="store-auth-recovery-form" method="post" onSubmit={handleSubmit} noValidate>
          <div className="store-auth-recovery-input">
            <label htmlFor="two-factor-code">Mã 6 số</label>
            <div className="store-auth-field">
              <AuthIcon name="lock" />
              <input id="two-factor-code" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setErrorMessage(""); }}
                inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus aria-describedby="two-factor-help" />
            </div>
          </div>
          {errorMessage && <p className="store-auth-message" role="alert">{errorMessage}</p>}
          <button className="store-auth-submit" type="submit" disabled={submitting || !factorId}>
            {submitting && <span className="store-auth-spinner" aria-hidden="true" />}
            {submitting ? "Đang xác minh…" : "Xác minh"}
          </button>
        </form>}
    <p className="store-auth-recovery-intro">Mất điện thoại hoặc đã xóa ứng dụng? Hãy liên hệ bộ phận hỗ trợ GrowDesk để được xác minh và gỡ xác thực hai lớp.</p>
    {lock && <LockDialog key={lock.id} seconds={lock.seconds} message="Bạn đã nhập sai mã nhiều lần nên bước xác minh tạm bị khóa để bảo vệ tài khoản. Vui lòng chờ hết thời gian bên dưới." onDone={() => setLock(null)} />}
    <div className="store-auth-recovery-actions">
      <button className="store-auth-back" type="button" disabled={leaving} onClick={() => void signOut()}>Đăng xuất</button>
    </div>
  </>;
}

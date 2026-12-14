"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { AuthIcon } from "../../auth-icon";
import { reportSignOut, reportTwoFactor } from "../security-actions";

type Setup = { factorId: string; qr: string; secret: string };
const atMost3s = (work: Promise<unknown>) => Promise.race([work.catch(() => undefined), new Promise((done) => setTimeout(done, 3000))]);

/** Adds an authenticator app to a staff account: QR code or key, then one code to confirm. */
export default function StaffSetupForm() {
  const supabase = useMemo(() => createClient(), []);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [code, setCode] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        // A setup left half-way leaves an unverified factor behind; remove it so the name is free again.
        const { data: existing } = await supabase.auth.mfa.listFactors();
        for (const factor of existing?.all ?? []) {
          if (factor.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: factor.id });
        }
        const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "GrowDesk Admin", issuer: "GrowDesk" });
        if (error || !data) { setLoadError(true); return; }
        setSetup({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
      } catch {
        setLoadError(true);
      }
    })();
  }, [supabase]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting || !setup) return;
    if (!/^\d{6}$/.test(code)) { setErrorMessage("Hãy nhập đủ 6 chữ số trong ứng dụng xác thực."); return; }
    setSubmitting(true);
    setErrorMessage("");
    try {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.factorId, code });
      if (error) {
        void atMost3s(reportTwoFactor("failed"));
        setCode("");
        setErrorMessage(error.status === 429
          ? "Bạn đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại."
          : "Mã không đúng hoặc đã hết hạn. Hãy nhập mã đang hiện trong ứng dụng (mã đổi mỗi 30 giây).");
        return;
      }
      await atMost3s(reportTwoFactor("success"));
      window.location.replace("/admin");
    } catch {
      setErrorMessage("Không thể xác minh mã. Bạn hãy kiểm tra kết nối và thử lại.");
    } finally {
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
    <h1 className="store-auth-recovery-title">Thiết lập xác thực hai lớp</h1>
    {loadError
      ? <p className="store-auth-message" role="alert">Chưa tạo được mã thiết lập. Hãy tải lại trang để thử lại.</p>
      : !setup ? <p className="store-auth-recovery-intro" role="status">Đang tạo mã thiết lập…</p>
        : <form className="store-auth-recovery-form staff-setup" method="post" onSubmit={handleSubmit} noValidate>
            <ol className="staff-setup-steps">
              <li>Cài <b>Google Authenticator</b> hoặc <b>Microsoft Authenticator</b> trên điện thoại.</li>
              <li>Trong ứng dụng, bấm <b>+</b> rồi quét mã QR này:
                <span className="staff-setup-qr">
                  {/* eslint-disable-next-line @next/next/no-img-element -- data URI from Supabase */}
                  <img src={setup.qr} alt="Mã QR để thêm GrowDesk vào ứng dụng xác thực" width={168} height={168} />
                </span>
                Không quét được thì chọn nhập khóa thiết lập (bàn phím tiếng Anh, viết liền):
                <code className="staff-setup-secret">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
              </li>
              <li>Nhập mã 6 số ứng dụng đang hiện để xác nhận.</li>
            </ol>
            <div className="store-auth-recovery-input">
              <label htmlFor="staff-setup-code">Mã 6 số</label>
              <div className="store-auth-field">
                <AuthIcon name="lock" />
                <input id="staff-setup-code" value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, "").slice(0, 6)); setErrorMessage(""); }}
                  inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required />
              </div>
            </div>
            {errorMessage && <p className="store-auth-message" role="alert">{errorMessage}</p>}
            <button className="store-auth-submit" type="submit" disabled={submitting}>
              {submitting && <span className="store-auth-spinner" aria-hidden="true" />}
              {submitting ? "Đang xác minh…" : "Bật và vào trang quản trị"}
            </button>
          </form>}
    <p className="store-auth-recovery-intro">Không chụp màn hình hay gửi mã QR, khóa thiết lập cho người khác: ai có chúng đều tạo được mã đăng nhập của bạn.</p>
    <div className="store-auth-recovery-actions">
      <button className="store-auth-back" type="button" disabled={leaving} onClick={() => void signOut()}>Đăng xuất</button>
    </div>
  </>;
}

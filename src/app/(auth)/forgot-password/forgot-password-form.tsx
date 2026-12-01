"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { CODE_LENGTH, isEmailCode } from "@/lib/auth/otp";
import { withRecoveryLock } from "@/lib/auth/recovery-lock";
import { AuthIcon } from "../auth-icon";
import OtpDialog from "../otp-dialog";
import { requestPasswordReset, verifyPasswordResetCode } from "./actions";

const unavailableMessage = "Chưa thể gửi yêu cầu lúc này. Bạn hãy kiểm tra kết nối và thử lại sau.";
/** Same length as the server's cooldown cookie between two requests. */
const resendSeconds = 60;

export default function ForgotPasswordForm() {
  const submitting = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  // Email waiting for its recovery code; null while the email form is shown.
  const [codeEmail, setCodeEmail] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [resendWait, setResendWait] = useState(0);
  useEffect(() => {
    if (resendWait <= 0) return;
    const timer = window.setTimeout(() => setResendWait((seconds) => seconds - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendWait]);

  /** Asks Supabase Auth to email a code. The answer is the same whether or not the email has an account. */
  async function sendCode(address: string) {
    if (submitting.current) return;
    submitting.current = true;
    setNotice("");
    setErrorMessage("");
    setIsSubmitting(true);
    try {
      const { status } = await withRecoveryLock("request", () => requestPasswordReset(address));
      if (status === "accepted") {
        setCodeEmail(address);
        setCode("");
        setResendWait(resendSeconds);
      } else if (status === "cooldown") setErrorMessage("Bạn vừa gửi yêu cầu. Vui lòng chờ một phút trước khi thử lại.");
      else if (status === "invalid-email") setErrorMessage("Bạn hãy nhập một địa chỉ email hợp lệ.");
      else setErrorMessage(unavailableMessage);
    } catch {
      setErrorMessage(unavailableMessage);
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendCode(email.trim());
  }

  async function verifyCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || !codeEmail) return;
    setErrorMessage("");
    setNotice("");
    if (!isEmailCode(code)) { setErrorMessage(`Hãy nhập đủ ${CODE_LENGTH} chữ số trong email.`); return; }
    submitting.current = true;
    setIsSubmitting(true);
    let verified = false;
    try {
      const { status } = await withRecoveryLock("update", () => verifyPasswordResetCode(codeEmail, code));
      if (status === "verified") {
        verified = true;
        // The recovery session is in httpOnly cookies now; the reset page checks it on the server.
        window.location.replace("/reset-password");
        return;
      }
      setErrorMessage(status === "rate-limited"
        ? "Bạn đã thử quá nhiều lần. Hãy chờ một lúc rồi thử lại."
        : status === "unavailable"
          ? "Dịch vụ xác minh tạm thời không phản hồi. Bạn hãy thử lại."
          : "Mã không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc gửi mã mới.");
    } catch {
      setErrorMessage("Không thể xác minh mã. Bạn hãy kiểm tra kết nối và thử lại.");
    } finally {
      submitting.current = false;
      // Keep the modal busy while the browser leaves for the reset page.
      if (!verified) setIsSubmitting(false);
    }
  }

  function closeCodeStep() {
    if (isSubmitting) return;
    setCodeEmail(null);
    setCode("");
    setErrorMessage("");
    setNotice("");
  }

  return <>
    <div className="store-auth-recovery-icon"><AuthIcon name="mail" /></div>
    <h1 className="store-auth-recovery-title">Quên mật khẩu?</h1>
    <p className="store-auth-recovery-intro">Nhập email đã đăng ký. Chúng tôi sẽ gửi mã gồm {CODE_LENGTH} chữ số để bạn tạo mật khẩu mới.</p>
    <form className="store-auth-recovery-form" method="post" onSubmit={handleSubmit}>
      <label htmlFor="recovery-email">Email đăng ký
        <span className="store-auth-field">
          <AuthIcon name="mail" />
          <input id="recovery-email" name="email" type="email" autoComplete="email" maxLength={254} required placeholder="ban@cuahang.vn" value={email} onInvalid={(event) => {
            setNotice("");
            setErrorMessage(event.currentTarget.validity.valueMissing ? "Bạn hãy nhập email đăng ký." : "Bạn hãy nhập một địa chỉ email hợp lệ.");
          }} onChange={(event) => { setEmail(event.target.value); setErrorMessage(""); }} />
        </span>
      </label>
      {/* While the code modal is open, its messages are shown inside it. */}
      {!codeEmail && errorMessage && <p className="store-auth-message" role="alert">{errorMessage}</p>}
      {!codeEmail && notice && <p className="store-auth-message" role="status">{notice}</p>}
      <button className="store-auth-submit" type="submit" disabled={isSubmitting}>
        {isSubmitting && <span className="store-auth-spinner" aria-hidden="true" />}
        {isSubmitting ? "Đang gửi…" : "Gửi mã khôi phục"}
      </button>
    </form>
    <p className="store-auth-recovery-footer"><Link className="store-auth-text-button" href="/login">← Quay lại đăng nhập</Link></p>
    {codeEmail && <OtpDialog
      email={codeEmail}
      onlyIfRegistered
      code={code}
      onCodeChange={setCode}
      busy={isSubmitting}
      submitting={isSubmitting}
      errorMessage={errorMessage}
      notice={notice}
      resendWait={resendWait}
      onSubmit={verifyCode}
      onResend={() => void sendCode(codeEmail)}
      onClose={closeCodeStep}
    />}
  </>;
}

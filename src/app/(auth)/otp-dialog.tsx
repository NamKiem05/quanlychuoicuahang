"use client";

import { useEffect, useRef, type CSSProperties, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { CODE_LENGTH, CODE_VALID_MINUTES } from "@/lib/auth/otp";
import { AuthIcon } from "./auth-icon";

/**
 * Centered modal asking for an emailed Supabase Auth code (sign-up or password recovery), one box
 * per digit. Built on <dialog>: focus stays inside, and Esc or the backdrop go back to the form
 * (not while a request is running). Mounted only while a code is expected, so it opens on mount.
 *
 * `code` always has CODE_LENGTH characters once typed in, a space standing for an empty box, so a
 * digit keeps its position; the parent only accepts it when every box holds a digit.
 */
export default function OtpDialog({ email, onlyIfRegistered = false, code, onCodeChange, busy, submitting, errorMessage, notice, resendWait, onSubmit, onResend, onClose }: {
  email: string;
  /** Password recovery must not reveal whether the email has an account. */
  onlyIfRegistered?: boolean;
  code: string;
  onCodeChange: (code: string) => void;
  busy: boolean;
  submitting: boolean;
  errorMessage: string;
  notice: string;
  resendWait: number;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onResend: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length: CODE_LENGTH }, (_, index) => code[index]?.trim() ?? "");
  const complete = digits.every(Boolean);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    // showModal() focuses the first focusable element ("Đổi email"); the code boxes come first.
    boxes.current[0]?.focus();
    return () => { if (element?.open) element.close(); };
  }, []);

  // A new code was requested (the parent clears the code): start again from the first box.
  useEffect(() => { if (!code) boxes.current[0]?.focus(); }, [code]);

  // Every box filled: verify right away, once per code, after the parent holds it. A wrong code is
  // not sent again until the user changes a digit.
  const autoSubmitted = useRef("");
  useEffect(() => {
    if (!complete || autoSubmitted.current === code) return;
    autoSubmitted.current = code;
    form.current?.requestSubmit();
  }, [complete, code]);

  function focusBox(index: number) {
    boxes.current[Math.max(0, Math.min(CODE_LENGTH - 1, index))]?.focus();
  }

  /** Writes digits from box `start` on (typing, pasting or the phone's code autofill). */
  function fill(start: number, typed: string) {
    const incoming = typed.replace(/\D/g, "");
    if (!incoming) return;
    // A whole code always starts at the first box, wherever it was pasted.
    const from = incoming.length >= CODE_LENGTH ? 0 : start;
    const next = [...digits];
    for (let offset = 0; offset < incoming.length && from + offset < CODE_LENGTH; offset += 1) next[from + offset] = incoming[offset];
    const value = next.map((digit) => digit || " ").join("");
    onCodeChange(value);
    const nextEmpty = next.findIndex((digit) => !digit);
    if (nextEmpty === -1) boxes.current[CODE_LENGTH - 1]?.blur();
    else focusBox(Math.max(nextEmpty, from + incoming.length));
  }

  function clear(index: number) {
    const next = [...digits];
    next[index] = "";
    onCodeChange(next.map((digit) => digit || " ").join(""));
  }

  function handleKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (digits[index]) clear(index);
      else if (index > 0) { clear(index - 1); focusBox(index - 1); }
    } else if (event.key === "ArrowLeft") { event.preventDefault(); focusBox(index - 1); }
    else if (event.key === "ArrowRight") { event.preventDefault(); focusBox(index + 1); }
  }

  function handlePaste(index: number, event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    fill(index, event.clipboardData.getData("text"));
  }

  return (
    <dialog
      ref={dialog}
      className="store-auth-otp-dialog"
      aria-labelledby="store-auth-otp-title"
      aria-describedby="store-auth-otp-intro"
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={(event) => { if (event.target === dialog.current && !busy) onClose(); }}
    >
      <form ref={form} className="store-auth-otp-body" method="post" onSubmit={onSubmit} aria-busy={busy}>
        <span className="store-auth-otp-icon" aria-hidden="true"><AuthIcon name="shield" /></span>
        <h2 id="store-auth-otp-title">Nhập mã xác thực</h2>
        <p id="store-auth-otp-intro">
          {onlyIfRegistered ? "Nếu email này có tài khoản, chúng tôi đã gửi" : "Chúng tôi đã gửi"} mã gồm {CODE_LENGTH} chữ số đến email <strong>{email}</strong>. Mã có hiệu lực trong {CODE_VALID_MINUTES} phút.{" "}
          <button type="button" className="store-auth-otp-link" disabled={busy} onClick={onClose}>Đổi email</button>
        </p>
        <fieldset className="store-auth-otp-boxes" disabled={busy} style={{ "--otp-length": CODE_LENGTH } as CSSProperties}>
          <legend>Mã xác thực gồm {CODE_LENGTH} chữ số</legend>
          {digits.map((digit, index) => (
            <input
              key={index}
              ref={(element) => { boxes.current[index] = element; }}
              value={digit}
              onChange={(event) => fill(index, event.target.value)}
              onKeyDown={(event) => handleKeyDown(index, event)}
              onPaste={(event) => handlePaste(index, event)}
              onFocus={(event) => event.target.select()}
              inputMode="numeric"
              autoComplete={index === 0 ? "one-time-code" : "off"}
              autoFocus={index === 0}
              aria-label={`Chữ số thứ ${index + 1}`}
              aria-invalid={errorMessage ? true : undefined}
              data-filled={digit ? "" : undefined}
            />
          ))}
        </fieldset>
        {errorMessage && <p className="store-auth-message" role="alert">{errorMessage}</p>}
        {notice && !errorMessage && <p className="store-auth-message" role="status">{notice}</p>}
        <button className="store-auth-otp-submit" type="submit" disabled={busy || !complete}>
          {submitting && <span className="store-auth-spinner" aria-hidden="true" />}
          {submitting ? "Đang xác nhận…" : "Xác nhận"}
        </button>
        <p className="store-auth-otp-resend">
          Chưa nhận được mã?{" "}
          <button type="button" className="store-auth-otp-link" disabled={busy || resendWait > 0} onClick={onResend}>
            {resendWait > 0 ? `Gửi lại sau ${resendWait}s` : "Gửi lại mã"}
          </button>
        </p>
      </form>
    </dialog>
  );
}

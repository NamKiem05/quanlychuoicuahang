"use client";

import { useEffect, useRef, useState } from "react";
import { AuthIcon } from "./auth-icon";

const remaining = (until: number) => Math.max(0, Math.ceil((until - Date.now()) / 1000));
const clock = (seconds: number) => `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * Blocking countdown shown while sign-in is locked after too many wrong attempts. It opens as a modal
 * (the page behind is inert), ignores Esc and has no close button; it closes itself when the time is up.
 * The server still refuses every attempt until then, so this is a courtesy, not the lock itself.
 */
export function LockDialog({ seconds: wait, message, onDone }: { seconds: number; message: string; onDone: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [until] = useState(() => Date.now() + wait * 1000);
  const [seconds, setSeconds] = useState(wait);
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);

  useEffect(() => {
    const tick = () => {
      const left = remaining(until);
      setSeconds(left);
      if (left === 0) done.current();
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [until]);

  return (
    <dialog ref={dialogRef} className="store-auth-otp-dialog store-auth-lock-dialog" aria-labelledby="lock-dialog-title" aria-describedby="lock-dialog-text"
      onCancel={(event) => event.preventDefault()}>
      <div className="store-auth-otp-body">
        <div className="store-auth-otp-icon store-auth-lock-icon"><AuthIcon name="lock" /></div>
        <h2 id="lock-dialog-title">Tạm khóa đăng nhập</h2>
        <p id="lock-dialog-text">{message}</p>
        <p className="store-auth-lock-clock" role="timer" aria-live="off" aria-label={`Còn ${Math.ceil(seconds / 60)} phút`}>{clock(seconds)}</p>
        <p className="store-auth-lock-note">Bạn có thể thử lại khi đồng hồ về 00:00. Nếu quên mật khẩu, hãy dùng “Quên mật khẩu” sau khi hết thời gian chờ.</p>
      </div>
    </dialog>
  );
}

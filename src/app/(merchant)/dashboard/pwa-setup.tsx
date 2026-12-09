"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import "./pwa-setup.css";

const dismissKey = "growdesk-ios-install-hint";

/** iPhone or iPad Safari not yet opened from the home screen (iPadOS reports itself as a Mac with touch). */
function needsIosHint() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const installed = nav.standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  // Only Safari can add to the home screen on older iOS; other iOS browsers say CriOS / FxiOS / EdgiOS.
  const safari = !/CriOS|FxiOS|EdgiOS/.test(nav.userAgent);
  return ios && safari && !installed;
}

/**
 * Store-management app (PWA, manifest /pwa/dashboard.webmanifest): registers the service worker and,
 * on iPhone, explains how to install, since Safari shows no install button. Android Chrome and
 * desktop browsers offer "Cài đặt ứng dụng" on their own.
 */
export default function PwaSetup() {
  const [showHint, setShowHint] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/dashboard-sw.js", { scope: "/dashboard/" }).catch(() => undefined);
    }
    let dismissed = false;
    try { dismissed = localStorage.getItem(dismissKey) === "1"; } catch { /* private mode */ }
    // Shown after mount only: the check needs the browser, so the server render never includes it.
    if (!dismissed && needsIosHint()) {
      const timer = window.setTimeout(() => setShowHint(true), 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  if (!showHint) return null;

  function close() {
    setShowHint(false);
    try { localStorage.setItem(dismissKey, "1"); } catch { /* private mode */ }
  }

  return (
    <aside className="pwa-ios-hint" aria-label="Cài ứng dụng GrowDesk">
      <Image src="/pwa/apple-touch-icon.png" width={40} height={40} alt="" unoptimized />
      <p>
        <b>Cài GrowDesk lên màn hình chính</b>
        <span>Bấm nút Chia sẻ <ShareIcon /> ở thanh dưới Safari, rồi chọn <b className="pwa-ios-hint-step">Thêm vào MH chính</b>.</span>
      </p>
      <button type="button" onClick={close} aria-label="Đóng hướng dẫn cài ứng dụng">×</button>
    </aside>
  );
}

function ShareIcon() {
  return (
    <svg className="pwa-ios-share" viewBox="0 0 24 24" width="16" height="16" role="img" aria-label="Chia sẻ">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

"use client";

import { useEffect, useRef } from "react";
import "./auth-showcase.css";

/**
 * Decorative 3D scene for the sign-in brand panel, built with CSS 3D transforms only: a phone showing a
 * sample food storefront, with floating order, payment and revenue cards at different depths. The
 * stage leans slightly toward the pointer; with reduced motion it stays still. Sample data only.
 */
export default function AuthShowcase() {
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = stage.current;
    const panel = element?.closest<HTMLElement>(".store-auth-brand-panel");
    if (!element || !panel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      const box = panel.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width - 0.5;
      const y = (event.clientY - box.top) / box.height - 0.5;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        element.style.setProperty("--tilt-x", `${(-y * 10).toFixed(2)}deg`);
        element.style.setProperty("--tilt-y", `${(x * 14).toFixed(2)}deg`);
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      element.style.setProperty("--tilt-x", "0deg");
      element.style.setProperty("--tilt-y", "0deg");
    };
    panel.addEventListener("pointermove", move);
    panel.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      panel.removeEventListener("pointermove", move);
      panel.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <div className="auth-showcase" aria-hidden="true">
      <div className="auth-showcase-glow" />
      <div className="auth-showcase-stage" ref={stage}>
        <div className="auth-showcase-ring"><span /></div>

        <div className="auth-phone">
          <div className="auth-phone-screen">
            <div className="auth-phone-header"><span className="auth-phone-logo" /><b>Bếp Nhà Mây</b><i>Đang mở</i></div>
            <div className="auth-phone-banner"><b>Cơm trưa văn phòng</b><small>Giao trong 30 phút</small></div>
            {[["Cơm gà xối mỡ", "45.000₫", "is-amber"], ["Bún bò Huế", "50.000₫", "is-rose"], ["Trà đào cam sả", "29.000₫", "is-teal"]].map(([name, price, tone]) => (
              <div className="auth-phone-item" key={name}>
                <span className={`auth-phone-thumb ${tone}`} />
                <span><b>{name}</b><small>{price}</small></span>
                <span className="auth-phone-add">+</span>
              </div>
            ))}
            <div className="auth-phone-cart"><span>Giỏ hàng · 2 món</span><b>95.000₫</b></div>
          </div>
        </div>

        <div className="auth-float is-order"><div className="auth-float-inner">
          <span className="auth-float-icon is-blue"><svg viewBox="0 0 24 24"><path d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20h4" /></svg></span>
          <span><small>Đơn mới · #A1204</small><b>2 món · 95.000₫</b></span>
          <i className="auth-float-badge">Mới</i>
        </div></div>

        <div className="auth-float is-paid"><div className="auth-float-inner">
          <span className="auth-float-icon is-green">✓</span>
          <span><small>Chuyển khoản QR</small><b>Đã nhận 95.000₫</b></span>
        </div></div>

        <div className="auth-float is-revenue"><div className="auth-float-inner">
          <small>Doanh thu hôm nay</small>
          <b>3.250.000₫</b>
          <span className="auth-float-bars">{[38, 62, 45, 80, 58, 96, 72].map((height, index) => <span key={index} style={{ height: `${height}%` }} />)}</span>
        </div></div>

        <div className="auth-float is-rating"><div className="auth-float-inner">
          <span className="auth-float-icon is-amber">★</span>
          <span><small>Khách quay lại</small><b>+18% tuần này</b></span>
        </div></div>
      </div>
    </div>
  );
}

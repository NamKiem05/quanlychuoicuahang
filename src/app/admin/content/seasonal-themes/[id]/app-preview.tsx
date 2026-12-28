"use client";

import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";

/** The GrowFood app's link scheme (app.json "scheme" in growdesk-mobile). */
const APP_SCHEME = "growdeskmobile";

/**
 * A QR code that opens this theme's saved draft on the GrowFood app. The app shows it only to an
 * account with content.manage (get_seasonal_theme_preview checks), so the link is safe to share.
 */
export default function AppPreview({ themeId }: { themeId: string }) {
  const link = `${APP_SCHEME}://season-preview?id=${themeId}`;
  const [copied, setCopied] = useState(false);
  return <section className="st-app-preview" aria-labelledby="st-app-preview-title">
    <QRCodeSVG value={link} size={112} level="M" marginSize={1} title="Mã QR xem thử trên app" role="img" aria-label="Mã QR xem thử trên app" />
    <div>
      <h3 id="st-app-preview-title">Xem thử trên điện thoại</h3>
      <ol>
        <li>Đăng nhập app GrowFood bằng tài khoản quản trị này.</li>
        <li>Quét mã bằng camera điện thoại.</li>
        <li>Sửa rồi bấm <b>Lưu nháp</b>: app tự cập nhật sau khoảng 15 giây.</li>
      </ol>
      <p>Chỉ tài khoản quản trị thấy bản nháp; khách vẫn thấy bản đã xuất bản.</p>
      <button type="button" className="ui-btn ui-btn-sm" onClick={() => {
        void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => undefined);
      }}>{copied ? "Đã chép link" : "Chép link"}</button>
    </div>
  </section>;
}

"use client";

import { QRCodeSVG } from "qrcode.react";
import SidebarIcon from "@/components/ui/sidebar-icon";

/** QR code of a table's ordering address. Level M survives a scratched or stained print. */
export default function TableQr({ url, size, label }: { url: string; size: number; label: string }) {
  return <QRCodeSVG value={url} size={size} level="M" marginSize={2} title={label} role="img" aria-label={label} />;
}

export function PrintButton() {
  return <button type="button" className="ui-btn ui-btn-primary" onClick={() => window.print()}><SidebarIcon name="print" />In mã QR</button>;
}

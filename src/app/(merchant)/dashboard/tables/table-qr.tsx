"use client";

import type { ReactNode } from "react";
import { QRCodeSVG } from "qrcode.react";

/** QR code of a table's ordering address. Level M survives a scratched or stained print. */
export default function TableQr({ url, size, label }: { url: string; size: number; label: string }) {
  return <QRCodeSVG value={url} size={size} level="M" marginSize={2} title={label} role="img" aria-label={label} />;
}

/** Submit button that asks before a destructive or disruptive action. */
export function ConfirmButton({ message, className, children }: { message: string; className?: string; children: ReactNode }) {
  return <button type="submit" className={className} onClick={(event) => { if (!window.confirm(message)) event.preventDefault(); }}>{children}</button>;
}

export function PrintButton() {
  return <button type="button" className="tables-button tables-button-primary" onClick={() => window.print()}>In mã QR</button>;
}

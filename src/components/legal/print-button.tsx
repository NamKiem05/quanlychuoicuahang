"use client";

/** Opens the browser's print dialog, which also offers "Save as PDF". The print stylesheet hides navigation. */
export default function LegalPrintButton() {
  return (
    <button type="button" className="gd-button gd-button--outline legal-print" onClick={() => window.print()}>
      <svg className="legal-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 8V3h10v5M7 17H4v-7h16v7h-3M7 14h10v7H7z" /></svg>
      In hoặc lưu PDF
    </button>
  );
}

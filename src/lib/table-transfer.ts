/**
 * Transfer note for a table bill paid by QR (/dashboard/table-orders), e.g. "BAN 1 2349".
 * Banks accept letters, digits and spaces, about 25 characters; Vietnamese marks are removed.
 * It never looks like an online-order payment reference (GD + 16 hex, see the SePay webhook), so a
 * table transfer cannot mark an online order paid. The staff confirm the bill themselves.
 */
const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Ho_Chi_Minh" });

export function tableTransferNote(tableName: string, now: Date) {
  const name = tableName.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "D")
    .toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim().replace(/^BAN\s*/, "").slice(0, 16).trim();
  return `BAN ${name || "TAI QUAN"} ${clock.format(now).replace(":", "")}`.replace(/\s+/g, " ");
}

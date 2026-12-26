import { banks } from "@viet-qr/core";

/**
 * Account a guest gives to receive a refund of a bank transfer (202612270001). The database checks the
 * same rules again: holder in capitals without accents, 6-19 digits, a VietQR bank code.
 */
export type RefundAccountInput = { holder: string; account: string; bank: string };
export type RefundAccountError = "holder" | "account" | "bank";

/** "Nguyễn Văn Á" → "NGUYEN VAN A": what banks print as the account holder. */
export function normalizeHolderName(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "D")
    .toUpperCase()
    .replace(/[^A-Z ]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^ /, "")
    .slice(0, 50);
}

/** Digits only: spaces, dots and dashes people type are dropped. */
export function cleanAccountNumber(value: string) {
  return value.replace(/[\s.-]/g, "");
}

export function refundAccountError({ holder, account, bank }: RefundAccountInput, bankCodes: readonly string[]): RefundAccountError | null {
  const name = normalizeHolderName(holder).trim();
  if (name.length < 2 || !/^[A-Z]+( [A-Z]+)*$/.test(name)) return "holder";
  if (!/^[0-9]{6,19}$/.test(cleanAccountNumber(account))) return "account";
  if (!bankCodes.includes(bank)) return "bank";
  return null;
}

export const refundAccountMessages: Record<RefundAccountError, string> = {
  holder: "Nhập tên chủ tài khoản viết hoa không dấu, ví dụ NGUYEN VAN A.",
  account: "Số tài khoản gồm 6 đến 19 chữ số.",
  bank: "Chọn ngân hàng nhận tiền.",
};

/** Short bank name of a VietQR code ("VCB" → "Vietcombank"), the code itself when unknown. */
export const bankShortName = (code: string) => banks.find((bank) => bank.code === code)?.name ?? code;

export const maskedAccount = (last4: string) => `•••• ${last4}`;

/** Transfer note the owner's QR fills in, so the guest recognises the refund. */
export const refundTransferNote = (orderCode: string) => `HOAN TIEN ${orderCode}`;

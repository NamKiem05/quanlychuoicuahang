import { formatVnd } from "@/lib/finance";

/** Money with a sign colour only for losses (text stays in the text colours otherwise). */
export default function Money({ value, signed }: { value: number; signed?: boolean }) {
  const text = `${signed && value > 0 ? "+" : ""}${formatVnd(value)}`;
  return <span className={value < 0 ? "ui-money is-loss" : "ui-money"}>{text}</span>;
}

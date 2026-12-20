"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

export function Slots() {
  const [ids, setIds] = useState([0]);
  return (
    <>
      {ids.map((id) => (
        <div key={id} className="fs-line">
          <label>
            Bắt đầu
            <input required type="datetime-local" name="start" />
          </label>
          <label>
            Kết thúc
            <input required type="datetime-local" name="end" />
          </label>
          {ids.length > 1 && (
            <button
              type="button"
              onClick={() => setIds(ids.filter((v) => v !== id))}
            >
              Bỏ khung
            </button>
          )}
        </div>
      ))}
      {ids.length < 30 && (
        <button
          type="button"
          onClick={() => setIds([...ids, Math.max(...ids) + 1])}
        >
          + Thêm khung giờ
        </button>
      )}
    </>
  );
}
export function Submit({
  label,
  secondary = false,
}: {
  label: string;
  secondary?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button disabled={pending} className={secondary ? "" : "fs-primary"}>
      {pending ? "Đang lưu…" : label}
    </button>
  );
}

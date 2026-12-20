"use client";
import { useState } from "react";
import { useFormStatus } from "react-dom";

export function Slots() {
  const [ids, setIds] = useState([0]);
  return (
    <>
      {ids.map((id, index) => (
        <div key={id} className="fs-slot-row">
          <span className="fs-slot-no">{index + 1}</span>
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
              className="fs-remove"
              aria-label={"Bỏ khung giờ " + (index + 1)}
              title="Bỏ khung giờ"
              onClick={() => setIds(ids.filter((v) => v !== id))}
            >
              ×
            </button>
          )}
        </div>
      ))}
      {ids.length < 30 && (
        <button
          type="button"
          className="fs-add"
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
    <button
      disabled={pending}
      className={secondary ? "fs-button" : "fs-button fs-primary"}
    >
      {pending ? "Đang lưu…" : label}
    </button>
  );
}

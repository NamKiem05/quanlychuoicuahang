"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmSubmit from "@/components/ui/confirm-submit";
import DialogHead from "@/components/ui/dialog-head";
import { setDishSoldOut } from "../actions";

export type SoldOutDish = { id: string; name: string; category: string; image: string | null; price: string; soldOut: boolean };

/** Saving a dish changes the address (?message=…), which builds the page again: the list opens again then. */
let keepOpen = false;

/**
 * Red "Báo hết món" button of the kitchen screen and its dialog: every dish on sale as a card (photo,
 * category, name, price), searchable and filtered by category. Tapping a card marks it sold out until
 * 04:00 (after a confirmation) or brings it back. The dialog stays open, so several dishes can be marked.
 */
export default function SoldOutDialog({ dishes }: { dishes: SoldOutDish[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (keepOpen) dialog.current?.showModal(); }, []);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const soldOutCount = dishes.filter((dish) => dish.soldOut).length;
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    for (const dish of dishes) counts.set(dish.category, (counts.get(dish.category) ?? 0) + 1);
    return [...counts].sort(([a], [b]) => a.localeCompare(b, "vi"));
  }, [dishes]);
  const query = search.trim().toLocaleLowerCase("vi-VN");
  const shown = dishes
    .filter((dish) => (!category || dish.category === category) && (!query || dish.name.toLocaleLowerCase("vi-VN").includes(query)))
    // Sold-out dishes first: what the kitchen most often looks for when bringing one back.
    .sort((a, b) => Number(b.soldOut) - Number(a.soldOut));

  return <>
    <button type="button" className="ui-btn ui-btn-danger" onClick={() => { keepOpen = true; dialog.current?.showModal(); }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M5.6 5.6l12.8 12.8" /></svg>
      Báo hết món
      {soldOutCount > 0 && <span className="kb-soldout-open-count" aria-label={`${soldOutCount} món đang hết`}>{soldOutCount}</span>}
    </button>
    <dialog ref={dialog} className="ui-dialog kb-soldout-dialog" aria-labelledby="kb-soldout-title" onClose={() => { keepOpen = false; }} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="kb-soldout-dialog-inner">
        <DialogHead id="kb-soldout-title" title="Báo hết món" note="Bấm vào món đã hết: khách không đặt được món đó đến 4 giờ sáng. Bấm lại để bán tiếp." onClose={() => dialog.current?.close()} />
        <div className="kb-soldout-tools">
          <label className="kb-soldout-search">
            <span className="sr-only">Tìm món</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4" /></svg>
            <input className="ui-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm món theo tên…" maxLength={100} />
          </label>
          <div className="ui-segmented kb-soldout-chips" role="group" aria-label="Lọc theo danh mục">
            <button type="button" aria-pressed={category === null} onClick={() => setCategory(null)}>Tất cả <span>{dishes.length}</span></button>
            {categories.map(([name, count]) => <button type="button" key={name} aria-pressed={category === name} onClick={() => setCategory(name)}>{name} <span>{count}</span></button>)}
          </div>
        </div>
        {shown.length
          ? <ul className="kb-dish-grid">{shown.map((dish) => <li key={dish.id}>
              <form action={setDishSoldOut}>
                <input type="hidden" name="product_id" value={dish.id} />
                <input type="hidden" name="sold_out" value={dish.soldOut ? "no" : "yes"} />
                {dish.soldOut
                  ? <button type="submit" className="kb-dish is-sold-out" aria-label={`${dish.name}: đang hết, bấm để bán lại`}><DishCard dish={dish} /></button>
                  : <ConfirmSubmit className="kb-dish" label={`${dish.name}: đang bán, bấm để báo hết`} confirmLabel="Báo hết món" danger pendingLabel={<DishCard dish={dish} />}
                    message={`Báo hết món “${dish.name}”? Khách sẽ không đặt được món này đến 4 giờ sáng.`}><DishCard dish={dish} /></ConfirmSubmit>}
              </form>
            </li>)}</ul>
          : <p className="kb-soldout-none">Không tìm thấy món phù hợp.</p>}
      </div>
    </dialog>
  </>;
}

function DishCard({ dish }: { dish: SoldOutDish }) {
  return <>
    <span className="kb-dish-photo">
      {/* Dish photos come from the store's own storage; a plain img keeps the dialog light. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {dish.image ? <img src={dish.image} alt="" loading="lazy" /> : <span aria-hidden="true">{dish.name.charAt(0).toLocaleUpperCase("vi-VN")}</span>}
      <b className={`ui-badge ${dish.soldOut ? "ui-badge-danger" : "ui-badge-success"} kb-dish-state`}>{dish.soldOut ? "Hết món" : "Đang bán"}</b>
    </span>
    <span className="kb-dish-body">
      <small>{dish.category}</small>
      <strong>{dish.name}</strong>
      <span className="kb-dish-price">{dish.price}</span>
      <span className="kb-dish-hint">{dish.soldOut ? "Bấm để bán lại" : "Bấm để báo hết"}</span>
    </span>
  </>;
}

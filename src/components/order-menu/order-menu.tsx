"use client";

import Image from "next/image";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { OrderMenuCategory, OrderMenuDish, OrderMenuOptionGroup } from "@/lib/order-menu";

/*
 * Menu browsing, option picking and the cart, shared by the table QR page (/ban/[token]) and by staff
 * taking an order (/dashboard/take-order). Styles: src/app/(storefront)/ban/[token]/dine-in.css.
 */

export const MAX_LINE_QUANTITY = 20; // create_guest_order: quantity 1–20 per line
export const MAX_LINES = 30; // and at most 30 lines per order
export const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;

export type CartLine = { key: string; dishId: string; optionIds: string[]; quantity: number };

export const unitPrice = (dish: OrderMenuDish, optionIds: string[]) =>
  dish.price + dish.groups.flatMap((group) => group.options).filter((option) => optionIds.includes(option.id)).reduce((sum, option) => sum + option.price, 0);

/** Cart state with the same limits the order RPC enforces (lines, quantity per line, stock). */
export function useOrderCart(dishes: OrderMenuDish[]) {
  const dishById = useMemo(() => new Map(dishes.map((dish) => [dish.id, dish])), [dishes]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const inCart = (dishId: string) => cart.filter((line) => line.dishId === dishId).reduce((sum, line) => sum + line.quantity, 0);
  const roomFor = (dish: OrderMenuDish) => dish.stock === null ? Infinity : Math.max(0, dish.stock - inCart(dish.id));
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const total = cart.reduce((sum, line) => { const dish = dishById.get(line.dishId); return dish ? sum + unitPrice(dish, line.optionIds) * line.quantity : sum; }, 0);

  function add(dish: OrderMenuDish, optionIds: string[], quantity: number) {
    const sorted = [...optionIds].sort();
    const key = `${dish.id}:${sorted.join(",")}`;
    setCart((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing) return current.map((line) => line.key === key ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, line.quantity + quantity) } : line);
      if (current.length >= MAX_LINES) return current;
      return [...current, { key, dishId: dish.id, optionIds: sorted, quantity }];
    });
  }

  function change(key: string, delta: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.key !== key) return [line];
      const dish = dishById.get(line.dishId);
      const quantity = line.quantity + delta;
      if (quantity <= 0) return [];
      if (delta > 0 && (quantity > MAX_LINE_QUANTITY || (dish && roomFor(dish) <= 0))) return [line];
      return [{ ...line, quantity }];
    }));
  }

  const items = () => cart.map((line) => ({ product_id: line.dishId, quantity: line.quantity, option_ids: line.optionIds }));
  return { cart, setCart, dishById, inCart, roomFor, count, total, add, change, items };
}

/** Search, category tiles and the dish list; `onChoose` adds a dish or opens its options. */
export function MenuBrowser({ dishes, categories, disabled, inCart, roomFor, onChoose, anchorId = "dine-in-menu" }: {
  dishes: OrderMenuDish[]; categories: OrderMenuCategory[]; disabled: boolean;
  inCart: (dishId: string) => number; roomFor: (dish: OrderMenuDish) => number;
  onChoose: (dish: OrderMenuDish) => void; anchorId?: string;
}) {
  const [search, setSearch] = useState("");
  /** Category shown alone; null shows the whole menu. */
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const term = search.trim().toLocaleLowerCase("vi");
  const shown = term ? dishes.filter((dish) => `${dish.name} ${dish.description}`.toLocaleLowerCase("vi").includes(term)) : dishes;

  return <>
    <div id={anchorId} className="dine-in-toolbar">
      <label className="dine-in-search">
        <span aria-hidden="true">⌕</span>
        <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Tìm món…" aria-label="Tìm món" />
      </label>
      {categories.length > 0 && !term && <nav className="dine-in-categories" aria-label="Danh mục món">
        <button type="button" aria-pressed={activeCategory === null} onClick={() => setActiveCategory(null)}>
          <span className="dine-in-category-image" aria-hidden="true">🍽</span>
          <span className="dine-in-category-name">Tất cả</span><small>{dishes.length} món</small>
        </button>
        {categories.map((category) => {
          const count = dishes.filter((dish) => (dish.categoryId ?? "") === category.id).length;
          return <button type="button" key={category.id || "other"} aria-pressed={activeCategory === category.id}
            onClick={() => { setActiveCategory(category.id); document.getElementById(anchorId)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
            <span className="dine-in-category-image" aria-hidden="true">{category.image ? <Image src={category.image} alt="" fill sizes="56px" unoptimized /> : "🍲"}</span>
            <span className="dine-in-category-name">{category.name}</span><small>{count} món</small>
          </button>;
        })}
      </nav>}
    </div>

    {dishes.length === 0 && <p className="dine-in-empty">Quán chưa có món nào trên thực đơn.</p>}
    {term && shown.length === 0 && <p className="dine-in-empty">Không tìm thấy món “{search.trim()}”.</p>}
    {(term ? [{ id: "__search", name: `Kết quả cho “${search.trim()}”`, image: null }] : categories.filter((category) => activeCategory === null || category.id === activeCategory)).map((category) => {
      const list = category.id === "__search" ? shown : shown.filter((dish) => (dish.categoryId ?? "") === category.id);
      if (!list.length) return null;
      return <section key={category.id || "other"} id={`dm-${category.id || "khac"}`} className="dine-in-section">
        <h2>{category.name} <small>{list.length} món</small></h2>
        <ul>
          {list.map((dish) => {
            const soldOut = dish.stock !== null && dish.stock <= 0;
            const full = roomFor(dish) <= 0;
            const count = inCart(dish.id);
            return <li key={dish.id} className="dine-in-dish" data-sold-out={soldOut || undefined} data-in-cart={count > 0 || undefined}>
              <div className="dine-in-dish-image">
                {dish.image ? <Image src={dish.image} alt="" fill sizes="(max-width: 700px) 112px, 160px" unoptimized /> : <span aria-hidden="true">🍲</span>}
                {dish.originalPrice !== null && <span className="dine-in-sale">Giảm giá</span>}
                {count > 0 && <span className="dine-in-count" aria-label={`${count} trong giỏ`}>{count}</span>}
              </div>
              <div className="dine-in-dish-body">
                <h3>{dish.name}</h3>
                {dish.description && <p>{dish.description}</p>}
                <div className="dine-in-dish-foot">
                  <span className="dine-in-price">{dish.groups.length > 0 && <small>Từ </small>}{money(dish.price)}{dish.originalPrice !== null && <s>{money(dish.originalPrice)}</s>}</span>
                  {soldOut ? <span className="dine-in-soldout">Hết món</span>
                    : <button type="button" className="dine-in-add" disabled={disabled || full} aria-label={`Thêm ${dish.name}`}
                        onClick={() => onChoose(dish)}><span aria-hidden="true">+</span>{dish.groups.length > 0 ? "Chọn" : "Thêm"}</button>}
                </div>
              </div>
            </li>;
          })}
        </ul>
      </section>;
    })}
  </>;
}

/** Cart lines with − / + steppers. */
export function CartLines({ cart, dishById, roomFor, change }: {
  cart: CartLine[]; dishById: Map<string, OrderMenuDish>; roomFor: (dish: OrderMenuDish) => number; change: (key: string, delta: number) => void;
}) {
  return <ul className="dine-in-cart-lines">
    {cart.map((line) => {
      const dish = dishById.get(line.dishId);
      if (!dish) return null;
      const chosen = dish.groups.flatMap((group) => group.options).filter((option) => line.optionIds.includes(option.id)).map((option) => option.name);
      return <li key={line.key}>
        <div><b>{dish.name}</b>{chosen.length > 0 && <small>{chosen.join(", ")}</small>}<span>{money(unitPrice(dish, line.optionIds) * line.quantity)}</span></div>
        <div className="dine-in-stepper">
          <button type="button" aria-label={`Bớt ${dish.name}`} onClick={() => change(line.key, -1)}>−</button>
          <output>{line.quantity}</output>
          <button type="button" aria-label={`Thêm ${dish.name}`} disabled={line.quantity >= MAX_LINE_QUANTITY || roomFor(dish) <= 0} onClick={() => change(line.key, 1)}>+</button>
        </div>
      </li>;
    })}
  </ul>;
}

/** Bottom sheet on a <dialog>: focus stays inside; Esc and the backdrop close it. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => { if (element?.open) element.close(); };
  }, []);
  return (
    <dialog ref={dialog} className="dine-in-sheet" aria-label={title}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === dialog.current) onClose(); }}>
      <div className="dine-in-sheet-body">
        <div className="dine-in-sheet-head"><h2>{title}</h2><button type="button" aria-label="Đóng" onClick={onClose}>×</button></div>
        {children}
      </div>
    </dialog>
  );
}

export function OptionSheet({ dish, room, onClose, onAdd }: {
  dish: OrderMenuDish; room: number; onClose: () => void; onAdd: (optionIds: string[], quantity: number) => void;
}) {
  // Single-choice required groups start on their first option.
  const [selected, setSelected] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(dish.groups.map((group) => [group.id, group.mode === "single" && group.min > 0 && group.options[0] ? [group.options[0].id] : []])));
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");
  const optionIds = Object.values(selected).flat();
  const limit = Math.min(MAX_LINE_QUANTITY, room);

  function choose(group: OrderMenuOptionGroup, optionId: string) {
    setMessage("");
    setSelected((current) => {
      const values = current[group.id] ?? [];
      if (group.mode === "single") return { ...current, [group.id]: values.includes(optionId) && group.min === 0 ? [] : [optionId] };
      if (values.includes(optionId)) return { ...current, [group.id]: values.filter((value) => value !== optionId) };
      return values.length >= group.max ? current : { ...current, [group.id]: [...values, optionId] };
    });
  }

  function confirm() {
    const wrong = dish.groups.find((group) => { const count = selected[group.id]?.length ?? 0; return count < group.min || count > group.max; });
    if (wrong) { setMessage(`Hãy chọn đúng số lựa chọn cho “${wrong.name}”.`); return; }
    onAdd(optionIds, quantity);
  }

  return (
    <Sheet title={dish.name} onClose={onClose}>
      {dish.description && <p className="dine-in-sheet-text">{dish.description}</p>}
      {dish.groups.map((group) => {
        const hint = group.min === group.max ? `Chọn ${group.max}` : group.min > 0 ? `Chọn ${group.min}–${group.max}` : `Tối đa ${group.max}`;
        return <fieldset key={group.id} className="dine-in-group">
          <legend>{group.name}<small data-required={group.min > 0 || undefined}>{group.min > 0 ? "Bắt buộc · " : ""}{hint}</small></legend>
          {group.options.map((option) => {
            const checked = (selected[group.id] ?? []).includes(option.id);
            return <label key={option.id} className="dine-in-option" data-checked={checked || undefined}>
              <input type={group.mode === "single" ? "radio" : "checkbox"} name={group.id} checked={checked} onChange={() => choose(group, option.id)}
                onClick={() => { if (group.mode === "single" && checked && group.min === 0) choose(group, option.id); }} />
              <span>{option.name}</span>{option.price > 0 && <small>+{money(option.price)}</small>}
            </label>;
          })}
        </fieldset>;
      })}
      {message && <p className="dine-in-error" role="alert">{message}</p>}
      <div className="dine-in-option-foot">
        <div className="dine-in-stepper">
          <button type="button" aria-label="Giảm số lượng" disabled={quantity <= 1} onClick={() => setQuantity((value) => Math.max(1, value - 1))}>−</button>
          <output>{quantity}</output>
          <button type="button" aria-label="Tăng số lượng" disabled={quantity >= limit} onClick={() => setQuantity((value) => Math.min(limit, value + 1))}>+</button>
        </div>
        <button type="button" className="dine-in-primary" disabled={limit <= 0} onClick={confirm}>Thêm · {money(unitPrice(dish, optionIds) * quantity)}</button>
      </div>
    </Sheet>
  );
}

"use client";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";
import { saveMenuOrder } from "../../actions";

type Category = { id: string; name: string; hidden: boolean };
type Dish = { id: string; name: string; categoryId: string | null; status: string; image: string | null };

/** Dishes without a category are kept under this key. */
const none = "";
const statusLabels: Record<string, string> = { draft: "Nháp", archived: "Đã ẩn" };

function moved<T>(list: T[], index: number, step: number) {
  const target = index + step;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

function groupDishes(categories: Category[], products: Dish[]) {
  const known = new Set(categories.map((category) => category.id));
  const groups: Record<string, string[]> = { [none]: [] };
  for (const category of categories) groups[category.id] = [];
  for (const product of products) groups[product.categoryId && known.has(product.categoryId) ? product.categoryId : none].push(product.id);
  return groups;
}

function SaveButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button type="submit" className="mo-save" disabled={disabled || pending}>{pending ? "Đang lưu…" : "Lưu thứ tự"}</button>;
}

function MoveButtons({ label, index, count, onMove }: { label: string; index: number; count: number; onMove: (step: number) => void }) {
  return <span className="mo-move">
    <button type="button" onClick={() => onMove(-1)} disabled={index === 0} aria-label={`Đưa ${label} lên trên`} title="Lên trên">↑</button>
    <button type="button" onClick={() => onMove(1)} disabled={index === count - 1} aria-label={`Đưa ${label} xuống dưới`} title="Xuống dưới">↓</button>
  </span>;
}

/** Arrange categories and the dishes in each category; everything is saved together with one button. */
export default function MenuOrderEditor({ noun, categories, products }: { noun: string; categories: Category[]; products: Dish[] }) {
  const initial = useMemo(() => ({ categories: categories.map((category) => category.id), dishes: groupDishes(categories, products) }), [categories, products]);
  const [categoryOrder, setCategoryOrder] = useState(initial.categories);
  const [dishOrder, setDishOrder] = useState(initial.dishes);
  const [selected, setSelected] = useState(categories[0]?.id ?? none);
  const categoryById = useMemo(() => new Map(categories.map((category) => [category.id, category])), [categories]);
  const dishById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);
  const dirty = JSON.stringify([categoryOrder, dishOrder]) !== JSON.stringify([initial.categories, initial.dishes]);

  // Leaving with unsaved changes asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const groups = [...categoryOrder, ...(dishOrder[none].length ? [none] : [])];
  const selectedDishes = dishOrder[selected] ?? [];
  const selectedName = selected === none ? "Chưa phân loại" : categoryById.get(selected)?.name ?? "";

  if (!categories.length && !products.length) {
    return <p className="mo-empty">Thực đơn chưa có danh mục hay {noun} nào để sắp xếp.</p>;
  }

  return (
    <form action={saveMenuOrder} className="mo-editor">
      {categoryOrder.map((id) => <input key={id} type="hidden" name="category_id" value={id} />)}
      {groups.flatMap((group) => dishOrder[group]).map((id) => <input key={id} type="hidden" name="product_id" value={id} />)}

      <section className="mo-panel" aria-labelledby="mo-categories">
        <h2 id="mo-categories">Danh mục</h2>
        {categoryOrder.length ? <ol className="mo-list">
          {categoryOrder.map((id, index) => {
            const category = categoryById.get(id)!;
            return <li key={id} className={selected === id ? "is-selected" : undefined}>
              <button type="button" className="mo-pick" onClick={() => setSelected(id)} aria-pressed={selected === id}>
                <span className="mo-index">{index + 1}</span>
                <span className="mo-name">{category.name}{category.hidden && <small> · đang ẩn</small>}</span>
                <span className="mo-count">{dishOrder[id].length} {noun}</span>
              </button>
              <MoveButtons label={`danh mục ${category.name}`} index={index} count={categoryOrder.length} onMove={(step) => setCategoryOrder((list) => moved(list, index, step))} />
            </li>;
          })}
        </ol> : <p className="mo-hint">Chưa có danh mục nào.</p>}
        {dishOrder[none].length > 0 && <button type="button" className={`mo-pick mo-uncategorized${selected === none ? " is-selected" : ""}`} onClick={() => setSelected(none)} aria-pressed={selected === none}>
          <span className="mo-name">Chưa phân loại</span>
          <span className="mo-count">{dishOrder[none].length} {noun}</span>
        </button>}
      </section>

      <section className="mo-panel" aria-labelledby="mo-dishes">
        <h2 id="mo-dishes">{noun === "món" ? "Món" : "Sản phẩm"} trong “{selectedName}”</h2>
        {selectedDishes.length ? <ol className="mo-list">
          {selectedDishes.map((id, index) => {
            const dish = dishById.get(id)!;
            return <li key={id}>
              <span className="mo-dish">
                <span className="mo-index">{index + 1}</span>
                {dish.image ? <Image src={dish.image} width={36} height={36} alt="" unoptimized /> : <span className="mo-thumb" aria-hidden="true">{dish.name.trim().charAt(0).toLocaleUpperCase("vi-VN")}</span>}
                <span className="mo-name">{dish.name}{statusLabels[dish.status] && <small className="mo-status">{statusLabels[dish.status]}</small>}</span>
              </span>
              <MoveButtons label={dish.name} index={index} count={selectedDishes.length}
                onMove={(step) => setDishOrder((groupsNow) => ({ ...groupsNow, [selected]: moved(groupsNow[selected], index, step) }))} />
            </li>;
          })}
        </ol> : <p className="mo-hint">Danh mục này chưa có {noun} nào.</p>}
      </section>

      <div className="mo-bar" role="status">
        <span>{dirty ? "Bạn có thay đổi chưa lưu." : "Thứ tự đang giống thực đơn hiện tại."}</span>
        <button type="button" className="mo-reset" disabled={!dirty} onClick={() => { setCategoryOrder(initial.categories); setDishOrder(initial.dishes); }}>Hoàn tác</button>
        <SaveButton disabled={!dirty} />
      </div>
    </form>
  );
}

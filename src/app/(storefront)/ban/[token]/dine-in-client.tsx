"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";

export type DineInCategory = { id: string; name: string; image: string | null };
export type DineInOption = { id: string; name: string; price: number };
export type DineInOptionGroup = { id: string; name: string; mode: "single" | "multiple"; min: number; max: number; options: DineInOption[] };
export type DineInDish = {
  id: string; name: string; description: string; price: number; originalPrice: number | null;
  /** "" groups dishes without an active category under "Món khác". */
  categoryId: string | null; image: string; stock: number | null; groups: DineInOptionGroup[];
};
type CartLine = { key: string; dishId: string; optionIds: string[]; quantity: number };
type Round = {
  public_code: string; status: string; payment_status: string; total_vnd: number; created_at: string;
  items: { name: string; quantity: number; unit_price_vnd: number }[];
};

const MAX_LINE_QUANTITY = 20; // create_guest_order: quantity 1–20 per line
const MAX_LINES = 30; // and at most 30 lines per order
const statusLabels: Record<string, string> = {
  pending: "Chờ quán xác nhận", confirmed: "Quán đã nhận", preparing: "Đang làm món", ready: "Sắp mang ra",
  completed: "Đã phục vụ", cancelled: "Quán đã hủy", rejected: "Quán đã từ chối",
};
const money = (value: number) => `${value.toLocaleString("vi-VN")}₫`;

/** Customer page behind a table QR code: menu, cart, "send to the kitchen" and this device's rounds. */
export default function DineInClient({ token, storeName, logoUrl, bannerUrl, address, tableName, tableArea, acceptsOrders, categories, dishes }: {
  token: string; storeName: string; logoUrl: string | null; bannerUrl: string | null; address: string | null; tableName: string; tableArea: string;
  acceptsOrders: boolean; categories: DineInCategory[]; dishes: DineInDish[];
}) {
  const supabase = useMemo(() => createClient(), []);
  const cartKey = `growdesk-dine-in-cart:${token}`;
  const roundsKey = `growdesk-dine-in-orders:${token}`;
  const dishById = useMemo(() => new Map(dishes.map((dish) => [dish.id, dish])), [dishes]);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [picking, setPicking] = useState<DineInDish | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [rounds, setRounds] = useState<Round[]>([]);
  const [roundsOpen, setRoundsOpen] = useState(false);
  const [search, setSearch] = useState("");
  /** Category shown alone; null shows the whole menu. */
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const sendingRef = useRef(false);

  // The cart survives a reload on this device (sessionStorage), dropping dishes that left the menu.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(cartKey) ?? "[]") as CartLine[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring browser-only state after hydration
      if (Array.isArray(saved)) setCart(saved.filter((line) => dishById.has(line.dishId) && line.quantity >= 1 && line.quantity <= MAX_LINE_QUANTITY));
    } catch { /* A broken saved cart is ignored. */ }
  }, [cartKey, dishById]);
  useEffect(() => { try { sessionStorage.setItem(cartKey, JSON.stringify(cart)); } catch { /* Private mode. */ } }, [cart, cartKey]);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3500); return () => window.clearTimeout(timer); }, [toast]);

  /** Codes of rounds sent from this device in the last 24 hours (the server keeps the same window). */
  const savedCodes = useCallback(() => {
    try {
      const list = JSON.parse(localStorage.getItem(roundsKey) ?? "[]") as { code: string; at: number }[];
      return Array.isArray(list) ? list.filter((entry) => Date.now() - entry.at < 24 * 3600 * 1000).slice(-30) : [];
    } catch { return []; }
  }, [roundsKey]);

  const refreshRounds = useCallback(async () => {
    const codes = savedCodes().map((entry) => entry.code);
    if (!codes.length) { setRounds([]); return; }
    const { data } = await supabase.rpc("track_dine_in_orders", { p_token: token, p_codes: codes });
    if (Array.isArray(data)) setRounds(data as Round[]);
  }, [savedCodes, supabase, token]);

  // Rounds refresh every 15 seconds while the page is visible.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load of this device's rounds
    void refreshRounds();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void refreshRounds(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refreshRounds]);

  const unitPrice = (dish: DineInDish, optionIds: string[]) =>
    dish.price + dish.groups.flatMap((group) => group.options).filter((option) => optionIds.includes(option.id)).reduce((sum, option) => sum + option.price, 0);
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cart.reduce((sum, line) => { const dish = dishById.get(line.dishId); return dish ? sum + unitPrice(dish, line.optionIds) * line.quantity : sum; }, 0);
  const inCart = (dishId: string) => cart.filter((line) => line.dishId === dishId).reduce((sum, line) => sum + line.quantity, 0);
  const roomFor = (dish: DineInDish) => dish.stock === null ? Infinity : Math.max(0, dish.stock - inCart(dish.id));

  function addToCart(dish: DineInDish, optionIds: string[], quantity: number) {
    const sorted = [...optionIds].sort();
    const key = `${dish.id}:${sorted.join(",")}`;
    setCart((current) => {
      const existing = current.find((line) => line.key === key);
      if (existing) return current.map((line) => line.key === key ? { ...line, quantity: Math.min(MAX_LINE_QUANTITY, line.quantity + quantity) } : line);
      if (current.length >= MAX_LINES) return current;
      return [...current, { key, dishId: dish.id, optionIds: sorted, quantity }];
    });
    setToast(`Đã thêm ${quantity} × ${dish.name}`);
  }

  function changeLine(key: string, delta: number) {
    setCart((current) => current.flatMap((line) => {
      if (line.key !== key) return [line];
      const dish = dishById.get(line.dishId);
      const quantity = line.quantity + delta;
      if (quantity <= 0) return [];
      if (delta > 0 && (quantity > MAX_LINE_QUANTITY || (dish && roomFor(dish) <= 0))) return [line];
      return [{ ...line, quantity }];
    }));
  }

  async function send() {
    if (sendingRef.current || cart.length === 0) return;
    sendingRef.current = true;
    setSending(true);
    setError("");
    try {
      const items = cart.map((line) => ({ product_id: line.dishId, quantity: line.quantity, option_ids: line.optionIds }));
      const { data, error: rpcError } = await supabase.rpc("create_dine_in_order", {
        p_token: token, p_customer_name: name.trim(), p_customer_note: note.trim(), p_items: items,
      });
      if (rpcError || !data?.public_code) {
        const detail = rpcError?.message.toLowerCase() ?? "";
        setError(detail.includes("outside order hours") ? "Quán đang ngoài giờ nhận món. Bạn vui lòng gọi nhân viên."
          : detail.includes("too many pending") ? "Bàn đang có nhiều lần gọi chờ quán xác nhận. Bạn đợi quán xác nhận rồi gọi thêm nhé."
          : detail.includes("out of stock") ? "Một món vừa hết. Hãy bớt hoặc xóa món đó khỏi giỏ rồi gửi lại."
          : detail.includes("product option") || detail.includes("product is unavailable") ? "Thực đơn vừa thay đổi. Hãy xóa món bị đổi khỏi giỏ, chọn lại rồi gửi."
          : detail.includes("table is unavailable") || detail.includes("store is unavailable") || detail.includes("store_plan_expired") || detail.includes("store_monthly_order_limit")
            ? "Quán đang tạm dừng nhận gọi món tại bàn. Bạn vui lòng gọi nhân viên."
            : "Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.");
        return;
      }
      try { localStorage.setItem(roundsKey, JSON.stringify([...savedCodes(), { code: String(data.public_code), at: Date.now() }])); } catch { /* Private mode. */ }
      setCart([]);
      setNote("");
      setCartOpen(false);
      setToast("Đã gửi món. Quán sẽ xác nhận ngay.");
      await refreshRounds();
      setRoundsOpen(true);
    } catch {
      setError("Chưa gửi được món. Hãy kiểm tra kết nối rồi thử lại.");
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const liveRounds = rounds.filter((round) => !["cancelled", "rejected"].includes(round.status));
  const orderedTotal = liveRounds.reduce((sum, round) => sum + Number(round.total_vnd), 0);

  const term = search.trim().toLocaleLowerCase("vi");
  const shown = term ? dishes.filter((dish) => `${dish.name} ${dish.description}`.toLocaleLowerCase("vi").includes(term)) : dishes;

  return (
    <main className="dine-in-page">
      <header className="dine-in-topbar">
        <div className="dine-in-brand">
          {logoUrl ? <Image src={logoUrl} alt="" width={36} height={36} unoptimized /> : <span aria-hidden="true">🍽</span>}
          <strong>{storeName}</strong>
        </div>
        <div className="dine-in-table" aria-label={`Bạn đang ngồi ${tableName}`}><span aria-hidden="true">🪑</span><b>{tableName}</b></div>
      </header>

      <section className="dine-in-hero" style={bannerUrl ? { backgroundImage: `linear-gradient(180deg, #1f1a1499, #1f1a14e6), url("${bannerUrl.replace(/"/g, "%22")}")` } : undefined}>
        <span className="dine-in-hero-kicker">Gọi món tại bàn</span>
        <h1>Chào bạn, {tableName}{tableArea ? ` · ${tableArea}` : ""}!</h1>
        <p>{address ? `${storeName} · ${address}` : `Thực đơn của ${storeName}`}</p>
        <ol className="dine-in-steps" aria-label="Cách gọi món">
          <li><b>1</b>Chọn món</li>
          <li><b>2</b>Gửi cho bếp</li>
          <li><b>3</b>Trả tiền tại quầy</li>
        </ol>
      </section>

      {!acceptsOrders && <p className="dine-in-notice" role="status">Quán đang tạm dừng nhận món qua mã QR. Bạn vẫn xem được thực đơn, vui lòng gọi nhân viên để gọi món.</p>}

      <div id="dine-in-menu" className="dine-in-toolbar">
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
              onClick={() => { setActiveCategory(category.id); document.getElementById("dine-in-menu")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}>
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
                      : <button type="button" className="dine-in-add" disabled={!acceptsOrders || full} aria-label={`Thêm ${dish.name}`}
                          onClick={() => dish.groups.length > 0 ? setPicking(dish) : addToCart(dish, [], 1)}><span aria-hidden="true">+</span>{dish.groups.length > 0 ? "Chọn" : "Thêm"}</button>}
                  </div>
                </div>
              </li>;
            })}
          </ul>
        </section>;
      })}

      <div className="dine-in-dock">
        {rounds.length > 0 && <button type="button" className="dine-in-rounds-button" onClick={() => { void refreshRounds(); setRoundsOpen(true); }}>
          <span aria-hidden="true">🧾</span> Món đã gọi <b>{liveRounds.length}</b>
        </button>}
        {cartCount > 0 && <button type="button" className="dine-in-cart-button" onClick={() => setCartOpen(true)}>
          <span className="dine-in-cart-count">{cartCount}</span><span>Xem giỏ món</span><b>{money(cartTotal)}</b>
        </button>}
      </div>

      {toast && <p className="dine-in-toast" role="status">{toast}</p>}

      {picking && <OptionSheet dish={picking} room={roomFor(picking)} unitPrice={unitPrice} onClose={() => setPicking(null)}
        onAdd={(optionIds, quantity) => { addToCart(picking, optionIds, quantity); setPicking(null); }} />}

      {cartOpen && <Sheet title={`Giỏ món · ${tableName}`} onClose={() => !sending && setCartOpen(false)}>
        {cart.length === 0 ? <p className="dine-in-empty">Giỏ đang trống.</p> : <>
          <ul className="dine-in-cart-lines">
            {cart.map((line) => {
              const dish = dishById.get(line.dishId);
              if (!dish) return null;
              const chosen = dish.groups.flatMap((group) => group.options).filter((option) => line.optionIds.includes(option.id)).map((option) => option.name);
              return <li key={line.key}>
                <div><b>{dish.name}</b>{chosen.length > 0 && <small>{chosen.join(", ")}</small>}<span>{money(unitPrice(dish, line.optionIds) * line.quantity)}</span></div>
                <div className="dine-in-stepper">
                  <button type="button" aria-label={`Bớt ${dish.name}`} onClick={() => changeLine(line.key, -1)}>−</button>
                  <output>{line.quantity}</output>
                  <button type="button" aria-label={`Thêm ${dish.name}`} disabled={line.quantity >= MAX_LINE_QUANTITY || roomFor(dish) <= 0} onClick={() => changeLine(line.key, 1)}>+</button>
                </div>
              </li>;
            })}
          </ul>
          <label className="dine-in-field">Tên của bạn <small>(không bắt buộc)</small><input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} placeholder="Để quán gọi khi mang món" autoComplete="given-name" /></label>
          <label className="dine-in-field">Ghi chú cho bếp<textarea value={note} maxLength={300} rows={2} onChange={(event) => setNote(event.target.value)} placeholder="Ví dụ: ít cay, không hành" /></label>
          {error && <p className="dine-in-error" role="alert">{error}</p>}
          <div className="dine-in-sheet-total"><span>Tạm tính</span><b>{money(cartTotal)}</b></div>
          <button type="button" className="dine-in-primary" disabled={sending || !acceptsOrders} onClick={() => void send()}>{sending ? "Đang gửi…" : "Gửi món cho bếp"}</button>
          <p className="dine-in-hint">Thanh toán tại quầy khi bạn ra về. Bạn có thể gọi thêm món bất cứ lúc nào.</p>
        </>}
      </Sheet>}

      {roundsOpen && <Sheet title="Món đã gọi" onClose={() => setRoundsOpen(false)}>
        {rounds.length === 0 ? <p className="dine-in-empty">Chưa có lần gọi nào từ điện thoại này.</p> : <>
          <ol className="dine-in-rounds">
            {[...rounds].reverse().map((round, index) => <li key={round.public_code} data-status={round.status}>
              <div className="dine-in-round-head"><b>Lần gọi {rounds.length - index}</b><span className="dine-in-round-status">{statusLabels[round.status] ?? round.status}</span></div>
              <ul>{round.items.map((item, itemIndex) => <li key={itemIndex}><span>{item.quantity} × {item.name}</span><span>{money(item.unit_price_vnd * item.quantity)}</span></li>)}</ul>
              <small>{new Date(round.created_at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · Mã {round.public_code}</small>
            </li>)}
          </ol>
          <div className="dine-in-sheet-total"><span>Tổng đã gọi</span><b>{money(orderedTotal)}</b></div>
          <p className="dine-in-hint">{liveRounds.every((round) => round.payment_status === "paid") && liveRounds.length > 0 ? "Bàn đã thanh toán. Cảm ơn bạn!" : "Thanh toán tại quầy khi bạn ra về."}</p>
        </>}
      </Sheet>}
    </main>
  );
}

/** Bottom sheet on a <dialog>: focus stays inside; Esc and the backdrop close it. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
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

function OptionSheet({ dish, room, unitPrice, onClose, onAdd }: {
  dish: DineInDish; room: number; unitPrice: (dish: DineInDish, optionIds: string[]) => number;
  onClose: () => void; onAdd: (optionIds: string[], quantity: number) => void;
}) {
  // Single-choice required groups start on their first option.
  const [selected, setSelected] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(dish.groups.map((group) => [group.id, group.mode === "single" && group.min > 0 && group.options[0] ? [group.options[0].id] : []])));
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");
  const optionIds = Object.values(selected).flat();
  const limit = Math.min(MAX_LINE_QUANTITY, room);

  function choose(group: DineInOptionGroup, optionId: string) {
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

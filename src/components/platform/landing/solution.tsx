"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../landing-icons";
import DishArt from "./dish-art";
import { useBeat } from "./live-shop";
import { demoDishes, demoOrders, todayOrders, todayRevenue, vnd } from "./mock-data";
import { Money, PhoneSignals, Status } from "./mock-screens";

type Items = [name: string, count: number][];
/** The one order all three screens share. */
const table = { place: "Bàn 5", items: [["Phở bò", 2], ["Trà chanh", 2]] as Items, total: 160_000 };
/** Where it is: 0 being taken, 1 waiting in the kitchen, 2 being cooked, 3 paid. At rest the page shows 2, when all three have it. */
type Phase = 0 | 1 | 2 | 3;

function Counter({ phase }: { phase: Phase }) {
  return <>
    <header><b>Gọi món</b><span>{table.place}</span></header>
    <div className="ld-counter">
      <ul>{demoDishes.map(({ name, art, price }) => {
        const picked = table.items.find(([item]) => item === name)?.[1];
        return <li key={name} data-picked={Boolean(picked)}><DishArt name={art} /><b>{name}</b><small>{vnd(price)}</small>{picked && <em>{picked}</em>}</li>;
      })}</ul>
      <div className="ld-bill">
        <b>Giỏ món</b>
        {table.items.map(([name, count]) => <p key={name}><span>{name}</span><b>x {count}</b></p>)}
        <p><span>Tạm tính</span><b>{vnd(table.total)}</b></p>
        <span className="mk-btn" key={phase} data-tone={phase === 0 ? "main" : phase === 3 ? "done" : "sent"}>{phase > 0 && <Icon name="check" />}{phase === 0 ? "Gửi bếp" : phase === 3 ? "Đã thu tiền" : "Đã gửi bếp"}</span>
      </div>
    </div>
  </>;
}

const tickets: { place: string; wait: string; items: Items; cooking: boolean }[] = [
  { place: "Mang về", wait: "8 phút", items: [["Bún thịt nướng", 2], ["Trà chanh", 1]], cooking: false },
  { place: "Bàn 2", wait: "10 phút", items: [["Phở bò", 3]], cooking: true },
];
/** Leaves the kitchen when the shared order gets there, so one column is always full. */
const other = { place: "Bàn 1", wait: "7 phút", items: [["Cơm gà", 1]] as Items, cooking: true };

function Kitchen({ phase }: { phase: Phase }) {
  const here = phase === 1 || phase === 2;
  const all = [...tickets, ...(phase === 2 ? [] : [other]), ...(here ? [{ place: table.place, wait: phase === 1 ? "1 phút" : "4 phút", items: table.items, cooking: phase === 2 }] : [])];
  const totals = new Map<string, number>();
  for (const { items } of all) for (const [name, count] of items) totals.set(name, (totals.get(name) ?? 0) + count);
  return <>
    <header><b>Màn hình bếp</b><span>{all.length} đơn</span></header>
    <div className="mk-totals"><span>Cần làm</span>{[...totals].map(([name, count]) => <b key={name}>{name} x {count}</b>)}</div>
    <div className="mk-kitchen">{([["Chờ làm", "Bắt đầu làm", false], ["Đang làm", "Món đã xong", true]] as const).map(([title, action, cooking]) => {
      const mine = all.filter((ticket) => ticket.cooking === cooking);
      return <section key={title}>
        <div className="mk-board-head"><b>{title}</b><i>{mine.length}</i></div>
        {mine.map(({ place, wait, items }) => <article key={place} data-shared={place === table.place || undefined}>
          <header><b>{place}</b><time>{wait}</time></header>
          <ul>{items.map(([name, count]) => <li key={name}>{name} <b>x {count}</b></li>)}</ul>
          <span className="mk-btn" data-tone={cooking ? "done" : "main"}>{action}</span>
        </article>)}
      </section>;
    })}</div>
  </>;
}

function Owner({ phase }: { phase: Phase }) {
  const paid = phase === 3;
  const rows = demoOrders.slice(0, 3).map(({ code, customer, total }) => ({ name: code, note: customer, total, status: "", shared: false }));
  if (phase > 0) rows.splice(0, 0, { name: table.place, note: "4 phần", total: table.total, status: paid ? "Hoàn thành" : "Đang chuẩn bị", shared: true });
  return <>
    <div className="mk-phone-status"><b>11:46</b><i /><PhoneSignals /></div>
    <header><b>Quán Mẫu</b><Icon name="bell" /></header>
    <div className="ld-owner-today"><span>Doanh thu hôm nay</span><strong><Money amount={todayRevenue + (paid ? table.total : 0)} /></strong><small>{todayOrders + (paid ? 1 : 0)} đơn hoàn tất</small></div>
    <b>Đơn gần đây</b>
    <ul className="ld-owner-orders">{rows.slice(0, 3).map(({ name, note, total, status, shared }) => <li key={name} data-shared={shared || undefined}>
      <b>{name}</b><b>{vnd(total)}</b><small>{note}</small>{status ? <Status value={status} /> : <small>Đang mở</small>}</li>)}</ul>
  </>;
}

const roles: { name: string; device: "tablet" | "display" | "phone"; text: string; screen: (phase: Phase) => ReactNode }[] = [
  { name: "Quầy", device: "tablet", text: "Chọn bàn, chọn món, gửi đi. Khách ăn xong thì thu tiền.", screen: (phase) => <Counter phase={phase} /> },
  { name: "Bếp", device: "display", text: "Món hiện ngay trên màn hình, không cần chạy phiếu.", screen: (phase) => <Kitchen phase={phase} /> },
  { name: "Chủ quán", device: "phone", text: "Ở đâu cũng thấy đơn và doanh thu.", screen: (phase) => <Owner phase={phase} /> },
];

/**
 * One order walks through the three screens of the shop: taken at the counter, cooked, then counted for the owner.
 * The screens come up one after another, each when the order gets there; on narrow pages each as it is scrolled to.
 * Without motion, or when the section is already on screen, all three stand there from the start.
 */
export default function Solution() {
  const root = useRef<HTMLElement>(null);
  const [phase, setPhase] = useState<Phase>(2);
  const [shown, setShown] = useState(roles.length);
  /** The walk of the order waits for the screens: 2 while they come up, 1 for the beat that follows at any moment after. */
  const hold = useRef(0);
  useBeat(root, 2600, () => {
    if (hold.current) { if (hold.current === 1) hold.current = 0; return; }
    setPhase((now) => ((now + 1) % 4) as Phase);
  });

  useEffect(() => {
    const list = root.current?.querySelector(".ld-roles");
    if (!list || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timers: number[] = [];
    const inTurn = window.matchMedia("(min-width: 961px)").matches;
    const screens = [...list.children];
    let first = true;
    const observer = new IntersectionObserver((entries) => {
      if (first) {
        first = false;
        if (list.getBoundingClientRect().top < window.innerHeight || list.closest("[data-still]")) { observer.disconnect(); return; }
        setShown(0);
        return;
      }
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (!inTurn) { setShown((now) => Math.max(now, screens.indexOf(target) + 1)); continue; }
        if (list.closest("[data-still]")) { setShown(roles.length); continue; }
        hold.current = 2;
        setPhase(0);
        setShown(1);
        timers.push(window.setTimeout(() => { setPhase(1); setShown(2); }, 1300));
        timers.push(window.setTimeout(() => { setPhase(2); setShown(3); hold.current = 1; }, 2600));
      }
    }, { rootMargin: inTurn ? "0px 0px -45% 0px" : "0px 0px -18% 0px" });
    for (const element of inTurn ? [list] : screens) observer.observe(element);
    return () => { observer.disconnect(); timers.forEach((timer) => window.clearTimeout(timer)); };
  }, []);
  const at = [0, 1, 1, 2][phase];
  return <section id="giai-phap" className="ld-solution" ref={root} aria-labelledby="ld-solution-title">
    <div className="landing-container">
      <h2 id="ld-solution-title" data-lines>Mỗi người một màn hình, <span className="ld-accent">chung một đơn.</span></h2>
      <ol className="ld-roles">{roles.map(({ name, device, text, screen }, index) => <li key={name} data-waiting={index >= shown || undefined} data-at={index === at} data-passed={index <= at && index < shown}>
        <div className="ld-role-screen" data-device={device} aria-hidden="true"><div><div className="mk-pane">{screen(phase)}</div></div></div>
        <div className="ld-role"><h3>{name}</h3><p>{text}</p></div>
      </li>)}</ol>
    </div>
  </section>;
}

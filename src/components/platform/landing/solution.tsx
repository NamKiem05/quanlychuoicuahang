"use client";

import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Icon } from "../landing-icons";
import DishArt from "./dish-art";
import { useBeat } from "./live-shop";
import { demoDishes, demoOrders, todayOrders, todayRevenue, vnd } from "./mock-data";
import { Money, PhoneSignals, PhoneTabs, Status } from "./mock-screens";
import { useTurns } from "./use-turns";

type Items = [name: string, count: number][];
/** The one order all three screens share. */
const table = { place: "Bàn 5", items: [["Phở bò", 2], ["Trà chanh", 2]] as Items, total: 160_000 };
/** Where it is: 0 being taken, 1 waiting in the kitchen, 2 being cooked, 3 paid. */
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
function Kitchen({ phase }: { phase: Phase }) {
  const all = [...tickets, { place: table.place, wait: phase === 1 ? "1 phút" : "4 phút", items: table.items, cooking: phase === 2 }];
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
  const rows = demoOrders.slice(0, 5).map(({ code, customer, total }) => ({ name: code, note: customer, total, status: "", shared: false }));
  if (phase > 0) rows.splice(0, 0, { name: table.place, note: "4 phần", total: table.total, status: paid ? "Hoàn thành" : "Đang chuẩn bị", shared: true });
  return <>
    <header><b>Quán Mẫu</b><Icon name="bell" /></header>
    <div className="ld-owner-today"><span>Doanh thu hôm nay</span><strong><Money amount={todayRevenue + (paid ? table.total : 0)} /></strong><small>{todayOrders + (paid ? 1 : 0)} đơn hoàn tất</small></div>
    <b>Đơn gần đây</b>
    <ul className="ld-owner-orders">{rows.slice(0, 5).map(({ name, note, total, status, shared }) => <li key={name} data-shared={shared || undefined}>
      <b>{name}</b><b>{vnd(total)}</b><small>{note}</small>{status ? <Status value={status} /> : <small>Đang mở</small>}</li>)}</ul>
    <PhoneTabs />
  </>;
}

/** What each person sees, and the moments of the order that play on their screen. */
const roles: { name: string; text: string; beats: Phase[]; screen: (phase: Phase) => ReactNode }[] = [
  { name: "Quầy", text: "Chọn bàn, chọn món, gửi đi. Khách ăn xong thì thu tiền.", beats: [0, 1, 3], screen: (phase) => <Counter phase={phase} /> },
  { name: "Bếp", text: "Món hiện ngay trên màn hình, không cần chạy phiếu.", beats: [1, 2], screen: (phase) => <Kitchen phase={phase} /> },
  { name: "Chủ quán", text: "Ở đâu cũng thấy đơn và doanh thu.", beats: [2, 3], screen: (phase) => <Owner phase={phase} /> },
];
/** The layers of metal between the front and the back, from the back; the middle ones carry the side keys. */
const slabs = [-3.5, -2.5, -1.5, -.5, .5, 1.5, 2.5, 3.5];
/**
 * One phone, three people. The section holds still while the page scrolls: at each third the phone turns once around
 * and comes back with the screen of the next person, and the words beside it change. The screen is swapped while the
 * back of the phone is showing.
 */
export default function Solution() {
  const root = useRef<HTMLElement>(null);
  const { step, shown } = useTurns(root);
  // The beats start over with every new screen.
  const [beat, setBeat] = useState({ of: 0, count: 0 });
  useBeat(root, 2200, () => setBeat((now) => ({ of: shown, count: now.of === shown ? now.count + 1 : 1 })));
  const count = beat.of === shown ? beat.count : 0;

  const { beats, screen } = roles[shown];
  return <section id="giai-phap" className="ld-solution" ref={root} aria-labelledby="ld-solution-title">
    <div className="ld-turn-marks" aria-hidden="true">{roles.map(({ name }) => <i key={name} />)}</div>
    <div className="ld-relay-pin"><div className="landing-container ld-relay">
      <div className="ld-relay-stage" aria-hidden="true" data-reveal><div className="ld-relay-phone" style={{ "--turn": step } as CSSProperties}>
        {slabs.map((z) => <i key={z} data-keys={Math.abs(z) < 2 || undefined} style={{ "--z": z } as CSSProperties} />)}
        <b /><b />
        <div className="ld-relay-back"><Icon name="grow" /></div>
        <div className="ld-relay-front"><div className="mk-pane" key={shown} data-role={shown}>
          <div className="mk-phone-status"><b>11:46</b><i /><PhoneSignals /></div>
          {screen(beats[count % beats.length])}
        </div></div>
      </div></div>
      <div className="ld-relay-copy">
        <h2 id="ld-solution-title" data-lines>Mỗi người một màn hình, <span className="ld-accent">chung một đơn.</span></h2>
        <ol className="ld-roles">{roles.map(({ name, text }, index) => <li className="ld-role" key={name} data-at={index === step}><h3>{name}</h3><p>{text}</p></li>)}</ol>
        <div className="ld-relay-steps" aria-hidden="true">{roles.map(({ name }, index) => <i key={name} data-on={index <= step} />)}</div>
      </div>
    </div></div>
  </section>;
}

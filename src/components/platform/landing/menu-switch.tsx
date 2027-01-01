"use client";

import { useState } from "react";
import { Icon } from "../landing-icons";
import DishArt from "./dish-art";
import { demoDishes, vnd } from "./mock-data";
import { PhoneSignals } from "./mock-screens";

/** Try it: marking a dish sold out in the dashboard changes the shop's website on the guest's phone. Nothing is saved. */
export default function MenuSwitch() {
  const [soldOut, setSoldOut] = useState<string[]>([demoDishes[3].name]);
  const [last, setLast] = useState("");
  const flip = (name: string) => {
    setLast(name);
    setSoldOut((current) => current.includes(name) ? current.filter((item) => item !== name) : [...current, name]);
  };
  return <div className="ld-menu-demo">
    <div className="ld-pad">
      <div className="mk-pane ld-switches" role="group" aria-label="Thử bật, tắt món">
        <header><b>Thực đơn của quán</b><span role="status">{demoDishes.length - soldOut.length} đang bán, {soldOut.length} hết món</span></header>
        {demoDishes.map(({ name, art, price }, index) => {
          const selling = !soldOut.includes(name);
          // The ring on the third switch invites the first tap, then never comes back.
          return <button key={name} type="button" role="switch" aria-checked={selling} aria-label={`Đang bán ${name}`} data-hint={(!last && index === 2) || undefined} onClick={() => flip(name)}>
            <DishArt name={art} /><span><b>{name}</b><small>{vnd(price)}</small></span><em aria-hidden="true">{selling ? "Đang bán" : "Hết món"}</em><i aria-hidden="true" />
          </button>;
        })}
      </div>
    </div>
    <div className="ld-guest-case">
      <div className="ld-guest">
        <div className="ld-guest-head"><span aria-hidden="true"><b>11:47</b><i /><PhoneSignals /></span><b>Quán Mẫu</b><small>Trang khách đang xem</small><p aria-hidden="true"><Icon name="search" size={15} />Tìm món</p></div>
        <div className="ld-guest-groups" aria-hidden="true"><span>Tất cả</span><span>Món chính</span><span>Đồ uống</span></div>
        <ul>{demoDishes.map(({ name, art, price }) => {
          const gone = soldOut.includes(name);
          return <li key={name} data-gone={gone} data-changed={last === name || undefined}>
            <div><DishArt name={art} />{gone && <em>Hết món</em>}</div><b>{name}</b><span>{vnd(price)}{!gone && <i aria-hidden="true"><Icon name="plus" size={14} /></i>}</span>
          </li>;
        })}</ul>
      </div>
    </div>
  </div>;
}

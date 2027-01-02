import type { CSSProperties } from "react";
import { noteFont } from "../landing-font";
import { Icon, type IconName } from "../landing-icons";
import DishArt from "./dish-art";
import { demoDishes, demoOrders, demoStages, vnd } from "./mock-data";

const problems: [IconName, string][] = [
  ["mail", "Đơn nằm rải trên Zalo, Facebook, sổ tay"],
  ["clock", "Hết ngày mới ngồi cộng doanh thu"],
  ["box", "Hết nguyên liệu đúng lúc đông khách"],
  ["chart", "Bán nhiều mà không rõ lãi bao nhiêu"],
];
const answers: [IconName, string][] = [
  ["web", "Khách chọn món qua website, mã QR"],
  ["check", "Quán bấm xác nhận một lần"],
  ["cloche", "Bếp thấy ngay món cần làm"],
];

/**
 * How each order of the board reached the shop before, in the order of demoOrders. `at` is where the message lies
 * around the notebook, measured from its ticket (x and y in % of the ticket); `near` is the same on phones.
 */
const messages: { via: string; text: string; unread: number; /** The guest is still waiting. */ late?: boolean; at: number[]; near: number[]; turn: number }[] = [
  { via: "Zalo", text: "Cho chị 2 phở bò, giao Tây Mỗ nhé", unread: 3, at: [-18, -40], near: [4, -44], turn: -4 },
  { via: "Facebook", text: "Quán còn cơm gà với trà chanh không ạ?", unread: 1, at: [-16, 52], near: [2, 56], turn: 3 },
  { via: "Zalo", text: "2 bún thịt nướng, 1 trà chanh, 12h em lấy", unread: 2, at: [-138, 50], near: [-4, -34], turn: 2 },
  { via: "Zalo", text: "Cô lấy 1 phở bò như mọi khi nha", unread: 1, at: [50, 72], near: [-4, 66], turn: -2 },
  { via: "Facebook", text: "Mình đặt 3 cơm gà rồi, sao chưa thấy trả lời?", unread: 4, late: true, at: [-4, -24], near: [0, 0], turn: 4 },
  { via: "Điện thoại", text: "2 cuộc gọi nhỡ", unread: 2, late: true, at: [2, 6], near: [0, 0], turn: -3 },
];
const notes: { text: string; mark?: "done" | "doubt" }[] = [
  { text: "Chị Hà: 2 phở, giao", mark: "done" },
  { text: "A. Nam 2 bún + trà" },
  { text: "Cô Lan 1 phở" },
  { text: "Cơm gà x3, của ai?", mark: "doubt" },
  { text: "160k ai chuyển??", mark: "doubt" },
  { text: "Tổng trưa: ........" },
];

function Points({ items }: { items: [IconName, string][] }) {
  return <ul>{items.map(([icon, text]) => <li key={text}><Icon name={icon} size={21} />{text}</li>)}</ul>;
}

/** Scrolling turns scattered messages into the order board. Played by landing-motion.ts; at rest it shows the board. */
export default function OrderStory() {
  return <section id="van-de" className={`ld-story ${noteFont.variable}`} aria-labelledby="ld-story-title">
    <div className="ld-story-pin">
      <div className="landing-container ld-story-grid">
        <div className="ld-story-copy">
          <div className="ld-story-before">
            <h2 id="ld-story-title">Khách nhắn khắp nơi, quán chép tay <span className="ld-accent">từng đơn.</span></h2>
            <Points items={problems} />
          </div>
          <div className="ld-story-after">
            <h2>Khách tự đặt, đơn tự vào <span className="ld-accent">đúng chỗ.</span></h2>
            <Points items={answers} />
          </div>
        </div>
        <figure className="ld-board" aria-label="Tin nhắn và sổ tay được thay bằng bảng đơn hàng, dữ liệu minh họa">
          <div className="ld-notebook" aria-hidden="true"><div className="ld-page"><b>Đơn trưa nay</b>{notes.map(({ text, mark }) => <span key={text} data-mark={mark}>{text}</span>)}</div></div>
          <div className="ld-tablet" aria-hidden="true">
            <div className="ld-board-frame">
              <header><b>Đơn online</b><span>{demoOrders.length} đơn đang mở</span><small>Dữ liệu minh họa</small></header>
              {demoStages.map(({ title }, stage) => <div key={title} data-stage={stage}><b>{title}</b><i>{demoOrders.filter((order) => order.stage === stage).length}</i></div>)}
            </div>
            <ul>
              {messages.map(({ via, text, unread, late, at, near, turn }, index) => {
                const order = demoOrders[index];
                return <li key={order.code} style={{ "--column": order.stage + 1, "--row": (index % 2) + 2 } as CSSProperties} data-at={at.join()} data-near={near.join()} data-turn={turn}>
                  <div className="ld-ticket" data-stage={order.stage}>
                    <header><b>{order.code}</b><span>{order.time}</span></header>
                    <strong>{order.customer}</strong><small>{order.receive}</small>
                    <div>{order.items.map(([name, count]) => <span key={name}><DishArt name={demoDishes.find((dish) => dish.name === name)!.art} />{name}<b>x {count}</b></span>)}</div>
                    <p><b>{vnd(order.total)}</b><i>{demoStages[order.stage].action}</i></p>
                  </div>
                  <div className="ld-message" data-via={via} data-late={late}>
                    <i>{via === "Điện thoại" ? <Icon name="call" /> : order.customer.split(" ").at(-1)![0]}</i>
                    <div><b>{order.customer}</b><small>{via}<span>, {order.time}</span></small><p>{text}</p></div>
                    <em>{unread}</em>
                  </div>
                </li>;
              })}
            </ul>
          </div>
        </figure>
      </div>
    </div>
  </section>;
}

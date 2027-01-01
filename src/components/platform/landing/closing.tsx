import type { CSSProperties } from "react";
import Link from "next/link";
import { signupHref } from "../landing-content";
import { Icon } from "../landing-icons";
import { OwnerPhone } from "./mock-screens";

const steps = [
  ["Đăng ký tài khoản", "Điền email, mật khẩu và vài thông tin cơ bản."],
  ["Tạo cửa hàng", "Đặt tên quán, thêm logo, địa chỉ và giờ mở cửa."],
  ["Đăng thực đơn", "Thêm món, giá bán và ảnh. Có thể nhập từ tệp Excel."],
  ["Bắt đầu nhận đơn", "Chọn gói, gửi đường dẫn cho khách và dán mã QR lên bàn."],
];

export function Steps() {
  return <section id="cach-hoat-dong" className="ld-steps" aria-labelledby="ld-steps-title">
    <div className="landing-container ld-steps-inner">
      <h2 id="ld-steps-title" data-lines>Bốn bước để có <span className="ld-accent">đơn đầu tiên.</span></h2>
      <ol><li className="ld-steps-light" aria-hidden="true" />{steps.map(([title, text], index) => <li key={title} style={{ "--step": index } as CSSProperties}>
        <span aria-hidden="true">{index + 1}</span><h3>{title}</h3><p>{text}</p>
      </li>)}</ol>
    </div>
  </section>;
}

export function Questions({ faqs }: { faqs: { question: string; answer: string }[] }) {
  return <section id="cau-hoi" className="ld-questions-band" aria-labelledby="ld-questions-title"><div className="landing-container ld-questions">
    <div>
      <h2 id="ld-questions-title" data-lines>Câu hỏi <span className="ld-accent">thường gặp</span></h2>
      <p data-reveal>Những điều chủ quán hay hỏi trước khi bắt đầu.</p>
    </div>
    <div data-reveal>
      {faqs.map(({ question, answer }, index) => <details key={`${index}-${question}`} name="growdesk-faq">
        <summary>{question}<Icon name="plus" size={20} /></summary><p>{answer}</p>
      </details>)}
    </div>
  </div></section>;
}

export function Closing({ signupLabel, supportHref }: { signupLabel: string; supportHref: string }) {
  return <section id="lien-he" className="ld-closing" aria-labelledby="ld-closing-title">
    <div className="ld-horizon" aria-hidden="true" />
    <div className="landing-container ld-closing-grid">
      <div>
        <h2 id="ld-closing-title" data-lines>Đưa quán của bạn lên GrowDesk <span className="ld-accent">hôm nay.</span></h2>
        <p data-reveal>Tạo tài khoản, đăng thực đơn rồi gửi đường dẫn cho khách quen đầu tiên.</p>
        <div className="gd-actions" data-reveal>
          <Link className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={18} /></Link>
          <a className="gd-button gd-button--ghost" href={supportHref}><Icon name="headset" size={19} />Liên hệ tư vấn</a>
        </div>
      </div>
      <div className="ld-closing-scene" aria-hidden="true"><div className="ld-closing-phone"><OwnerPhone /></div></div>
    </div>
  </section>;
}

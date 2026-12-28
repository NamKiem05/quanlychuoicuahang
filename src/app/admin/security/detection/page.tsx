import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import StatCard from "@/components/ui/stat-card";
import "../../admin-list.css";
import "../security.css";

export const metadata = { title: "Phát hiện tấn công | Quản trị" };

const clock = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
const hourMinute = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit" });

type IpRow = { ip: string; failures: number; emails: number; blocked: number; last_at: string; locked_until: string | null };
type EmailRow = { email: string; failures: number; ips: number; last_at: string; account_exists: boolean; locked_until: string | null };
type MfaRow = { email: string | null; user_id: string; failures: number; last_at: string; locked_until: string | null };
type HitRow = { store_name: string; ip_hash: string; attempts?: number; orders?: number; last_at: string };
type Detection = {
  totals: { failed_logins: number; failed_ips: number; mfa_failures: number; blocked: number; successes: number };
  locked_ips: number;
  top_ips: IpRow[];
  top_emails: EmailRow[];
  mfa_accounts: MfaRow[];
  promo_guessing: HitRow[];
  order_bursts: HitRow[];
};

function currentTime() { return Date.now(); }

function LockState({ until }: { until: string | null }) {
  if (!until || Date.parse(until) <= currentTime()) return <span className="ui-badge">Không chặn</span>;
  return <span className="ui-badge ui-badge-danger">Đang chặn đến {hourMinute.format(new Date(until))}</span>;
}

export default async function DetectionPage({ searchParams }: { searchParams: Promise<{ range?: string }> }) {
  await connection();
  const [supabase, query] = await Promise.all([createClient(), searchParams]);
  await requirePlatformPermission(supabase, "system.manage");
  const week = query.range === "7d";
  const { data, error } = await supabase.rpc("admin_security_detection", { p_hours: week ? 168 : 24 });
  const d = data as Detection | null;
  const period = week ? "7 ngày qua" : "24 giờ qua";
  const num = (value: number | undefined) => error || value == null ? "—" : value.toLocaleString("vi-VN");

  return <main className="admin-content ui-page">
    <header className="ui-page-head">
      <div>
        <h1>Phát hiện tấn công</h1>
        <p className="ui-page-meta">Dò mật khẩu, dò mã 2 lớp, đoán mã khuyến mãi và đặt đơn dồn dập, kèm các địa chỉ đang bị chặn tạm.</p>
      </div>
      <div className="ui-page-actions"><Link className="ui-btn" href="/admin/security/alerts">Trung tâm cảnh báo</Link></div>
    </header>
    <nav className="ui-segmented" aria-label="Khoảng thời gian">
      <Link href="/admin/security/detection" aria-current={!week ? "true" : undefined}>24 giờ</Link>
      <Link href="/admin/security/detection?range=7d" aria-current={week ? "true" : undefined}>7 ngày</Link>
    </nav>
    {error && <p className="ui-alert ui-alert-danger" role="alert">Không tải được số liệu. Cần chạy migration 202612140007_security_phase2.sql.</p>}
    <section className="ui-stats" aria-label={period}>
      <StatCard label="Đăng nhập hoặc mã sai" value={num(d ? d.totals.failed_logins + d.totals.mfa_failures : undefined)} note={<Link href="/admin/security/login-log?type=failed">{period}</Link>} />
      <StatCard label="IP đăng nhập sai" value={num(d?.totals.failed_ips)} note={<a href="#top-ips">{period}</a>} />
      <StatCard label="Lần bị chặn tạm" value={num(d?.totals.blocked)} note={<Link href="/admin/security/login-log?type=blocked">{period}</Link>} />
      <StatCard label="IP đang bị chặn" value={num(d?.locked_ips)} tone={d?.locked_ips ? "danger" : undefined} note={<a href="#top-ips">Ngay lúc này</a>} />
    </section>
    <p className="ui-note">Trang đăng nhập GrowDesk chặn 15 phút khi một IP sai 10 lần, một email sai 5 lần hoặc một tài khoản sai mã 2 lớp 5 lần trong 15 phút. Lần thử gọi thẳng vào Supabase không đi qua bước chặn này; Supabase tự giới hạn số lần thử theo IP.</p>

    <section className="ui-card" id="top-ips" aria-labelledby="top-ips-title">
      <header className="ui-card-head"><div><h2 id="top-ips-title">IP đăng nhập sai nhiều nhất</h2><p>Gồm đăng nhập sai, sai mã 2 lớp và lần bị chặn, trong {period}.</p></div></header>
      {!d?.top_ips.length ? <div className="ui-empty"><b>Không có IP nào đăng nhập sai trong {period}</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">IP</th><th scope="col" className="ui-num">Lần sai</th><th scope="col" className="ui-num">Số email đã thử</th><th scope="col" className="ui-num">Lần bị chặn</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.top_ips.map((row) => <tr key={row.ip}>
            <td><Link href={`/admin/security/login-log?q=${encodeURIComponent(row.ip)}`}><code className="al-code">{row.ip}</code></Link></td>
            <td className="ui-num">{row.failures.toLocaleString("vi-VN")}</td><td className="ui-num">{row.emails}</td><td className="ui-num">{row.blocked}</td>
            <td className="al-nowrap">{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="ui-card" aria-labelledby="top-emails-title">
      <header className="ui-card-head"><div><h2 id="top-emails-title">Tài khoản bị thử mật khẩu nhiều nhất</h2><p>Email được nhập sai mật khẩu hoặc sai mã email, trong {period}.</p></div></header>
      {!d?.top_emails.length ? <div className="ui-empty"><b>Không có email nào bị nhập sai trong {period}</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Email</th><th scope="col" className="ui-num">Lần sai</th><th scope="col" className="ui-num">Số IP</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.top_emails.map((row) => <tr key={row.email}>
            <td><Link href={`/admin/security/login-log?q=${encodeURIComponent(row.email)}`}>{row.email}</Link><small>{row.account_exists ? "Có tài khoản" : "Không có tài khoản"}</small></td>
            <td className="ui-num">{row.failures.toLocaleString("vi-VN")}</td><td className="ui-num">{row.ips}</td>
            <td className="al-nowrap">{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="ui-card" aria-labelledby="mfa-title">
      <header className="ui-card-head"><div><h2 id="mfa-title">Sai mã xác thực hai lớp</h2><p>Đã đúng mật khẩu nhưng sai mã: mật khẩu của tài khoản có thể đã bị lộ, trong {period}.</p></div></header>
      {!d?.mfa_accounts.length ? <div className="ui-empty"><b>Không có lần sai mã 2 lớp nào trong {period}</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Tài khoản</th><th scope="col" className="ui-num">Lần sai</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.mfa_accounts.map((row) => <tr key={row.user_id}>
            <td><Link href={`/admin/accounts/${row.user_id}`}>{row.email ?? "Tài khoản"}</Link></td>
            <td className="ui-num">{row.failures.toLocaleString("vi-VN")}</td>
            <td className="al-nowrap">{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="ui-card" aria-labelledby="store-abuse-title">
      <header className="ui-card-head"><div><h2 id="store-abuse-title">Tại các cửa hàng</h2><p>Đoán mã khuyến mãi (từ 5 lần sai) và đặt đơn dồn dập (từ 8 đơn) theo cùng một IP, trong 24 giờ qua. IP được mã hóa, chỉ để phân biệt.</p></div></header>
      {!d?.promo_guessing.length && !d?.order_bursts.length ? <div className="ui-empty"><b>Không có dấu hiệu bất thường ở cửa hàng nào trong 24 giờ qua</b></div>
        : <div className="ui-table-wrap al-wrap"><table className="ui-table">
          <thead><tr><th scope="col">Dấu hiệu</th><th scope="col">Cửa hàng</th><th scope="col">IP (mã hóa)</th><th scope="col">Số lần</th><th scope="col">Gần nhất</th></tr></thead>
          <tbody>
            {d.promo_guessing.map((row) => <tr key={`p${row.store_name}${row.ip_hash}`}>
              <td><span className="ui-badge ui-badge-warning">Đoán mã khuyến mãi</span></td><td>{row.store_name}</td><td><code className="al-code">{row.ip_hash}</code></td>
              <td>{row.attempts} lần sai</td><td className="al-nowrap">{clock.format(new Date(row.last_at))}</td>
            </tr>)}
            {d.order_bursts.map((row) => <tr key={`o${row.store_name}${row.ip_hash}`}>
              <td><span className="ui-badge ui-badge-warning">Đặt đơn dồn dập</span></td><td>{row.store_name}</td><td><code className="al-code">{row.ip_hash}</code></td>
              <td>{row.orders} đơn</td><td className="al-nowrap">{clock.format(new Date(row.last_at))}</td>
            </tr>)}
          </tbody>
        </table></div>}
    </section>
  </main>;
}

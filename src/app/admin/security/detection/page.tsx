import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requirePlatformPermission } from "@/lib/platform-account";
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
  if (!until || Date.parse(until) <= currentTime()) return <span className="security-pill">Không chặn</span>;
  return <span className="security-pill is-critical">Đang chặn đến {hourMinute.format(new Date(until))}</span>;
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

  return <main className="admin-content security-page">
    <header className="security-heading">
      <div>
        <div className="dashboard-kicker">HỆ THỐNG / BẢO MẬT / PHÁT HIỆN TẤN CÔNG</div>
        <h1 className="admin-page-title">Phát hiện tấn công</h1>
        <p>Dò mật khẩu, dò mã 2 lớp, đoán mã khuyến mãi và đặt đơn dồn dập, kèm các địa chỉ đang bị chặn tạm.</p>
      </div>
      <Link className="security-secondary" href="/admin/security/alerts">Trung tâm cảnh báo →</Link>
    </header>
    <nav className="security-tabs" aria-label="Khoảng thời gian">
      <Link href="/admin/security/detection" aria-current={!week ? "true" : undefined}>24 giờ</Link>
      <Link href="/admin/security/detection?range=7d" aria-current={week ? "true" : undefined}>7 ngày</Link>
    </nav>
    {error && <p className="security-note is-error" role="alert">Không tải được số liệu. Cần chạy migration 202612140007_security_phase2.sql.</p>}
    <section className="security-stats" aria-label={period}>
      <Link href="/admin/security/login-log?type=failed"><small>Đăng nhập hoặc mã sai</small><strong>{num(d ? d.totals.failed_logins + d.totals.mfa_failures : undefined)}</strong><span>{period}</span></Link>
      <Link href="/admin/security/login-log?type=failed"><small>IP đăng nhập sai</small><strong>{num(d?.totals.failed_ips)}</strong><span>{period}</span></Link>
      <Link href="/admin/security/login-log?type=blocked"><small>Lần bị chặn tạm</small><strong>{num(d?.totals.blocked)}</strong><span>{period}</span></Link>
      <Link href="#top-ips"><small>IP đang bị chặn</small><strong>{num(d?.locked_ips)}</strong><span>Ngay lúc này</span></Link>
    </section>
    <p className="security-note">Trang đăng nhập GrowDesk chặn 15 phút khi một IP sai 10 lần, một email sai 5 lần hoặc một tài khoản sai mã 2 lớp 5 lần trong 15 phút. Lần thử gọi thẳng vào Supabase không đi qua bước chặn này; Supabase tự giới hạn số lần thử theo IP.</p>

    <section className="security-panel" id="top-ips" aria-labelledby="top-ips-title">
      <header><div><h2 id="top-ips-title">IP đăng nhập sai nhiều nhất</h2><p>Gồm đăng nhập sai, sai mã 2 lớp và lần bị chặn · {period}.</p></div></header>
      {!d?.top_ips.length ? <p className="security-empty">Không có IP nào đăng nhập sai trong {period}.</p>
        : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">IP</th><th scope="col">Lần sai</th><th scope="col">Số email đã thử</th><th scope="col">Lần bị chặn</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.top_ips.map((row) => <tr key={row.ip}>
            <td><Link href={`/admin/security/login-log?q=${encodeURIComponent(row.ip)}`}><code>{row.ip}</code></Link></td>
            <td>{row.failures.toLocaleString("vi-VN")}</td><td>{row.emails}</td><td>{row.blocked}</td>
            <td>{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="security-panel" aria-labelledby="top-emails-title">
      <header><div><h2 id="top-emails-title">Tài khoản bị thử mật khẩu nhiều nhất</h2><p>Email được nhập sai mật khẩu hoặc sai mã email · {period}.</p></div></header>
      {!d?.top_emails.length ? <p className="security-empty">Không có email nào bị nhập sai trong {period}.</p>
        : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">Email</th><th scope="col">Lần sai</th><th scope="col">Số IP</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.top_emails.map((row) => <tr key={row.email}>
            <td><Link href={`/admin/security/login-log?q=${encodeURIComponent(row.email)}`}>{row.email}</Link><small>{row.account_exists ? "Có tài khoản" : "Không có tài khoản"}</small></td>
            <td>{row.failures.toLocaleString("vi-VN")}</td><td>{row.ips}</td>
            <td>{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="security-panel" aria-labelledby="mfa-title">
      <header><div><h2 id="mfa-title">Sai mã xác thực hai lớp</h2><p>Đã đúng mật khẩu nhưng sai mã: mật khẩu của tài khoản có thể đã bị lộ · {period}.</p></div></header>
      {!d?.mfa_accounts.length ? <p className="security-empty">Không có lần sai mã 2 lớp nào trong {period}.</p>
        : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">Tài khoản</th><th scope="col">Lần sai</th><th scope="col">Gần nhất</th><th scope="col">Trạng thái</th></tr></thead>
          <tbody>{d.mfa_accounts.map((row) => <tr key={row.user_id}>
            <td><Link href={`/admin/accounts/${row.user_id}`}>{row.email ?? "Tài khoản"}</Link></td>
            <td>{row.failures.toLocaleString("vi-VN")}</td>
            <td>{clock.format(new Date(row.last_at))}</td><td><LockState until={row.locked_until} /></td>
          </tr>)}</tbody>
        </table></div>}
    </section>

    <section className="security-panel" aria-labelledby="store-abuse-title">
      <header><div><h2 id="store-abuse-title">Tại các cửa hàng</h2><p>Đoán mã khuyến mãi (từ 5 lần sai) và đặt đơn dồn dập (từ 8 đơn) theo cùng một IP · 24 giờ qua. IP được mã hóa, chỉ để phân biệt.</p></div></header>
      {!d?.promo_guessing.length && !d?.order_bursts.length ? <p className="security-empty">Không có dấu hiệu bất thường ở cửa hàng nào trong 24 giờ qua.</p>
        : <div className="security-table-wrap"><table className="security-table">
          <thead><tr><th scope="col">Dấu hiệu</th><th scope="col">Cửa hàng</th><th scope="col">IP (mã hóa)</th><th scope="col">Số lần</th><th scope="col">Gần nhất</th></tr></thead>
          <tbody>
            {d.promo_guessing.map((row) => <tr key={`p${row.store_name}${row.ip_hash}`}>
              <td><span className="security-pill is-warning">Đoán mã khuyến mãi</span></td><td>{row.store_name}</td><td><code>{row.ip_hash}</code></td>
              <td>{row.attempts} lần sai</td><td>{clock.format(new Date(row.last_at))}</td>
            </tr>)}
            {d.order_bursts.map((row) => <tr key={`o${row.store_name}${row.ip_hash}`}>
              <td><span className="security-pill is-warning">Đặt đơn dồn dập</span></td><td>{row.store_name}</td><td><code>{row.ip_hash}</code></td>
              <td>{row.orders} đơn</td><td>{clock.format(new Date(row.last_at))}</td>
            </tr>)}
          </tbody>
        </table></div>}
    </section>
  </main>;
}

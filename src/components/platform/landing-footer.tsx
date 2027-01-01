import Image from "next/image";
import Link from "next/link";
import { legalPublicSlugs } from "@/lib/legal/documents";
import { defaultPlatformSettings, type PlatformSettings } from "@/lib/platform-settings";
import { signupHref } from "./landing-content";
import { Icon, type IconName } from "./landing-icons";

export function Brand({ name, logo }: { name: string; logo: string | null }) {
  return <Link className="gd-brand" href="/" aria-label={name}>
    {logo
      ? <Image src={logo} width={160} height={52} alt={name} loading="eager" unoptimized />
      : <><span><Icon name="grow" size={22} /></span>{name}</>}
  </Link>;
}

const socialGlyphs = {
  facebook: "M14 8.5V6.8c0-.8.5-1.3 1.4-1.3H17V2.2A21 21 0 0 0 14.6 2C12.1 2 10.5 3.5 10.5 6.3v2.2H8v3.4h2.5V22H14V11.9h2.7l.4-3.4H14z",
  tiktok: "M16.6 2h-3.3v13.2a2.8 2.8 0 1 1-2-2.7V9.1a6.1 6.1 0 1 0 5.3 6.1V8.6a7.4 7.4 0 0 0 4.3 1.4V6.7a4.3 4.3 0 0 1-4.3-4.3V2z",
};

/** Zalo opens a chat by phone number: zalo.me/0xxxxxxxxx. Only Vietnamese numbers have a Zalo link. */
function zaloHref(phone: string) {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("84") && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  return /^0\d{9}$/.test(local) ? `https://zalo.me/${local}` : null;
}

/** GrowDesk social accounts set in /admin/settings; nothing renders until one is filled in. */
function FooterSocial({ facebook, tiktok, phone, name }: { facebook: string | null; tiktok: string | null; phone: string; name: string }) {
  const zalo = zaloHref(phone);
  const links = [
    zalo && { key: "zalo" as const, href: zalo, label: `Nhắn Zalo cho ${name}` },
    facebook && { key: "facebook" as const, href: facebook, label: `${name} trên Facebook` },
    tiktok && { key: "tiktok" as const, href: tiktok, label: `${name} trên TikTok` },
  ].filter((link) => !!link);
  if (!links.length) return null;
  return (
    <div className="gd-footer-social">
      {links.map((link) => (
        <a key={link.key} href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} title={link.label}>
          {link.key === "zalo"
            ? <span className="gd-footer-zalo" aria-hidden="true">Zalo</span>
            : <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={socialGlyphs[link.key]} /></svg>}
        </a>
      ))}
    </div>
  );
}

function FooterLinks({ title, links }: { title: string; links: { label: string; href: string; icon: IconName }[] }) {
  return <nav aria-label={title}>
    <h3>{title}</h3>
    <ul>{links.map(({ label, href, icon }) => <li key={label}>
      <Link className="gd-footer-link" href={href} prefetch={false}><Icon name={icon} size={19} />{label}</Link>
    </li>)}</ul>
  </nav>;
}

/** Where "Liên hệ" leads: the platform's email, else its phone, else the support tickets. */
export function platformSupportHref(settings: PlatformSettings) {
  return settings.contact_email ? `mailto:${settings.contact_email}` : settings.support_phone ? `tel:${settings.support_phone}` : "/dashboard/tickets";
}

/** Footer of the public GrowDesk pages. `home` is "" on the homepage (its sections are on the page) and "/" elsewhere. */
export default function LandingFooter({ settings: current, signupLabel, home = "", hasMarketplace = false }: {
  settings: PlatformSettings; signupLabel: string; home?: "" | "/"; hasMarketplace?: boolean;
}) {
  const supportHref = platformSupportHref(current);
  return (
  <footer id="chan-trang" className="gd-footer">
    <div className="landing-container gd-footer-grid">
      <div className="gd-footer-brand">
        <Brand name={current.platform_name} logo={current.logo_url} />
        <p>{current.description || defaultPlatformSettings.description}</p>
      </div>
      <FooterLinks title="Sản phẩm" links={[
        { label: "Tổng quan", href: `${home}#san-pham`, icon: "web" },
        { label: "Tính năng", href: "/tinh-nang", icon: "overview" },
        { label: "Bảng giá", href: "/bang-gia", icon: "payment" },
        ...(hasMarketplace ? [{ label: "Marketplace", href: `${home}#marketplace`, icon: "store" as const }] : []),
      ]} />
      <FooterLinks title="Hỗ trợ" links={[
        { label: "Hướng dẫn bắt đầu", href: `${home}#cach-hoat-dong`, icon: "menu" },
        { label: "Câu hỏi thường gặp", href: `${home}#cau-hoi`, icon: "help" },
        { label: "Liên hệ hỗ trợ", href: supportHref, icon: "headset" },
        { label: "Tra cứu đơn hàng", href: "/track-order", icon: "orders" },
      ]} />
      <FooterLinks title="Về chúng tôi" links={[
        { label: "Giới thiệu GrowDesk", href: `${home}#giai-phap`, icon: "store" },
        { label: "Chính sách bảo mật", href: `/phap-ly/${legalPublicSlugs.privacy_policy}`, icon: "shield" },
        { label: "Điều khoản sử dụng", href: `/phap-ly/${legalPublicSlugs.terms_of_service}`, icon: "menu" },
        { label: "Chính sách thanh toán", href: `/phap-ly/${legalPublicSlugs.payment_policy}`, icon: "payment" },
        { label: "Tất cả văn bản pháp lý", href: "/phap-ly", icon: "orders" },
      ]} />
      <nav className="gd-footer-contact" aria-label="Liên hệ">
        <h3>Liên hệ</h3>
        <ul>
          {current.contact_email && <li><a className="gd-footer-link" href={`mailto:${current.contact_email}`}><Icon name="mail" size={19} />{current.contact_email}</a></li>}
          {current.support_phone && <li><a className="gd-footer-link" href={`tel:${current.support_phone}`}><Icon name="headset" size={19} />{current.support_phone}</a></li>}
          {!current.contact_email && !current.support_phone && <li><Link className="gd-footer-link" href={supportHref} prefetch={false}><Icon name="headset" size={19} />Liên hệ hỗ trợ</Link></li>}
        </ul>
        <FooterSocial facebook={current.facebook_url} tiktok={current.tiktok_url} phone={current.support_phone} name={current.platform_name} />
      </nav>
      <div className="gd-footer-start">
        <h3>Bắt đầu với GrowDesk</h3>
        <p>Tạo tài khoản để thiết lập cửa hàng và đăng thực đơn.</p>
        <Link className="gd-button gd-button--primary" href={signupHref}><Icon name="account" size={19} />{signupLabel}<Icon name="arrow" size={17} /></Link>
        <nav aria-label="Tài khoản">
          <Link href="/login">Đăng nhập</Link><Link href="/dashboard">Quản lý cửa hàng</Link><Link href="/forgot-password">Quên mật khẩu</Link>
        </nav>
      </div>
    </div>
    <div className="landing-container gd-footer-bottom">
      <small>© {new Date().getFullYear()} {current.platform_name}. Tất cả quyền được bảo lưu.</small>
      <div><span><Icon name="web" size={17} />Tiếng Việt</span><a href="#platform-home"><Icon name="up" size={17} />Lên đầu trang</a></div>
    </div>
  </footer>
  );
}

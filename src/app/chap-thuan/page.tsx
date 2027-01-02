import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import { resolveLoginDestination } from "@/lib/auth/login-destination";
import { legalDate } from "@/lib/legal/admin";
import { getMyPendingLegalVersions, getPublicLegalDocument, legalAcceptanceStatement } from "@/lib/legal/documents";
import { LegalRichText } from "@/lib/legal/render";
import { requireMerchantAccount } from "@/lib/platform-account";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";
import { createClient } from "@/lib/supabase/server";
import AcceptanceForm from "./acceptance-form";
import "./chap-thuan.css";

export const metadata: Metadata = { title: "Điều khoản và chính sách", robots: { index: false } };

/*
 * Merchant users land here (requireLegalAcceptance) while a required legal version is not accepted:
 * new accounts that signed up without the form (Google/Facebook) and everyone after a change that
 * asks for re-acceptance. They read the versions and decide; nothing is assumed from using the site.
 */
export default async function LegalAcceptancePage() {
  await connection();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");
  await requireMerchantAccount(supabase);

  const [pending, settingsResult] = await Promise.all([getMyPendingLegalVersions(supabase), getPlatformSettings()]);
  const settings = settingsResult.settings ?? defaultPlatformSettings;
  const destination = (await resolveLoginDestination(supabase, userId, {}).catch(() => null)) ?? "/dashboard";
  if (!pending.error && !pending.data?.length) redirect(destination);

  const documents = pending.data ?? [];
  const contents = await Promise.all(documents.map((item) => getPublicLegalDocument(item.slug)));
  const updated = documents.some((item) => item.version_number > 1);

  return (
    <main className="ct-page">
      <header className="ct-top">
        {settings.logo_url
          ? <Image className="ct-logo" src={settings.logo_url} width={160} height={64} alt={settings.platform_name} unoptimized />
          : <b className="ct-brand">{settings.platform_name}</b>}
        <form action={signOut}><button type="submit" className="ct-link">Đăng xuất</button></form>
      </header>

      <div className="ct-head">
        <h1>{updated ? "Chúng tôi đã cập nhật văn bản pháp lý" : "Xem và đồng ý trước khi tiếp tục"}</h1>
        <p>
          {updated
            ? "Một số văn bản có thay đổi quan trọng. Bạn hãy đọc phiên bản mới và xác nhận đồng ý để tiếp tục sử dụng trang quản lý."
            : `Để sử dụng trang quản lý của ${settings.platform_name}, bạn cần đọc và đồng ý với các văn bản dưới đây.`}
        </p>
      </div>

      {pending.error ? (
        <div className="ct-error" role="alert">
          <p>Chưa tải được danh sách văn bản. Hãy thử lại sau ít phút.</p>
          <Link className="ct-button" href="/chap-thuan">Thử lại</Link>
        </div>
      ) : (
        <div className="ct-layout">
          <div className="ct-documents">
            {documents.map((item, index) => {
              const content = contents[index].data?.content;
              return (
                <article key={item.version_id} id={`van-ban-${item.slug}`} className="ct-document" aria-labelledby={`tieu-de-${item.slug}`}>
                  <header>
                    <div>
                      <h2 id={`tieu-de-${item.slug}`}>{item.title}</h2>
                      <p>Phiên bản {item.version_number}, hiệu lực từ {legalDate(item.effective_at)}</p>
                    </div>
                    <Link href={`/phap-ly/${item.slug}`} target="_blank" rel="noopener">Mở trong tab mới<NewTabIcon /></Link>
                  </header>
                  {item.change_summary && <p className="ct-change"><b>Nội dung thay đổi:</b> {item.change_summary}</p>}
                  {content ? (
                    <div className="ct-text">
                      {content.intro && <LegalRichText doc={content.intro} />}
                      {content.sections.map((section, sectionIndex) => (
                        <section key={section.id}>
                          <h3 className="ct-section-title">{sectionIndex + 1}. {section.title}</h3>
                          <LegalRichText doc={section.body} />
                        </section>
                      ))}
                    </div>
                  ) : <p className="ct-missing">Chưa tải được nội dung tại đây. Bạn hãy mở văn bản trong tab mới để đọc trước khi đồng ý.</p>}
                </article>
              );
            })}
          </div>

          <aside className="ct-decision" aria-labelledby="ct-decision-title">
            <h2 id="ct-decision-title">Xác nhận của bạn</h2>
            <ul className="ct-list">
              {documents.map((item) => (
                <li key={item.version_id}><a href={`#van-ban-${item.slug}`}>{item.title}</a></li>
              ))}
            </ul>
            <AcceptanceForm versionIds={documents.map((item) => item.version_id)} statement={legalAcceptanceStatement} destination={destination} />
          </aside>
        </div>
      )}

      {(settings.contact_email || settings.support_phone) && (
        <footer className="ct-footer">
          <span>Cần hỗ trợ?</span>
          {settings.contact_email && <a className="ct-link" href={`mailto:${settings.contact_email}`}>{settings.contact_email}</a>}
          {settings.support_phone && <a className="ct-link" href={`tel:${settings.support_phone}`}>{settings.support_phone}</a>}
        </footer>
      )}
    </main>
  );
}

function NewTabIcon() {
  return <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 5h5v5M19 5l-8 8M10 6H6a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-4" /></svg>;
}

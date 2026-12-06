import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { socialAvatarUrl } from "@/lib/auth/social-avatar";
import { accountDisplayName, socialProfileName } from "@/lib/auth/social-name";
import CustomerShell from "./customer-shell";
import "../../../components/storefront/retail-storefront.css";
import "./customer-shell.css";

export default async function CustomerLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return children;
  const slug = (await cookies()).get("growdesk_customer_store")?.value;
  const [{ data: profile }, storeResult] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
    slug && /^[a-z0-9-]{1,100}$/i.test(slug)
      ? supabase.from("stores").select("id,name,slug,logo_url,phone").eq("slug", slug).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const socialName = socialProfileName(user.user_metadata, user.app_metadata.providers);
  const displayName = accountDisplayName(profile?.display_name, user.email, socialName);
  return <CustomerShell store={storeResult.data} name={displayName || user.email || "Khách hàng"} avatarUrl={socialAvatarUrl(user.user_metadata)}>{children}</CustomerShell>;
}

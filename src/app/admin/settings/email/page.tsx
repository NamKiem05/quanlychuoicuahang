import { redirect } from "next/navigation";

/** Old address of the e-mail settings, now a tab of the settings page. */
export default function EmailSettingsPage() {
  redirect("/admin/settings?tab=email");
}

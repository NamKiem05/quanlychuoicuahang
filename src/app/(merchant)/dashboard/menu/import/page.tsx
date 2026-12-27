import { redirect } from "next/navigation";

/** The menu import is a dialog on the menu page now; old links and bookmarks open it there. */
export default function MenuImportPage(): never {
  redirect("/dashboard/menu?import=1");
}

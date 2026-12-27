import { redirect } from "next/navigation";

/** The import is a dialog on the ingredient list now; old links and bookmarks open it there. */
export default function ImportIngredientsPage(): never {
  redirect("/dashboard/stock/ingredients?import=1");
}

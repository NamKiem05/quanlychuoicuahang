import { redirect } from "next/navigation";

/** The add form is a dialog on the expense list now; old links and bookmarks open it there. */
export default function NewExpensePage(): never {
  redirect("/dashboard/finance/expenses?add=1");
}

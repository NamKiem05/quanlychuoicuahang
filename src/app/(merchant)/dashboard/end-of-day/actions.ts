"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getMerchantContext } from "../data";
import { requireExpectedStore } from "@/lib/active-store";
import { maxShifts, validateShifts } from "@/lib/day-report";

const reportPath = "/dashboard/end-of-day";

/** Owner: save the store's shifts (at most 6 rows of the form; empty rows are ignored). */
export async function saveReportShifts(form: FormData) {
  const { supabase, store, membership } = await getMerchantContext();
  const day = String(form.get("date") ?? "");
  const back = (message: string, detail?: string): never => redirect(`${reportPath}?${new URLSearchParams({
    ...(/^\d{4}-\d{2}-\d{2}$/.test(day) ? { date: day } : {}), message, ...(detail ? { detail } : {}),
  })}#shift-settings`);
  if (!store) redirect("/dashboard");
  requireExpectedStore(form, store.id);
  if (membership?.role !== "owner") back("shifts-owner-required");
  const rows = Array.from({ length: maxShifts }, (_, index) => ({
    name: String(form.get(`name_${index}`) ?? "").slice(0, 80),
    start: String(form.get(`start_${index}`) ?? ""),
    end: String(form.get(`end_${index}`) ?? ""),
  }));
  const result = validateShifts(rows);
  const shifts = "shifts" in result ? result.shifts : back("shifts-invalid", result.error);
  const { error } = await supabase.rpc("store_set_report_shifts", { p_store_id: store.id, p_shifts: shifts });
  if (error) back(error.code === "PGRST202" ? "shifts-migration" : "shifts-failed");
  revalidatePath(reportPath);
  back("shifts-saved");
}

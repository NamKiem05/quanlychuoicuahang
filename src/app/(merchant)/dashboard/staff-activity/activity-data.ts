import { getMerchantContext } from "../data";
import { reportDay } from "@/lib/day-report";
import { isStaffRole, staffRoleLabels } from "@/lib/store-permissions";
import { buildStaffActivity, type ActivityEvent, type ActivityMember, type ActivityOrder } from "@/lib/staff-activity";
import { uploadedAvatarUrl } from "@/lib/avatar/url";

const maxEvents = 5000;

/**
 * Staff activity of the active store for one day (Vietnam time), for its owner only: every member may
 * read store_order_events (RLS), so the owner check here is what keeps this page to the owner. All
 * reads are bound to the store of the session (getMerchantContext), never to a store id from the URL.
 */
export async function loadStaffActivity(requestedDay: unknown) {
  const { supabase, store, membership } = await getMerchantContext();
  if (!store) return { status: "no-store" } as const;
  if (membership?.role !== "owner") return { status: "forbidden" } as const;
  const day = reportDay(requestedDay, new Date());

  // Members: names from the owner-only staff list, roles from store_members (staff roles, 202612060001).
  const [staffList, roleResult] = await Promise.all([
    supabase.rpc("owner_store_staff_list", { target_store: store.id }).range(0, 999),
    supabase.from("store_members").select("user_id, staff_role").eq("store_id", store.id).eq("role", "staff"),
  ]);
  if (staffList.error) return { status: "error", day } as const;
  const staffRoleOf = new Map((roleResult.error ? [] : roleResult.data ?? []).map((row) => [row.user_id as string, row.staff_role as unknown]));
  const members: ActivityMember[] = (staffList.data as { user_id: string; role: string; email: string | null; display_name: string | null; avatar_path: string | null }[]).map((row) => {
    const staffRole = staffRoleOf.get(row.user_id);
    return {
      id: row.user_id,
      name: row.display_name?.trim() || row.email || "Thành viên",
      avatarUrl: uploadedAvatarUrl(row.avatar_path),
      role: row.role === "owner" ? "Chủ quán" : isStaffRole(staffRole) ? staffRoleLabels[staffRole] : "Nhân viên",
    };
  });

  const events: ActivityEvent[] = [];
  for (let from = 0; ; from += 1000) {
    if (from >= maxEvents) return { status: "too-many", day } as const;
    const page = await supabase.from("store_order_events").select("id, order_id, event_type, old_value, new_value, actor_id, created_at")
      .eq("store_id", store.id).not("actor_id", "is", null).gte("created_at", day.start).lt("created_at", day.end)
      .order("created_at").order("id").range(from, from + 999);
    if (page.error) return { status: "error", day } as const;
    events.push(...(page.data as ActivityEvent[]));
    if (page.data.length < 1000) break;
  }

  const orders: ActivityOrder[] = [];
  const ids = [...new Set(events.map((event) => event.order_id))];
  for (let offset = 0; offset < ids.length; offset += 200) {
    const chunk = await supabase.from("orders").select("id, public_code, total_vnd, fulfillment, table_name_snapshot")
      .eq("store_id", store.id).in("id", ids.slice(offset, offset + 200));
    if (chunk.error) return { status: "error", day } as const;
    orders.push(...(chunk.data as ActivityOrder[]));
  }

  return { status: "ok", day, activity: buildStaffActivity({ events, orders, members }) } as const;
}

import type { AuthUser } from "@supabase/supabase-js";
import type { createAdminClient } from "@/lib/supabase/admin";
import { accountDisplayName, socialProfileName } from "../auth/social-name.ts";
import { staffRoleLabels, type StaffRole } from "../store-permissions.ts";

type AdminClient = ReturnType<typeof createAdminClient>;
type Profile = { id: string; display_name: string | null; phone: string | null };

const pageSize = 1000;
/** Large enough for the platform's planned size; above it the export refuses instead of cutting rows. */
export const directoryExportMaxRows = 20000;

const dateFormat = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Ho_Chi_Minh" });
const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
export const csvDate = (value: string | null | undefined) => value ? dateFormat.format(new Date(value)) : "";
export const csvDateTime = (value: string | null | undefined) => value ? `${dateFormat.format(new Date(value))} ${timeFormat.format(new Date(value))}` : "";

const storeStatuses: Record<string, string> = { draft: "Chờ duyệt", active: "Đang hoạt động", paused: "Tạm dừng", suspended: "Đã khóa" };

export class ExportTooLarge extends Error {}

/** Reads every row of a query page by page; `page(from, to)` must order by a stable key. */
async function readAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1);
    if (error || !data) throw new Error("export read failed");
    rows.push(...data);
    if (rows.length > directoryExportMaxRows) throw new ExportTooLarge();
    if (data.length < pageSize) return rows;
  }
}

async function allUsers(admin: AdminClient) {
  const users: AuthUser[] = [];
  for (let page = 1; ; page += 1) {
    const result = await admin.auth.admin.listUsers({ page, perPage: pageSize });
    if (result.error) throw new Error("export read failed");
    users.push(...result.data.users);
    if (users.length > directoryExportMaxRows) throw new ExportTooLarge();
    if (result.data.users.length < pageSize) return users;
  }
}

async function profilesFor(admin: AdminClient, ids: string[]) {
  const profiles = new Map<string, Profile>();
  for (let index = 0; index < ids.length; index += 200) {
    const { data, error } = await admin.from("profiles").select("id, display_name, phone").in("id", ids.slice(index, index + 200));
    if (error) throw new Error("export read failed");
    for (const profile of (data ?? []) as Profile[]) profiles.set(profile.id, profile);
  }
  return profiles;
}

function nameOf(user: AuthUser | undefined, profile: Profile | undefined) {
  if (!user) return profile?.display_name ?? "";
  const metadata = user.user_metadata ?? {};
  const social = socialProfileName(metadata, user.app_metadata.providers);
  return String(accountDisplayName(profile?.display_name, user.email, social) || metadata.full_name || metadata.name || user.email?.split("@")[0] || "");
}

type StoreRow = { id: string; name: string; slug: string; status: string; phone: string | null; address: string | null; created_at: string; created_by: string | null; billing_owner_id: string | null };
type MemberRow = { store_id: string; user_id: string; role: string; staff_role: string | null };
type PaymentRow = { user_id: string; plan: string; valid_until: string | null };

export async function storeDirectoryRows(admin: AdminClient, planName: (code: string) => string) {
  const [stores, members, payments, users] = await Promise.all([
    readAll<StoreRow>((from, to) => admin.from("stores").select("id, name, slug, status, phone, address, created_at, created_by, billing_owner_id").order("created_at", { ascending: false }).order("id").range(from, to)),
    readAll<MemberRow>((from, to) => admin.from("store_members").select("store_id, user_id, role, staff_role").order("store_id").order("user_id").range(from, to)),
    readAll<PaymentRow>((from, to) => admin.from("merchant_plan_payments").select("user_id, plan, valid_until").eq("status", "approved").order("user_id").order("valid_until", { ascending: false }).range(from, to)),
    allUsers(admin),
  ]);
  const usersById = new Map(users.map((user) => [user.id, user]));
  const latestPlan = new Map<string, PaymentRow>();
  for (const payment of payments) {
    const known = latestPlan.get(payment.user_id);
    if (!known || (payment.valid_until ?? "") > (known.valid_until ?? "")) latestPlan.set(payment.user_id, payment);
  }
  const ownerOf = new Map<string, string>();
  const staffCount = new Map<string, number>();
  for (const member of members) {
    if (member.role === "owner" && !ownerOf.has(member.store_id)) ownerOf.set(member.store_id, member.user_id);
    if (member.role === "staff") staffCount.set(member.store_id, (staffCount.get(member.store_id) ?? 0) + 1);
  }
  const ownerIds = stores.map((store) => store.billing_owner_id ?? ownerOf.get(store.id) ?? store.created_by).filter((id): id is string => Boolean(id));
  const profiles = await profilesFor(admin, [...new Set(ownerIds)]);
  const now = Date.now();
  return stores.map((store) => {
    const ownerId = store.billing_owner_id ?? ownerOf.get(store.id) ?? store.created_by ?? "";
    const owner = usersById.get(ownerId);
    const profile = profiles.get(ownerId);
    const plan = store.billing_owner_id ? latestPlan.get(store.billing_owner_id) : undefined;
    const planState = !plan ? "" : plan.valid_until && Date.parse(plan.valid_until) > now ? "Còn hiệu lực" : "Đã hết hạn";
    return [
      store.name, `/${store.slug}`, storeStatuses[store.status] ?? store.status, store.phone ?? "", store.address ?? "",
      nameOf(owner, profile), owner?.email ?? "", profile?.phone ?? owner?.phone ?? "",
      plan ? planName(plan.plan) : "", planState, csvDate(plan?.valid_until), staffCount.get(store.id) ?? 0, csvDate(store.created_at),
    ];
  });
}

export const storeDirectoryHeader = [
  "Tên cửa hàng", "Đường dẫn", "Trạng thái", "SĐT cửa hàng", "Địa chỉ", "Chủ quán", "Email chủ quán", "SĐT chủ quán",
  "Gói", "Tình trạng gói", "Hết hạn gói", "Số nhân viên", "Ngày đăng ký",
];

export async function accountDirectoryRows(admin: AdminClient) {
  const [users, members, stores, admins] = await Promise.all([
    allUsers(admin),
    readAll<MemberRow>((from, to) => admin.from("store_members").select("store_id, user_id, role, staff_role").order("user_id").order("store_id").range(from, to)),
    readAll<{ id: string; name: string }>((from, to) => admin.from("stores").select("id, name").order("id").range(from, to)),
    readAll<{ user_id: string }>((from, to) => admin.from("platform_admins").select("user_id").order("user_id").range(from, to)),
  ]);
  const adminIds = new Set(admins.map((row) => row.user_id));
  const storeNames = new Map(stores.map((store) => [store.id, store.name]));
  const memberships = new Map<string, MemberRow[]>();
  for (const member of members) memberships.set(member.user_id, [...(memberships.get(member.user_id) ?? []), member]);
  // Platform admins are managed on their own page and are left out, as on the account list.
  const regular = users.filter((user) => !adminIds.has(user.id))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  const profiles = await profilesFor(admin, regular.map((user) => user.id));
  const now = Date.now();
  return regular.map((user) => {
    const profile = profiles.get(user.id);
    const held = memberships.get(user.id) ?? [];
    const role = held.some((member) => member.role === "owner") ? "Chủ cửa hàng" : held.length ? "Nhân viên" : "Chưa có cửa hàng";
    const storesText = held.map((member) => {
      const name = storeNames.get(member.store_id) ?? member.store_id;
      const label = member.role === "owner" ? "Chủ quán" : staffRoleLabels[member.staff_role as StaffRole] ?? "Nhân viên";
      return `${name} (${label})`;
    }).join("; ");
    const suspended = Boolean(user.banned_until && Date.parse(user.banned_until) > now);
    const status = suspended ? "Đã khóa" : user.email && !user.email_confirmed_at ? "Chưa xác minh email" : "Đang hoạt động";
    const providers = (user.app_metadata.providers as string[] | undefined) ?? [];
    const login = providers.map((provider) => provider === "email" ? "Email" : provider === "google" ? "Google" : provider === "facebook" ? "Facebook" : provider).join(", ");
    return [
      nameOf(user, profile), user.email ?? "", profile?.phone ?? user.phone ?? "", role, storesText, status, login,
      csvDate(user.created_at), csvDateTime(user.last_sign_in_at),
    ];
  });
}

export const accountDirectoryHeader = [
  "Tên", "Email", "Số điện thoại", "Vai trò", "Cửa hàng", "Trạng thái", "Cách đăng nhập", "Ngày tạo", "Đăng nhập gần nhất",
];

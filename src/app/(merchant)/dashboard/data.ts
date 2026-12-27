import { cache } from "react";
import { redirect } from "next/navigation";
import { requireMerchantAccount } from "@/lib/platform-account";
import { requireLegalAcceptance } from "@/lib/legal/gate";
import { connection } from "next/server";
import { isMerchandiseMode, type MerchandiseMode } from "@/lib/merchandise-mode";
import { getStorePlanFeatures } from "@/lib/merchant-billing";
import { createClient } from "@/lib/supabase/server";
import { getActiveMembership } from "@/lib/active-store";
import { accountAvatarUrl } from "@/lib/avatar/url";
import { socialProfileName } from "@/lib/auth/social-name";
import { allStorePermissions, canOpenDashboardPath, dashboardHomeFor, isStaffRole, parseStorePermissions, type StorePermission } from "@/lib/store-permissions";

/**
 * The signed-in member, their active store and permissions. Cached for the request: the layout and
 * the page both ask for it and share one result. The account, legal and membership checks do not
 * depend on each other and run together; so do the store row and the permissions.
 */
export const getMerchantContext = cache(async function getMerchantContext() {
  await connection();
  const supabase = await createClient();
  const { data: authData } = await supabase.auth.getClaims();
  const userId = authData?.claims?.sub;

  if (!userId) redirect("/login");
  // The store and the member's permissions are read as soon as the membership is known, while the
  // account and legal checks are still running (one database round trip less on every page). Their
  // outcome is held back until those checks pass, so a redirect from them still comes first.
  const membershipRequest = getActiveMembership(supabase, userId);
  const storeRequest = membershipRequest
    .then(async (member) => {
      if (!member) return { store: null, access: { staffRole: null, permissions: [] as StorePermission[] } };
      const [storeResult, access] = await Promise.all([
        supabase
          .from("stores")
          .select("id, name, slug, status, phone, address, accepts_orders, delivery_enabled, delivery_radius_m, delivery_fee_vnd")
          .eq("id", member.store_id)
          .maybeSingle(),
        getStoreAccess(supabase, member.store_id),
      ]);
      if (storeResult.error || !storeResult.data) throw new Error("Không tải được cửa hàng đã chọn.");
      return { store: storeResult.data, access };
    })
    .then((value) => ({ value }), (reason: unknown) => ({ reason }));
  const [, , membership, profileResult] = await Promise.all([
    requireMerchantAccount(supabase),
    requireLegalAcceptance(),
    membershipRequest,
    supabase.from("profiles").select("avatar_path, display_name").eq("id", userId).maybeSingle(),
  ]);
  const storeOutcome = await storeRequest;
  if ("reason" in storeOutcome) throw storeOutcome.reason;
  const { store, access } = storeOutcome.value;

  const email = typeof authData.claims.email === "string" ? authData.claims.email : null;
  // Uploaded avatar first, then the Google/Facebook picture; a failed read only hides the uploaded one.
  const avatarPath = (profileResult.data?.avatar_path as string | null | undefined) ?? null;
  const avatarUrl = accountAvatarUrl(avatarPath, authData.claims.user_metadata);
  const socialName = socialProfileName(authData.claims.user_metadata, authData.claims.app_metadata?.providers);
  const { staffRole, permissions } = access;
  // The saved display name (account page), read here so the layout needs no query of its own.
  const savedDisplayName = (profileResult.data?.display_name as string | null | undefined) ?? null;
  return { supabase, userId, email, membership, store, staffRole, permissions, avatarUrl, avatarPath, socialName, savedDisplayName, requestedPlan: authData.claims.user_metadata?.requested_plan };
});

/*
 * Store facts the layout and the page both need. React cache shares one database call per request
 * between them (each page view used to ask twice). They read with the member's own session, so the
 * database still checks membership on every call.
 */

/** The store's merchandise mode ("general" when the check fails, as before). */
export const getStoreMode = cache(async function getStoreMode(storeId: string): Promise<MerchandiseMode> {
  const { supabase } = await getMerchantContext();
  const { data } = await supabase.rpc("get_store_merchandise_mode", { target_store: storeId });
  return isMerchandiseMode(data) ? data : "general";
});

/** Whether a platform module is on for the store; failed is true when the check itself errored. */
export const getStoreModuleEnabled = cache(async function getStoreModuleEnabled(storeId: string, module: string) {
  const { supabase } = await getMerchantContext();
  const { data, error } = await supabase.rpc("store_module_enabled", { target_store: storeId, target_module: module });
  return { enabled: !error && data === true, failed: Boolean(error) };
});

/** The paid features of the store's current plan. */
export const getPlanFeatures = cache(async function getPlanFeatures(storeId: string) {
  const { supabase } = await getMerchantContext();
  return getStorePlanFeatures(supabase, storeId);
});

/**
 * The caller's staff role and permissions in the store (my_store_access, 202612060001). Before that
 * migration the function does not exist and every member keeps the former full access.
 */
async function getStoreAccess(supabase: Awaited<ReturnType<typeof createClient>>, storeId: string) {
  const { data, error } = await supabase.rpc("my_store_access", { target_store: storeId });
  if (error?.code === "PGRST202") return { staffRole: null, permissions: allStorePermissions };
  if (error) throw new Error("Không xác minh được quyền trong cửa hàng.");
  const access = (data ?? {}) as { staff_role?: unknown; permissions?: unknown };
  return { staffRole: isStaffRole(access.staff_role) ? access.staff_role : null, permissions: parseStorePermissions(access.permissions) };
}

/** Where to send a member who may not open `path`: their main page, or the account page if that is this one. */
export function redirectToDashboardHome(permissions: readonly StorePermission[], path: string): never {
  const home = dashboardHomeFor(permissions);
  redirect(home === path || !canOpenDashboardPath(permissions, home) ? "/dashboard/account" : home);
}

/**
 * getMerchantContext for a page that needs a permission (see pageRules in store-permissions.ts).
 * The database checks every action again; this keeps staff away from pages they cannot use.
 */
export async function requireDashboardPage(path: string) {
  const context = await getMerchantContext();
  if (context.store && !canOpenDashboardPath(context.permissions, path)) redirectToDashboardHome(context.permissions, path);
  return context;
}

export function formatPrice(price: number) {
  return `${price.toLocaleString("vi-VN")}₫`;
}

export const orderStatusLabels: Record<string, string> = {
  pending: "Chờ xác nhận",
  confirmed: "Đã xác nhận",
  preparing: "Đang chuẩn bị",
  ready: "Sẵn sàng nhận / giao",
  out_for_delivery: "Đang giao",
  completed: "Hoàn tất",
  cancelled: "Đã hủy",
  rejected: "Đã từ chối",
};

export { reviewReportReasons } from "@/lib/review-reports";

export const dashboardMessages: Record<string, string> = {
  "store-changed": "Cửa hàng đang làm việc đã thay đổi. Hãy kiểm tra lại thông tin trước khi thực hiện thao tác.",
  "dine-in-enabled": "Đã bật gọi món tại bàn. Khách quét mã QR trên bàn là gọi được món.",
  "dine-in-disabled": "Đã tạm dừng gọi món tại bàn. Mã QR vẫn giữ nguyên, khách quét sẽ thấy thông báo tạm dừng.",
  "dine-in-failed": "Chưa đổi được cài đặt gọi món tại bàn. Hãy thử lại.",
  "table-saved": "Đã lưu bàn.",
  "table-invalid": "Tên bàn cần từ 1 đến 40 ký tự, khu vực tối đa 40 ký tự và thứ tự từ 0 đến 9999.",
  "table-name-taken": "Cửa hàng đã có bàn trùng tên. Hãy đặt tên khác.",
  "table-limit-failed": "Mỗi cửa hàng có tối đa 200 bàn.",
  "table-save-failed": "Chưa lưu được bàn. Hãy thử lại.",
  "table-qr-rotated": "Đã tạo mã QR mới. Mã cũ không dùng được nữa, hãy in lại và thay trên bàn.",
  "table-qr-failed": "Chưa tạo được mã QR mới. Hãy thử lại.",
  "table-deleted": "Đã xóa bàn.",
  "table-has-orders-failed": "Bàn này đã có đơn nên không xóa được. Bạn có thể tắt bàn để ngừng nhận gọi món.",
  "table-delete-failed": "Chưa xóa được bàn. Hãy thử lại.",
  "tables-owner-required": "Chỉ chủ cửa hàng mới thay đổi được bàn và cài đặt gọi món tại bàn.",
  "table-order-updated": "Đã cập nhật lần gọi món.",
  "dish-sold-out": "Đã báo hết món. Khách không đặt được món này đến 4 giờ sáng; bấm “Còn món” nếu có lại sớm hơn.",
  "dish-available": "Món đã được bán lại, khách đặt được ngay.",
  "dish-sold-out-failed": "Chưa đổi được trạng thái món. Hãy tải lại trang rồi thử lại.",
  "kitchen-order-failed": "Chưa cập nhật được phiếu bếp. Có thể quầy vừa xử lý đơn này hoặc khách đang yêu cầu hủy; trang đã được tải lại.",
  "table-order-failed":"Chưa cập nhật được lần gọi món. Có thể nhân viên khác vừa xử lý; trang đã được tải lại.",
  "table-bill-paid": "Đã thu tiền và đóng hóa đơn bàn.",
  "table-bill-unconfirmed-failed": "Bàn còn lần gọi chờ xác nhận. Hãy xác nhận hoặc từ chối trước khi thu tiền.",
  "table-bill-changed-failed": "Hóa đơn bàn vừa thay đổi (có món mới hoặc lần gọi bị hủy). Hãy kiểm tra lại rồi thu tiền.",
  "table-bill-failed": "Chưa thu tiền được. Hãy thử lại.",
  "table-bill-promotion-failed": "Mã giảm giá không dùng được cho hóa đơn này (sai mã, hết hạn, hết lượt hoặc chưa đủ giá trị tối thiểu). Hóa đơn chưa được thu tiền.",
  "table-bill-paid-discount": "Đã áp mã giảm giá, thu tiền và đóng hóa đơn bàn.",
  "table-bill-voided": "Đã hủy hóa đơn bàn. Các lần gọi được ghi là đã hủy kèm lý do, xem lại trong Lịch sử đơn hàng.",
  "table-bill-void-failed": "Chưa hủy được hóa đơn bàn. Hãy thử lại.",
  "table-bill-void-reason-invalid": "Hãy chọn hoặc nhập lý do hủy (2–200 ký tự).",
  "table-bill-void-owner-required": "Chỉ chủ cửa hàng mới hủy được hóa đơn bàn.",
  "invalid-business-category": "Hãy chọn ngành hàng hợp lệ trước khi tạo cửa hàng.",
  "invalid-store": "Hãy nhập tên cửa hàng và địa chỉ trang hợp lệ.",
  "invalid-store-province": "Hãy chọn tỉnh/thành phố và phường/xã của cửa hàng.",
  "invalid-store-profile": "Hãy nhập tên cửa hàng từ 2 đến 120 ký tự, đường dẫn hợp lệ và giới thiệu tối đa 500 ký tự.",
  "store-slug-taken": "Đường dẫn này đã được cửa hàng khác sử dụng. Hãy chọn đường dẫn khác.",
  "store-profile-update-failed": "Chưa lưu được thông tin cửa hàng. Hãy kiểm tra đường dẫn rồi thử lại.",
  "store-profile-updated": "Đã lưu thông tin cửa hàng.",
  "invalid-store-zalo": "Zalo chưa hợp lệ. Hãy nhập số điện thoại dùng Zalo hoặc link zalo.me.",
  "invalid-store-facebook": "Facebook chưa hợp lệ. Hãy dán link trang Facebook của quán, ví dụ facebook.com/tenquan.",
  "appearance-migration-required": "Cần chạy migration 017 và 018 trong Supabase trước khi tùy chỉnh giao diện cửa hàng.",
  "invalid-store-order-setting": "Trạng thái nhận đơn không hợp lệ.",
  "store-order-setting-failed": "Chưa thay đổi được trạng thái nhận đơn. Hãy tải lại trang rồi thử lại.",
  "store-orders-enabled": "Cửa hàng đã mở nhận đơn trở lại.",
  "store-orders-paused": "Cửa hàng đã tạm ngưng nhận đơn.",
  "invalid-store-order-hours": "Giờ mở và giờ đóng phải hợp lệ và khác nhau.",
  "store-order-hours-failed": "Chưa lưu được lịch nhận đơn. Vui lòng thử lại.",
  "store-order-hours-updated": "Đã lưu lịch nhận đơn.",
  "invalid-store-preparation": "Nhập số phút nguyên từ 1 đến 240 hoặc để trống.",
  "store-preparation-failed": "Chưa lưu được thời gian chuẩn bị. Vui lòng thử lại.",
  "store-preparation-updated": "Đã lưu thời gian chuẩn bị.",
  "invalid-order-ready-estimate": "Chọn thời gian chuẩn bị là 15, 30 hoặc 45 phút.",
  "invalid-payment-settings": "Thông tin ngân hàng chưa hợp lệ. Hãy kiểm tra ngân hàng, số tài khoản, tên chủ tài khoản và trạng thái.",
  "payment-settings-failed": "Chưa lưu được phương thức thanh toán. Hãy thử lại.",
  "payment-settings-updated": "Đã lưu phương thức thanh toán QR.",
  "payment-owner-required": "Chỉ chủ cửa hàng mới có thể thay đổi tài khoản nhận tiền.",
  "invalid-delivery-settings": "Bán kính giao hàng phải từ 0,5 đến 20 km; phí giao hàng và giá trị đơn tối thiểu không được âm.",
  "delivery-location-required": "Hãy lưu tọa độ cửa hàng trước khi bật giao hàng.",
  "delivery-settings-failed": "Chưa lưu được cài đặt giao hàng. Hãy thử lại.",
  "delivery-settings-updated": "Đã lưu cài đặt giao hàng.",
  "fulfillment-required": "Hãy bật ít nhất một hình thức: nhận tại cửa hàng hoặc giao tận nơi.",
  "invalid-location": "Hãy chọn vị trí cửa hàng trên bản đồ rồi lưu.",
  "location-update-failed": "Chưa cập nhật được vị trí cửa hàng.",
  "location-updated": "Đã lưu tọa độ cửa hàng.",
  "owner-required": "Chỉ chủ cửa hàng mới có thể thay đổi vị trí.",
  "store-create-failed": "Chưa tạo được cửa hàng. Tên địa chỉ có thể đã được dùng.",
  "membership-create-failed": "Cửa hàng đã tạo nhưng chưa gắn được tài khoản chủ cửa hàng. Hãy thử tải lại.",
  "store-created": "Đã tạo gian hàng ở trạng thái bản nháp.",
  "invalid-category": "Hãy nhập tên danh mục hợp lệ.",
  "category-create-failed": "Chưa tạo được danh mục. Kiểm tra tên có bị trùng không.",
  "category-created": "Đã thêm danh mục.",
  "invalid-reserved-store-slug": "Đường dẫn này dành riêng cho hệ thống. Hãy chọn đường dẫn khác.",
  "category-updated": "Đã cập nhật danh mục.",
  "category-deleted": "Đã xóa danh mục.",
  "category-image-cleanup-failed": "Đã cập nhật danh mục. Ảnh cũ chưa được dọn khỏi kho.",
  "category-delete-image-cleanup-failed": "Đã xóa danh mục. Ảnh cũ chưa được dọn khỏi kho.",
  "invalid-promotion": "Thông tin mã giảm giá chưa hợp lệ. Hãy kiểm tra mã, mức giảm, ngày áp dụng và giới hạn lượt dùng.",
  "promotion-create-failed": "Chưa tạo được mã. Mã này có thể đã tồn tại trong cửa hàng.",
  "promotion-created": "Đã tạo mã giảm giá.",
  "promotion-update-failed": "Chưa cập nhật được mã giảm giá. Hãy tải lại trang rồi thử lại.",
  "promotion-updated": "Đã cập nhật trạng thái mã giảm giá.",
  "promotion-visibility-updated": "Đã cập nhật việc hiện mã trên app khách hàng.",
  "invalid-product": "Hãy nhập tên sản phẩm, giá và số lượng tồn kho hợp lệ. Để trống số lượng nếu không giới hạn.",
  "invalid-product-image": "Ảnh không hợp lệ. Hãy chọn ảnh JPG, PNG hoặc WebP tối đa 5 MB.",
  "product-image-upload-failed": "Chưa tải được ảnh lên nên món chưa được lưu. Hãy kiểm tra kết nối rồi bấm lưu lại.",
  "product-create-failed": "Chưa thêm được sản phẩm. Có thể tên sản phẩm đã tồn tại.",
  "invalid-variants": "Hãy tạo ít nhất một tổ hợp và điền giá, tồn kho cho từng biến thể.",
  "variant-not-ready": "Sản phẩm có biến thể nháp chưa thể mở bán cho đến khi hoàn thiện chọn biến thể và trừ kho.",
  "variant-create-failed": "Chưa tạo được sản phẩm và biến thể. Hãy kiểm tra SKU trùng, dữ liệu và cập nhật cơ sở dữ liệu.",
  "variant-product-created": "Đã tạo sản phẩm và biến thể nháp. Chưa thể bán theo biến thể cho đến khi hoàn thiện giỏ hàng và tồn kho.",
  "product-created": "Đã thêm sản phẩm vào danh sách.",
  "invalid-product-update": "Thông tin sản phẩm chưa hợp lệ. Kiểm tra tên, giá, số lượng tồn kho, mô tả và trạng thái.",
  "menu-imported": "Đã thêm các món vào thực đơn ở trạng thái Nháp. Hãy thêm ảnh món, kiểm tra giá rồi bật bán.",
  "plan-product-limit": "Gói hiện tại đã đạt số món tối đa. Hãy xóa bớt món hoặc nâng cấp gói để thêm món mới.",
  "invalid-sale-price": "Giá khuyến mãi phải là số lớn hơn 0 và thấp hơn giá cơ bản. Để trống nếu món không giảm giá.",
  "product-update-failed": "Chưa lưu được sản phẩm. Tên đường dẫn có thể đã được dùng.",
  "product-updated": "Đã lưu thay đổi sản phẩm.",
  "invalid-product-options": "Hãy nhập tên nhóm và ít nhất 2 lựa chọn; phụ thu là số tiền không âm (để trống nếu không tính thêm).",
  "product-options-save-failed": "Chưa lưu được nhóm tùy chọn. Hãy kiểm tra lại các lựa chọn rồi thử lại.",
  "product-options-saved": "Đã lưu nhóm tùy chọn sản phẩm.",
  "product-options-limit": "Mỗi sản phẩm chỉ có thể có tối đa 40 nhóm tùy chọn.",
  "product-options-delete-failed": "Chưa xóa được nhóm tùy chọn. Hãy tải lại trang rồi thử lại.",
  "product-options-deleted": "Đã xóa nhóm tùy chọn sản phẩm.",
  "product-updated-image-cleanup-failed": "Đã lưu sản phẩm nhưng chưa dọn được ảnh cũ khỏi kho. Bạn có thể tiếp tục sử dụng sản phẩm như bình thường.",
  "product-hidden": "Đã ẩn sản phẩm khỏi cửa hàng.",
  "product-shown": "Sản phẩm đã được hiển thị trên cửa hàng.",
  "product-visibility-failed": "Chưa đổi được trạng thái hiển thị sản phẩm. Hãy tải lại trang rồi thử lại.",
  "product-delete-failed": "Chưa xóa được sản phẩm. Hãy tải lại trang rồi thử lại.",
  "product-deleted": "Đã xóa sản phẩm khỏi danh sách sản phẩm.",
  "products-bulk-shown": "Đã bật bán các món đã chọn. Khách đã thấy các món này.",
  "products-bulk-hidden": "Đã ẩn các món đã chọn khỏi thực đơn của khách.",
  "products-bulk-moved": "Đã chuyển các món đã chọn sang danh mục mới.",
  "products-bulk-deleted": "Đã xóa các món đã chọn. Đơn hàng cũ vẫn giữ tên món.",
  "products-bulk-deleted-image-cleanup-failed": "Đã xóa các món đã chọn, nhưng còn vài ảnh món chưa dọn được khỏi kho ảnh.",
  "products-bulk-failed": "Chưa cập nhật được các món đã chọn. Hãy tải lại trang rồi thử lại.",
  "products-bulk-invalid": "Lựa chọn chưa hợp lệ. Hãy chọn lại món (tối đa 200 món mỗi lần).",
  "menu-order-saved": "Đã lưu thứ tự thực đơn. Khách sẽ thấy danh mục và món theo thứ tự mới.",
  "menu-order-failed": "Chưa lưu được thứ tự thực đơn. Hãy tải lại trang rồi thử lại.",
  "menu-order-invalid": "Thứ tự gửi lên chưa hợp lệ. Hãy tải lại trang rồi sắp xếp lại.",
  "menu-order-migration-required": "Cần chạy migration 202612060012_menu_sort_order.sql trước khi sắp xếp thực đơn.",
  "product-deleted-image-cleanup-failed": "Đã xóa sản phẩm nhưng chưa dọn được ảnh khỏi kho lưu trữ.",
  "invalid-order-status": "Trạng thái đơn hàng không hợp lệ.",
  "order-status-failed": "Chưa cập nhật được đơn. Có thể trạng thái đã đổi ở nơi khác.",
  "order-status-updated": "Đã cập nhật trạng thái đơn hàng.",
  "delivery-already-taken": "Đơn này đã có người nhận đi giao. Danh sách đã được tải lại.",
  "delivery-taken-by-other": "Đơn này do người khác đang giao. Chỉ người nhận đơn, chủ cửa hàng hoặc quản lý báo giao thành công được.",
  "delivery-reassigned": "Đã chọn người giao. Người giao sẽ nhận thông báo để nhận đơn.",
  "delivery-accept-required": "Bạn cần bấm “Nhận đơn” trước khi bắt đầu giao.",
  "delivery-accepted": "Đã nhận đơn. Bấm “Bắt đầu giao” khi lấy món.",
  "delivery-declined": "Đã từ chối đơn. Chủ cửa hàng sẽ chọn người giao khác.",
  "delivery-response-failed": "Chưa gửi được câu trả lời. Có thể đơn đã được giao cho người khác.",
  "delivery-reassign-failed": "Chưa đổi được người giao. Có thể đơn đã giao xong hoặc người này không còn nhận giao hàng.",
  "unfulfilled-order-cancelled": "Đã hủy đơn và ghi lại lý do. Số phần đã làm không được hoàn lại vào món.",
  "invalid-cancel-reason": "Hãy chọn hoặc nhập lý do hủy đơn (2–200 ký tự).",
  "cancellation-decision-failed": "Chưa xử lý được yêu cầu hủy. Có thể đơn đã được cập nhật ở nơi khác.",
  "cancellation-request-approved": "Đã chấp nhận yêu cầu hủy.",
  "cancellation-request-declined": "Đã từ chối yêu cầu hủy.",
  "payment-confirmation-failed": "Chưa xác nhận được khoản chuyển. Có thể đơn đã đổi trạng thái hoặc không còn chờ thanh toán.",
  "payment-confirmed": "Đã xác nhận thanh toán.",
  "cash-shift-opened": "Đã mở ca. Tiền bạn thu từ bây giờ được tính vào ca của bạn.",
  "cash-shift-required": "Bạn cần mở ca trước khi thu tiền. Vào trang Đối soát ca, đếm tiền đầu ca và bấm mở ca rồi thử lại.",
  "order-refund-failed": "Chưa ghi nhận được hoàn tiền. Hãy kiểm tra trạng thái đơn và quyền chủ cửa hàng.",
  "delivery-locked-failed": "Đơn đang được giao. Chỉ người giao báo giao thành công hoặc giao không thành công.",
  "order-refund-recorded": "Đã ghi nhận hoàn tiền cho đơn hàng.",
  "order-refund-invalid": "Mã giao dịch tối đa 60 ký tự, ghi chú tối đa 250 ký tự.",
  "order-refund-receipt-required": "Cần ảnh biên lai chuyển khoản để ghi nhận hoàn tiền. Hãy chọn lại ảnh và thử lại.",
  "review-reply-saved": "Đã đăng câu trả lời của quán.",
  "review-reply-removed": "Đã xóa câu trả lời của quán.",
  "review-reply-failed": "Chưa lưu được câu trả lời. Hãy thử lại.",
  "review-reported": "Đã gửi báo cáo. GrowDesk sẽ xem xét và phản hồi trên trang này.",
  "review-report-invalid": "Hãy chọn lý do báo cáo (lý do khác cần ghi rõ).",
  "review-report-failed": "Chưa gửi được báo cáo. Đánh giá này có thể đã được báo cáo trước đó.",
  "verification-failed": "Liên kết xác nhận không hợp lệ hoặc đã hết hạn. Hãy thử đăng nhập lại.",
};

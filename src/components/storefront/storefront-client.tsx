"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { platformHref } from "@/lib/store-url";
import { rememberOrder } from "@/lib/remembered-orders";
import { useRouter } from "next/navigation";
import Image from "next/image";
import dynamic from "next/dynamic";
import type { createClient } from "@/lib/supabase/client";
import type { BankTransferDetails } from "@/components/retail/bank-transfer-qr";
import SidebarIcon from "@/components/ui/sidebar-icon";
import { getStoreBannerUrls, type StoreThemePreset, type StorefrontLayoutPreset, type StorefrontSection, type StorefrontStyle } from "@/lib/store-appearance";
import StoreBannerSlideshow from "@/components/storefront/store-banner-slideshow";
import RetailHeaderCart from "./retail-header-cart";
import RetailThemeBrand from "./retail-theme-brand";
import RetailThemeNavigation from "./retail-theme-navigation";
import ThemeHeader, { themeHeaderProps, usesThemeHeaderLayout } from "./theme-header";
import {designStyle} from '@/lib/store-theme-design';
import { brandColorStyle } from "@/lib/brand-color";
import type { CheckoutAddress } from "@/components/retail/checkout-address-fields";
import type { RetailVariant } from "@/components/storefront/retail-variant-picker";
import type { ThemeManifest } from "@/lib/theme-studio";
import { getOrderHoursStatus, todayOrderHoursLabel, type OrderHours } from "@/lib/store-order-hours";
import "./storefront-closed-notice.css";
import "./storefront-styles.css";
import "./storefront-home.css";
import "./storefront-foodie.css";
import "./storefront-product-picker.css";
import "./storefront-dialogs.css";
import { featureEnabled } from "@/lib/mvp-features";
import { normalizePhone, phoneFormatHint } from "@/lib/phone";

// Loaded only when needed, so the menu page ships less JavaScript: the order list, the delivery
// address form (with its province/ward list and map), the bank QR, and the retail-only views.
const StoreOrders = dynamic(() => import("./store-orders"));
const CheckoutAddressFields = dynamic(() => import("@/components/retail/checkout-address-fields"));
const BankTransferQr = dynamic(() => import("@/components/retail/bank-transfer-qr"));
const RetailStorefront = dynamic(() => import("@/components/storefront/retail-storefront"));
const RetailCart = dynamic(() => import("@/components/retail/retail-cart"));
const RetailCheckout = dynamic(() => import("@/components/retail/retail-checkout"));

// The Supabase browser client is only needed once the guest checks a promo code, places an order
// or waits for a bank transfer, so it is imported on first use instead of with the page.
let browserSupabase: Promise<ReturnType<typeof createClient>> | null = null;
function loadSupabase() {
  browserSupabase ??= import("@/lib/supabase/client").then((module) => module.createClient());
  return browserSupabase;
}

export type StorefrontCategory = { id: string; name: string; image: string | null };

export type StorefrontProductOption = {
  id: string;
  name: string;
  price_adjustment_vnd: number;
};

export type StorefrontProductOptionGroup = {
  id: string;
  name: string;
  selection_mode: "single" | "multiple";
  min_selections: number;
  max_selections: number;
  options: StorefrontProductOption[];
};

export type StorefrontProduct = {
  id: string;
  name: string;
  description: string;
  /** Price charged: the sale price while a dish is on sale. */
  price: number;
  /** Base price, only set while the dish is on sale (shown struck through). */
  originalPrice?: number;
  category: string;
  label: string;
  image: string;
  stock_quantity: number | null;
  optionGroups: StorefrontProductOptionGroup[];
  variants?: RetailVariant[];
};

/** One guest's review of a whole order (migration 202612090010). */
export type StorefrontReview = {
  id: string;
  displayName: string;
  /** Dishes of the reviewed order (get_public_review_dishes). */
  dishes: string[];
  rating: number;
  body: string;
  createdAt: string;
  /** The store's public reply (migration 202612090009). */
  ownerReply?: string | null;
};

export type StorefrontData = {
  merchandiseMode?: "retail" | "general";
  store: {
    id: string;
    name: string;
    slug: string;
    description: string;
    phone: string | null;
    address: string | null;
    /** https://zalo.me/… and https://www.facebook.com/… only (checked by the DB); null when unset. */
    zalo_url?: string | null;
    facebook_url?: string | null;
    logo_url: string | null;
    banner_url: string | null;
    banner_urls?: string[];
    theme_preset: StoreThemePreset;
    /** Free brand colour (#rrggbb) replacing the preset's colours; null or absent keeps the preset. */
    brand_color?: string | null;
    storefront_style: StorefrontStyle;
    storefront_layout: StorefrontLayoutPreset;
    storefront_section_order: StorefrontSection[];
    storefront_hidden_sections: StorefrontSection[];
    managedTheme?: Pick<ThemeManifest, "headline" | "density" | "settings">;
    accepts_orders: boolean;
    orderHours: OrderHours | null;
    delivery_enabled: boolean;
    delivery_radius_m: number;
    location?: { latitude: number; longitude: number } | null;
    delivery_fee_vnd: number;
    /** Item subtotal a delivery order needs; 0 means no minimum. */
    delivery_min_order_vnd?: number;
    /** False when the store only delivers. */
    pickup_enabled?: boolean;
    ghnCheckoutEnabled?: boolean;
    bankTransfer: null | {
      bank_code: string;
      bank_name: string;
      account_number: string;
      account_name: string;
    };
  };
  categories: StorefrontCategory[];
  products: StorefrontProduct[];
  bestsellerIds?: string[];
  reviews: StorefrontReview[];
  /** Published reviews per star, index 0 = 1 star (all of them, not only the loaded list). */
  reviewCounts?: number[];
  /** Paid or completed orders that included each dish, by product id (get_public_dish_purchases). */
  dishPurchases?: Record<string, number>;
  initialTimestamp: number;
  themeSections?: ReactNode;
  storefrontHomeHref?: string;
  /** "orders": the store's "Đơn hàng" page (same header, cart and tab bar, the guest's orders instead of the menu). */
  view?: "orders";
  retailCartIcon?: import("@/lib/theme-pages").RetailCartIconAppearance;
  retailBrand?: import("@/lib/theme-pages").RetailBrandAppearance;
  retailNavigation?: import("./retail-theme-navigation").RetailNavigation;
  detailAppearance?: import("@/lib/theme-pages").ProductDetailAppearance;
  cartAppearance?: import("@/lib/theme-pages").CartAppearance;
  themeEntry?: { category?: string; search?: string; productId?: string; cart?: boolean; fullMenu?: boolean };
};

const formatPrice = (price: number) => `${price.toLocaleString("vi-VN")}₫`;
/** Discount shown on the sale badge, at least 1%. */
const salePercent = (price: number, originalPrice: number) => Math.max(1, Math.round((1 - price / originalPrice) * 100));
const formatDistance = (meters: number) => `${(meters / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} km`;

type CartLine = { id: string; productId: string; optionIds: string[]; variantId?: string; quantity: number };
type ActivePanel = "cart" | "checkout" | "success" | "customize" | null;
type OrderPayment = {
  method: "cash_on_pickup" | "bank_transfer";
  amount: number;
  details: BankTransferDetails | null;
};
type OrderDelivery = {
  method: "pickup" | "delivery";
  address: string | null;
  fee: number;
  distance: number | null;
};
type AppliedPromotion = { code: string; discountVnd: number; subtotalVnd: number };

function StoreClosedNotice({ paused, nextOpening, onDismiss }: {
  paused: boolean;
  nextOpening: string | null;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  return (
    <dialog ref={ref} className="storefront-closed-notice" aria-labelledby="storefront-closed-title" aria-describedby="storefront-closed-message" onClose={onDismiss}>
      <form method="dialog">
        <button className="storefront-closed-dismiss" type="submit" aria-label="Đóng thông báo">×</button>
        <div className="storefront-closed-icon" aria-hidden="true"><span /></div>
        <h2 id="storefront-closed-title">Cửa hàng đang đóng</h2>
        <p id="storefront-closed-message">{paused ? "Cửa hàng đang tạm ngưng nhận đơn." : "Cửa hàng đã ngoài giờ nhận đơn."} Bạn vẫn có thể xem sản phẩm.</p>
        {!paused && nextOpening && (
          <p className="storefront-closed-hours"><span>Mở lại lúc</span><strong>{nextOpening}</strong></p>
        )}
        <button className="storefront-closed-menu" type="submit">Xem sản phẩm <span aria-hidden="true">→</span></button>
      </form>
    </dialog>
  );
}

export default function StorefrontClient({ store, categories, products, bestsellerIds = [], reviews, reviewCounts, dishPurchases = {}, initialTimestamp, merchandiseMode = "general", themeSections, themeEntry, cartAppearance, detailAppearance, retailNavigation, retailBrand, retailCartIcon, storefrontHomeHref, view }: StorefrontData) {
  const ordersView = view === "orders";
  const router = useRouter();
  const [timestamp, setTimestamp] = useState(initialTimestamp);
  useEffect(() => {
    if (!store.orderHours) return;
    const timer = window.setInterval(() => setTimestamp(Date.now()), 10_000);
    return () => window.clearInterval(timer);
  }, [store.orderHours]);
  const hoursStatus = getOrderHoursStatus(store.orderHours, Math.max(timestamp, initialTimestamp));
  // Info row under the hero: only facts from the store's own settings (delivery, hours, payment).
  const todayHours = store.orderHours ? todayOrderHoursLabel(store.orderHours, Math.max(timestamp, initialTimestamp)) : null;
  const infoTiles: { icon: Parameters<typeof SidebarIcon>[0]["name"]; title: string; detail: string }[] = [
    store.delivery_enabled
      ? { icon: "delivery", title: "Giao hàng", detail: [store.delivery_radius_m > 0 && `trong ${formatDistance(store.delivery_radius_m)}`, store.delivery_fee_vnd > 0 ? `phí ${formatPrice(store.delivery_fee_vnd)}` : "miễn phí giao"].filter(Boolean).join(" · ") }
      : { icon: "store", title: "Tự đến lấy", detail: "nhận món tại quán" },
    !store.accepts_orders ? { icon: "calendar", title: "Tạm ngưng", detail: "quán chưa nhận đơn" }
      : !store.orderHours ? { icon: "calendar", title: "Nhận đơn", detail: "cả ngày" }
      : todayHours ? { icon: "calendar", title: "Hôm nay", detail: todayHours }
      : { icon: "calendar", title: "Hôm nay nghỉ", detail: hoursStatus.nextOpening ? `mở lại ${hoursStatus.nextOpening}` : "chưa có giờ nhận đơn" },
    { icon: "payment", title: "Thanh toán", detail: store.bankTransfer ? "tiền mặt · chuyển khoản QR" : "tiền mặt khi nhận" },
    { icon: "shield", title: "Đặt nhanh", detail: "không cần tài khoản" },
  ];
  const acceptsOrders = store.accepts_orders && hoursStatus.open;
  const closedMessage = !store.accepts_orders ? "Cửa hàng tạm ngưng nhận đơn"
    : hoursStatus.nextOpening ? `Quán mở lại lúc ${hoursStatus.nextOpening}` : "Quán đang ngoài giờ nhận đơn";
  const [closedNoticeDismissed, setClosedNoticeDismissed] = useState(false);
  const closedOnEntry = !store.accepts_orders || !getOrderHoursStatus(store.orderHours, initialTimestamp).open;
  const contentOrder = (section: StorefrontSection) => 2 + store.storefront_section_order.indexOf(section);
  // MVP: reviews and promotion codes are switched off platform-wide.
  const promotionsEnabled = featureEnabled("promotions");
  const isSectionVisible = (section: StorefrontSection) => !store.storefront_hidden_sections.includes(section) && (section !== "reviews" || featureEnabled("reviews"));
  const [activeCategory, setActiveCategory] = useState<string | null>(themeEntry?.category ?? null);
  const [search, setSearch] = useState(themeEntry?.search ?? "");
  const [showFullMenu, setShowFullMenu] = useState(themeEntry?.fullMenu ?? false);
  const [showAllReviews, setShowAllReviews] = useState(false);
  const menuHeadingRef = useRef<HTMLHeadingElement>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [retailCartView, setRetailCartView] = useState(themeEntry?.cart ?? false);
  const [retailCheckoutView, setRetailCheckoutView] = useState(false);
  const [retailCheckoutError, setRetailCheckoutError] = useState("");
  const retailCheckoutPending = useRef(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(merchandiseMode === "retail" ? null : themeEntry?.cart ? "cart" : themeEntry?.productId ? "customize" : null);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout") === "1";
    const viewCart = params.get("cart") === "1";
    const frame = window.requestAnimationFrame(() => { try {
      const key = `growdesk-checkout:${store.id}`;
      const saved = (checkout ? localStorage.getItem(key) : null) || sessionStorage.getItem(`growdesk-cart:${store.id}`);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setCart(parsed.filter((line): line is CartLine =>
          line && typeof line.id === "string" && typeof line.productId === "string" &&
          Array.isArray(line.optionIds) && Number.isInteger(line.quantity) && line.quantity > 0 && line.quantity <= 20));
        localStorage.removeItem(key);
        sessionStorage.removeItem(`growdesk-cart:${store.id}`);
      }
      if (merchandiseMode === "retail" && (checkout || viewCart)) setRetailCartView(true);
      // The shared header links to ?cart=1 from standalone pages; other store types open the cart panel.
      else if (viewCart) setActivePanel("cart");
      if (params.get("search")) { setSearch(params.get("search") || ""); setShowFullMenu(true); }
      const url = new URL(window.location.href);
      url.searchParams.delete("checkout");
      url.searchParams.delete("cart");
      window.history.replaceState(window.history.state, "", url);
    } catch { /* A disabled or unavailable localStorage leaves the cart empty. */ } });
    return () => window.cancelAnimationFrame(frame);
  }, [merchandiseMode, store.id, store.managedTheme]);
  const [orderCode, setOrderCode] = useState("");
  const [orderEmail, setOrderEmail] = useState("");
  const [orderPhone, setOrderPhone] = useState("");
  const [emailNotificationStatus, setEmailNotificationStatus] = useState<"sending" | "sent" | "failed" | null>(null);
  const [placedOrderTotal, setPlacedOrderTotal] = useState(0);
  const [placedOrderDiscount, setPlacedOrderDiscount] = useState(0);
  const [placedPromotionCode, setPlacedPromotionCode] = useState("");
  const [promotionCodeInput, setPromotionCodeInput] = useState("");
  const [appliedPromotion, setAppliedPromotion] = useState<AppliedPromotion | null>(null);
  const [promotionFeedback, setPromotionFeedback] = useState<{ message: string; isError: boolean } | null>(null);
  const [isApplyingPromotion, setIsApplyingPromotion] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cash_on_pickup" | "bank_transfer">("cash_on_pickup");
  const [orderPayment, setOrderPayment] = useState<OrderPayment | null>(null);
  const [qrPaymentStatus, setQrPaymentStatus] = useState<"waiting" | "paid" | "closed">("waiting");

  useEffect(() => {
    if (activePanel !== "success" || orderPayment?.method !== "bank_transfer" ||
        !orderPayment.details || !orderCode || !orderPhone || qrPaymentStatus !== "waiting") return;
    let disposed = false;
    let checking = false;
    async function checkPayment() {
      if (disposed || checking || document.hidden) return;
      checking = true;
      try {
        const { data, error } = await (await loadSupabase()).rpc("track_guest_order", {
          requested_public_code: orderCode,
          requested_customer_phone: orderPhone,
        });
        if (disposed || error || !data) return;
        if (data.status === "cancelled" || data.status === "rejected") setQrPaymentStatus("closed");
        else if (data.payment_status === "paid") setQrPaymentStatus("paid");
      } catch {
        // A temporary lookup failure will be retried on the next interval.
      } finally {
        checking = false;
      }
    }
    void checkPayment();
    const timer = window.setInterval(() => void checkPayment(), 5000);
    document.addEventListener("visibilitychange", checkPayment);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", checkPayment);
    };
  }, [activePanel, orderCode, orderPhone, orderPayment, qrPaymentStatus]);
  const pickupEnabled = store.pickup_enabled !== false;
  const [fulfillmentMethod, setFulfillmentMethod] = useState<"pickup" | "delivery">(pickupEnabled ? "pickup" : "delivery");
  const [checkoutAddress, setCheckoutAddress] = useState<CheckoutAddress | null>(null);
  const [ghnQuote, setGhnQuote] = useState<{ id: string; address: string; fee: number; expiresAt: string } | null>(null);
  const [ghnQuoteError, setGhnQuoteError] = useState("");
  const [quoteRetry, setQuoteRetry] = useState(0);
  const [orderDelivery, setOrderDelivery] = useState<OrderDelivery | null>(null);
  const [orderError, setOrderError] = useState("");
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [addedProduct, setAddedProduct] = useState<string | null>(null);
  const [customizingProductId, setCustomizingProductId] = useState<string | null>(themeEntry?.productId ?? null);
  const [customizingQuantity, setCustomizingQuantity] = useState(1);
  const [optionSelections, setOptionSelections] = useState<Record<string, string[]>>({});
  const [optionError, setOptionError] = useState("");
  const dialogRef = useRef<HTMLElement | null>(null);
  const dialogCloseRef = useRef<HTMLButtonElement | null>(null);
  const dialogTriggerRef = useRef<HTMLElement | null>(null);
  // Add-to-cart feedback: the dish picture flies to the header cart, the badge bumps and a short
  // toast confirms what was added (the picker closes, so this is the only visible feedback).
  const cartButtonRef = useRef<HTMLButtonElement | null>(null);
  const cartToastTimer = useRef<number | null>(null);
  const [cartBump, setCartBump] = useState(0);
  const [cartToast, setCartToast] = useState<{ key: number; text: string } | null>(null);
  const [headerScrolled, setHeaderScrolled] = useState(false);
  // Phones: the search box stays hidden behind a magnifier button next to the cart until tapped.
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!activePanel) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogCloseRef.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setActivePanel(null);
        window.requestAnimationFrame(() => dialogTriggerRef.current?.focus());
        return;
      }
      if (event.key === "Tab") {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>("button, input, select, textarea, [href], [tabindex]:not([tabindex='-1'])");
        const enabled = Array.from(focusable ?? []).filter((element) => !element.hasAttribute("disabled"));
        if (!enabled.length) return;
        const first = enabled[0];
        const last = enabled[enabled.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activePanel]);
  const categoryNames = [...new Set([
    ...categories.map((category) => category.name),
    ...products.map((product) => product.category),
  ])];
  const categoryImages = new Map<string, string>();
  for (const category of categories) {
    if (category.image) categoryImages.set(category.name, category.image);
  }
  for (const product of products) {
    if (product.image && !categoryImages.has(product.category)) {
      categoryImages.set(product.category, product.image);
    }
  }

  const cartLines = cart.flatMap((line) => {
    const product = products.find((item) => item.id === line.productId);
    if (!product) return [];
    const variant = product.variants?.find((item) => item.id === line.variantId);
    const selectedOptions = product.optionGroups.flatMap((group) => group.options
      .filter((option) => line.optionIds.includes(option.id))
      .map((option) => ({ group: group.name, option })));
    return [{
      ...line,
      product,
      unitPrice: (variant?.price ?? product.price) + selectedOptions.reduce((sum, item) => sum + item.option.price_adjustment_vnd, 0),
      optionLabels: [...(variant ? Object.entries(variant.attributes).map(([name, value]) => `${name}: ${value}`) : []), ...selectedOptions.map((item) => `${item.group}: ${item.option.name}`)],
    }];
  });
  const customizingProduct = products.find((product) => product.id === customizingProductId) ?? null;
  const customizingProductQuantity = customizingProduct
    ? cart.filter((line) => line.productId === customizingProduct.id).reduce((sum, line) => sum + line.quantity, 0)
    : 0;
  const availablePickerQuantity = customizingProduct
    ? Math.max(0, Math.min(20, customizingProduct.stock_quantity ?? 20) - customizingProductQuantity)
    : 0;
  const customizingUnitPrice = customizingProduct
    ? customizingProduct.price + customizingProduct.optionGroups.reduce((total, group) => total + group.options
        .filter((option) => (optionSelections[group.id] ?? []).includes(option.id))
        .reduce((sum, option) => sum + option.price_adjustment_vnd, 0), 0)
    : 0;
  const selectedOptionCount = Object.values(optionSelections).reduce((count, ids) => count + ids.length, 0);
  const cartCount = cart.reduce((count, line) => count + line.quantity, 0);
  const cartTotal = cartLines.reduce(
    (total, line) => total + line.unitPrice * line.quantity,
    0,
  );
  // Delivery needs the item subtotal (before discounts) to reach the store's minimum.
  const deliveryMinimum = Number(store.delivery_min_order_vnd ?? 0);
  const deliveryShortfall = deliveryMinimum > 0 ? Math.max(0, deliveryMinimum - cartTotal) : 0;
  const promotionForCart = appliedPromotion?.subtotalVnd === cartTotal ? appliedPromotion : null;
  const promotionDiscount = promotionForCart?.discountVnd ?? 0;
  const orderItems = useMemo(() => cart.map((line) => ({
    product_id: line.productId,
    quantity: line.quantity,
    option_ids: line.optionIds,
    ...(line.variantId ? { variant_id: line.variantId } : {}),
  })), [cart]);
  const ghnDelivery = Boolean(store.ghnCheckoutEnabled && fulfillmentMethod === "delivery");
  const checkoutOpen = retailCheckoutView || activePanel === "checkout";
  const deliveryFee = store.ghnCheckoutEnabled ? ghnQuote?.fee ?? 0 : Number(store.delivery_fee_vnd);
  const checkoutTotal = cartTotal + (fulfillmentMethod === "delivery" ? deliveryFee : 0) - promotionDiscount;
  const [quotedItems, setQuotedItems] = useState<typeof orderItems | null>(null);
  const quoteReady = ghnQuote !== null && quotedItems === orderItems && checkoutAddress !== null;
  const deliveryFeeLabel = ghnDelivery && !quoteReady ? "Chưa có báo giá" : formatPrice(deliveryFee);

  useEffect(() => {
    if (!checkoutOpen || !ghnDelivery || !checkoutAddress || !orderItems.length) return;
    const controller = new AbortController();
    let expires: number | undefined;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/shipping/ghn-quote", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slug: store.slug, items: orderItems, ...checkoutAddress }),
          signal: controller.signal,
        });
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!response.ok) throw new Error(data.message);
        if (!Number.isSafeInteger(data.fee) || !Number.isFinite(Date.parse(data.expiresAt))) {
          throw new Error("GHN chưa trả về báo giá hợp lệ.");
        }
        setGhnQuote(data);
        setQuotedItems(orderItems);
        setGhnQuoteError("");
        expires = window.setTimeout(() => {
          setGhnQuote(null);
          setQuoteRetry((value) => value + 1);
        }, Math.max(0, Date.parse(data.expiresAt) - Date.now()));
      } catch (error) {
        if (!controller.signal.aborted) {
          setGhnQuote(null);
          setGhnQuoteError(error instanceof Error && error.message ? error.message : "Chưa lấy được phí GHN.");
        }
      }
    }, 500);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(expires);
    };
  }, [checkoutOpen, ghnDelivery, checkoutAddress, orderItems, quoteRetry, store.slug]);

  const quoteStatus = ghnDelivery ? (
    <div className="checkout-ghn-quote" aria-live="polite">
      {ghnQuoteError ? <><p>{ghnQuoteError}</p><button type="button" onClick={() => { setGhnQuoteError(""); setQuoteRetry((value) => value + 1); }}>Thử lấy phí lại</button></> :
        <p>{quoteReady ? "Đã lấy phí GHN Staging." : checkoutAddress ? "Đang lấy phí GHN…" : "Chọn địa chỉ đầy đủ để tính phí GHN."}</p>}
    </div>
  ) : null;

  const visibleProducts = useMemo(
    () =>
      products.filter((product) => {
        const matchesCategory =
          activeCategory === null || product.category === activeCategory;
        const matchesSearch = product.name
          .toLocaleLowerCase("vi-VN")
          .includes(search.trim().toLocaleLowerCase("vi-VN"));
        return matchesCategory && matchesSearch;
      }),
    [activeCategory, products, search],
  );
  const bestsellerSet = new Set(bestsellerIds);
  // Hero picture when the store has no banner: its best-selling dish with a photo, else the first
  // photo in menu order (first category first, so a main dish rather than a drink).
  const heroImage = bestsellerIds.map((id) => products.find((product) => product.id === id)?.image).find(Boolean)
    ?? categoryNames.map((category) => products.find((product) => product.category === category && product.image)?.image).find(Boolean);
  const menuSections: { key: string; title: string; items: StorefrontProduct[] }[] = [];
  if (activeCategory !== null || search.trim()) {
    menuSections.push({ key: "filtered", title: activeCategory ?? "Kết quả tìm món", items: visibleProducts });
  } else {
    const productsById = new Map(products.map((product) => [product.id, product]));
    const bestsellers = bestsellerIds.flatMap((id) => {
      const product = productsById.get(id);
      return product && product.stock_quantity !== 0 ? [product] : [];
    });
    if (bestsellers.length) menuSections.push({ key: "bestsellers", title: "Món ăn nổi bật", items: bestsellers });

    const productsByCategory = new Map<string, StorefrontProduct[]>();
    for (const product of products) {
      const items = productsByCategory.get(product.category) ?? [];
      items.push(product);
      productsByCategory.set(product.category, items);
    }
    for (const category of categoryNames) {
      const items = productsByCategory.get(category);
      if (items?.length) menuSections.push({ key: `category-${category}`, title: category, items });
    }
    if (!menuSections.length) menuSections.push({ key: "empty", title: "Thực đơn", items: [] });
  }

  useEffect(() => {
    const onScroll = () => setHeaderScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (cartToastTimer.current !== null) window.clearTimeout(cartToastTimer.current);
    };
  }, []);

  function animateAddToCart(product: StorefrontProduct, quantity: number) {
    setCartToast({ key: Date.now(), text: `Đã thêm ${quantity} × ${product.name}` });
    if (cartToastTimer.current !== null) window.clearTimeout(cartToastTimer.current);
    cartToastTimer.current = window.setTimeout(() => setCartToast(null), 2600);

    const target = cartButtonRef.current;
    const trigger = dialogTriggerRef.current;
    const source = trigger?.closest(".product-card")?.querySelector(".product-image") ?? trigger;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = source?.getBoundingClientRect();
    const to = target?.getBoundingClientRect();
    if (reduceMotion || !from?.width || !to?.width || typeof document.body.animate !== "function") {
      setCartBump((count) => count + 1);
      return;
    }
    const size = Math.max(44, Math.min(96, from.width, from.height));
    const ghost = document.createElement(product.image ? "img" : "div");
    ghost.className = "cart-fly";
    if (ghost instanceof HTMLImageElement && product.image) { ghost.src = product.image; ghost.alt = ""; }
    ghost.setAttribute("aria-hidden", "true");
    Object.assign(ghost.style, {
      left: `${from.left + from.width / 2 - size / 2}px`,
      top: `${from.top + from.height / 2 - size / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
    });
    document.body.appendChild(ghost);
    const dx = to.left + to.width / 2 - (from.left + from.width / 2);
    const dy = to.top + to.height / 2 - (from.top + from.height / 2);
    const flight = ghost.animate([
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 90}px) scale(.75)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0.5 },
    ], { duration: 720, easing: "cubic-bezier(.45, 0, .25, 1)" });
    const land = () => { ghost.remove(); setCartBump((count) => count + 1); };
    flight.onfinish = land;
    flight.oncancel = land;
  }

  function openProductPicker(product: StorefrontProduct, trigger?: HTMLElement) {
    if (trigger) dialogTriggerRef.current = trigger;
    const initialSelections: Record<string, string[]> = {};
    for (const group of product.optionGroups) {
      initialSelections[group.id] = [];
    }
    setCustomizingProductId(product.id);
    setCustomizingQuantity(1);
    setOptionSelections(initialSelections);
    setOptionError("");
    setActivePanel("customize");
  }

  function closeOrderModal() {
    if (activePanel === "checkout") changeCheckoutAddress(null);
    setActivePanel(null);
    window.requestAnimationFrame(() => dialogTriggerRef.current?.focus());
  }

  function addConfiguredProduct(product: StorefrontProduct, selectedOptionIds: string[], quantity = 1, closeDialog = true, variantId?: string) {
    if (product.stock_quantity === 0) return;
    const optionIds = [...selectedOptionIds].sort();
    const lineId = `${product.id}:${variantId ?? ""}:${optionIds.join(",")}`;
    const variant = product.variants?.find((item) => item.id === variantId);
    if (product.variants?.length && !variant) return;
    const currentProductQuantity = cart
      .filter((line) => line.productId === product.id)
      .reduce((sum, line) => sum + line.quantity, 0);
    const variantQuantity = cart.filter((line) => line.productId === product.id && line.variantId === variantId).reduce((sum, line) => sum + line.quantity, 0);
    if (quantity < 1 || currentProductQuantity + quantity > 20 || (variant ? variantQuantity + quantity > variant.stock : currentProductQuantity + quantity > (product.stock_quantity ?? 20))) {
      setOptionError("Số lượng chọn vượt quá mức có thể thêm vào giỏ.");
      return;
    }

    setCart((currentCart) => {
      const productQuantity = currentCart
        .filter((line) => line.productId === product.id)
        .reduce((sum, line) => sum + line.quantity, 0);
      const currentVariantQuantity = currentCart.filter((line) => line.productId === product.id && line.variantId === variantId).reduce((sum, line) => sum + line.quantity, 0);
      if (productQuantity + quantity > 20 || (variant ? currentVariantQuantity + quantity > variant.stock : product.stock_quantity !== null && productQuantity + quantity > product.stock_quantity)) return currentCart;
      const existingLine = currentCart.find((line) => line.id === lineId);
      if (existingLine) {
        return currentCart.map((line) =>
          line.id === lineId
            ? { ...line, quantity: line.quantity + quantity }
            : line,
        );
      }
      return [...currentCart, { id: lineId, productId: product.id, optionIds, variantId, quantity }];
    });
    setAddedProduct(product.id);
    window.setTimeout(() => setAddedProduct(null), 1200);
    if (merchandiseMode !== "retail") animateAddToCart(product, quantity);
    if (closeDialog) { closeOrderModal(); if (merchandiseMode === "retail") setRetailCartView(true); }
  }

  function addToCart(productId: string, trigger?: HTMLElement) {
    const product = products.find((item) => item.id === productId);
    if (!product || product.stock_quantity === 0) return;
    openProductPicker(product, trigger);
  }

  async function startRetailCheckout(trigger: HTMLButtonElement, pendingCart = cart) {
    if (retailCheckoutPending.current) return;
    retailCheckoutPending.current = true;
    setRetailCheckoutError("");
    dialogTriggerRef.current = trigger;
    let navigating = false;
    try {
      const { data, error } = await (await loadSupabase()).auth.getUser();
      if (error && (error.name === "AuthRetryableFetchError" || (error.status !== undefined && error.status >= 500))) {
        setRetailCheckoutError("Chưa kiểm tra được phiên đăng nhập. Hãy kiểm tra kết nối và thử lại.");
        setRetailCartView(true);
        return;
      }
      if (error || !data.user || !data.user.email_confirmed_at || data.user.is_anonymous) {
        try {
          localStorage.setItem(`growdesk-checkout:${store.id}`, JSON.stringify(pendingCart));
        } catch {
          setRetailCheckoutError("Trình duyệt chưa cho phép lưu giỏ hàng. Hãy bật lưu trữ trang web rồi thử lại.");
          setRetailCartView(true);
          return;
        }
        navigating = true;
        router.push(`/login?store=${encodeURIComponent(store.slug)}`);
        return;
      }
      setRetailCartView(false);
      setRetailCheckoutView(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      navigating = false;
      setRetailCheckoutError("Chưa kiểm tra được phiên đăng nhập. Hãy kiểm tra kết nối và thử lại.");
      setRetailCartView(true);
    } finally {
      if (!navigating) retailCheckoutPending.current = false;
    }
  }

  function changeOptionSelection(group: StorefrontProductOptionGroup, optionId: string, isChecked: boolean) {
    setOptionSelections((current) => {
      const selected = current[group.id] ?? [];
      if (group.selection_mode === "single") return { ...current, [group.id]: [optionId] };
      if (isChecked) {
        if (selected.length >= group.max_selections) return current;
        return { ...current, [group.id]: [...selected, optionId] };
      }
      return { ...current, [group.id]: selected.filter((id) => id !== optionId) };
    });
    setOptionError("");
  }

  function submitProductOptions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const product = products.find((item) => item.id === customizingProductId);
    if (!product) return;
    for (const group of product.optionGroups) {
      const count = optionSelections[group.id]?.length ?? 0;
      if (count < group.min_selections || count > group.max_selections) {
        setOptionError(`Hãy chọn đúng số lựa chọn cho nhóm “${group.name}”.`);
        return;
      }
    }
    addConfiguredProduct(product, Object.values(optionSelections).flat(), customizingQuantity);
  }

  function changePickerQuantity(change: number) {
    setCustomizingQuantity((quantity) => Math.max(1, Math.min(availablePickerQuantity, quantity + change)));
    setOptionError("");
  }

  function changeQuantity(lineId: string, change: number) {
    const currentLine = cart.find((line) => line.id === lineId);
    const product = products.find((item) => item.id === currentLine?.productId);
    if (change > 0 && currentLine && currentLine.quantity >= 20) return;
    if (change > 0 && currentLine && cart.filter((line) => line.productId === currentLine.productId).reduce((sum, line) => sum + line.quantity, 0) >= 20) return;
    if (change > 0 && currentLine?.variantId) {
      const variant = product?.variants?.find((item) => item.id === currentLine.variantId);
      const total = cart.filter((line) => line.productId === currentLine.productId && line.variantId === currentLine.variantId).reduce((sum, line) => sum + line.quantity, 0);
      if (!variant || total >= variant.stock) return;
    }
    if (change > 0 && !currentLine?.variantId && product?.stock_quantity !== null && product?.stock_quantity !== undefined) {
      const currentProductQuantity = cart
        .filter((line) => line.productId === product.id)
        .reduce((sum, line) => sum + line.quantity, 0);
      if (currentProductQuantity >= product.stock_quantity) return;
    }
    const nextCart = cart
      .map((line) => line.id === lineId ? { ...line, quantity: line.quantity + change } : line)
      .filter((line) => line.quantity > 0);
    setCart(nextCart);
    if (nextCart.length === 0) setPaymentMethod("cash_on_pickup");
  }

  function changeFulfillmentMethod(method: "pickup" | "delivery") {
    if (method !== fulfillmentMethod) changeCheckoutAddress(null);
    setFulfillmentMethod(method);
    const nextTotal = cartTotal + (method === "delivery" ? deliveryFee : 0) - promotionDiscount;
    if (nextTotal <= 0) setPaymentMethod("cash_on_pickup");
  }

  function changeCheckoutAddress(address: CheckoutAddress | null) {
    setCheckoutAddress(address);
    setGhnQuote(null);
    setGhnQuoteError("");
  }

  async function sendOrderConfirmationEmail(publicCode: string, customerPhone: string) {
    setEmailNotificationStatus("sending");
    try {
      const notificationResponse = await fetch("/api/order-confirmation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ publicCode, customerPhone }),
      });
      const notificationResult = await notificationResponse.json().catch(() => null);
      setEmailNotificationStatus(notificationResponse.ok && notificationResult?.sent === true ? "sent" : "failed");
    } catch {
      setEmailNotificationStatus("failed");
    }
  }

  async function applyPromotion() {
    setOrderError("");
    const code = promotionCodeInput.trim().toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(code)) {
      setAppliedPromotion(null);
      setPromotionFeedback({ message: "Mã gồm 3–24 ký tự chữ, số hoặc dấu gạch ngang.", isError: true });
      return;
    }
    if (cartTotal <= 0) {
      setAppliedPromotion(null);
      setPromotionFeedback({ message: "Giỏ hàng chưa có giá trị để áp dụng mã.", isError: true });
      return;
    }

    setIsApplyingPromotion(true);
    setPromotionFeedback(null);
    try {
      const { data, error } = await (await loadSupabase()).rpc("preview_store_promotion", {
        requested_store_slug: store.slug,
        requested_promotion_code: code,
        requested_subtotal_vnd: cartTotal,
      });
      if (error || !data || data.error) {
        setAppliedPromotion(null);
        setPromotionFeedback({
          message: data?.error === "too_many_promotion_attempts"
            ? "Bạn đã nhập sai mã nhiều lần. Vui lòng thử lại sau 10 phút."
            : "Mã không hợp lệ, chưa đến ngày dùng, đã hết hạn hoặc không đủ điều kiện đơn tối thiểu.",
          isError: true,
        });
        return;
      }

      const result = data as { promotion_code: string; discount_vnd: number };
      const nextPromotion = {
        code: result.promotion_code,
        discountVnd: Number(result.discount_vnd),
        subtotalVnd: cartTotal,
      };
      setAppliedPromotion(nextPromotion);
      setPromotionCodeInput(result.promotion_code);
      setPromotionFeedback({ message: `Đã áp dụng mã ${result.promotion_code}.`, isError: false });
      if (cartTotal + (fulfillmentMethod === "delivery" ? deliveryFee : 0) - nextPromotion.discountVnd <= 0 && paymentMethod === "bank_transfer") {
        setPaymentMethod("cash_on_pickup");
      }
    } catch {
      setAppliedPromotion(null);
      setPromotionFeedback({ message: "Chưa kiểm tra được mã. Hãy thử lại.", isError: true });
    } finally {
      setIsApplyingPromotion(false);
    }
  }

  async function placeOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!acceptsOrders) {
      setOrderError(closedMessage);
      return;
    }
    setOrderError("");
    setEmailNotificationStatus(null);
    setIsSubmittingOrder(true);
    const formData = new FormData(event.currentTarget);
    const requestedPaymentMethod = String(formData.get("paymentMethod") ?? "cash_on_pickup");
    const requestedFulfillment = String(formData.get("fulfillmentMethod") ?? "pickup");
    const requestedPromotionCode = promotionForCart?.code ?? "";
    const customerPhone = normalizePhone(String(formData.get("customerPhone") ?? "")) ?? "";
    if (!customerPhone) {
      setIsSubmittingOrder(false);
      setOrderError(`Số điện thoại chưa đúng. ${phoneFormatHint}`);
      return;
    }
    const customerEmail = String(formData.get("customerEmail") ?? "").trim();
    const deliveryLatitude = String(formData.get("deliveryLatitude") ?? "");
    const deliveryLongitude = String(formData.get("deliveryLongitude") ?? "");
    const deliveryAddress = String(formData.get("deliveryAddress") ?? "").trim();
    const useGhn = requestedFulfillment === "delivery" && store.ghnCheckoutEnabled;
    if (useGhn && (!quoteReady || !ghnQuote || ghnQuote.address !== deliveryAddress || Date.parse(ghnQuote.expiresAt) <= Date.now())) {
      setIsSubmittingOrder(false);
      setOrderError("Cần báo phí GHN hợp lệ cho địa chỉ và giỏ hàng hiện tại.");
      return;
    }
    if (requestedFulfillment === "delivery" && deliveryShortfall > 0) {
      setIsSubmittingOrder(false);
      setOrderError(`Cửa hàng giao cho đơn từ ${formatPrice(deliveryMinimum)}. Thêm ${formatPrice(deliveryShortfall)} hoặc chọn nhận tại cửa hàng.`);
      return;
    }
    if (requestedFulfillment === "delivery" && !useGhn && (!deliveryLatitude || !deliveryLongitude)) {
      setIsSubmittingOrder(false);
      setOrderError("Hãy ghim vị trí giao hàng trên bản đồ trước khi gửi đơn.");
      return;
    }

    try {
      const order = {
        requested_store_slug: store.slug,
        requested_customer_name: String(formData.get("customerName") ?? "").trim(),
        requested_customer_phone: customerPhone,
        requested_customer_note: String(formData.get("customerNote") ?? "").trim(),
        requested_items: orderItems,
        requested_payment_method: requestedPaymentMethod,
        requested_fulfillment: requestedFulfillment,
        requested_delivery_address: deliveryAddress,
        requested_delivery_latitude: deliveryLatitude ? Number(deliveryLatitude) : null,
        requested_delivery_longitude: deliveryLongitude ? Number(deliveryLongitude) : null,
        requested_customer_email: customerEmail,
        requested_promotion_code: requestedPromotionCode,
      };
      const { data, error } = useGhn && ghnQuote
        ? await (await loadSupabase()).rpc("create_ghn_checkout_order", { ...order, requested_quote_id: ghnQuote.id })
        : await (await loadSupabase()).rpc("create_guest_order_with_promotion", order);

      if (error || !data?.public_code) {
        // Wrong coupon codes come back as data.error (202612140002), other failures as error.
        const errorDetail = (error?.message ?? String(data?.error ?? "")).toLowerCase();
        if (errorDetail.includes("ghn quote expired")) {
          setGhnQuote(null);
          setQuoteRetry((value) => value + 1);
          setOrderError("Báo giá GHN đã hết hiệu lực. Hãy kiểm tra lại phí trước khi đặt.");
          return;
        }
        setOrderError(errorDetail.includes("retail_customer_login_required")
          ? "Phiên đăng nhập đã hết hạn hoặc email chưa được xác minh. Hãy quay lại giỏ hàng và đăng nhập lại."
          : errorDetail.includes("invalid customer phone")
          ? `Số điện thoại chưa đúng. ${phoneFormatHint}`
          : errorDetail.includes("too many pending orders")
          ? "Số điện thoại này đang có 3 đơn chờ quán xác nhận. Bạn vui lòng đợi quán xác nhận, hoặc gọi quán để đặt thêm."
          : errorDetail.includes("too many orders from this network")
          ? "Có quá nhiều đơn vừa được gửi tới quán từ mạng này. Bạn vui lòng thử lại sau ít phút hoặc gọi quán."
          : errorDetail.includes("store_monthly_order_limit")
          ? "Quán đã nhận đủ số đơn trực tuyến của tháng này. Bạn vui lòng liên hệ trực tiếp với quán để đặt món."
          : errorDetail.includes("outside order hours")
          ? "Quán vừa hết giờ nhận đơn. Bạn vẫn có thể xem thực đơn và đặt lại khi quán mở."
          : errorDetail.includes("too_many_promotion_attempts")
          ? "Bạn đã nhập sai mã khuyến mãi nhiều lần. Vui lòng thử lại sau 10 phút, hoặc bỏ mã để đặt đơn."
          : errorDetail.includes("promotion")
          ? "Mã khuyến mãi vừa hết hạn, hết lượt hoặc không còn đủ điều kiện. Hãy kiểm tra lại mã rồi đặt đơn."
          : errorDetail.includes("out of stock")
            ? "Một món vừa hết hàng hoặc không còn đủ số lượng. Hãy cập nhật giỏ hàng rồi thử lại."
          : errorDetail.includes("product option")
            ? "Tùy chọn của một món vừa thay đổi. Hãy xóa món đó khỏi giỏ, chọn lại tùy chọn rồi đặt hàng."
          : errorDetail.includes("bank transfer is not enabled")
          ? "Cửa hàng chưa nhận thanh toán chuyển khoản QR. Hãy chọn thanh toán tiền mặt."
          : errorDetail.includes("store pickup is unavailable")
          ? "Cửa hàng chỉ giao tận nơi. Hãy chọn giao hàng và nhập địa chỉ nhận."
          : errorDetail.includes("below the store delivery minimum")
          ? `Cửa hàng giao cho đơn từ ${formatPrice(deliveryMinimum)}. Hãy thêm món hoặc chọn nhận tại cửa hàng.`
          : errorDetail.includes("outside the store delivery radius")
          ? `Địa chỉ này nằm ngoài bán kính giao hàng ${formatDistance(store.delivery_radius_m)} của cửa hàng.`
          : errorDetail.includes("store delivery is unavailable")
            ? "Cửa hàng vừa tạm ngưng giao hàng hoặc chưa cài đặt vị trí. Hãy chọn nhận tại quán hoặc thử lại sau."
            : "Chưa gửi được đơn. Cửa hàng có thể vừa ngưng nhận đơn hoặc món đã thay đổi; hãy kiểm tra giỏ rồi thử lại.");
        return;
      }

      setOrderCode(data.public_code);
      // The store's "Đơn hàng" page lists the orders placed on this device.
      if (merchandiseMode !== "retail") rememberOrder(store.id, data.public_code, customerPhone);
      setOrderEmail(customerEmail);
      setOrderPhone(customerPhone);
      setEmailNotificationStatus(customerEmail ? "sending" : null);
      setPlacedOrderTotal(Number(data.total_vnd));
      setPlacedOrderDiscount(Number(data.discount_vnd ?? 0));
      setPlacedPromotionCode(String(data.promotion_code ?? ""));
      setAppliedPromotion(null);
      setPromotionCodeInput("");
      setPromotionFeedback(null);
      setPaymentMethod("cash_on_pickup");
      const isBankTransfer = data.payment_method === "bank_transfer";
      setQrPaymentStatus("waiting");
      setOrderPayment({
        method: isBankTransfer ? "bank_transfer" : "cash_on_pickup",
        amount: Number(data.total_vnd),
        details: isBankTransfer && data.payment_reference ? {
          bank_code: data.payment_bank_code ?? store.bankTransfer?.bank_code ?? "",
          bank_name: data.payment_bank_name ?? store.bankTransfer?.bank_name ?? "",
          account_number: data.payment_account_number ?? store.bankTransfer?.account_number ?? "",
          account_name: data.payment_account_name ?? store.bankTransfer?.account_name ?? "",
          amount: Number(data.total_vnd),
          reference: data.payment_reference,
        } : null,
      });
      setOrderDelivery({
        method: data.fulfillment === "delivery" ? "delivery" : "pickup",
        address: data.delivery_address ?? null,
        fee: Number(data.delivery_fee_vnd ?? 0),
        distance: data.delivery_distance_m == null ? null : Number(data.delivery_distance_m),
      });
      setCart([]);
      changeCheckoutAddress(null);
      setRetailCheckoutView(false);
      setRetailCartView(false);
      setActivePanel("success");
      if (customerEmail) void sendOrderConfirmationEmail(data.public_code, customerPhone);
    } catch {
      setOrderError("Chưa gửi được đơn. Cửa hàng có thể vừa ngưng nhận đơn hoặc món đã thay đổi; hãy kiểm tra giỏ rồi thử lại.");
    } finally {
      setIsSubmittingOrder(false);
    }
  }

  function openCart(trigger: HTMLButtonElement) {
    dialogTriggerRef.current = trigger;
    if (merchandiseMode === "retail") { setRetailCheckoutView(false); setRetailCartView(true); return; }
    setActivePanel("cart");
  }

  function resetMenu(fullMenu: boolean) {
    setActiveCategory(null);
    setSearch("");
    setShowFullMenu(fullMenu);
  }

  function submitMenuSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (ordersView) {
      // The orders page has no menu: search on the store's home page.
      try { sessionStorage.setItem(`growdesk-cart:${store.id}`, JSON.stringify(cart)); } catch { /* The cart stays on this page. */ }
      router.push(`${storeHome}?search=${encodeURIComponent(search.trim())}`);
      return;
    }
    setShowFullMenu(true);
    menuHeadingRef.current?.focus({ preventScroll: true });
    menuHeadingRef.current?.scrollIntoView({ block: "start" });
  }

  const covers = getStoreBannerUrls(store.banner_urls, store.banner_url);
  // This store's own tracking page: /<slug>/track-order, or /track-order on the store's own domain.
  const storeHome = storefrontHomeHref ?? `/${store.slug}`;
  const pageLink = (hash: string) => ordersView ? `${storeHome}#${hash}` : `#${hash}`;
  const homeLink = ordersView ? storeHome : "#top";
  const trackOrderHref = storeHome === "/" ? "/track-order" : `${storeHome.replace(/\/$/, "")}/track-order`;
  const isRetail = merchandiseMode === "retail";
  const settings = store.managedTheme?.settings;
  const themeColumns = {
    ...brandColorStyle(store.brand_color),
    ...(settings ? {
      ...designStyle(settings.design),
      "--store-theme-cols-desktop": settings.columns[0],
      "--store-theme-cols-tablet": settings.columns[1],
      "--store-theme-cols-mobile": settings.columns[2],
    } : {}),
  } as CSSProperties;
  return (
    <main className={`storefront-page storefront-home${isRetail ? " is-retail" : ""}`} id="top" data-theme={store.theme_preset} data-layout={store.storefront_layout} data-style={store.storefront_style} data-theme-density={store.managedTheme?.density}
      data-store-design={settings?.design?"enabled":undefined} data-header={settings?.design?.header} data-entrance={settings?.design?.entrance} data-hover={settings?.design?.hoverEffect} data-scroll={settings?.design?.scrollEffect} data-theme-font={settings?.font} data-theme-radius={settings?.radius} data-theme-width={settings?.width} style={themeColumns}
      onClickCapture={(event) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const link = event.target instanceof Element ? event.target.closest("a") : null;
        if (!link || link.origin !== window.location.origin || (link.pathname === window.location.pathname && link.search === window.location.search)) return;
        try { sessionStorage.setItem(`growdesk-cart:${store.id}`, JSON.stringify(cart)); } catch { /* Cart remains available on the current page. */ }
      }}>
      {closedOnEntry && !acceptsOrders && !closedNoticeDismissed && !ordersView && (
        <StoreClosedNotice paused={!store.accepts_orders} nextOpening={hoursStatus.nextOpening} onDismiss={() => setClosedNoticeDismissed(true)} />
      )}
      {themeSections && !retailCartView && !retailCheckoutView ? <div className="published-theme-slot">
        {/* Theme header: new layout when the theme picked one, otherwise the legacy markup (unchanged). */}
        {usesThemeHeaderLayout(retailBrand)
          ? <ThemeHeader settings={retailBrand} brand={retailBrand ? <RetailThemeBrand name={store.name} logoUrl={store.logo_url} appearance={retailBrand} home={storefrontHomeHref ?? "/"} /> : <strong className="published-shop-brand">{store.logo_url && <Image src={store.logo_url} alt="" width={40} height={40} unoptimized />}{store.name}</strong>}
              navigation={retailNavigation ? <RetailThemeNavigation navigation={retailNavigation} /> : undefined}
              catalogLink={<a href="?catalog=1">Xem tất cả sản phẩm</a>} cart={isRetail || retailCartIcon ? <RetailHeaderCart count={cartCount} unit={isRetail ? "sản phẩm" : "món"} appearance={retailCartIcon} onClick={openCart} /> : <button type="button" onClick={event => openCart(event.currentTarget)}>Giỏ hàng ({cartCount})</button>} />
          : <header className="published-shop-header" {...themeHeaderProps(retailBrand)}>
          {retailBrand ? <RetailThemeBrand name={store.name} logoUrl={store.logo_url} appearance={retailBrand} home={storefrontHomeHref ?? "/"} /> : <strong className="published-shop-brand">{store.logo_url && <Image src={store.logo_url} alt="" width={40} height={40} unoptimized />}{store.name}</strong>}
          <nav aria-label="Mua hàng">{retailBrand?.catalogLink === false ? null : <a href="?catalog=1">Xem tất cả sản phẩm</a>}{isRetail || retailCartIcon ? <RetailHeaderCart count={cartCount} unit={isRetail ? "sản phẩm" : "món"} appearance={retailCartIcon} onClick={openCart} /> : <button type="button" onClick={event => openCart(event.currentTarget)}>Giỏ hàng ({cartCount})</button>}</nav>
        </header>}
        {themeSections}
      </div>
      : isRetail ? <RetailStorefront retailCartIcon={retailCartIcon} retailBrand={retailBrand} retailNavigation={retailNavigation} detailAppearance={detailAppearance} initialProductId={themeEntry?.productId} onAccountNavigate={() => { try { sessionStorage.setItem(`growdesk-cart:${store.id}`, JSON.stringify(cart)); document.cookie = `growdesk_customer_store=${encodeURIComponent(store.slug)}; path=/; max-age=2592000; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`; } catch { /* Storage blocked: the account page still opens, only without the saved cart. */ } }} store={store} categories={categories} products={visibleProducts} allProducts={products} reviews={reviews} activeCategory={activeCategory} search={search} cartCount={cartCount} acceptsOrders={acceptsOrders} covers={covers} onCategory={(category) => { setActiveCategory(category); setSearch(""); setShowFullMenu(true); document.getElementById("retail-products")?.scrollIntoView({ behavior: "smooth" }); }} onSearch={setSearch} onSearchSubmit={() => { setShowFullMenu(true); document.getElementById("retail-products")?.scrollIntoView({ behavior: "smooth" }); }} onShowAll={() => resetMenu(true)} onCart={openCart} onAdd={addToCart} onConfirm={(id, optionIds, quantity, buyNow, trigger, variantId) => {
        if (buyNow && retailCheckoutPending.current) return "Đang kiểm tra phiên đăng nhập.";
        const product = products.find((item) => item.id === id);
        if (!product || !acceptsOrders) return "Cửa hàng chưa thể nhận đơn.";
        if (optionIds.length > 40 || product.optionGroups.some((group) => { const count = group.options.filter((option) => optionIds.includes(option.id)).length; return count < group.min_selections || count > group.max_selections; })) return "Hãy kiểm tra các lựa chọn sản phẩm.";
        const total = cart.filter((line) => line.productId === id).reduce((sum, line) => sum + line.quantity, 0);
        const variant = product.variants?.find((item) => item.id === variantId);
        const variantTotal = cart.filter((line) => line.productId === id && line.variantId === variantId).reduce((sum, line) => sum + line.quantity, 0);
        if (product.variants?.length && !variant) return "Hãy chọn biến thể sản phẩm.";
        if (quantity < 1 || total + quantity > 20 || (variant ? variantTotal + quantity > variant.stock : total + quantity > (product.stock_quantity ?? 20))) return "Số lượng vượt quá hàng còn lại hoặc giới hạn giỏ hàng.";
        addConfiguredProduct(product, optionIds, quantity, false, variantId);
        if (buyNow) {
          const sortedOptions = [...optionIds].sort();
          const lineId = `${product.id}:${variantId ?? ""}:${sortedOptions.join(",")}`;
          const existing = cart.find((line) => line.id === lineId);
          const pendingCart = existing
            ? cart.map((line) => line.id === lineId ? { ...line, quantity: line.quantity + quantity } : line)
            : [...cart, { id: lineId, productId: product.id, optionIds: sortedOptions, variantId, quantity }];
          void startRetailCheckout(trigger, pendingCart);
        } else setRetailCartView(true);
        return null;
      }} cartView={retailCartView} checkoutView={retailCheckoutView} onExitCart={() => { changeCheckoutAddress(null); setRetailCartView(false); setRetailCheckoutView(false); }} renderCheckout={() => <RetailCheckout
        appearance={cartAppearance?.checkout}
        lines={cartLines} cartCount={cartCount} subtotal={cartTotal} discount={promotionDiscount} total={checkoutTotal}
        storeName={store.name} deliveryEnabled={store.delivery_enabled} pickupEnabled={pickupEnabled} deliveryFee={deliveryFee} ghnEnabled={Boolean(store.ghnCheckoutEnabled)} quoteReady={quoteReady} quoteStatus={quoteStatus} deliveryRadius={store.delivery_radius_m} bankTransfer={Boolean(store.bankTransfer)}
        fulfillment={fulfillmentMethod} payment={paymentMethod}
        promoInput={promotionCodeInput} promoCode={promotionForCart?.code ?? null} promoFeedback={promotionFeedback} promoStale={Boolean(appliedPromotion && !promotionForCart)}
        acceptsOrders={acceptsOrders} submitting={isSubmittingOrder} applying={isApplyingPromotion} error={orderError}
        onBack={() => { changeCheckoutAddress(null); setOrderError(""); setRetailCheckoutView(false); setRetailCartView(true); }} onSubmit={placeOrder}
        onFulfillment={changeFulfillmentMethod} onPayment={setPaymentMethod} onAddressChange={changeCheckoutAddress}
        onPromoInput={(value) => { setPromotionCodeInput(value); setAppliedPromotion(null); setPromotionFeedback(null); }}
        onPromoApply={() => { void applyPromotion(); }} onPromoClear={() => { setAppliedPromotion(null); setPromotionCodeInput(""); setPromotionFeedback(null); }}
      />} renderCart={(openDetail) => <RetailCart appearance={cartAppearance} lines={cartLines} cartCount={cartCount} subtotal={cartTotal} discount={promotionDiscount} appliedCode={promotionForCart?.code ?? null} promotionInput={promotionCodeInput} promotionFeedback={promotionFeedback} promotionStale={Boolean(appliedPromotion && !promotionForCart)} applying={isApplyingPromotion} acceptsOrders={acceptsOrders} checkoutError={retailCheckoutError} recommendations={products.filter((product) => !cart.some((line) => line.productId === product.id))} onChange={changeQuantity} onPromotionInput={(value) => { setPromotionCodeInput(value); setAppliedPromotion(null); setPromotionFeedback(null); }} onApply={() => { void applyPromotion(); }} onClear={() => { setAppliedPromotion(null); setPromotionCodeInput(""); setPromotionFeedback(null); }} onContinue={() => { setRetailCartView(false); resetMenu(true); }} onCheckout={(trigger) => { void startRetailCheckout(trigger); }} onDetail={openDetail} />} cartQuantity={(id) => cart.filter((line) => line.productId === id).reduce((sum, line) => sum + line.quantity, 0)} /> : <>
      <header className={`site-header${headerScrolled ? " is-scrolled" : ""}${mobileSearchOpen ? " is-search-open" : ""}`}>
        <h1 className="storefront-brand-heading">
          <a className="brand" href={homeLink} onClick={ordersView ? undefined : () => resetMenu(false)}>
            {/* An uploaded logo stands in for the name, as shop logos usually carry it. */}
            {store.logo_url
              ? <Image className="brand-logo-full" src={store.logo_url} alt={store.name} width={220} height={44} unoptimized />
              : <><span className="brand-mark" aria-hidden="true">{store.name.trim().charAt(0).toUpperCase()}</span><span className="brand-name">{store.name}</span></>}
          </a>
        </h1>
        <nav className="main-nav" aria-label="Điều hướng chính">
          <a className={ordersView || showFullMenu ? undefined : "nav-active"} href={homeLink} onClick={ordersView ? undefined : () => resetMenu(false)}>Trang chủ</a>
          <a className={!ordersView && showFullMenu ? "nav-active" : undefined} href={pageLink("menu")} onClick={ordersView ? undefined : () => resetMenu(true)}>Thực đơn</a>
          {promotionsEnabled && <a href={pageLink("promotions")}>Khuyến mãi</a>}
          {isSectionVisible("reviews") && <a href={pageLink("reviews")}>Đánh giá</a>}
          <Link className={ordersView ? "nav-active" : undefined} href={trackOrderHref} aria-current={ordersView ? "page" : undefined}>Đơn hàng</Link>
          <a href="#footer">Liên hệ</a>
        </nav>
        <form className="search-box" id="storefront-search" aria-label="Tìm trong thực đơn" role="search" onSubmit={submitMenuSearch}>
          <button type="submit" aria-label="Xem kết quả tìm món"><SidebarIcon name="search" /></button>
          <input ref={searchInputRef} type="search" placeholder="Tìm món ăn…" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape" && !search) setMobileSearchOpen(false); }} aria-label="Tìm món ăn" />
        </form>
        <button className="sf-search-toggle" type="button" aria-expanded={mobileSearchOpen} aria-controls="storefront-search" aria-label={mobileSearchOpen ? "Đóng tìm kiếm" : "Tìm món"}
          onClick={() => { const next = !mobileSearchOpen; setMobileSearchOpen(next); if (next) window.requestAnimationFrame(() => searchInputRef.current?.focus()); else setSearch(""); }}>
          <SidebarIcon name={mobileSearchOpen ? "close" : "search"} />
        </button>
        <button ref={cartButtonRef} className={`cart-button${cartBump ? " is-bumped" : ""}`} key={`cart-${cartBump}`} type="button" onClick={(event) => openCart(event.currentTarget)} aria-label={`Giỏ hàng, ${cartCount} món`}>
          <SidebarIcon name="cart" />
          {cartCount > 0 && <span className="cart-count" aria-hidden="true">{cartCount}</span>}
        </button>
      </header>
      {!acceptsOrders && <div className="announcement announcement-paused" style={{ order: 1 }}>
        <span className="announcement-dot" aria-hidden="true" />
        {closedMessage}
      </div>}

      {ordersView ? <StoreOrders storeId={store.id} storeSlug={store.slug} storeName={store.name} storePhone={store.phone ?? null} storeAddress={store.address ?? null} menuHref={pageLink("menu")} /> : <>
      {isSectionVisible("hero") && (
        <div className="storefront-banner" style={{ order: contentOrder("hero") }}>
          {covers.length ? (<>
            {store.managedTheme?.headline && <h2 className="theme-live-headline">{store.managedTheme.headline}</h2>}
            {/* The owner's banners (suggested 1600 × 800) take the whole hero, as their own artwork usually carries the text. */}
            <StoreBannerSlideshow key={covers.join("|")} urls={covers} storeName={store.name} href="#menu" onOpenMenu={() => resetMenu(true)} />
          </>) : (
          <div className="storefront-banner-fallback sf-hero">
            <div className="storefront-hero-copy">
              <span className={`storefront-hero-status${acceptsOrders ? " is-open" : ""}`}><i aria-hidden="true" />{acceptsOrders ? "Đang nhận đơn" : closedMessage}</span>
              <h2>{store.managedTheme?.headline || store.name}</h2>
              <p className="store-description">{store.description || (store.delivery_enabled ? "Chọn món yêu thích, quán giao tận nơi cho bạn." : "Chọn món yêu thích, đặt trước và nhận tại quán.")}</p>
              {store.address && <p className="sf-hero-address"><SidebarIcon name="store" />{store.address}</p>}
              <div className="storefront-hero-actions">
                <a className="primary-button" href="#menu" onClick={() => resetMenu(true)}>Đặt món ngay <span aria-hidden="true">→</span></a>
                {store.phone && <a className="storefront-ghost-button" href={`tel:${store.phone}`}><SidebarIcon name="support" />Gọi quán</a>}
              </div>
            </div>
            {heroImage ? (
              <span className="sf-hero-dish" aria-hidden="true">
                <Image src={heroImage} alt="" fill sizes="(max-width: 640px) 80vw, 420px" loading="eager" unoptimized />
              </span>
            ) : (
              <span className="storefront-hero-art" aria-hidden="true">
                {store.logo_url
                  ? <Image src={store.logo_url} alt="" width={180} height={180} unoptimized />
                  : <b>{store.name.trim().charAt(0).toUpperCase()}</b>}
              </span>
            )}
          </div>
          )}
        </div>
      )}

      <ul className="storefront-services sf-info-row" aria-label="Thông tin đặt món" style={{ order: contentOrder("hero") }}>
        {infoTiles.map((tile) => <li key={tile.title}><SidebarIcon name={tile.icon} /><div><b>{tile.title}</b><span>{tile.detail}</span></div></li>)}
      </ul>

      <section className="menu-section" id="menu" style={{ order: contentOrder("menu") }}>
        {categoryNames.length > 0 && (
          <>
            <div className="section-heading sf-category-heading">
              <h2>Danh mục món ăn</h2>
            </div>
            <div className="category-list sf-category-tiles" role="group" aria-label="Lọc theo danh mục">
              <button
                className={`category-chip sf-category-all${showFullMenu && !activeCategory ? " selected" : ""}`}
                onClick={() => { setActiveCategory(null); setShowFullMenu(true); }}
                aria-pressed={showFullMenu && !activeCategory}
                type="button"
              >
                <span className="storefront-category-picture"><SidebarIcon name="overview" /></span>
                <span>Tất cả</span>
              </button>
              {categoryNames.map((category) => {
                const image = categoryImages.get(category);
                const selected = activeCategory === category;
                return (
                  <button
                    className={`category-chip${selected ? " selected" : ""}`}
                    key={`category-${category}`}
                    onClick={() => { setActiveCategory(selected ? null : category); setShowFullMenu(true); }}
                    aria-pressed={selected}
                    type="button"
                  >
                    <span className="storefront-category-picture">
                      {image ? <Image src={image} alt="" fill sizes="120px" unoptimized /> : <SidebarIcon name="menu" />}
                    </span>
                    <span>{category}</span>
                  </button>
                );
              })}
            </div>
          </>
        )}
        {menuSections.map(({ key, title, items }, index) => (
          <Fragment key={key}>
            <div className={`section-heading${index > 0 ? " menu-category-heading" : ""}`}>
              <h2 ref={index === 0 ? menuHeadingRef : undefined} tabIndex={index === 0 ? -1 : undefined}>{title}</h2>
            </div>

            {items.length > 0 ? (
              <div className={`product-grid${key === "bestsellers" ? " sf-dish-scroller" : ""}`}>
                {items.map((product) => {
                  const productCartQuantity = cart.filter((line) => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0);
                  const productAtStockLimit = product.stock_quantity !== null && productCartQuantity >= product.stock_quantity;
                  const purchases = dishPurchases[product.id] ?? 0;

                  return (
                    <article className="product-card" key={product.id}>
                      <div className="product-image">
                        {product.image ? <Image src={product.image} alt="" fill sizes="(max-width: 640px) 50vw, (max-width: 960px) 33vw, 25vw" unoptimized /> : <SidebarIcon name="menu" />}
                        {(product.label || bestsellerSet.has(product.id) || product.stock_quantity === 0) && <span className="sf-dish-badges">
                          {bestsellerSet.has(product.id) && product.label !== "Bán chạy" && <span className="product-label">Bán chạy</span>}
                          {product.label && <span className={`product-label${product.label === "Mới" ? " new-label" : ""}`}>{product.label}</span>}
                          {product.stock_quantity === 0 && <span className="product-label sold-out-label">Hết hàng</span>}
                        </span>}
                        {product.originalPrice !== undefined && product.stock_quantity !== 0 && <span className="product-sale-badge">−{salePercent(product.price, product.originalPrice)}%</span>}
                      </div>
                      <div className="product-info">
                        <h3>{product.name}</h3>
                        {product.description && <p>{product.description}</p>}
                        <div className="product-bottom">
                          <div>
                            <strong>{product.optionGroups.length > 0 ? `Từ ${formatPrice(product.price)}` : formatPrice(product.price)}</strong>
                            {product.originalPrice !== undefined && <s className="product-original-price">{formatPrice(product.originalPrice)}</s>}
                            {purchases > 0 && <small className="product-purchases">{purchases.toLocaleString("vi-VN")} lượt mua</small>}
                            {product.stock_quantity !== null && product.stock_quantity > 0 && <small className="product-stock">Còn {product.stock_quantity} món</small>}
                          </div>
                          <button className={`add-button${addedProduct === product.id ? " added" : ""}`} onClick={(event) => addToCart(product.id, event.currentTarget)} type="button" disabled={!acceptsOrders || product.stock_quantity === 0 || productAtStockLimit} aria-label={product.stock_quantity === 0 ? `${product.name} đã hết hàng` : productAtStockLimit ? `Đã đạt số lượng tồn kho của ${product.name}` : !acceptsOrders ? "Cửa hàng tạm ngưng nhận đơn" : `Chọn món ${product.name}`}>
                            {addedProduct === product.id ? "✓" : <SidebarIcon name="plus" />}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="empty-state">
                <b>{products.length ? "Chưa tìm thấy món phù hợp" : "Quán chưa có món đang bán"}</b>
                {products.length > 0 && <p>Thử tìm tên món khác hoặc chọn danh mục khác.</p>}
              </div>
            )}
          </Fragment>
        ))}
      </section>

      <div className="storefront-extras" style={{ order: contentOrder("reviews") }}>
        {promotionsEnabled && <section className="storefront-promotions" id="promotions">
          <SidebarIcon name="promotions" />
          {heroImage && <span className="sf-promo-art" aria-hidden="true"><Image src={heroImage} alt="" fill sizes="200px" unoptimized /></span>}
          <div>
            <span className="sf-promo-kicker">Khuyến mãi</span>
            <h2>Ưu đãi dành cho bạn</h2>
            <p>Bạn có mã ưu đãi? Nhập mã trong giỏ hàng trước khi đặt món.</p>
            {cartCount > 0 ? (
              <button className="storefront-promo-action" type="button" onClick={(event) => openCart(event.currentTarget)}>Mở giỏ hàng <span aria-hidden="true">→</span></button>
            ) : (
              <a className="storefront-promo-action" href="#menu" onClick={() => resetMenu(true)}>Chọn món <span aria-hidden="true">→</span></a>
            )}
          </div>
        </section>}
        {isSectionVisible("reviews") && <section className="reviews-section" id="reviews">
          <div className="reviews-heading">
            <h2>Đánh giá khách hàng</h2>
          </div>
          {reviews.length > 0 && <ReviewSummary counts={reviewCounts ?? [1, 2, 3, 4, 5].map((star) => reviews.filter((review) => review.rating === star).length)} />}
          {reviews.length > 0 ? (
            <div className="review-grid" id="storefront-review-list">
              {reviews.slice(0, showAllReviews ? 12 : 1).map((review) => {
                return (
                  <article className="public-review-card" key={review.id}>
                    <div>
                      <div className="public-review-stars" aria-label={`${review.rating} trên 5 sao`}>{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)}</div>
                      {review.dishes.length > 0 && <p className="public-review-dishes"><span>Đã gọi:</span> {review.dishes.join(", ")}</p>}
                      {review.body && <p>{review.body}</p>}
                      <footer><span>{review.displayName}</span><time dateTime={review.createdAt}>{new Date(review.createdAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time></footer>
                      {review.ownerReply && <p className="public-review-reply"><b>Phản hồi từ {store.name}</b>{review.ownerReply}</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="reviews-empty">Cửa hàng chưa có đánh giá được công khai.</div>
          )}
          {reviews.length > 1 && (
            <button className="public-review-toggle" type="button" aria-expanded={showAllReviews} aria-controls="storefront-review-list" onClick={() => setShowAllReviews((expanded) => !expanded)}>
              {showAllReviews ? "Thu gọn" : `Xem thêm ${Math.min(reviews.length, 12) - 1} đánh giá`}
            </button>
          )}
        </section>}
      </div>

      {isSectionVisible("story") && <section className="story-strip storefront-about" id="story" style={{ order: contentOrder("story") }}>
        <div className="storefront-about-main">
          {store.logo_url
            ? <Image className="storefront-about-logo" src={store.logo_url} alt="" width={64} height={64} unoptimized />
            : <span className="story-mark" aria-hidden="true">{store.name.trim().charAt(0).toUpperCase()}</span>}
          <div>
            <span className="storefront-about-kicker">Về quán</span>
            <h2>{store.name}</h2>
            {store.description && <p className="store-description">{store.description}</p>}
          </div>
        </div>
        <div className="storefront-about-side">
          <ul className="storefront-about-facts">
            {store.address && <li><SidebarIcon name="store" /><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(store.address)}`} target="_blank" rel="noopener noreferrer">{store.address}</a></li>}
            {store.phone && <li><SidebarIcon name="support" /><a href={`tel:${store.phone}`}>{store.phone}</a></li>}
          </ul>
          <div className="storefront-about-actions">
            {store.phone && <a className="storefront-ghost-button" href={`tel:${store.phone}`}>Gọi quán</a>}
            {store.zalo_url && <a className="storefront-social-link is-zalo" href={store.zalo_url} target="_blank" rel="noopener noreferrer">Zalo</a>}
            {store.facebook_url && <a className="storefront-social-link is-facebook" href={store.facebook_url} target="_blank" rel="noopener noreferrer">Facebook</a>}
            {!store.phone && !store.zalo_url && !store.facebook_url && <a className="storefront-ghost-button" href="#menu" onClick={() => resetMenu(true)}>Chọn món yêu thích →</a>}
          </div>
        </div>
      </section>}

      </>}

      <footer id="footer" className="storefront-footer" style={{ order: 7 }}>
        <div className="storefront-footer-top">
          <div className="storefront-footer-brand">
            <a className="brand footer-brand" href={homeLink}>{store.logo_url
              ? <Image className="brand-logo-full" src={store.logo_url} alt={store.name} width={180} height={36} unoptimized />
              : <><span className="brand-mark">{store.name.trim().charAt(0).toUpperCase()}</span><span className="brand-name">{store.name}</span></>}</a>
            {store.address && <p>{store.address}</p>}
          </div>
          <nav aria-label="Đặt món">
            <b>Đặt món</b>
            <a href={pageLink("menu")} onClick={ordersView ? undefined : () => resetMenu(true)}>Thực đơn</a>
            <Link href={trackOrderHref}>Tra cứu đơn hàng</Link>
          </nav>
          {(store.phone || store.zalo_url || store.facebook_url) && <nav aria-label="Liên hệ">
            <b>Liên hệ</b>
            {store.phone && <a href={`tel:${store.phone}`}>{store.phone}</a>}
            {store.zalo_url && <a href={store.zalo_url} target="_blank" rel="noopener noreferrer">Zalo</a>}
            {store.facebook_url && <a href={store.facebook_url} target="_blank" rel="noopener noreferrer">Facebook</a>}
          </nav>}
        </div>
        <div className="storefront-footer-bottom">
          <span>© 2026 {store.name}</span>
          {/* Platform pages: plain links, so a store subdomain does not prefetch them across domains. */}
          <a href={platformHref("/phap-ly/chinh-sach-bao-mat")}>Chính sách bảo mật</a>
          <a className="owner-footer-link" href={platformHref("/login")}>Dành cho chủ quán ↗</a>
        </div>
      </footer>

      {cartToast && (
        <div className="cart-added-toast" key={cartToast.key} role="status">
          <span aria-hidden="true">✓</span>
          <b>{cartToast.text}</b>
          <button type="button" onClick={(event) => { setCartToast(null); openCart(event.currentTarget); }}>Xem giỏ</button>
        </div>
      )}
      <nav className="sf-tabbar" aria-label="Điều hướng nhanh" style={{ order: 8 }}>
        <a className={ordersView || showFullMenu ? undefined : "is-active"} href={homeLink} onClick={ordersView ? undefined : () => resetMenu(false)}><SidebarIcon name="store" /><span>Trang chủ</span></a>
        <a className={!ordersView && showFullMenu ? "is-active" : undefined} href={pageLink("menu")} onClick={ordersView ? undefined : () => resetMenu(true)}><SidebarIcon name="menu" /><span>Thực đơn</span></a>
        {promotionsEnabled && <a href={pageLink("promotions")}><SidebarIcon name="promotions" /><span>Khuyến mãi</span></a>}
        <Link className={ordersView ? "is-active" : undefined} href={trackOrderHref} aria-current={ordersView ? "page" : undefined}><SidebarIcon name="orders" /><span>Đơn hàng</span></Link>
        <button type="button" onClick={(event) => openCart(event.currentTarget)} aria-label={`Giỏ hàng, ${cartCount} món`}>
          <span className="sf-tabbar-icon"><SidebarIcon name="cart" />{cartCount > 0 && <b aria-hidden="true">{cartCount}</b>}</span><span>Giỏ hàng</span>
        </button>
      </nav>

      </>}

      {activePanel && (
        <div className="dialog-backdrop" style={{ order: 9 }} onMouseDown={(event) => { if (event.target === event.currentTarget) closeOrderModal(); }}>
          <section
            ref={dialogRef}
            className={`order-dialog ${activePanel === "cart" ? "cart-dialog" : activePanel === "customize" ? "customize-dialog" : "checkout-dialog"}`}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="dialog-heading">
              <div>
                {activePanel !== "cart" && activePanel !== "customize" && <div className="eyebrow"><span>✳</span> {store.name.toLocaleUpperCase("vi-VN")}</div>}
                <h2 id="dialog-title">
                  {activePanel === "cart" && "Giỏ hàng của bạn"}
                  {activePanel === "checkout" && (isRetail ? "Thông tin đặt hàng" : "Thông tin đặt món")}
                  {activePanel === "success" && "Đơn hàng đã gửi"}
                  {activePanel === "customize" && (customizingProduct?.optionGroups.length ? (isRetail ? "Tùy chọn sản phẩm" : "Tùy chỉnh món") : (isRetail ? "Thêm sản phẩm vào giỏ" : "Thêm món vào giỏ"))}
                </h2>
                {activePanel === "cart" && <p className="storefront-cart-count">{cartCount} {isRetail ? "sản phẩm" : "món"} trong giỏ</p>}
              </div>
              <button ref={dialogCloseRef} className="dialog-close" type="button" onClick={closeOrderModal} aria-label="Đóng">×</button>
            </div>
            {activePanel === "customize" && customizingProduct && (
              <form className="product-customize-form" onSubmit={submitProductOptions}>
                <div className="customize-product-content">
                  <div className="customize-product-summary">
                    {customizingProduct.image && (
                      <div className="customize-product-photo">
                        <Image src={customizingProduct.image} alt="" fill sizes="128px" unoptimized />
                      </div>
                    )}
                    <div>
                      <h3>{customizingProduct.name}</h3>
                      {customizingProduct.description && <p>{customizingProduct.description}</p>}
                      <strong>{formatPrice(customizingProduct.price)}</strong>
                      {customizingProduct.originalPrice !== undefined && <s className="product-original-price">{formatPrice(customizingProduct.originalPrice)}</s>}
                    </div>
                  </div>
                  {customizingProduct.optionGroups.map((group) => {
                    const selected = optionSelections[group.id] ?? [];
                    const isSingle = group.selection_mode === "single";
                    const selectionHint = group.min_selections === group.max_selections
                      ? `Chọn ${group.max_selections}`
                      : group.min_selections > 0
                        ? `Chọn ${group.min_selections}–${group.max_selections}`
                        : `Chọn tối đa ${group.max_selections}`;
                    return (
                      <fieldset className="payment-method-options customize-option-group" key={group.id}>
                        <legend>{group.name}<span data-required={group.min_selections > 0}>{selectionHint}</span></legend>
                        {isSingle && group.min_selections === 0 && (
                          <label className={selected.length === 0 ? "payment-method-option selected" : "payment-method-option"}>
                            <input type="radio" name={`option-group-${group.id}`} checked={selected.length === 0} onChange={() => { setOptionSelections((current) => ({ ...current, [group.id]: [] })); setOptionError(""); }} />
                            <span>Không chọn</span>
                          </label>
                        )}
                        {group.options.map((option) => {
                          const checked = selected.includes(option.id);
                          const wouldIncreaseSelectionCount = !isSingle || selected.length === 0;
                          const disabledByLimit = !checked && ((!isSingle && selected.length >= group.max_selections) || (wouldIncreaseSelectionCount && selectedOptionCount >= 40));
                          return (
                            <label className={checked ? "payment-method-option selected" : "payment-method-option"} key={option.id}>
                              <input
                                type={isSingle ? "radio" : "checkbox"}
                                name={isSingle ? `option-group-${group.id}` : undefined}
                                checked={checked}
                                disabled={disabledByLimit}
                                onChange={(event) => changeOptionSelection(group, option.id, event.target.checked)}
                              />
                              <span>{option.name}</span>
                              {option.price_adjustment_vnd > 0 && <strong>+{formatPrice(option.price_adjustment_vnd)}</strong>}
                            </label>
                          );
                        })}
                      </fieldset>
                    );
                  })}
                </div>
                <div className="product-picker-footer">
                  <div className="product-picker-quantity">
                    <span>Số lượng</span>
                    <div className="quantity-control" role="group" aria-label={isRetail ? "Số lượng sản phẩm" : "Số lượng món"}>
                      <button type="button" onClick={() => changePickerQuantity(-1)} disabled={customizingQuantity <= 1} aria-label="Giảm số lượng">−</button>
                      <output>{customizingQuantity}</output>
                      <button type="button" onClick={() => changePickerQuantity(1)} disabled={customizingQuantity >= availablePickerQuantity} aria-label="Tăng số lượng">+</button>
                    </div>
                  </div>
                  <button className="primary-button product-picker-submit" type="submit" disabled={!acceptsOrders || customizingQuantity > availablePickerQuantity}>
                    {availablePickerQuantity === 0 ? "Đã đạt số lượng tối đa" : (
                      <>
                        <span><SidebarIcon name="cart" />Thêm vào giỏ</span>
                        <strong>{formatPrice(customizingUnitPrice * customizingQuantity)}</strong>
                      </>
                    )}
                  </button>
                  {optionError && <p className="order-error" role="alert">{optionError}</p>}
                </div>
              </form>
            )}

            {activePanel === "cart" && (
              <>
                {cartLines.length > 0 ? (
                  <div className="storefront-cart-layout">
                    <div className="cart-lines" aria-label={isRetail ? "Sản phẩm trong giỏ" : "Món trong giỏ"}>
                      {cartLines.map(({ id, product, quantity, unitPrice, optionLabels }) => {
                        const productQuantity = cart.filter((line) => line.productId === product.id).reduce((sum, line) => sum + line.quantity, 0);
                        return (
                          <article className="cart-line" key={id}>
                            <div className="cart-thumb" style={{ backgroundImage: `url("${product.image}")` }} />
                            <div className="cart-line-info">
                              <b>{product.name}</b>
                              {optionLabels.map((label) => <small className="cart-option-label" key={label}>{label}</small>)}
                              <div className="quantity-control">
                                <button type="button" onClick={() => changeQuantity(id, -1)} aria-label={`Giảm ${product.name}`}>−</button>
                                <span>{quantity}</span>
                                <button type="button" onClick={() => changeQuantity(id, 1)} disabled={quantity >= 20 || (product.stock_quantity !== null && productQuantity >= product.stock_quantity)} aria-label={`Tăng ${product.name}`}>+</button>
                              </div>
                            </div>
                            <div className="storefront-cart-line-price">
                              <strong className="line-total">{formatPrice(unitPrice * quantity)}</strong>
                              <small>{formatPrice(unitPrice)} / {isRetail ? "sản phẩm" : "món"}</small>
                              <button type="button" onClick={() => changeQuantity(id, -quantity)} aria-label={`Xóa ${product.name} khỏi giỏ`}>Xóa</button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <aside className="cart-summary storefront-cart-price" aria-label="Tổng tiền giỏ hàng">
                      <h3>Tóm tắt đơn hàng</h3>
                      <div><span>Tạm tính</span><strong>{formatPrice(cartTotal)}</strong></div>
                      {promotionsEnabled && <div className="promotion-discount-row"><span>Giảm giá{promotionForCart ? ` · ${promotionForCart.code}` : ""}</span><strong>{promotionDiscount > 0 ? "−" : ""}{formatPrice(promotionDiscount)}</strong></div>}
                      {store.delivery_enabled && <div><span>Phí giao hàng</span><small>Tính ở bước thanh toán</small></div>}
                      {promotionsEnabled && <section className="promotion-checkout" aria-label="Mã khuyến mãi">
                        <label htmlFor="promotion-code">Mã khuyến mãi</label>
                        <div className="promotion-checkout-input-row">
                          <input
                            id="promotion-code"
                            name="promotionCodeInput"
                            value={promotionCodeInput}
                            maxLength={24}
                            autoCapitalize="characters"
                            autoComplete="off"
                            placeholder="Nhập mã của cửa hàng"
                            onChange={(event) => {
                              setPromotionCodeInput(event.target.value.toUpperCase());
                              setAppliedPromotion(null);
                              setPromotionFeedback(null);
                            }}
                          />
                          {promotionForCart ? (
                            <button type="button" className="promotion-clear-button" onClick={() => { setAppliedPromotion(null); setPromotionCodeInput(""); setPromotionFeedback(null); }}>Bỏ mã</button>
                          ) : (
                            <button type="button" className="promotion-apply-button" onClick={() => void applyPromotion()} disabled={isApplyingPromotion || !acceptsOrders}>
                              {isApplyingPromotion ? "Đang kiểm tra..." : "Áp dụng"}
                            </button>
                          )}
                        </div>
                        {appliedPromotion && !promotionForCart && <p className="promotion-feedback is-error" role="status">Giỏ hàng đã thay đổi. Hãy áp dụng lại mã.</p>}
                        {promotionFeedback && !(appliedPromotion && !promotionForCart) && <p className={`promotion-feedback${promotionFeedback.isError ? " is-error" : ""}`} role={promotionFeedback.isError ? "alert" : "status"}>{promotionFeedback.message}</p>}
                      </section>}
                      <div className="storefront-cart-discounted"><span>Tổng cộng</span><strong>{formatPrice(cartTotal - promotionDiscount)}</strong></div>
                      <button className="primary-button checkout-button" type="button" disabled={!acceptsOrders || isApplyingPromotion} onClick={() => setActivePanel("checkout")}>Thanh toán</button>
                    </aside>
                  </div>
                ) : (
                  <div className="cart-empty"><span aria-hidden="true"><SidebarIcon name="cart" /></span><b>Giỏ hàng đang trống</b><p>{isRetail ? "Chọn sản phẩm bạn yêu thích nhé." : `Chọn vài món ngon để ${store.name} chuẩn bị nhé.`}</p><button type="button" onClick={() => { closeOrderModal(); document.querySelector(isRetail ? "#retail-products" : "#menu")?.scrollIntoView({ behavior: "smooth" }); }}>{isRetail ? "Xem sản phẩm" : "Xem thực đơn"}</button></div>
                )}
              </>
            )}

            {activePanel === "checkout" && (
              <form className="checkout-form" onSubmit={placeOrder}>
                <button className="storefront-return-to-cart" type="button" onClick={() => { changeCheckoutAddress(null); setOrderError(""); if (isRetail) { setActivePanel(null); setRetailCartView(true); } else setActivePanel("cart"); }}>← Về giỏ hàng</button>
                <div className="pickup-note"><span aria-hidden="true"><SidebarIcon name={fulfillmentMethod === "delivery" ? "delivery" : "store"} /></span><div><b>{fulfillmentMethod === "delivery" ? "Giao tận nơi" : "Nhận tại cửa hàng"}</b><small>{fulfillmentMethod === "delivery" ? (ghnDelivery ? "Phí giao tính theo địa chỉ nhận hàng." : `Cửa hàng giao trong bán kính ${formatDistance(store.delivery_radius_m)}.`) : `${store.name} sẽ xác nhận đơn và thời gian ${isRetail ? "nhận hàng" : "nhận món"}.`}</small></div></div>
                <label>Họ và tên<input name="customerName" autoComplete="name" placeholder="Tên người nhận" required /></label>
                <label>Số điện thoại<input name="customerPhone" type="tel" autoComplete="tel" inputMode="tel" maxLength={24} placeholder="Ví dụ: 090 123 4567" required /></label>
                {/* Optional for food stores (migration 202612100001): without it the order is still kept on this device. */}
                <label>{isRetail ? "Email nhận mã đơn" : "Email nhận mã đơn (không bắt buộc)"}<input name="customerEmail" type="email" autoComplete="email" maxLength={254} placeholder="ban@example.com" required={isRetail} /></label>
                <fieldset className="payment-method-options fulfillment-options">
                  <legend>{isRetail ? "Cách nhận hàng" : "Cách nhận món"}</legend>
                  {pickupEnabled && (
                    <label className={fulfillmentMethod === "pickup" ? "payment-method-option selected" : "payment-method-option"}>
                      <input type="radio" name="fulfillmentMethod" value="pickup" checked={fulfillmentMethod === "pickup"} onChange={() => changeFulfillmentMethod("pickup")} />
                      <span><b>Nhận tại cửa hàng</b><small>Không tính phí giao hàng.</small></span>
                    </label>
                  )}
                  {store.delivery_enabled && (
                    <label className={fulfillmentMethod === "delivery" ? "payment-method-option selected" : "payment-method-option"}>
                      <input type="radio" name="fulfillmentMethod" value="delivery" checked={fulfillmentMethod === "delivery"} onChange={() => changeFulfillmentMethod("delivery")} />
                      <span><b>Giao tận nơi · {store.ghnCheckoutEnabled ? "GHN Staging" : formatPrice(deliveryFee)}</b><small>{store.ghnCheckoutEnabled ? "Tính phí theo địa chỉ và kiện hàng." : `Bán kính tối đa ${formatDistance(store.delivery_radius_m)}, tính theo khoảng cách đường chim bay.`}{deliveryMinimum > 0 && ` Giao cho đơn từ ${formatPrice(deliveryMinimum)}.`}</small>{deliveryShortfall > 0 && <small className="delivery-minimum-note">Thêm {formatPrice(deliveryShortfall)} để được giao tận nơi.</small>}</span>
                    </label>
                  )}
                </fieldset>
                {fulfillmentMethod === "delivery" && (
                  <div className="delivery-address-fields">
                    <h3>Địa chỉ giao hàng</h3>
                    <CheckoutAddressFields onChange={changeCheckoutAddress} mapCenter={store.location} />
                    {quoteStatus}
                  </div>
                )}
                <label>{fulfillmentMethod === "delivery" ? "Ghi chú giao hàng" : isRetail ? "Ghi chú cho cửa hàng" : "Ghi chú cho quán"} <span className="optional-label">Không bắt buộc</span><textarea name="customerNote" rows={3} maxLength={500} placeholder={fulfillmentMethod === "delivery" ? "Ví dụ: Gọi trước khi giao hàng" : isRetail ? "Ghi chú cho đơn hàng..." : "Ít cay, để riêng nước sốt..."} /></label>
                <fieldset className="payment-method-options">
                  <legend>Phương thức thanh toán</legend>
                  <label className={paymentMethod === "cash_on_pickup" ? "payment-method-option selected" : "payment-method-option"}>
                    <input type="radio" name="paymentMethod" value="cash_on_pickup" checked={paymentMethod === "cash_on_pickup"} onChange={() => setPaymentMethod("cash_on_pickup")} />
                    <span><b>{checkoutTotal <= 0 ? "Không cần thanh toán" : fulfillmentMethod === "delivery" ? "Tiền mặt khi nhận hàng" : (isRetail ? "Tiền mặt khi nhận hàng" : "Tiền mặt khi nhận món")}</b><small>{checkoutTotal <= 0 ? (isRetail ? "Mã khuyến mãi đã giảm toàn bộ tiền sản phẩm." : "Mã khuyến mãi đã giảm toàn bộ tiền món.") : fulfillmentMethod === "delivery" ? "Thanh toán trực tiếp với người giao hàng." : "Thanh toán trực tiếp tại cửa hàng."}</small></span>
                  </label>
                  {store.bankTransfer && (
                    <label className={paymentMethod === "bank_transfer" ? "payment-method-option selected" : "payment-method-option"}>
                      <input type="radio" name="paymentMethod" value="bank_transfer" checked={paymentMethod === "bank_transfer"} disabled={checkoutTotal <= 0} onChange={() => setPaymentMethod("bank_transfer")} />
                      <span><b>Chuyển khoản QR</b><small>{checkoutTotal <= 0 ? "Đơn 0₫ không cần chuyển khoản." : "Quét mã QR theo số tiền và nội dung của đơn."}</small></span>
                    </label>
                  )}
                </fieldset>
                {orderError && <p className="order-error" role="alert">{orderError}</p>}
                <div className="checkout-total checkout-subtotal"><span>Tạm tính · {cartCount} {isRetail ? "sản phẩm" : "món"}</span><strong>{formatPrice(cartTotal)}</strong></div>
                {fulfillmentMethod === "delivery" && <div className="checkout-total delivery-fee-row"><span>Phí giao hàng</span><strong>{deliveryFeeLabel}</strong></div>}
                {promotionForCart && <div className="checkout-total promotion-discount-row"><span>Giảm giá · {promotionForCart.code}</span><strong>−{formatPrice(promotionForCart.discountVnd)}</strong></div>}
                <div className="checkout-total grand-total"><span>Tổng thanh toán</span><strong>{ghnDelivery && !quoteReady ? "Chưa có báo giá" : formatPrice(checkoutTotal)}</strong></div>
                <button className="primary-button checkout-button" type="submit" disabled={!acceptsOrders || isSubmittingOrder || isApplyingPromotion || (ghnDelivery && !quoteReady)}>{isSubmittingOrder ? "Đang gửi đơn..." : isApplyingPromotion ? "Đang kiểm tra mã..." : (isRetail ? "Đặt hàng" : "Đặt món và tạo đơn")}<span>→</span></button>
                <p className="payment-note">{checkoutTotal <= 0 ? (isRetail ? "Mã khuyến mãi đã giảm toàn bộ tiền sản phẩm; bạn không còn khoản cần thanh toán." : "Mã khuyến mãi đã giảm toàn bộ tiền món; bạn không còn khoản cần thanh toán.") : `${fulfillmentMethod === "delivery" ? (ghnDelivery ? "Giao hàng qua GHN Staging." : "Cửa hàng tự giao đơn đến địa chỉ của bạn.") : (isRetail ? "Nhận hàng tại cửa hàng." : "Nhận món tại cửa hàng.")} · ${paymentMethod === "bank_transfer" ? "Thanh toán sẽ được tự xác nhận nếu cửa hàng đã kết nối; nếu chưa, cửa hàng sẽ xác nhận thủ công." : fulfillmentMethod === "delivery" ? "Thanh toán tiền mặt khi nhận hàng." : (isRetail ? "Thanh toán tiền mặt khi nhận hàng." : "Thanh toán tiền mặt khi nhận món.")}`}</p>
              </form>
            )}

            {activePanel === "success" && (
              <div className="order-success">
                <span className="success-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>
                <p className="order-success-lead">Cảm ơn bạn! {store.name} đã nhận được đơn.</p>
                <div className="order-code-box"><span>Mã đơn hàng</span><strong className="order-code">{orderCode}</strong></div>
                {!orderEmail && <p className="order-email-status" role="status">Đơn đã được lưu trên máy này. Bạn xem lại đơn ở mục <b>Đơn hàng</b> của quán.</p>}
                {orderEmail && <p className={`order-email-status ${emailNotificationStatus === "sent" ? "is-sent" : emailNotificationStatus === "failed" ? "is-not-sent" : "is-sending"}`} role="status">
                  {emailNotificationStatus === "sent"
                    ? <>Đã gửi mã đơn tới <b>{orderEmail}</b>. Hãy kiểm tra cả mục thư rác nếu chưa thấy email.</>
                    : emailNotificationStatus === "sending"
                      ? <>Đang gửi mã đơn tới <b>{orderEmail}</b>…</>
                      : isRetail ? "Chưa gửi được email xác nhận. Bạn vẫn có thể xem đơn trong tài khoản mua hàng." : "Chưa gửi được email xác nhận. Mã đơn vẫn ở phía trên; hãy lưu lại để tra cứu đơn."}
                </p>}
                {emailNotificationStatus === "failed" && (
                  <button
                    className="secondary-submit email-resend-button"
                    type="button"
                    onClick={() => void sendOrderConfirmationEmail(orderCode, orderPhone)}
                  >
                    Gửi lại email xác nhận
                  </button>
                )}
                <small>Đơn đã gửi đến {store.name}. Cửa hàng sẽ xác nhận và cập nhật trạng thái.</small>
                {placedOrderDiscount > 0 && <div className="order-confirmed-discount"><span>Mã {placedPromotionCode}</span><strong>−{formatPrice(placedOrderDiscount)}</strong></div>}
                <div className="order-confirmed-total"><span>Tổng thanh toán</span><strong>{formatPrice(placedOrderTotal)}</strong></div>
                {orderDelivery?.method === "delivery" && (
                  <div className="order-delivery-summary">
                    <b>Giao tới</b>
                    <span>{orderDelivery.address}</span>
                    <small>{orderDelivery.distance == null ? "" : `${(orderDelivery.distance / 1000).toFixed(1)} km từ cửa hàng`} · Phí giao {formatPrice(orderDelivery.fee)}</small>
                  </div>
                )}
                {orderPayment?.method === "bank_transfer" && orderPayment.details && (
                  <>
                    <span className={qrPaymentStatus === "paid" ? "payment-paid-badge" : "payment-pending-badge"} role="status">
                      {qrPaymentStatus === "paid" ? "Đã xác nhận thanh toán" : qrPaymentStatus === "closed" ? "Đơn đã đóng. Nếu đã chuyển tiền, hãy liên hệ cửa hàng." : "Đang chờ chuyển khoản"}
                    </span>
                    {qrPaymentStatus === "waiting" && <BankTransferQr details={orderPayment.details} />}
                  </>
                )}
                <Link className="primary-button checkout-button" href={isRetail ? "/customer/orders" : trackOrderHref}>{isRetail ? "Xem đơn hàng của tôi" : "Tra cứu đơn hàng"} <span>→</span></Link>
                <button className="success-return" type="button" onClick={closeOrderModal}>Quay lại cửa hàng</button>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

/** Average, total and the share of each star above the review list. */
function ReviewSummary({ counts }: { counts: number[] }) {
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (!total) return null;
  const average = counts.reduce((sum, count, index) => sum + count * (index + 1), 0) / total;
  const rounded = Math.round(average * 10) / 10;
  return (
    <div className="review-summary">
      <div className="review-summary-score">
        <strong>{rounded.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong>
        <span className="review-summary-stars" aria-hidden="true">
          <span className="review-summary-stars-fill" style={{ width: `${(average / 5) * 100}%` }}>★★★★★</span>★★★★★
        </span>
        <small>{total.toLocaleString("vi-VN")} đánh giá</small>
      </div>
      <ul className="review-summary-bars" aria-label={`Trung bình ${rounded} trên 5 sao từ ${total} đánh giá`}>
        {[5, 4, 3, 2, 1].map((star) => {
          const share = Math.round((counts[star - 1] / total) * 100);
          return (
            <li key={star} aria-label={`${star} sao: ${share}% (${counts[star - 1]} đánh giá)`}>
              <span aria-hidden="true">{star} ★</span>
              <span className="review-summary-track" aria-hidden="true"><span style={{ width: `${share}%` }} /></span>
              <span aria-hidden="true">{share}%</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

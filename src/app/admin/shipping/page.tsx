import { requireFeature } from "@/lib/mvp-features";
import Link from "next/link";
import { connection } from "next/server";
import { requirePlatformPermission } from "@/lib/platform-account";
import { createClient } from "@/lib/supabase/server";
import { loadShippingOverview } from "./overview-data";
import { ShippingHeading, ShippingStatus } from "./presentation";

export const instant = false;

export default async function ShippingOverviewPage() {
  requireFeature("ghn");
  await connection();
  await requirePlatformPermission(await createClient(), "system.manage");
  const { data: overview, error } = await loadShippingOverview();

  const heading = (
    <ShippingHeading
      section="overview"
      title="Tổng quan vận chuyển"
      description="Nhà cung cấp và mức sử dụng các phương thức giao nhận của cửa hàng đang hoạt động."
    />
  );
  if (!overview) {
    return <main className="admin-content">{heading}<p className="admin-error" role="alert">{error}</p></main>;
  }

  const { providers, methods, activeStores } = overview;
  const statistics = [
    { label: "Đơn vị vận chuyển", value: providers.length },
    { label: "Đối tác đang hoạt động", value: providers.filter((provider) => provider.integration_enabled).length },
    { label: "Phương thức được hỗ trợ", value: methods.length },
    { label: "Cửa hàng đang hoạt động", value: activeStores },
  ];

  return (
    <main className="admin-content">
      {heading}
      <dl className="shipping-overview-stats" aria-label="Thống kê vận chuyển">
        {statistics.map(({ label, value }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="shipping-overview-panels">
        <section className="admin-store-list">
          <div className="shipping-list-heading">
            <h2>Đơn vị vận chuyển</h2>
            <Link href="/admin/shipping/providers">Quản lý nhà cung cấp</Link>
          </div>
          <div className="admin-table-scroll">
            <table className="admin-data-table">
              <thead><tr><th scope="col">Nhà cung cấp</th><th scope="col">Tích hợp</th><th scope="col">Cửa hàng</th></tr></thead>
              <tbody>
                {providers.length === 0 && <tr><td colSpan={3}>Chưa có nhà cung cấp trong danh mục.</td></tr>}
                {providers.map(({ code, name, integration_enabled, stores }) => (
                  <tr key={code}>
                    <th scope="row">{name}</th>
                    <td><ShippingStatus tone={integration_enabled ? "positive" : "neutral"}>{integration_enabled ? "Hoạt động" : "Chưa tích hợp"}</ShippingStatus></td>
                    <td>
                      <div className="shipping-overview-provider-usage">
                        <span>{stores}</span>
                        <meter aria-label={`Cửa hàng dùng ${name}`} min={0} max={Math.max(activeStores, 1)} value={stores} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="admin-store-list">
          <div className="shipping-list-heading"><h2>Cửa hàng theo phương thức</h2></div>
          <ul className="shipping-overview-methods">
            {methods.map(({ name, stores }) => (
              <li key={name}>
                <span>{name}</span><strong>{stores}</strong>
                <meter aria-label={name} min={0} max={Math.max(activeStores, 1)} value={stores} />
              </li>
            ))}
          </ul>
          <p className="dashboard-intro">
            Một cửa hàng có thể dùng nhiều phương thức. GHN chỉ được tính khi cửa hàng đã bật giao hàng,
            kết nối GHN Staging và có cấu hình đóng gói.
          </p>
        </section>
      </div>
    </main>
  );
}

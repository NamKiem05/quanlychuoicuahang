import { requireFeature } from "@/lib/mvp-features";
import Link from "next/link";
import Simulation from "./simulation";
import "../shipping.css";

export const metadata = { title: "Mô phỏng vận chuyển GHN | GrowDesk" };

export default function ShippingSimulationPage() {
  requireFeature("ghn");
  return (
    <main className="admin-content shipping-page">
      <header>
        <Link href="/dashboard/shipping">← Quay lại vận chuyển</Link>
        <h1>Mô phỏng vận chuyển GHN</h1>
      </header>
      <Simulation />
    </main>
  );
}

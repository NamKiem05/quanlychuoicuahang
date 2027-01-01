import Link from "next/link";
import { signupHref } from "../landing-content";
import { Icon } from "../landing-icons";
import HeroCards from "./hero-cards";
import HeroStage from "./hero-stage";
import { AppFrame, OverviewScreen, OwnerPhone } from "./mock-screens";

/**
 * A monitor and a phone standing in space. The devices below are complete in CSS; on capable computers
 * monitor-scene.ts draws them in 3D around the same screens and turns the monitor to the reader with the scroll.
 */
export default function LandingHero({ signupLabel }: { signupLabel: string }) {
  return <HeroStage>
    <div className="ld-stage">
      <div className="landing-container ld-hero-grid">
        <div className="ld-hero-copy">
          <h1 id="ld-hero-title">Cả quán của bạn, gọn trong <span className="ld-accent">một màn hình.</span></h1>
          <p>Nhận đơn, báo bếp, giữ kho và tính lãi cho quán ăn, quán cà phê.</p>
          <div className="gd-actions">
            <Link id="bat-dau" className="gd-button gd-button--primary" href={signupHref}>{signupLabel}<Icon name="arrow" size={18} /></Link>
            <a className="gd-button gd-button--ghost" href="#tinh-nang">Khám phá tính năng</a>
          </div>
        </div>
        <figure className="ld-rig" aria-label="Bảng điều khiển GrowDesk trên máy tính và điện thoại, dữ liệu minh họa">
          <div className="ld-monitor" aria-hidden="true"><div className="ld-monitor-screen mk-fit"><AppFrame view={0}><OverviewScreen /></AppFrame></div></div>
          <div className="ld-handset" aria-hidden="true"><div className="ld-handset-screen"><OwnerPhone /></div></div>
          <canvas className="ld-stage-canvas" aria-hidden="true" />
          <HeroCards />
        </figure>
      </div>
    </div>
  </HeroStage>;
}

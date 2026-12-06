import "./loading-screen.css";

/**
 * Loading state of a route. Full screen (root layout, before any page frame) or `contained` in the
 * dashboard content area, next to the sidebar. Brand-neutral: it also shows before store pages.
 */
export default function LoadingScreen({ contained = false }: { contained?: boolean }) {
  return (
    <div className={`growdesk-loading${contained ? " growdesk-loading-contained" : ""}`}>
      <span className="growdesk-loading-bar" aria-hidden="true" />
      <div className="growdesk-loading-inner" role="status" aria-live="polite">
        <span className="growdesk-loading-orbit" aria-hidden="true">
          <span className="growdesk-loading-ring" />
          <span className="growdesk-loading-ring is-inner" />
          <span className="growdesk-loading-core" />
        </span>
        <span className="growdesk-loading-text">Đang tải<span className="growdesk-loading-dots" aria-hidden="true"><i>.</i><i>.</i><i>.</i></span></span>
        <small className="growdesk-loading-hint">Chờ một chút nhé</small>
      </div>
    </div>
  );
}

import SidebarIcon from "@/components/ui/sidebar-icon";

export default function PrintOrdersButton({ href }: { href: string }) {
  return <a className="ui-btn" href={href} target="_blank" rel="noreferrer"><SidebarIcon name="print" /> In danh sách</a>;
}

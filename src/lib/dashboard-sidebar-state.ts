// Merchant dashboard on computers: the sidebar hidden with the header's menu button
// (app/(merchant)/dashboard/menu-toggle-button.tsx), as <html data-sidebar="collapsed">.
export const sidebarStorageKey = "growdesk-dashboard-sidebar";
export const sidebarCollapsedValue = "collapsed";

/** Runs in <head> before the first paint: applies the saved sidebar state to <html>. */
export const sidebarScript = `(function(){try{if(localStorage.getItem(${JSON.stringify(sidebarStorageKey)})===${JSON.stringify(sidebarCollapsedValue)})document.documentElement.setAttribute("data-sidebar",${JSON.stringify(sidebarCollapsedValue)})}catch(e){}})()`;

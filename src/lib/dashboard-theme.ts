// Light/dark theme of the admin and merchant dashboards, shared by the root layout's inline script
// (server) and the theme switch (client). The dark styles are in app/dashboard-theme.css.
export const themeStorageKey = "growdesk-dashboard-theme";

// Merchant dashboard on computers: the sidebar hidden with the header's menu button
// (app/(merchant)/dashboard/menu-toggle-button.tsx), as <html data-sidebar="collapsed">.
export const sidebarStorageKey = "growdesk-dashboard-sidebar";
export const sidebarCollapsedValue = "collapsed";

/** Runs in <head> before the first paint: applies the saved theme and sidebar state to <html>. */
export const themeScript = `(function(){try{var d=document.documentElement;if(localStorage.getItem(${JSON.stringify(themeStorageKey)})==="dark")d.setAttribute("data-theme","dark");if(localStorage.getItem(${JSON.stringify(sidebarStorageKey)})===${JSON.stringify(sidebarCollapsedValue)})d.setAttribute("data-sidebar",${JSON.stringify(sidebarCollapsedValue)})}catch(e){}})()`;

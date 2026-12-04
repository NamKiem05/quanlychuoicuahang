// Light/dark theme of the admin and merchant dashboards, shared by the root layout's inline script
// (server) and the theme switch (client). The dark styles are in app/dashboard-theme.css.
export const themeStorageKey = "growdesk-dashboard-theme";

/** Runs in <head> before the first paint: applies the saved theme to <html data-theme>. */
export const themeScript = `(function(){try{if(localStorage.getItem(${JSON.stringify(themeStorageKey)})==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}})()`;

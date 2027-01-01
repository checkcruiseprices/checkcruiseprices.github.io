// Shows each alert. Newer iPhones do this from the message itself; this covers the rest. iPhone cancels a page's alerts
// if one arrives and nothing is displayed, so there is always something to display.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
// What tapping it opens: this page, which can name a sailing after the #
function page(url) { return String(url || "").startsWith(self.location.origin + "/app/alerts/") ? url : "/app/alerts/"; }
self.addEventListener("push", e => {
  let n = {};
  try { n = e.data.json().notification || {}; } catch (err) { /* the default below */ }
  e.waitUntil(self.registration.showNotification(n.title || "Cruise update", {body: n.body || "Open Cruise Prices to see it.", icon: "alerts-512.png", data: {page: page(n.navigate)}}));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const to = page((e.notification.data || {}).page);
  e.waitUntil(self.clients.matchAll({type: "window"}).then(w => w.length ? w[0].focus().then(c => to.includes("#") ? c.navigate(to) : c) : self.clients.openWindow(to)));
});

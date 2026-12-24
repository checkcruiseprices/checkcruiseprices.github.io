// Runs on royalcaribbean.com. Reads the page you opened and saves the result in this extension's own storage.
// It sends nothing off this computer and never clicks or loads anything.
let lastHref = "", lastSearch = "";

function badge(text, color) {
  let el = document.getElementById("cq-badge");
  if (!el) {
    el = document.createElement("div");
    el.id = "cq-badge";
    el.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:10px;" +
      "font:600 14px -apple-system,Helvetica,Arial,sans-serif;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:320px";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.background = color;
}

async function saveReading(r) {
  r.when = Date.now();
  const key = [r.shipCode, r.sailDate, r.adults, r.children].join("|");
  const {readings = []} = await chrome.storage.local.get("readings");
  const i = readings.findIndex(x => [x.shipCode, x.sailDate, x.adults, x.children].join("|") === key);
  if (i >= 0) readings[i] = r; else readings.push(r);
  await chrome.storage.local.set({readings});
}

function scriptTexts() {
  return [...document.scripts].filter(s => !s.src).map(s => s.textContent);
}

async function check() {
  if (!(globalThis.chrome && chrome.runtime && chrome.runtime.id)) return;   // extension was reloaded; this copy is cut off
  const body = (document.body && document.body.innerText) || "";
  if (SITE_REFUSED.test((document.title || "") + " " + body.slice(0, 1500))) {
    if (lastHref !== location.href + "#refused") {
      lastHref = location.href + "#refused";
      await chrome.storage.local.set({siteRefused: {when: Date.now(), page: location.pathname}});
    }
    return;
  }
  if (location.pathname.includes("/room-selection/type-and-subtype")) {
    if (location.href === lastHref) return;
    const r = readRoomPage(joinPayload(scriptTexts()), location.search);
    if (r.reload) {
      // A page opened straight from a link can finish loading a moment after this first look, so keep looking.
      return badge("Cruise Quote: reading... if this stays, reload the page (⌘R)", "#B7791F");
    }
    lastHref = location.href;
    if (r.error) {
      await chrome.storage.local.set({pageProblem: {when: Date.now(), search: location.search, message: r.error}});
      return badge("Cruise Quote: " + r.error, "#B7791F");
    }
    await saveReading(r.reading);
    badge("Added to quote ✓", "#1E7B4F");
  } else if (location.pathname.startsWith("/cruises")) {
    const cards = [...document.querySelectorAll("[data-first-sail-date]")].map(el => ({
      href: (el.querySelector('a[href*="packageCode"]') || {getAttribute() { return ""; }}).getAttribute("href"),
      packageCode: el.getAttribute("data-package-code"), shipCode: el.getAttribute("data-ship-code"),
      sailDate: el.getAttribute("data-sail-date"), firstDate: el.getAttribute("data-first-sail-date"),
      lastDate: el.getAttribute("data-last-sail-date"), text: el.innerText}));
    const links = readSearchCards(cards);
    const empty = NO_RESULTS.test(body);
    if (!links.length && !empty) return;      // still loading
    const sig = location.search + JSON.stringify(links);
    if (sig === lastSearch) return;
    lastSearch = sig;
    const {sailingPaths = {}} = await chrome.storage.local.get("sailingPaths");
    for (const l of links) if (l.itineraryPath) sailingPaths[l.packageCode] = l.itineraryPath;
    await chrome.storage.local.set({sailingPaths, searchLinks: links, searchPage: {search: decodeURIComponent(location.search), links, when: Date.now(),
      total: Number((body.match(/Cruise Search Results \((\d+)\)/) || [])[1]) || links.length}});
  }
}

check();
setInterval(check, 1500);   // the site moves between steps without full page loads

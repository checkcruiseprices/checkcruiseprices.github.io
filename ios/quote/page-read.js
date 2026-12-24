// Reads a Royal Caribbean room page from the data the page already arrived with. Loads nothing and clicks nothing.
// Payload parsing follows the tracker's capture-extension/capture.js.

function joinPayload(scriptTexts) {
  let txt = "";
  for (const text of scriptTexts) {
    const m = text.match(/^self\.__next_f\.push\((\[.*\])\)\s*;?\s*$/s);
    if (!m) continue;
    try { const a = JSON.parse(m[1]); if (typeof a[1] === "string") txt += a[1]; } catch (e) { /* not a data chunk */ }
  }
  return txt;
}

// The JSON value that follows "key": in the payload (bracket-matched, strings respected).
function grabJson(txt, key) {
  const k = `"${key}":`;
  const i = txt.indexOf(k);
  if (i < 0) return null;
  const p = i + k.length, open = txt[p], close = open === "[" ? "]" : "}";
  if (open !== "[" && open !== "{") return null;
  let depth = 0, inStr = false;
  for (let q = p; q < txt.length; q++) {
    const c = txt[q];
    if (inStr) { if (c === "\\") q++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) {
      try { return JSON.parse(txt.slice(p, q + 1)); } catch (e) { return null; }
    }
  }
  return null;
}

function cleanPort(name) {
  return /canaveral/i.test(name) ? "Port Canaveral" : String(name).split(",")[0].trim();
}

// Returns {reading}, {reload: true} when the page data isn't for this address yet, or {error}.
function readRoomPage(txt, search) {
  const q = new URLSearchParams(search);
  const shipCode = q.get("shipCode"), sailDate = q.get("sailDate");
  if (!shipCode || !/^\d{4}-\d\d-\d\d$/.test(sailDate || "")) return {error: "This address has no ship or sail date."};
  if (!txt.includes(sailDate) || !txt.includes(shipCode)) return {reload: true};
  const types = grabJson(txt, "stateroomTypes"), req = grabJson(txt, "request") || {};
  if (!Array.isArray(types) || !types.length) return {reload: true};
  const adults = Number(req.adultCount ?? q.get("r0a") ?? 0), children = Number(req.childCount ?? q.get("r0c") ?? 0);
  // The site can change steps without new data: the address says one party, the data is still for another.
  if ((q.get("r0a") && Number(q.get("r0a")) !== adults) || (q.get("r0c") && Number(q.get("r0c")) !== children)) return {reload: true};
  if (!adults) return {reload: true};
  const ship = grabJson(txt, "ship") || {};
  if (ship.code && ship.code !== shipCode) return {reload: true};
  const port = grabJson(txt, "departurePort") || {};
  const nightsMatch = txt.match(/"totalNights":\s*(\d+)/);
  const itinerary = grabJson(txt, "itinerary") || {};
  const stops = (grabJson(txt, "chapters") || []).map(c => c.port).filter(p => p && p.name);
  const home = port.code || (stops[0] && stops[0].code);
  const portsOfCall = [...new Set(stops.filter(p => p.code !== home).map(p => (p.region ? `${p.name}, ${p.region}` : p.name)))];
  const rates = [];
  for (const t of types) {
    for (const s of t.stateroomSubtypes || []) {
      const inv = (s.pricing && s.pricing.invoice) || {};
      const total = inv.total || (s.pricing && s.pricing.amount);
      if (!s.categoryCode || !total) continue;
      rates.push({cabin: t.code, name: s.name, code: s.categoryCode, gty: !!s.guarantee, connecting: !!s.connecting,
                  total, taxes: inv.taxesAndFees ?? null, nrd: /NOT_REFUNDABLE/i.test((s.pricing || {}).refundability || "")});
    }
  }
  if (!rates.length) return {error: "No room prices on this page. It may be sold out for this party."};
  return {reading: {shipCode, packageCode: q.get("packageCode") || itinerary.id || "", shipName: ship.name || "", sailDate, adults, children, rates,
                    nights: nightsMatch ? Number(nightsMatch[1]) : null,
                    port: port.name ? cleanPort(port.name) : "", itineraryName: itinerary.name || "", portsOfCall, url: "/room-selection/type-and-subtype" + search}};
}

// Sailing links on a Royal Caribbean search page.
function readSearchLinks(hrefs) {
  const seen = new Set(), out = [];
  for (const href of hrefs) {
    let u;
    try { u = new URL(href, "https://www.royalcaribbean.com"); } catch (e) { continue; }
    const pkg = u.searchParams.get("packageCode"), sailDate = u.searchParams.get("sailDate");
    if (!u.pathname.startsWith("/itinerary/") || !pkg || !/^\d{4}-\d\d-\d\d$/.test(sailDate || "")) continue;
    const key = pkg + sailDate;
    if (seen.has(key)) continue;
    seen.add(key);
    const slug = u.pathname.split("/").pop();
    const n = slug.match(/^(\d+)-night/), from = slug.match(/-from-(.+)-on-/);
    out.push({packageCode: pkg, shipCode: pkg.slice(0, 2), sailDate, itineraryPath: u.pathname, nights: n ? Number(n[1]) : null,
              from: from ? from[1].replace(/-/g, " ") : ""});
  }
  return out;
}

// Sailing cards on a search page. Each card names one date, and "View N Dates" says how many more it covers.
function readSearchCards(cards) {
  const out = [];
  for (const c of cards) {
    const [link] = readSearchLinks([c.href || ""]);
    const n = (String(c.text || "").match(/View (\d+) Dates?/) || [])[1];
    out.push({...(link || {nights: null, from: ""}), packageCode: c.packageCode || (link && link.packageCode), shipCode: c.shipCode || (link && link.shipCode),
              sailDate: c.sailDate || (link && link.sailDate), dateCount: n ? Number(n) : 1,
              firstDate: c.firstDate || "", lastDate: c.lastDate || "",
              price: (String(c.text || "").match(/\$[\d,]+/) || [""])[0],
              port: cleanPort((String(c.text || "").match(/FROM: ([^\n]+)/) || ["", ""])[1]),
              cardNights: Number((String(c.text || "").match(/(\d+) Nights?/) || [])[1]) || null,
              // Cruisetours (cruise + land days) share a sail date with the plain cruise but aren't on /itinerary/ pages.
              tour: /cruise\s?tour|land tour/i.test(String(c.text || ""))});
  }
  return out.filter(l => l.packageCode && l.shipCode && l.sailDate);
}

const NO_RESULTS = /no cruise search results/i;
const SITE_REFUSED = /access denied|pardon our interruption|captcha|unusual activity|errors\.edgesuite\.net|an error occurred while processing your request/i;

// ---- Carnival ----
const CCL_CABIN = {IS: "INTERIOR", UL: "INTERIOR", OS: "OUTSIDE", OB: "BALCONY", SU: "DELUXE"};   // UL = upper/lower-berth interiors
const CCL_PORTS = {SEA: "Seattle", GAL: "Galveston", MIA: "Miami", PCV: "Port Canaveral", FLL: "Fort Lauderdale", TPA: "Tampa",
  BLT: "Baltimore", NOL: "New Orleans", LAX: "Long Beach", LGB: "Long Beach", SFO: "San Francisco", SEW: "Seward", MOB: "Mobile",
  CHS: "Charleston", NYC: "New York", JAX: "Jacksonville", SJU: "San Juan", SDG: "San Diego", BOS: "Boston", NOR: "Norfolk"};

// st is what carnival-page.js read from the page's state. Carnival asks for total guests, so they all count as adults.
function carnivalReading(st, search, href) {
  const q = new URLSearchParams(search);
  const ship = q.get("shipCode"), d = q.get("sailDate") || "";
  if (!ship || !/^\d{8}$/.test(d)) return {error: "This page's address has no ship or sail date."};
  const types = st.types || [];
  const guests = st.guests || (types[0] && types[0].guests) || Number(q.get("numGuests")) || 0;
  if (!guests) return {error: "Couldn't tell how many guests this page is priced for."};
  const nrd = rate => /\bNRD\b|non.?refund|flash/i.test(rate || "");
  const rates = types.map(t => ({cabin: CCL_CABIN[t.meta] || t.meta, name: t.name, code: t.code, gty: !!t.gtee, connecting: false,
                                 total: t.total, taxes: null, nrd: nrd(t.rate)}));
  // Cabin types not opened on this page: Carnival's lowest price for the type, which is normally a guarantee.
  const opened = new Set(rates.map(r => r.cabin));
  for (const m of st.metas || []) {
    const cabin = CCL_CABIN[m.meta] || m.meta;
    if (!opened.has(cabin)) rates.push({cabin, name: "lowest price", code: m.meta, gty: true, lead: true, connecting: false,
                                        total: m.total, taxes: null, nrd: nrd(m.rate)});
  }
  if (!rates.length) return {error: "No room prices on this page yet."};
  const nights = Number(q.get("durDays") || q.get("duration")) || null, port = q.get("embkCode") || "";
  return {reading: {line: "CARNIVAL", shipCode: "CCL:" + ship, packageCode: "", shipName: "", sailDate: `${d.slice(4)}-${d.slice(0, 2)}-${d.slice(2, 4)}`,
                    adults: guests, children: 0, rates, nights, port: CCL_PORTS[port] || "", itineraryName: "", portsOfCall: [], url: href}};
}

// Carnival loads one cabin type at a time, so a new reading replaces only the cabin types it has and keeps the rest.
function mergeReading(readings, r) {
  const key = x => [x.shipCode, x.sailDate, x.adults, x.children].join("|");
  const out = [...readings], i = out.findIndex(x => key(x) === key(r));
  if (i < 0) { out.push(r); return out; }
  // A type's full list (opened on the page) beats its lowest price alone, whichever was read first.
  const full = rs => new Set(rs.filter(x => !x.lead).map(x => x.cabin));
  const newFull = full(r.rates), oldFull = full(out[i].rates);
  const kinds = new Set(r.rates.map(x => x.cabin).filter(k => newFull.has(k) || !oldFull.has(k)));
  out[i] = {...out[i], ...r, nights: r.nights || out[i].nights, port: r.port || out[i].port,
            rates: [...out[i].rates.filter(x => !kinds.has(x.cabin)), ...r.rates.filter(x => kinds.has(x.cabin))]};
  return out;
}

if (typeof module !== "undefined") module.exports = {carnivalReading, mergeReading, joinPayload, grabJson, readRoomPage, readSearchLinks, readSearchCards, cleanPort, NO_RESULTS, SITE_REFUSED};

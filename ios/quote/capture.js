// Reads the category prices off a Royal Caribbean / Celebrity "type-and-subtype" room page that you opened, and hands
// them to background.js for the bridge. It never loads anything from the cruise line itself: it only reads the data
// the page you're looking at already arrived with (the Next.js payload in the page's own <script> tags).

const LINE = location.hostname.includes("celebrity") ? "CELEBRITY" : location.hostname.includes("carnival") ? "CARNIVAL" :
  location.hostname.includes("princess") ? "PRINCESS" : "RCCL";
const QUAL_FLAGS = ["r0b", "r0q", "r0r", "r0s", "r0t"];      // r0r = residency, r0s = senior, others = military/police…
let lastHref = "";

function pagePayload() {
  let txt = "";
  for (const s of document.scripts) {
    if (s.src) continue;
    const m = s.textContent.match(/^self\.__next_f\.push\((\[.*\])\)\s*;?\s*$/s);
    if (!m) continue;
    try { const a = JSON.parse(m[1]); if (typeof a[1] === "string") txt += a[1]; } catch (e) { /* not a data chunk */ }
  }
  return txt;
}

// The JSON value that follows "key": in the payload (bracket-matched, strings respected).
function grab(txt, key) {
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

function readCapture() {
  const q = new URLSearchParams(location.search);
  const ship = q.get("shipCode"), sail = q.get("sailDate");
  if (!ship || !/^\d{4}-\d\d-\d\d$/.test(sail || "")) return {error: "This page's address has no ship / sail date."};
  const txt = pagePayload();
  // The page data must be for the sailing in the address bar (after an in-page step it can be stale → reload)
  if (!txt.includes(sail) || !txt.includes(ship)) return {reload: true};
  const types = grab(txt, "stateroomTypes"), req = grab(txt, "request") || {};
  if (!Array.isArray(types) || !types.length) return {reload: true};
  const subtypes = [];
  let taxInfo = "";       // Oct 2026: taxes & fees (same for every room of a sailing + party) → 5th " | " part
  const findTax = (o, path, depth) => {      // first numeric field named like tax / fee, e.g. invoice.taxesAndFees
    if (!o || typeof o !== "object" || depth > 4) return null;
    for (const [k, v] of Object.entries(o)) {
      if (/tax|fee/i.test(k) && (typeof v === "number" || /^\d+(\.\d+)?$/.test(String(v)))) return [path + k, Number(v)];
      if (v && typeof v === "object") { const f = findTax(v, path + k + ".", depth + 1); if (f) return f; }
    }
    return null;
  };
  for (const t of types) {
    for (const s of t.stateroomSubtypes || []) {
      const pr = s.pricing || {};
      const total = (pr.invoice && pr.invoice.total) || pr.amount;
      if (!s.categoryCode || !total) continue;
      if (!taxInfo) { const f = findTax(pr, "", 0); if (f) taxInfo = `taxes:${f[0]}:${f[1]}`; }
      subtypes.push({cabin: t.code, code: s.code, name: s.name, category: s.categoryCode, guarantee: !!s.guarantee,
                     room_total: total, per_person: pr.perPersonAmount || "", fare_code: s.fareCode || "",
                     refundability: pr.refundability || ""});
    }
  }
  if (!subtypes.length) return {error: "No category prices on this page (sold out for this party?)."};
  const adults = Number(req.adultCount || q.get("r0a") || 0), children = Number(req.childCount || q.get("r0c") || 0);
  // Party changed but the page moved on without new data (address says r0a=3, data still priced for 2) → reload.
  if ((q.get("r0a") && req.adultCount != null && Number(q.get("r0a")) !== Number(req.adultCount)) ||
      (q.get("r0c") && req.childCount != null && Number(q.get("r0c")) !== Number(req.childCount))) return {reload: true};
  // Oct 2026: senior + NY resident turned on only r0t, so the flag meanings above are unproven. Until they are, keep
  // the raw discount details too (every r0* / state-ish address param + the page request's discount-ish fields) after
  // " | " — the tracker skips any capture whose text has "=y", so this changes no matching.
  const QUALISH = /resid|state|senior|milit|police|fire|teach|qual|promo|discount|loyal|crown/i;
  const params = [...q.entries()].filter(([k]) => /^r0/.test(k) || QUALISH.test(k)).map(([k, v]) => `${k}=${v}`).join("&");
  const reqBits = Object.entries(req).filter(([k, v]) => QUALISH.test(k) || (v && typeof v === "object" && QUALISH.test(JSON.stringify(v).slice(0, 400))))
    .map(([k, v]) => `${k}:${JSON.stringify(v)}`).join(";").slice(0, 600);
  // Oct 2026 probe: does this page carry refundable-deposit prices anywhere? Count each refundability value in the
  // whole payload and name the keys that mention "refund" (4th " | " part; matching reads only the 1st part).
  const refVals = {};
  for (const m of txt.matchAll(/"(DEPOSIT_[A-Z_]*REFUND[A-Z_]*|[A-Z_]*REFUNDABLE[A-Z_]*)"/g)) refVals[m[1]] = (refVals[m[1]] || 0) + 1;
  const refKeys = [...new Set([...txt.matchAll(/"([A-Za-z_]*[Rr]efund[A-Za-z_]*)":/g)].map(m => m[1]))].slice(0, 15);
  const refProbe = `refund: ${Object.entries(refVals).map(([k, n]) => `${k}x${n}`).join(",") || "none"} keys:${refKeys.join(",")}`;
  const quals = QUAL_FLAGS.map(f => `${f.slice(2)}=${q.get(f) || "n"}`).join(",") + ` | ${params} | ${reqBits} | ${refProbe}` +
                ` | ${taxInfo || "taxes:none"}`;
  return {capture: {line: LINE, ship_code: ship, sail_date: sail, adults, children, quals, subtypes}};
}

function badge(text, color) {
  let el = document.getElementById("ccp-capture-badge");
  if (!el) {
    el = document.createElement("div");
    el.id = "ccp-capture-badge";
    el.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:10px;" +
      "font:600 14px -apple-system,Helvetica,Arial,sans-serif;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:320px";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.background = color;
}

// ---- Carnival: the room-type step's offers, read from the page's React state by carnival-state.js (MAIN world)
const CCL_CABIN = {IS: "INTERIOR", UL: "INTERIOR", OS: "OCEANVIEW", OB: "BALCONY", SU: "SUITE"};   // UL = upper/lower-berth interiors
let lastCarnival = "";

function carnivalState() {
  return new Promise(resolve => {
    const id = Math.random().toString(36).slice(2);
    const done = out => { window.removeEventListener("message", on); resolve(out); };
    const on = e => { if (e.source === window && e.data && e.data.ccp === "carnival-state" && e.data.id === id) done(e.data); };
    window.addEventListener("message", on);
    window.postMessage({ccp: "read-carnival", id}, location.origin);
    setTimeout(() => done({error: "no answer from the page"}), 1500);
  });
}

async function readCarnival() {
  const q = new URLSearchParams(location.search);
  const ship = q.get("shipCode"), d = q.get("sailDate") || "";
  if (!ship || !/^\d{8}$/.test(d)) return {error: "This page's address has no ship / sail date."};
  const st = await carnivalState();
  if (st.error) return {wait: true};
  // party + qualifiers from the page's own state (the address keeps whatever the opening link said)
  const yn = v => (v ? "y" : "n");
  const sq = st.quals || {};
  const quals = `m=${yn(sq.military)},s=${yn(sq.senior)},p=${yn(sq.pastGuest)},r=${yn(sq.resident)}`;
  const guests = st.guests || (st.types[0] && st.types[0].guests) || Number(q.get("numGuests")) || 0;
  const subtypes = st.types.map(t => ({cabin: CCL_CABIN[t.meta] || t.meta, code: t.code, name: t.name, category: t.code,
                                      guarantee: t.gtee, room_total: t.total, per_person: t.pp, fare_code: t.rate,
                                      refundability: ""}));
  return {capture: {line: "CARNIVAL", ship_code: ship, sail_date: `${d.slice(4)}-${d.slice(0, 2)}-${d.slice(2, 4)}`,
                    adults: guests, children: 0, quals, subtypes}};
}

// Keep the last few problems so a red badge that flashed by can be read later in the extension's panel.
async function remember(msg) {
  try {
    const {problems = []} = await chrome.storage.local.get("problems");
    problems.unshift({when: new Date().toLocaleString(), where: `${c_label(location)}`, msg: String(msg).slice(0, 300)});
    await chrome.storage.local.set({problems: problems.slice(0, 8)});
  } catch (e) { /* extension reloaded — nothing to store into */ }
}
function c_label(loc) {
  const q = new URLSearchParams(loc.search);
  return `${loc.hostname.replace("www.", "")} ${q.get("shipCode") || ""} ${q.get("sailDate") || ""}`.trim();
}
let holdUntil = 0;                 // a red badge stays up this long before the next try

async function send(c) {
  badge("Capturing prices…", "#0B3D5C");
  let res;
  try {
    // After the extension is reloaded, a page opened before that can no longer reach it (sendMessage throws or never
    // answers) — say so instead of hanging on "Capturing…".
    res = await Promise.race([chrome.runtime.sendMessage({type: "capture", capture: c}),
                              new Promise(r => setTimeout(() => r({ok: false, error: "no answer in 30 seconds"}), 30000))]);
  } catch (e) {
    badge("Capture: the extension was updated — reload this page (⌘R)", "#B7791F");
    return false;
  }
  const who = `${c.adults} ${["CARNIVAL", "PRINCESS"].includes(c.line) ? "guest" : "adult"}${c.adults === 1 ? "" : "s"}` + (c.children ? ` + ${c.children} child` : "");
  const on = c.quals.split(" | ")[0].includes("=y") || /(?:^|&)r0k=/.test(c.quals.split(" | ")[1] || "");
  const disc = !on ? "" : c.line === "RCCL" ? " · with special rates" : " · with special rates (not matched yet)";
  const what = c.line === "CARNIVAL" ? ` ${c.subtypes[0].cabin.toLowerCase()}` : "";
  const cur = c.line === "PRINCESS" ? (/cur=([A-Z]+)/.exec(c.quals) || [])[1] : "";
  const tip = c.line !== "PRINCESS" ? "" : (cur === "USD" ? "" : ` · ${cur}`) +
    (c.quals.includes("page=all") ? " · every category saved, nothing to click" : " · room types only: reload this page (⌘R) for every category");
  if (res && res.ok) badge(`Captured ✓ ${res.added}${what} prices · ${c.ship_code} ${c.sail_date} · ${who}${disc}${tip}`, "#1E7B4F");
  else {
    const why = (res && res.error) || "no answer";
    badge("Capture failed: " + why + " — will retry in 10 seconds (details in the extension's panel)", "#B83232");
    remember(why);
    holdUntil = Date.now() + 10000;
  }
  return !!(res && res.ok);
}

async function checkCarnival() {
  if (!/^\/booking\/room-(type|location)/.test(location.pathname)) return;
  if (Date.now() < holdUntil) return;
  const r = await readCarnival();
  if (r.wait) return;
  if (r.error) return badge("Capture: " + r.error, "#B7791F");
  // the page swaps cabin types (Interior → Balcony…) without changing the address: capture each new set once
  const sig = location.href + JSON.stringify(r.capture.subtypes.map(s => [s.code, s.room_total]));
  if (sig === lastCarnival) return;
  lastCarnival = sig;
  if (!(await send(r.capture))) lastCarnival = "";     // failed → try again on the next tick
}

// Princess moves between steps without a full page load: capture each new set of prices once, and only after two looks in a
// row agree (the page fills its prices in as it loads).
let lastPrincess = "", seenPrincess = "", lookingPrincess = false;
async function checkPrincess() {
  if (Date.now() < holdUntil || lookingPrincess) return;
  lookingPrincess = true;
  try {
    const r = await readPrincess();
    if (r.wait) return;
    if (r.busy) return badge(r.busy, "#0B3D5C");
    if (r.error) return badge("Capture: " + r.error, "#B7791F");
    const sig = JSON.stringify([r.capture.quals, r.capture.adults, r.capture.subtypes.map(s => [s.category, s.room_total, s.refundability])]);
    if (sig === lastPrincess) return;
    if (sig !== seenPrincess) { seenPrincess = sig; return; }
    lastPrincess = sig;
    if (!(await send(r.capture))) lastPrincess = "";     // failed → try again on the next tick
  } finally { lookingPrincess = false; }
}

let ticker = null;
async function check() {
  // The extension was reloaded or updated: this copy of the script is cut off from it (chrome.runtime is gone).
  // Stop quietly and say so once, instead of throwing every 1.5 seconds.
  if (!(globalThis.chrome && chrome.runtime && chrome.runtime.id)) {
    clearInterval(ticker);
    return badge("Capture: the extension was updated — reload this page (⌘R)", "#B7791F");
  }
  if (LINE === "CARNIVAL") return checkCarnival();
  if (LINE === "PRINCESS") return checkPrincess();
  if (location.href === lastHref) return;
  lastHref = location.href;
  if (!location.pathname.includes("/room-selection/type-and-subtype")) return;
  const r = readCapture();
  if (r.reload) return badge("Capture: reload this page (⌘R) to read its prices", "#B7791F");
  if (r.error) return badge("Capture: " + r.error, "#B7791F");
  await send(r.capture);
}

check();
ticker = setInterval(check, 1500);       // the site moves between steps without full page loads

const $ = id => document.getElementById(id);
// Anything unexpected shows in the panel, so a failure is never silent.
const showError = e => { $("err").textContent = "Something went wrong: " + (e && e.message || e); };
window.addEventListener("error", e => showError(e.error || e.message));
window.addEventListener("unhandledrejection", e => showError(e.reason));
const ROOMS = ["Interior", "Oceanview", "Balcony", "Suite"];
let state = {readings: [], searchLinks: [], sailingPaths: {}, prefs: {rooms: ["Balcony"], gratuities: false}};

const save = data => chrome.storage.local.set(data);

function currentCabins() {
  return parseCabins($("cabins").value.trim() || "2");
}

function renderRooms() {
  $("rooms").textContent = "";
  for (const r of ROOMS) {
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = state.prefs.rooms.includes(r);
    box.addEventListener("change", () => {
      const rooms = ROOMS.filter(x => x === r ? box.checked : state.prefs.rooms.includes(x));
      save({prefs: {...state.prefs, rooms}});
    });
    label.append(box, " " + r);
    $("rooms").append(label);
  }
  $("gratuities").checked = state.prefs.gratuities;
}

function renderOthers() {
  const o = state.otherOptions;
  $("includeOthers").checked = state.prefs.includeOthers !== false;
  $("others").textContent = "";
  $("othersBox").hidden = !o;
  $("othersCount").textContent = o ? `(${o.rows.length})` : "";
  if (!o || !o.rows.length) {
    $("othersNote").textContent = o ? "No other short sailings found nearby." : "";
    return;
  }
  const head = document.createElement("tr");
  for (const t of ["Sailing", "Nights / port", "From"]) { const th = document.createElement("th"); th.textContent = t; head.append(th); }
  $("others").append(head);
  for (const r of o.rows) {
    const tr = document.createElement("tr");
    const name = document.createElement("td"), a = document.createElement("a");
    a.href = r.url;
    a.textContent = `${shipName(r.shipCode)} · ${niceDate(r.sailDate)}`;
    a.addEventListener("click", e => { e.preventDefault(); chrome.tabs.create({url: r.url, active: true}); });
    name.append(a);
    if (r.onDates) name.append(" (same dates)");
    const where = document.createElement("td"), price = document.createElement("td");
    where.textContent = [r.nights ? `${r.nights} nights` : "", r.port].filter(Boolean).join(" from ");
    price.textContent = r.price || "Not shown";
    tr.append(name, where, price);
    $("others").append(tr);
  }
  $("othersNote").textContent = o.note || "";
}

// Sailings that fit but aren't in the quote yet, each with today's price from the search
const readingKey = r => [r.shipCode, r.sailDate, r.line ? r.packageCode : "", r.adults, r.children].join("|");
const inQuote = o => o.readings ? o.readings.every(r => state.readings.some(x => readingKey(x) === readingKey(r)))
  : state.readings.some(x => x.shipCode === o.link.shipCode && x.sailDate === o.link.sailDate);
function offerPrices(o) {
  const price = c => o.readings ? Math.min(...o.readings[0].rates.filter(x => x.cabin === c).map(x => x.total)) : (o.link.lead || {})[c];
  const shown = state.prefs.rooms.map(t => [t, price(CABINS[t])]).filter(([, p]) => p && Number.isFinite(p));
  return shown.map(([t, p]) => `${t === "Balcony" && o.link && o.link.balcony || t} ${money0(p)}`).join(", ");
}
function renderSailings() {
  const all = state.offers || [], priced = all.filter(offerPrices), offers = priced.length ? priced : all;
  $("sailingsBox").hidden = !offers.length;
  $("foundCount").textContent = offers.length ? `(${offers.length})` : "";
  $("sailings").textContent = "";
  if (!offers.length) return;
  const [a, c] = (currentCabins().cabins || [[2, 0]])[0];
  $("foundNote").textContent = `Lowest price for ${offers[0].readings ? plural(offers[0].readings[0].adults, "guest") : partyLabel(a, c)}, taxes and fees included. Add the ones you want in the quote.`
    + (priced.length && priced.length < all.length ? ` ${plural(all.length - priced.length, "more sailing")} without a ${state.prefs.rooms.join(" or ").toLowerCase()} price.` : "");
  for (const o of offers) {
    const s = o.link || o.readings[0], div = document.createElement("div"), label = document.createElement("span"), sub = document.createElement("span"), b = document.createElement("button");
    div.className = "item";
    sub.className = "sub";
    sub.textContent = `${plural(s.nights, "night")} from ${s.port} · ${offerPrices(o) || `${state.prefs.rooms.join(", ") || "Room"} not available`}`;
    label.append(`${shipName(s.shipCode, s.shipName)} · ${niceDate(s.sailDate)}`, document.createElement("br"), sub);
    const done = inQuote(o);
    b.textContent = done ? "Added" : "Add";
    b.disabled = done || running;
    b.setAttribute("aria-label", `Add ${shipName(s.shipCode, s.shipName)}, ${niceDate(s.sailDate)}`);
    b.addEventListener("click", () => addOffer(o));
    div.append(label, b);
    $("sailings").append(div);
  }
}
function addOffer(o) {
  if (o.readings) return save({readings: [...state.readings.filter(x => !o.readings.some(r => readingKey(r) === readingKey(x))), ...o.readings]});
  const parsed = currentCabins();
  if (parsed.error) { $("err").textContent = parsed.error; return; }
  return guarded(notes => runJobs(parsed.cabins.map(([a, c]) => [o.link, a, c]), notes));
}

const currentQuote = () => buildQuote(state.readings, {...state.prefs, paths: state.sailingPaths});
function pageLink(url, text) {
  const a = document.createElement("a");
  a.href = url;
  a.textContent = text;
  a.title = "Open this sailing on the cruise line's site";
  a.addEventListener("click", e => { e.preventDefault(); chrome.tabs.create({url, active: true}); });
  return a;
}

// What the switch adds, for the lines in the quote or else the ones named in the form
function renderGratuities() {
  const said = $("lines").value.toLowerCase(), asked = Object.keys(GRATUITY).filter(l => LINES[l] && LINES[l].re.test(said));
  const quoted = [...new Set(state.readings.map(r => r.line || "RCCL"))].filter(l => GRATUITY[l]), lines = quoted.length ? quoted : asked.length ? asked : ["RCCL"];
  $("gratuityNote").textContent = lines.map(gratuityText).join(" ");
}

function renderQuote() {
  renderGratuities();
  const {client, details} = currentQuote();
  $("quote").textContent = client ? "" : "Open a sailing's room page and its prices appear here.";
  for (const part of client.split(/(https:\/\/\S+)/)) $("quote").append(part.startsWith("https://") ? pageLink(part, part) : part);
  $("quote").className = client ? "" : "muted";
  $("details").textContent = details;
  $("detailsBox").hidden = !details;
  $("addedBox").hidden = !state.readings.length;
  $("addedCount").textContent = state.readings.length ? `(${state.readings.length})` : "";
  $("added").textContent = "";
  for (const r of state.readings) {
    const div = document.createElement("div");
    div.className = "item";
    const when = r.when ? ` · read ${new Date(r.when).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"})}` : "";      // none in a quote saved before Dec 27, 2026
    const text = document.createElement("span");
    const open = pageLink(sailingUrl(r, state.sailingPaths), `${shipName(r.shipCode, r.shipName)} · ${niceDate(r.sailDate)}`);
    text.append(open, ` · ${partyLabel(r.adults, r.children)}${when}`);
    const x = document.createElement("button");
    x.className = "x";
    x.textContent = "✕";
    x.title = "Remove from the quote";
    x.addEventListener("click", () => save({readings: state.readings.filter(y => y !== r)}));
    div.append(text, x);
    $("added").append(div);
  }
}

// Old results go away whenever a new quote starts, so the panel only ever shows one quote.
function clearResults() {
  $("progress").textContent = "";
  $("jobNotes").textContent = "";
  $("status").textContent = "";
  return save({readings: [], searchLinks: [], otherOptions: null, offers: []});
}

// Fills the form from the message as it's typed. A field changes only when the message says something new about it, so what you
// set by hand stays.
let lastRead = {};
function onMessage() {
  applyMessage();
  clearTimeout(aiTimer);
  $("aiNote").textContent = "";
  aiJob = null;
  const text = $("message").value.trim();
  if (text.length >= 15) aiTimer = setTimeout(() => { aiJob = fillWithAI(text); }, 900);
}
// What the rules left empty, from the model on the phone. It never replaces what the rules read or you typed.
let aiTimer = 0, aiJob = null;
async function fillWithAI(text) {
  const {found, unavailable} = await askAI(text);
  if ($("message").value.trim() !== text) return;
  if (unavailable) {
    $("aiNote").textContent = {off: "Turn on Apple Intelligence in Settings to have AI read these too.", loading: "Apple Intelligence is still getting ready, so only the app's own rules read this."}[unavailable] || "";
    return;
  }
  if (!found) return;
  const m = readMessage(text), filled = [], put = (id, value) => { $(id).value = value; };
  if (found.lines && !$("lines").value && !$("ships").value) { put("lines", found.lines.join(", ")); filled.push(...found.lines); }
  if (found.ports && !$("ports").value && !m.stops.some(s => found.ports.includes(s))) { put("ports", found.ports.join(", ")); filled.push("from " + found.ports.join(" or ")); }
  if (found.region && !region) { region = found.region; filled.push(found.region); }
  if (found.start && !$("start").value) { put("start", found.start); put("end", found.end); filled.push(windowText(found.start, found.end)); }
  if (found.nights && !$("nights").value) { put("nights", found.nights); filled.push(`${found.nights.replace("-", " to ")} nights`); }
  if (found.cabins && !m.partyStated && $("cabins").value === "2" && found.cabins !== "2") { put("cabins", found.cabins); filled.push(partyLabel(...parseCabins(found.cabins).cabins[0])); }
  if (found.budget && !$("budget").value) { put("budget", `${found.budget.max} per ${found.budget.each ? "person" : "room"}`); filled.push(`under ${budgetText(found.budget)}`); }
  if (found.rooms && !m.rooms.length && String(found.rooms) !== String(state.prefs.rooms)) { save({prefs: {...state.prefs, rooms: ROOMS.filter(r => found.rooms.includes(r))}}); filled.push(found.rooms.join(", ")); }
  if (!filled.length) return;
  for (const t of filled) { const s = document.createElement("span"); s.textContent = t[0].toUpperCase() + t.slice(1); s.className = "guess"; $("heard").append(s); }
  if ($("start").value) $("readNote").textContent = $("readNote").textContent.replace("No date yet. A month is enough.", "").trim();
  $("aiNote").textContent = `Apple's AI on this device added: ${filled.join("; ")}. Check it before you price.`;
  renderSailings();
}
function applyMessage() {
  const text = $("message").value.trim(), m = readMessage(text);
  const priced = m.lines.filter(l => LINES[l].feed), others = m.lines.filter(l => !LINES[l].feed);
  const now = {lines: m.anyLine ? "Any" : m.lines.map(l => LINES[l].name).join(", "), ships: m.ships.map(s => s.name.replace(" of the Seas", "")).join(", "), start: m.start, end: m.end,
    ports: m.ports.join(", "), nights: m.nights, cabins: m.cabins || "2", military: m.military, budget: m.budget ? `${m.budget.max} per ${m.budget.each ? "person" : "room"}` : "",
    // A price limit on its own is about the cheapest room, whatever type that is
    rooms: ROOMS.filter(r => m.rooms.includes(r) || m.budget && !m.rooms.length)};
  for (const id of ["lines", "ships", "start", "end", "ports", "nights", "cabins", "budget"]) if (now[id] !== (lastRead[id] ?? (id === "cabins" ? "2" : ""))) $(id).value = now[id];
  if (now.military !== !!lastRead.military) $("military").checked = now.military;
  now.tips = !!(m.budget && m.budget.tips);
  const roomsChanged = now.rooms.length && String(now.rooms) !== String(lastRead.rooms || ""), tipsChanged = now.tips && !lastRead.tips;
  if (roomsChanged || tipsChanged) save({prefs: {...state.prefs, ...(roomsChanged && {rooms: now.rooms}), ...(tipsChanged && {gratuities: true})}});
  lastRead = now;
  region = m.region;
  tips = now.tips;
  const said = [], add = (t, guess) => said.push([t, guess]);
  $("heard").textContent = "";
  $("readNote").textContent = "";
  $("err").textContent = "";
  if (!text) { renderSailings(); return; }
  if (m.anyLine || !m.lines.length && !m.theirs.length && (m.start || m.ports.length)) add("Every cruise line", !m.anyLine);
  m.lines.forEach(l => add(LINES[l].name));
  [...m.ships, ...m.theirs].forEach(s => add(s.name));
  if (!m.ships.length && !m.theirs.length && (m.noShip || m.start || m.ports.length)) add("Any ship", !m.noShip);
  if (m.ports.length) add("From " + m.ports.join(" or "));
  if (m.region) add(m.region);
  if (m.start) add(windowText(m.start, m.end));
  if (m.nights) add(m.nights.endsWith("-30") ? `${parseInt(m.nights)}+ nights` : m.nights === "1" ? "1 night" : `${m.nights.replace("-", " to ")} nights`);
  if (m.partyStated) for (const [a, c] of (parseCabins(m.cabins).cabins || []).slice(0, 6)) add(partyLabel(a, c));
  else add("2 adults (not said)", true);
  if (m.budget) add(`Under ${budgetText(m.budget)}, taxes${tips ? " and gratuities" : ""} included`);
  if (m.budget && !m.rooms.length) add("Cheapest room, any type");
  else now.rooms.forEach(x => add(x));
  if (m.military) add("Military");
  for (const [t, guess] of said) { const s = document.createElement("span"); s.textContent = t; if (guess) s.className = "guess"; $("heard").append(s); }
  const notes = [];
  if (m.partyNote) notes.push(m.partyNote);
  if (others.length) notes.push(`The app can't price ${others.map(l => LINES[l].name).join(" or ")} yet.${LINES[others[0]].name === "Viking" ? " Its public prices haven't been working, in the price tracker either." : ""} Browse opens cruise lines' own sites.`);
  if (m.budget && !m.budget.each && m.cabins.includes(",")) notes.push(`${money0(m.budget.max)} is checked for each cabin, not all of them together.`);
  if (m.stops.length) notes.push(`They want to stop in ${m.stops.join(" and ")}. Check that against each sailing's ports.`);
  if (!m.start && (m.ports.length || m.ships.length || priced.length)) notes.push(m.year ? `Which month in ${m.year}?` : "No date yet. A month is enough.");
  $("readNote").textContent = notes.join(" ");
  if (/\b(bday|birthday)\b/i.test(text)) $("docTitle").value = "Birthday Cruise";
  renderSailings();
}

// One click: find each ship's sailings, keep the ones that fit, open each room page in the background, read it, close it.
// One page at a time, in ordinary tabs, while this panel is open. Nothing is clicked on the pages, and nothing retries.
const SPACING = window.__cqSpacing ?? 4000;   // between page opens
const BACKGROUND_WAIT = window.__cqWait ?? 12000, FRONT_WAIT = window.__cqFrontWait ?? 10000;
const MAX_PAGES = 12, MAX_SEARCHES = 10;
const AUTO_ADD = 6, AUTO_PAGES = 4, MAX_OFFERS = 120;      // no ship named: more sailings than this and you pick which ones go in the quote
let running = false, region = "", tips = false;      // tips: the price limit includes gratuities
let stopRequested = false, pendingJobs = null;

class SiteRefused extends Error {}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const closeTab = id => { try { chrome.tabs.remove(id); } catch (e) { /* already closed */ } };

async function poll(test, ms) {
  const end = Date.now() + ms;
  while (!stopRequested) {
    const {siteRefused} = await chrome.storage.local.get("siteRefused");
    if (siteRefused) throw new SiteRefused();
    const hit = await test();
    if (hit) return hit;
    if (Date.now() >= end) return null;
    await sleep(Math.min(500, ms / 4));
  }
  return null;
}

// Wait with the tab in the background. If nothing arrives, bring it forward briefly (hidden tabs can hold off drawing),
// then give the screen back. Returns what test found, or null.
async function waitForTab(tabId, test) {
  const quiet = await poll(test, BACKGROUND_WAIT);
  if (quiet || stopRequested) return quiet;
  const [was] = await chrome.tabs.query({active: true, currentWindow: true});
  await chrome.tabs.update(tabId, {active: true});
  const seen = await poll(test, FRONT_WAIT);
  if (was && was.id !== tabId) await chrome.tabs.update(was.id, {active: true});
  return seen;
}

// One search page for one ship and date range: its sailing cards, or [] when the site says there are none.
async function openSearch(url, label) {
  const want = decodeURIComponent(new URL(url).search.slice(1)).replace("search=", "");
  const tab = await chrome.tabs.create({url, active: false});
  const page = await waitForTab(tab.id, async () => {
    const {searchPage} = await chrome.storage.local.get("searchPage");
    return searchPage && searchPage.search.includes(want) && searchPage.when >= jobStart ? searchPage : null;
  });
  if (page) { closeTab(tab.id); return page; }
  if (!stopRequested) throw new Error(`The search page for ${label} didn't load. Its tab is still open.`);
  return {links: [], total: 0};
}

async function searchOnce(code, start, end) {
  return (await openSearch(searchUrl(code, start, end), code ? shipName(code) : "those dates")).links;
}

// One more search, for short sailings nearby. A problem here never costs the quote already priced.
async function findOtherOptions(form) {
  const {readings = []} = await chrome.storage.local.get("readings");
  const search = nearbySearch(form, readings);
  if (!search || stopRequested) return;
  $("progress").textContent = "Looking for other options nearby...";
  const names = form.ports.length ? form.ports : [...new Set(readings.map(r => r.port).filter(Boolean))], [, most] = search.url.match(/nights:2~(\d+)/);
  const near = await rcSailings({ports: names, start: search.start, end: search.end, nights: `2-${most}`}, "", form.cabins[0]);
  const quoted = new Set(readings.map(r => r.shipCode + r.sailDate));
  const rows = near.filter(l => !quoted.has(l.shipCode + l.sailDate)).map(l => {
    const low = Math.min(...Object.values(l.lead));
    return {shipCode: l.shipCode, sailDate: l.sailDate, nights: l.nights, port: l.port, price: Number.isFinite(low) ? money0(low) : "", onDates: l.sailDate >= form.start && l.sailDate <= form.end,
            url: searchUrl(l.shipCode, l.sailDate, l.sailDate)};
  }).sort((a, b) => (b.onDates - a.onDates) || a.sailDate.localeCompare(b.sailDate));
  await save({otherOptions: {rows, note: rows.length ? `Lowest price of any room for ${partyLabel(...form.cabins[0])}, taxes and fees included.` : ""}});
}

let jobStart = 0;

const dayBefore = iso => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() - 1); return d.toLocaleDateString("en-CA"); };
const dayAfter = iso => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + 1); return d.toLocaleDateString("en-CA"); };

// Every sailing of one ship in the window. A card shows one date; when it says it covers more, search the dates around it.
async function findSailings(code, form, notes, budget) {
  const label = code ? shipName(code) : "the search";
  const found = new Map(), ranges = [[form.start, form.end]];
  while (ranges.length && !stopRequested) {
    if (budget.searches-- <= 0) { notes.push(`${label}: stopped looking for more dates. Narrow the date range to see them all.`); break; }
    const [a, b] = ranges.shift();
    $("progress").textContent = `Looking up ${label}...`;
    const links = await searchOnce(code, a, b);
    for (const l of links) {
      const key = l.packageCode + l.sailDate;
      if (found.has(key)) continue;
      found.set(key, l);
      if (l.dateCount > 1) {
        if (a <= dayBefore(l.sailDate)) ranges.push([a, dayBefore(l.sailDate)]);
        if (dayAfter(l.sailDate) <= b) ranges.push([dayAfter(l.sailDate), b]);
        break;   // the remaining cards reappear in the narrower searches
      }
    }
    if (ranges.length) await sleep(SPACING);
  }
  const all = [...found.values()];
  const {keep, skip} = chooseSailings(all, {...form, shipCode: code});
  notes.push(...skip);
  if (!all.length && !stopRequested) notes.push(`${label}: no sailing from ${niceDate(form.start)} to ${niceDate(form.end)}.`);
  return keep;
}

async function priceSailing(link, a, c, notes) {
  const begun = Date.now();
  const tab = await chrome.tabs.create({url: roomPageUrl(link, a, c), active: false});
  const wanted = `shipCode=${link.shipCode}`;
  const result = await waitForTab(tab.id, async () => {
    const {readings = [], pageProblem} = await chrome.storage.local.get(["readings", "pageProblem"]);
    const r = readings.find(x => x.shipCode === link.shipCode && x.sailDate === link.sailDate && x.adults === a && x.children === c && x.when >= begun);
    if (r) return {read: true};
    if (pageProblem && pageProblem.when >= begun && pageProblem.search.includes(wanted)) return {problem: pageProblem.message};
    return null;
  });
  if (stopRequested) return;
  const label = `${shipName(link.shipCode)} ${niceDate(link.sailDate)}, ${partyLabel(a, c)}`;
  if (!result) throw new Error(`${label}: couldn't read the prices, so I stopped. Its tab is still open.`);
  await sleep(Math.min(1500, SPACING));   // lets the page finish before its tab goes away
  closeTab(tab.id);
  if (result.problem) notes.push(`${label}: ${result.problem}`);
}

async function runJobs(jobs, notes) {
  let done = 0;
  for (const [l, a, c] of jobs) {
    if (stopRequested) break;
    $("progress").textContent = `Pricing ${shipName(l.shipCode)} ${niceDate(l.sailDate)}, ${partyLabel(a, c)}... ${++done}/${jobs.length}`;
    await priceSailing(l, a, c, notes);
    if (done < jobs.length) await sleep(SPACING);
  }
}

async function guarded(work) {
  if (running) return;
  running = true;
  const notes = [];
  stopRequested = false;
  jobStart = Date.now();
  $("err").textContent = "";
  $("priceAll").hidden = true;
  $("getQuotes").disabled = true;
  $("stop").hidden = false;
  $("progress").textContent = "Starting...";
  let ending = "Done.";
  try {
    await chrome.storage.local.remove("siteRefused");
    await work(notes);
    if (stopRequested) ending = "Stopped.";
    else if (pendingJobs) ending = "Waiting for you.";
  } catch (e) {
    ending = "Stopped.";
    notes.push(e instanceof SiteRefused
      ? "A cruise line's site refused a page, so I stopped without retrying. Wait a while, and check it opens normally in a tab of your own."
      : e.message);
  }
  renderSailings();
  await save({searchLinks: []});
  $("progress").textContent = ending;
  $("jobNotes").textContent = notes.join("\n");
  $("getQuotes").disabled = false;
  $("stop").hidden = true;
  running = false;
  renderSailings();
}

// Carnival's search, asked directly, or from inside a carnival.com tab when Chrome won't let the panel ask it.
let carnivalTab = null;
async function carnivalSearch(url, label) {
  if (!carnivalTab) {
    try {
      const res = await fetch(url, {headers: {accept: "application/json"}});
      if (res.ok) return await res.json();
    } catch (e) { /* blocked from the panel: use a tab */ }
    const tab = await chrome.tabs.create({url: "https://www.carnival.com/cruise-search", active: false});
    carnivalTab = tab.id;
  }
  let last = "the carnival.com tab didn't load";
  for (let i = 0; i < 40 && !stopRequested; i++) {
    try {
      const out = await chrome.tabs.sendMessage(carnivalTab, {type: "cq-carnival-search", url});
      if (out && out.json) return out.json;
      if (out && out.error) last = out.error;
      if (out && out.error && /answered/.test(out.error)) break;
    } catch (e) { last = "the carnival.com tab is still loading"; }
    await sleep(500);
  }
  throw new Error(`${label}: couldn't get Carnival's prices (${last}), so I stopped. The carnival.com tab is still open.`);
}

// Carnival: one public search per ship and guest count gives the lowest price of each room type. No booking pages open.
async function priceCarnival(codes, form, notes) {
  carnivalTab = null;
  const counts = [...new Set(form.cabins.map(([a, c]) => a + c))];
  let found = [];
  for (const code of codes) {
    for (const n of counts) {
      if (stopRequested) return found;
      $("progress").textContent = `Looking up ${shipName(code)}, ${plural(n, "guest")}...`;
      for (let page = 1; page <= 5; page++) {
        const json = await carnivalSearch(carnivalSearchUrl(code, n, page, form.military), shipName(code));
        if (page === 1 && n === counts[0]) await save({carnivalSample: JSON.stringify(((json.results || {}).itineraries || [])[0] || {}).slice(0, 4000)});
        found.push(...carnivalReadings(json, code, n, form, form.military));
        if (page >= ((json.results || {}).lastPage || 1)) break;
        await sleep(1000);
      }
      await sleep(1000);
    }
    if (!found.some(r => r.shipCode === code)) notes.push(`${shipName(code)}: no sailing from ${niceDate(form.start)} to ${niceDate(form.end)} that fits.`);
  }
  if (carnivalTab) { closeTab(carnivalTab); carnivalTab = null; }
  return found;
}

// Carnival without a ship: every sailing in the window
async function carnivalAny(form) {
  const counts = [...new Set(form.cabins.map(([a, c]) => a + c))], found = [];
  carnivalTab = null;
  for (const n of counts) {
    for (let page = 1; page <= 6 && !stopRequested; page++) {
      const json = await carnivalSearch(carnivalAnyUrl(form, n, page), "Carnival");
      found.push(...carnivalAnyReadings(json, n, form));
      if (page >= ((json.results || {}).lastPage || 1)) break;
    }
  }
  if (carnivalTab) { closeTab(carnivalTab); carnivalTab = null; }
  return found;
}
// One entry per sailing, with a price for each cabin size asked about
function toOffers(readings) {
  const by = new Map();
  for (const r of readings) { const k = r.shipCode + r.sailDate + r.nights; if (!by.has(k)) by.set(k, {readings: []}); by.get(k).readings.push(r); }
  return [...by.values()].sort((a, b) => a.readings[0].sailDate.localeCompare(b.readings[0].sailDate));
}
const LINE_NAME = l => LINES[l].name;

function getQuotes() {
  $("err").textContent = "";
  $("jobNotes").textContent = "";
  const form = readForm();
  if (form.error) { $("err").textContent = form.error; $("progress").textContent = ""; return; }
  pendingJobs = null;
  return guarded(async notes => {
    await clearResults();
    const of = l => form.codes.filter(c => lineOf(c) === l);
    const waiting = new Set();
    let found = [];
    // A search that fails on one line never costs the others
    const look = async line => {
      const codes = of(line);
      waiting.add(line);
      $("progress").textContent = `Looking for ${[...waiting].map(LINE_NAME).join(", ")} sailings...`;
      try {
        let list;
        if (line === "RCCL") {
          let links = [];
          if (codes.length) for (const c of codes) {
            let l;
            try { l = await rcSailings(form, c, form.cabins[0]); }
            catch (e) { l = await findSailings(c, form, notes, {searches: MAX_SEARCHES}); }      // the long way: its search pages
            if (!l.length) notes.push(`${shipName(c)}: no sailing in ${windowText(form.start, form.end)} that fits.`);
            links.push(...l);
          } else links = byRegion(await rcSailings(form, "", form.cabins[0]), region);
          list = links.map(link => ({link, party: form.cabins[0]}));
        } else list = toOffers(line === "CARNIVAL" && codes.length ? await priceCarnival(codes, form, notes) : line === "CARNIVAL" ? byRegion(await carnivalAny(form), region) : await FINDERS[line](form, codes, notes));
        found.push(...list);
        return list.length;
      } catch (e) {
        if (e instanceof SiteRefused) throw e;
        notes.push(`${LINE_NAME(line)}: couldn't look up sailings (${e.message}).`);
        return -1;
      } finally {
        waiting.delete(line);
        if (waiting.size) $("progress").textContent = `Looking for ${[...waiting].map(LINE_NAME).join(", ")} sailings...`;
      }
    };
    const counts = await Promise.all(form.lines.map(look)), none = form.lines.filter((l, i) => counts[i] === 0);
    const missing = none.filter(l => !form.codes.length || l !== "RCCL" && l !== "CARNIVAL");
    if (missing.length) notes.push(`${missing.map(LINE_NAME).join(", ")}: nothing${form.ports.length ? ` from ${form.ports.join(" or ")}` : ""} in ${windowText(form.start, form.end)} that fits.`);
    if (form.skipped.length) notes.push(`The app can't price ${form.skipped.map(LINE_NAME).join(" or ")} yet.`);

    if (stopRequested) return;
    const rooms = form.budget && !state.prefs.rooms.length ? ROOMS : state.prefs.rooms, cost = o => cheapestOf(o, rooms);
    if (form.budget && found.length) {
      const limit = budgetText(form.budget) + (form.budget.tips ? ", gratuities included" : ""), fit = found.filter(o => withinBudget(o, form.budget, rooms)), priced = found.filter(o => Number.isFinite(cost(o)));
      if (!fit.length) {
        notes.push(priced.length ? `Nothing is under ${limit}. The cheapest ${priced.length === 1 ? "one is" : "ones are"} listed below.` : "None of the sailings that fit shows a price today.");
        await save({offers: priced.sort((a, b) => cost(a) - cost(b)).slice(0, 6)});
        return;
      }
      if (fit.length < found.length) notes.push(`${plural(fit.length, "sailing")} under ${limit}. ${plural(found.length - fit.length, "other")} left out: over the limit, or no price today.`);
      found = fit;
    }
    // Too many to list: keep the cheapest
    const total = found.length;
    if (total > MAX_OFFERS) found = found.sort((a, b) => cost(a) - cost(b)).slice(0, MAX_OFFERS);

    // A handful goes straight in the quote. More than that, and you pick. A Royal Caribbean price needs a room page opened for each cabin.
    const day = o => (o.link || o.readings[0]).sailDate, pages = found.filter(o => o.link).length * form.cabins.length, few = found.length <= AUTO_ADD || form.codes.length && found.length <= MAX_PAGES;
    found.sort((a, b) => day(a).localeCompare(day(b)));
    if (!few || pages > (form.codes.length ? MAX_PAGES : AUTO_PAGES)) {
      await save({offers: form.budget ? found.sort((a, b) => cost(a) - cost(b)) : found});
      if (total > MAX_OFFERS) notes.push(`${total} sailings fit. Showing the ${MAX_OFFERS} cheapest: add a port, shorter dates or nights to narrow it.`);
      return;
    }
    const priced = found.filter(o => o.readings), open = priced.filter(o => form.codes.length || offerPrices(o)), {readings = []} = await chrome.storage.local.get("readings");
    if (open.length) await save({readings: [...readings, ...open.flatMap(o => o.readings)]});
    if (open.length < priced.length) await save({offers: priced.filter(o => !open.includes(o))});
    const jobs = found.filter(o => o.link).flatMap(o => form.cabins.map(([a, c]) => [o.link, a, c]));
    if (!jobs.length || stopRequested) return;
    await runJobs(jobs, notes);
    if (stopRequested) return;
    if ((new Date(form.end) - new Date(form.start)) / 864e5 > 14) return;       // a whole month was already searched
    try {
      await findOtherOptions(form);
    } catch (e) {
      if (e instanceof SiteRefused) throw e;
      notes.push("Other options: " + e.message);
    }
  });
}

// "Utopia", "Carnival Spirit" or, on a Princess search, just "Crown"
function anyShipCode(name, lines) {
  const low = name.toLowerCase(), full = n => FLEETS.flatMap(([, p, fleet]) => Object.entries(fleet).filter(([, x]) => x.toLowerCase() === n).map(([c]) => p + c))[0];
  if (full(low)) return full(low);
  const others = lines.includes("RCCL") ? [] : lines.map(l => LINES[l].name.toLowerCase());
  for (const l of others) { const c = full(`${l} ${low}`) || full(`${low} ${l}`); if (c) return c; }
  return shipCodeFor(name);
}
function readForm() {
  const start = $("start").value.trim(), end = $("end").value.trim() || start;
  const bad = [start, end].find(d => d && !/^\d{4}-\d\d-\d\d$/.test(d));
  if (bad) return {error: `"${bad}" should look like 2027-01-08.`};
  const nights = $("nights").value.trim();
  if (nights && !parseNights(nights)) return {error: `Nights "${nights}" should look like 3 or 2-4.`};
  if (!$("cabins").value.trim()) $("cabins").value = "2";
  const parsed = currentCabins();
  if (parsed.error) return {error: parsed.error};
  const names = $("ships").value.split(",").map(s => s.trim().replace(/ of the seas$/i, "")).filter(Boolean);
  const ports = $("ports").value.split(",").map(s => s.trim()).filter(Boolean);
  const said = $("lines").value.toLowerCase(), any = /\b(any|all)\b/.test(said);
  const asked = any ? FEEDS : Object.keys(LINES).filter(l => LINES[l].re.test(said));
  if (said.trim() && !asked.length) return {error: `"${$("lines").value.trim()}" isn't a cruise line I know. Leave Line empty to search them all.`};
  const codes = [];
  for (const n of names) {
    const code = anyShipCode(n, asked);
    if (!code) return {error: `"${n}" isn't a ship I know on ${feedNames()}.`};
    codes.push(code);
  }
  const fromShips = [...new Set(codes.map(lineOf))];
  const lines = [...new Set([...fromShips, ...asked.filter(l => LINES[l].feed && !(fromShips.length && any))])], skipped = asked.filter(l => !LINES[l].feed);
  if (!lines.length && skipped.length) return {error: `The app can't price ${skipped.map(LINE_NAME).join(" or ")} yet. It prices ${feedNames()}.`};
  const budget = parseBudget($("budget").value);
  if (budget && budget.error) return {error: budget.error};
  if (!start) return {error: "Add a month or a date, like March 2027."};
  const today = new Date().toLocaleDateString("en-CA");
  if (end < today) return {error: "Those dates have passed."};
  if (end < start) return {error: "Latest is before Earliest."};
  return {start: start < today ? today : start, end, nights, ports, codes, lines: lines.length ? lines : FEEDS, region, budget: budget && {...budget, tips}, skipped, cabins: parsed.cabins.filter(([a, c], i, all) => all.findIndex(x => x[0] === a && x[1] === c) === i), military: $("military").checked};
}

$("message").addEventListener("input", onMessage);
// Pasting a new client message starts a new quote.
$("message").addEventListener("paste", () => { if (state.readings.length || state.otherOptions) clearResults(); });
$("cabins").addEventListener("input", () => {
  const p = currentCabins();
  $("err").textContent = p.error || "";
  renderSailings();
});
$("getQuotes").addEventListener("click", async () => {
  $("progress").textContent = "Starting...";
  if (aiJob) await Promise.race([aiJob, sleep(5000)]);        // the model may still be reading
  getQuotes();
});
$("stop").addEventListener("click", () => { stopRequested = true; });
$("priceAll").addEventListener("click", () => {
  const jobs = pendingJobs;
  pendingJobs = null;
  if (jobs) guarded(notes => runJobs(jobs, notes));
});
$("cabins").addEventListener("blur", () => { if (!$("cabins").value.trim()) { $("cabins").value = "2"; renderSailings(); } });
$("includeOthers").addEventListener("change", e => save({prefs: {...state.prefs, includeOthers: e.target.checked}}));
$("gratuities").addEventListener("change", e => save({prefs: {...state.prefs, gratuities: e.target.checked}}));
$("newQuote").addEventListener("click", () => {
  for (const id of ["message", "lines", "ships", "ports", "nights", "start", "end", "budget"]) $(id).value = "";
  lastRead = {};
  region = "";
  clearTimeout(aiTimer);
  aiJob = null;
  $("aiNote").textContent = "";
  $("heard").textContent = "";
  $("docTitle").value = "Cruise Quote";
  $("progress").textContent = "";
  $("jobNotes").textContent = "";
  $("cabins").value = "2";
  $("readNote").textContent = "";
  $("military").checked = false;
  $("err").textContent = "";
  $("status").textContent = "";
  save({readings: [], searchLinks: [], otherOptions: null, offers: [], prefs: {rooms: ["Balcony"], gratuities: false}});
});
$("makeDoc").addEventListener("click", async () => {
  if (!state.readings.length) { $("status").textContent = "Price a sailing first."; return; }
  const title = $("docTitle").value.trim() || "Cruise Quote";
  $("status").textContent = "Making the document...";
  try {
    const template = await (await fetch(chrome.runtime.getURL("docx-template.json"))).json();
    const files = docxFiles(template, state.readings, {...state.prefs, paths: state.sailingPaths, others: state.prefs.includeOthers !== false && state.otherOptions ? state.otherOptions.rows : []}, title);
    $("status").textContent = "";
    openPreview(files, title.replace(/[\\/:*?"<>|]/g, "-") + ".docx");
  } catch (e) {
    $("status").textContent = "";
    showError(e);
  }
});
let previewed = null, cameFrom = 0;
function openPreview(files, name) {
  const pages = docxPages(files);
  previewed = {files, name};
  cameFrom = window.scrollY;
  $("previewNote").textContent = `${plural(pages.length, "page")}. Tap the page to zoom in or out.`;
  $("preview").hidden = false;
  document.body.classList.add("previewing");
  showPages($("pages"), pages);
  window.scrollTo(0, 0);
}
$("previewBack").addEventListener("click", () => {
  document.body.classList.remove("previewing");
  $("preview").hidden = true;
  $("pages").textContent = "";
  previewed = null;
  window.scrollTo(0, cameFrom);
});
// phone.js turns this download into the iPhone's share sheet, with Save to Files and Mail
$("previewSend").addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([zipFiles(previewed.files)], {type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
  a.download = previewed.name;
  a.click();
});
$("copy").addEventListener("click", async () => {
  const {client} = currentQuote();
  if (!client) return;
  await navigator.clipboard.writeText(client);
  $("status").textContent = "Copied.";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const empty = {readings: [], searchLinks: [], sailingPaths: {}, otherOptions: null, offers: []};
  for (const k of ["readings", "searchLinks", "prefs", "sailingPaths", "otherOptions", "offers"]) if (changes[k]) state[k] = changes[k].newValue ?? (k === "prefs" ? state.prefs : empty[k]);
  renderRooms();
  renderSailings();
  renderOthers();
  renderQuote();
});

chrome.storage.local.get(["readings", "searchLinks", "prefs", "sailingPaths", "otherOptions", "offers"]).then(s => {
  state = {readings: s.readings || [], searchLinks: s.searchLinks || [], sailingPaths: s.sailingPaths || {}, otherOptions: s.otherOptions || null, offers: s.offers || [], prefs: s.prefs || state.prefs};
  renderRooms();
  renderSailings();
  renderOthers();
  renderQuote();
});

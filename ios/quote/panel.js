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

function renderSailings() {
  $("sailingsBox").hidden = !state.searchLinks.length;
  $("sailings").textContent = "";
  const parsed = currentCabins();
  for (const link of state.searchLinks) {
    const div = document.createElement("div");
    div.className = "item";
    const label = document.createElement("span");
    const nights = link.nights ? ` · ${link.nights} nights` : "";
    label.textContent = `${shipName(link.shipCode)} · ${niceDate(link.sailDate)}${nights}${link.from ? " from " + link.from : ""}`;
    const buttons = document.createElement("span");
    buttons.className = "row";
    buttons.style.margin = "0";
    buttons.style.flexWrap = "nowrap";
    for (const [a, c] of parsed.cabins || []) {
      const b = document.createElement("button");
      b.textContent = c ? `${a}+${c}` : String(a);
      b.title = `Open the room page for ${partyLabel(a, c)}`;
      b.addEventListener("click", () => chrome.tabs.create({url: roomPageUrl(link, a, c), active: false}));
      buttons.append(b);
    }
    div.append(label, buttons);
    $("sailings").append(div);
  }
}

function renderQuote() {
  const {client, details} = buildQuote(state.readings, state.prefs);
  $("quote").textContent = client || "Open a sailing's room page and its prices appear here.";
  $("quote").className = client ? "" : "muted";
  $("details").textContent = details;
  $("detailsBox").hidden = !details;
  $("addedBox").hidden = !state.readings.length;
  $("addedCount").textContent = state.readings.length ? `(${state.readings.length})` : "";
  $("added").textContent = "";
  for (const r of state.readings) {
    const div = document.createElement("div");
    div.className = "item";
    const when = new Date(r.when).toLocaleTimeString([], {hour: "numeric", minute: "2-digit"});
    const text = document.createElement("span");
    const open = document.createElement("a");
    open.href = sailingUrl(r, state.sailingPaths);
    open.textContent = `${shipName(r.shipCode, r.shipName)} · ${niceDate(r.sailDate)}`;
    open.title = "Open this sailing on Royal Caribbean";
    open.addEventListener("click", e => { e.preventDefault(); chrome.tabs.create({url: open.href, active: true}); });
    text.append(open, ` · ${partyLabel(r.adults, r.children)} · read ${when}`);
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
  return save({readings: [], searchLinks: [], otherOptions: null});
}

function applyMessage() {
  const text = $("message").value.trim();
  if (!text) return;
  const m = readMessage(text);
  $("ships").value = m.ships.map(s => s.name.replace(" of the Seas", "")).join(", ");
  $("start").value = m.start;
  $("end").value = m.end;
  $("cabins").value = m.cabins || "2";
  $("military").checked = !!m.military;
  $("ports").value = m.ports.join(", ");
  $("nights").value = m.nights;
  const notes = [];
  if (!m.partyStated) notes.push("Party size not stated: using 2 adults per cabin.");
  if (m.partyNote) notes.push(m.partyNote);
  $("readNote").textContent = notes.join(" ");
  if (/\b(bday|birthday)\b/i.test(text)) $("docTitle").value = "Birthday Cruise";
  if (m.rooms.length) save({prefs: {...state.prefs, rooms: ROOMS.filter(r => m.rooms.includes(r))}});
  renderSailings();
}

// One click: find each ship's sailings, keep the ones that fit, open each room page in the background, read it, close it.
// One page at a time, in ordinary tabs, while this panel is open. Nothing is clicked on the pages, and nothing retries.
const SPACING = window.__cqSpacing ?? 4000;   // between page opens
const BACKGROUND_WAIT = window.__cqWait ?? 12000, FRONT_WAIT = window.__cqFrontWait ?? 10000;
const MAX_PAGES = 12, MAX_SEARCHES = 10;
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
  const page = await openSearch(search.url, "nearby sailings");
  const rows = otherOptionRows(page.links, readings, form, search);
  const hidden = hiddenDateCount(page.links);
  const notes = [];
  if (page.total > page.links.length) notes.push(`Showing ${page.links.length} of ${page.total} results. Use shorter dates to see the rest.`);
  if (hidden) notes.push(`${hidden} more date${hidden === 1 ? "" : "s"} of these cruises not listed here.`);
  await save({otherOptions: {rows, note: notes.join(" ")}});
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
      ? "Royal Caribbean's site refused a page, so I stopped without retrying. Wait a while, and check it opens normally in a tab of your own."
      : e.message);
  }
  await save({searchLinks: []});
  $("progress").textContent = ending;
  $("jobNotes").textContent = notes.join("\n");
  $("getQuotes").disabled = false;
  $("stop").hidden = true;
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
      if (stopRequested) return;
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
  const {readings = []} = await chrome.storage.local.get("readings");
  await save({readings: [...readings, ...found]});
  if (carnivalTab) { closeTab(carnivalTab); carnivalTab = null; }
}

function getQuotes() {
  $("err").textContent = "";
  $("jobNotes").textContent = "";
  const form = readForm();
  if (form.error) { $("err").textContent = form.error; $("progress").textContent = ""; return; }
  pendingJobs = null;
  return guarded(async notes => {
    await clearResults();
    const sailings = [], budget = {searches: MAX_SEARCHES};
    const ccl = form.codes.filter(c => c.startsWith("CCL:")), rc = form.codes.filter(c => !c.startsWith("CCL:"));
    if (ccl.length) await priceCarnival(ccl, form, notes);
    if (ccl.length && !rc.length) return;      // Carnival only: no Royal Caribbean search or nearby options
    const codes = rc.length ? rc : [""];
    for (let i = 0; i < codes.length && !stopRequested; i++) {
      sailings.push(...await findSailings(codes[i], form, notes, {searches: MAX_SEARCHES}));   // each ship gets its own search budget
      if (i < codes.length - 1) await sleep(SPACING);
    }
    const jobs = sailings.flatMap(l => form.cabins.map(([a, c]) => [l, a, c]));
    if (jobs.length > MAX_PAGES) {
      pendingJobs = jobs;
      $("priceAll").textContent = `Price all ${jobs.length} pages`;
      $("priceAll").hidden = false;
      notes.push(`That's ${jobs.length} room pages, more than the ${MAX_PAGES} I'll open without asking:\n` +
        sailings.map(l => `${shipName(l.shipCode)} ${niceDate(l.sailDate)}, ${l.nights || "?"} nights`).join("\n"));
      return;
    }
    await runJobs(jobs, notes);
    if (stopRequested) return;
    await sleep(SPACING);
    try {
      await findOtherOptions(form);
    } catch (e) {
      if (e instanceof SiteRefused) throw e;
      notes.push("Other options: " + e.message);
    }
  });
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
  if (!names.length && !ports.length) return {error: "Enter a ship or a port."};
  if (!start) return {error: "Enter a date."};
  const codes = [];
  for (const n of names) {
    const code = shipCodeFor(n);
    if (!code) return {error: `"${n}" isn't a Royal Caribbean or Carnival ship I know. Carnival ships need their full name, like Carnival Spirit.`};
    codes.push(code);
  }
  return {start, end, nights, ports, codes, cabins: parsed.cabins, military: $("military").checked};
}

$("message").addEventListener("input", applyMessage);
// Pasting a new client message starts a new quote.
$("message").addEventListener("paste", () => { if (state.readings.length || state.otherOptions) clearResults(); });
$("cabins").addEventListener("input", () => {
  const p = currentCabins();
  $("err").textContent = p.error || "";
  renderSailings();
});
$("getQuotes").addEventListener("click", () => { $("progress").textContent = "Starting..."; getQuotes(); });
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
  for (const id of ["message", "ships", "ports", "nights", "start", "end"]) $(id).value = "";
  $("docTitle").value = "Cruise Quote";
  $("progress").textContent = "";
  $("jobNotes").textContent = "";
  $("cabins").value = "2";
  $("readNote").textContent = "";
  $("military").checked = false;
  $("err").textContent = "";
  $("status").textContent = "";
  save({readings: [], searchLinks: [], otherOptions: null, prefs: {rooms: ["Balcony"], gratuities: false}});
});
$("makeDoc").addEventListener("click", async () => {
  if (!state.readings.length) { $("status").textContent = "Price a sailing first."; return; }
  // The document's policy and cancellation text is Royal Caribbean's, so Carnival sailings stay in the copied text only.
  const docReadings = state.readings.filter(r => r.line !== "CARNIVAL");
  const leftOut = state.readings.length - docReadings.length ? " Carnival prices aren't in the document (it has Royal Caribbean's policies); use Copy for those." : "";
  if (!docReadings.length) { $("status").textContent = "The document covers Royal Caribbean only. Use Copy for Carnival prices."; return; }
  const title = $("docTitle").value.trim() || "Cruise Quote";
  $("status").textContent = "Making the document...";
  try {
    const template = await (await fetch(chrome.runtime.getURL("docx-template.json"))).json();
    const bytes = buildDocx(template, docReadings, {...state.prefs, paths: state.sailingPaths, others: state.prefs.includeOthers !== false && state.otherOptions ? state.otherOptions.rows : []}, title);
    const url = URL.createObjectURL(new Blob([bytes], {type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}));
    const a = document.createElement("a");
    a.href = url;
    a.download = title.replace(/[\\/:*?"<>|]/g, "-") + ".docx";
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    $("status").textContent = `Saved ${a.download} to your Downloads folder.${leftOut}`;
  } catch (e) {
    $("status").textContent = "";
    showError(e);
  }
});
$("copy").addEventListener("click", async () => {
  const {client} = buildQuote(state.readings, state.prefs);
  if (!client) return;
  await navigator.clipboard.writeText(client);
  $("status").textContent = "Copied.";
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  const empty = {readings: [], searchLinks: [], sailingPaths: {}, otherOptions: null};
  for (const k of ["readings", "searchLinks", "prefs", "sailingPaths", "otherOptions"]) if (changes[k]) state[k] = changes[k].newValue ?? (k === "prefs" ? state.prefs : empty[k]);
  renderRooms();
  renderSailings();
  renderOthers();
  renderQuote();
});

chrome.storage.local.get(["readings", "searchLinks", "prefs", "sailingPaths", "otherOptions"]).then(s => {
  state = {readings: s.readings || [], searchLinks: s.searchLinks || [], sailingPaths: s.sailingPaths || {}, otherOptions: s.otherOptions || null, prefs: s.prefs || state.prefs};
  renderRooms();
  renderSailings();
  renderOthers();
  renderQuote();
});

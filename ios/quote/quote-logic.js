// Turns saved page readings into quote text. Pure functions, no browser needed.
const NEIGHBORHOOD = /neighborhood|ngbh|nbhd|central park|boardwalk|surfside/i;
const NEIGHBORHOOD_SHIPS = new Set(["OA", "AL", "HM", "SY", "WN", "UT", "IC", "ST", "LE", "HE"]);
const CABINS = {Interior: "INTERIOR", Oceanview: "OUTSIDE", Balcony: "BALCONY", Suite: "DELUXE"};
const TYPE_ORDER = ["Interior", "Oceanview", "Balcony", "Suite"];
// Per guest per day, from each line's own site on GRATUITY_CHECKED. Lines raise these about once a year, without notice.
// rooms: the line's own room names that pay something other than standard or suite. free: guests under this age pay nothing.
const GRATUITY_CHECKED = "Dec 26, 2026";
const GRATUITY = {
  RCCL: {name: "Royal Caribbean", standard: 18.5, suite: 21},
  CELEBRITY: {name: "Celebrity", standard: 19.5, suite: 24.5, rooms: {"Concierge Class": 20.5, AquaClass: 20.5}},
  CARNIVAL: {name: "Carnival", standard: 17, suite: 19, free: 2},
  NCL: {name: "Norwegian", standard: 20, suite: 25, rooms: {"Club Balcony Suite": 20}, free: 3},
  PRINCESS: {name: "Princess", standard: 18, suite: 20, rooms: {"Mini-Suite": 19}},
  HAL: {name: "Holland America", standard: 18, suite: 20},
  SEABOURN: {name: "Seabourn", none: true},
};
const SHIPS = {AD: "Adventure", AL: "Allure", AN: "Anthem", BR: "Brilliance", EN: "Enchantment", EX: "Explorer", FR: "Freedom",
  GR: "Grandeur", HM: "Harmony", HE: "Hero", IC: "Icon", ID: "Independence", JW: "Jewel", LE: "Legend", LB: "Liberty", MA: "Mariner",
  NV: "Navigator", OA: "Oasis", OY: "Odyssey", OV: "Ovation", QN: "Quantum", RD: "Radiance", RH: "Rhapsody", SR: "Serenade",
  SC: "Spectrum", ST: "Star", SY: "Symphony", UT: "Utopia", VI: "Vision", VY: "Voyager", WN: "Wonder"};

function shipCodeFor(name) {
  const n = name.trim().toLowerCase();
  const ccl = Object.keys(CCL_SHIPS).find(c => CCL_SHIPS[c].toLowerCase() === n);
  if (ccl) return "CCL:" + ccl;
  return Object.keys(SHIPS).find(c => SHIPS[c].toLowerCase() === n) || "";
}
const CCL_SHIPS = {AQ: "Carnival Adventure", BR: "Carnival Breeze", CB: "Carnival Celebration", CQ: "Carnival Conquest", DR: "Carnival Dream",
  EL: "Carnival Elation", FT: "Carnival Festivale", FN: "Carnival Firenze", FD: "Carnival Freedom", GL: "Carnival Glory", HZ: "Carnival Horizon",
  JB: "Carnival Jubilee", LE: "Carnival Legend", LI: "Carnival Liberty", LM: "Carnival Luminosa", MC: "Carnival Magic", MI: "Carnival Miracle",
  PO: "Carnival Panorama", PA: "Carnival Paradise", PR: "Carnival Pride", RD: "Carnival Radiance", SP: "Carnival Spirit", SN: "Carnival Sunrise",
  SH: "Carnival Sunshine", TL: "Carnival Tropicale", VA: "Carnival Valor", VX: "Carnival Venezia", VS: "Carnival Vista", MD: "Mardi Gras"};
// Carnival readings carry "CCL:" + Carnival's ship code, because some codes (LE, BR, RD) are also Royal Caribbean codes.
const shipName = (code, given) => String(code).startsWith("CCL:") ? (CCL_SHIPS[code.slice(4)] || given || code.slice(4))
  : given || (SHIPS[code] ? `${SHIPS[code]} of the Seas` : code);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const money0 = n => "$" + Math.round(n).toLocaleString("en-US");
const money2 = n => "$" + n.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});

function niceDate(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${"Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[m - 1]} ${d}, ${y}`;
}

function partyLabel(adults, children) {
  if (!children) return plural(adults, "guest");
  return `${plural(adults, "adult")} + ${children === 1 ? "1 child" : children + " children"}`;
}

function hasNeighborhood(reading) {
  return NEIGHBORHOOD_SHIPS.has(reading.shipCode) ||
    reading.rates.some(r => r.cabin === "BALCONY" && NEIGHBORHOOD.test(r.name));
}

// [label, cabin code, neighborhood filter (null = any), wants a guarantee]
function linePlan(rooms, neighborhoodShip) {
  const plan = [];
  for (const t of TYPE_ORDER) {
    if (!rooms.includes(t)) continue;
    if (t === "Balcony" && neighborhoodShip) {
      plan.push(["Neighborhood Balcony", "BALCONY", true, true], ["Ocean View Balcony", "BALCONY", false, true],
                ["Neighborhood Balcony", "BALCONY", true, false], ["Ocean View Balcony", "BALCONY", false, false]);
    } else {
      plan.push([t, CABINS[t], null, true], [t, CABINS[t], null, false]);
    }
  }
  return plan;
}

// Cheapest guarantee, or cheapest room selection that isn't a connecting stateroom.
// Obstructed-view rooms are always left out (Justin's rule: clients want a real view).
function pickRate(rates, cabin, neighborhood, wantsGty) {
  const hits = rates.filter(r => {
    if (r.cabin !== cabin) return false;
    if (/obstruct/i.test(r.name || "")) return false;
    if (neighborhood !== null && NEIGHBORHOOD.test(r.name) !== neighborhood) return false;
    if (wantsGty) return r.gty;
    return !r.gty && !r.connecting && !/connect/i.test(r.name);
  });
  return hits.length ? hits.reduce((a, b) => (b.total < a.total ? b : a)) : null;
}

// Without a reading it's Royal Caribbean's, for its Word document
const gratuityLine = r => GRATUITY[(r && r.line) || "RCCL"];
// Seabourn doesn't expect any; Celebrity's Galapagos fares include them
const noGratuities = r => !!gratuityLine(r).none || /^Celebrity (Flora|Xpedition|Xploration)$/.test(r.shipName || "");
function gratuityFor(rate, nights, guests, reading) {
  if (reading && noGratuities(reading)) return 0;
  const g = gratuityLine(reading), day = (g.rooms || {})[rate.label] || (rate.cabin === "DELUXE" ? g.suite : g.standard);
  // Hawaii taxes Norwegian's service charge; Pride of America sails only there
  const tax = reading && /pride of america/i.test(reading.shipName || "") ? 1.04275 : 1;
  return Math.round(day * nights * guests * tax * 100) / 100;
}

// "Princess: $18 per guest per day, Mini-Suite $19, suites $20."
function gratuityText(line) {
  const g = GRATUITY[line], d = v => Number.isInteger(v) ? `$${v}` : money2(v);
  if (g.none) return `${g.name}: none to add.`;
  const own = Object.entries(g.rooms || {}).filter(([, v]) => v !== g.standard).map(([n, v]) => `${n} ${d(v)}`);
  return `${g.name}: ${d(g.standard)} per guest per day, ${[...own, `suites ${d(g.suite)}`].join(", ")}.`;
}

function sortReadings(readings) {
  return [...readings].sort((a, b) => a.sailDate.localeCompare(b.sailDate) || a.shipCode.localeCompare(b.shipCode) || (a.nights || 0) - (b.nights || 0) ||
    a.adults + a.children - b.adults - b.children || a.children - b.children);
}

// Returns {client, details}. client is what gets copied. opts.paths: the itinerary pages known for Royal Caribbean's links.
function buildQuote(readings, opts) {
  const blocks = new Map(), details = new Map(), links = new Map(), flags = [];
  const notes = new Set();
  // The price to show for one room, with gratuities when they're asked for
  const priced = (r, rate) => {
    const plain = {total: rate.total, extra: "", suffix: "incl. taxes & fees"}, g = gratuityLine(r), guests = r.adults + r.children;
    if (!opts.gratuities) return plain;
    if (noGratuities(r)) { notes.add(`${shipName(r.shipCode, r.shipName)}: no gratuities to add.`); return plain; }
    if (!r.nights) { notes.add(`${shipName(r.shipCode, r.shipName)}: gratuities not added, its number of nights wasn't given.`); return plain; }
    if (r.children && g.free) notes.add(`${g.name} doesn't charge gratuities for children under ${g.free}. They're counted here.`);
    const add = gratuityFor(rate, r.nights, guests, r);
    return {total: rate.total + add, extra: ` + ${money2(add)} gratuities`, suffix: "incl. taxes, fees & gratuities"};
  };
  for (const r of sortReadings(readings)) {
    const key = r.shipCode + r.sailDate + (r.line ? r.packageCode : "");      // some lines sell a 7 and a 14 night cruise from the same day
    if (!blocks.has(key)) {
      const nights = r.nights ? ` · ${plural(r.nights, "night")}` : "";
      const head = `${shipName(r.shipCode, r.shipName)} · ${niceDate(r.sailDate)}${nights}${r.port ? ` from ${r.port}` : ""}`;
      blocks.set(key, [head]);
      details.set(key, [head]);
      links.set(key, (sailingUrl(r, opts.paths) || "").replace(/\|/g, "%7C"));      // a bare | would cut the link short in a text or email
    }
    const who = partyLabel(r.adults, r.children);
    if (r.line && r.rates.every(x => x.lead)) {
      // The other lines' searches give one lowest price per room type, not GTY vs room selection. A line's own names (Mini-Suite,
      // AquaClass, The Haven) each get a row under the type they belong to.
      const site = r.lineName || "Carnival";
      const kinds = TYPE_ORDER.filter(x => opts.rooms.includes(x)).flatMap(t => {
        const own = r.rates.filter(x => x.cabin === CABINS[t]);
        return own.length ? own.map(x => [x.label || t, x]) : [[t, null]];
      });
      for (const [t, rate] of kinds) {
        const label = t === "Oceanview" ? "Ocean View" : t, p = rate && priced(r, rate);
        blocks.get(key).push({text: rate ? `${label} (lowest price) · ${who} · ${money0(p.total)} ${p.suffix}${r.military ? " (military rate)" : ""}`
                                         : `${label} · ${who} · not available`});
        details.get(key).push(rate ? `${label} · ${who}: ${site} lowest price ${money2(rate.total)}${p.extra}` : `${label} · ${who}: not listed`);
      }
      continue;
    }
    for (const [label, cabin, ngh, wantsGty] of linePlan(opts.rooms, hasNeighborhood(r))) {
      const kind = wantsGty ? "GTY" : "room selection";
      // Justin's rule: when a Neighborhood GTY is listed, leave out the Neighborhood room selection.
      if (ngh === true && !wantsGty && pickRate(r.rates, cabin, true, true)) continue;
      const rate = pickRate(r.rates, cabin, ngh, wantsGty);
      if (!rate) {
        blocks.get(key).push({text: `${label} (${kind}) · ${who} · not available`});
        details.get(key).push(`${label} (${kind}) · ${who}: not listed on the page`);
        continue;
      }
      const {total, extra, suffix} = priced(r, rate);
      flags.push(rate.nrd);
      blocks.get(key).push({text: `${label} (${kind}) · ${who} · ${money0(total)} ${suffix}`, nrd: rate.nrd});
      details.get(key).push(`${label} (${kind}) · ${who}: ${rate.code} ${rate.name} · ${money2(rate.total)}${extra}`);
    }
  }
  const mixed = flags.some(Boolean) && !flags.every(Boolean);
  let client = [...blocks].map(([key, rows]) => [...rows.map(x =>
    typeof x === "string" ? x : x.text + (mixed && x.nrd ? " *" : "")), links.get(key)].filter(Boolean).join("\n")).join("\n\n");
  if (mixed) client += "\n\n* Non-refundable deposit rate.";
  else if (flags.length && flags.every(Boolean)) client += "\n\nRates shown are non-refundable deposit rates.";
  return {client, details: [...[...details.values()].map(rows => rows.join("\n")), ...notes].join("\n\n")};
}

function roomPageUrl(link, adults, children) {
  const q = new URLSearchParams({sailDate: link.sailDate, shipCode: link.shipCode, packageCode: link.packageCode,
    selectedCurrencyCode: "USD", country: "USA", cabinClassType: "BALCONY", roomIndex: "0", r0a: adults, r0c: children,
    r0b: "n", r0r: "n", r0s: "n", r0q: "n", r0t: "n", r0d: "BALCONY", r0D: "y", rgVisited: "true", r0C: "y"});
  return "https://www.royalcaribbean.com/room-selection/type-and-subtype?" + q.toString();
}

function searchUrl(shipCode, start, end) {
  const parts = [];
  if (shipCode) parts.push(`ship:${shipCode}`);
  if (start) parts.push(`startDate:${start}~${end || start}`);
  return "https://www.royalcaribbean.com/cruises?search=" + parts.join("|");
}

function parseNights(text) {
  const m = String(text || "").trim().match(/^(\d+)(?:\s*(?:-|to)\s*(\d+))?$/);
  return m ? [Number(m[1]), Number(m[2] || m[1])] : null;
}

// Which sailings on a search page fit the request. Returns {keep, skip: [reason text]}.
function chooseSailings(links, want) {
  const nights = parseNights(want.nights);
  const ports = (want.ports || []).map(p => p.toLowerCase());
  const keep = [], skip = [], seen = new Set();
  // A plain cruise card links to its /itinerary/ page; prefer it over another package on the same ship and date.
  const ordered = [...links].sort((a, b) => !!b.itineraryPath - !!a.itineraryPath);
  for (const l of ordered) {
    const key = l.packageCode + l.sailDate;
    if (seen.has(key)) continue;
    seen.add(key);
    const label = `${shipName(l.shipCode)} ${niceDate(l.sailDate)}`;
    if (want.shipCode && l.shipCode !== want.shipCode) continue;
    if ((want.start && l.sailDate < want.start) || (want.end && l.sailDate > want.end)) continue;
    if (l.tour) continue;                                   // a cruisetour package, not the cruise itself
    const n = l.nights || l.cardNights;
    if (nights && n && (n < nights[0] || n > nights[1])) { skip.push(`${label}: ${n} nights, outside what's wanted.`); continue; }
    const shipDate = l.shipCode + l.sailDate;
    if (keep.some(k => k.shipCode + k.sailDate === shipDate)) continue;   // one package per ship and date
    if (ports.length && l.from && !ports.some(p => l.from.toLowerCase().includes(p))) { skip.push(`${label}: sails from ${l.from}, not a port mentioned.`); continue; }
    keep.push(l);
  }
  return {keep, skip};
}

// ---- Carnival public search (the same feed the price tracker reads). No booking pages, so nothing can be held.
function carnivalSearchUrl(code, guests, page, military) {
  const q = new URLSearchParams({pageNumber: page, pagesize: 200, sort: "fromprice", currency: "USD", locality: 1, client: "cruisesearch",
    shipCode: code.replace(/^CCL:/, ""), numadults: guests});
  if (military) q.set("military", "true");
  return "https://www.carnival.com/cruisesearch/api/search?" + q.toString();
}

const CCL_ROOM = {interior: "INTERIOR", oceanview: "OUTSIDE", balcony: "BALCONY", suite: "DELUXE"};
const firstOf = (o, keys) => keys.map(k => o && o[k]).find(v => v !== undefined && v !== null && v !== "");

// Readings for the sailings in one search page that fit the request. Prices in the feed are per person, taxes included.
function carnivalReadings(json, code, guests, want, military) {
  const out = [], nightsWanted = parseNights(want.nights);
  for (const it of ((json || {}).results || {}).itineraries || []) {
    const url = String(it.itineraryURL || "");
    const nights = Number(firstOf(it, ["dur", "duration", "durDays", "numberOfNights", "nights"])) || Number((url.match(/(\d+)-day/) || [])[1]) || null;
    const port = String(firstOf(it, ["departurePortName", "portName", "embarkPortName", "homePortName"]) || "").split(",")[0].trim();
    if (nightsWanted && nights && (nights < nightsWanted[0] || nights > nightsWanted[1])) continue;
    if ((want.ports || []).length && port && !want.ports.some(p => port.toLowerCase().includes(p.toLowerCase()))) continue;
    for (const s of it.sailings || []) {
      const sailDate = String(s.departureDate || "").slice(0, 10);
      if (!sailDate || (want.start && sailDate < want.start) || (want.end && sailDate > want.end)) continue;
      const rates = [];
      for (const [k, v] of Object.entries(s.rooms || {})) {
        const cabin = CCL_ROOM[k.toLowerCase()], pp = v && Number(v.price);
        if (cabin && pp > 0) rates.push({cabin, name: "lowest price", code: k, gty: true, lead: true, connecting: false,
                                         total: Math.round(pp * guests * 100) / 100, taxes: null, nrd: false});
      }
      out.push({line: "CARNIVAL", shipCode: code, shipName: it.shipName || "", sailDate, adults: guests, children: 0, when: Date.now(), rates, nights, port, military: !!military,
                packageCode: String(s.sailingId || ""), itineraryName: it.name || "", portsOfCall: [],
                url: url ? `https://www.carnival.com${url.split("?")[0]}?sailDate=${sailDate.slice(5, 7)}${sailDate.slice(8, 10)}${sailDate.slice(0, 4)}&numGuests=${guests}` : ""});
    }
  }
  return out;
}

// A clean public link to one sailing: its itinerary page when known, otherwise a search for that ship and date.
function sailingUrl(reading, paths = {}) {
  if (reading.line) return reading.url;
  const path = reading.packageCode && paths[reading.packageCode];
  if (path) return `https://www.royalcaribbean.com${path}?sailDate=${reading.sailDate}&packageCode=${reading.packageCode}&country=USA`;
  return searchUrl(reading.shipCode, reading.sailDate, reading.sailDate);
}

const PORT_CODES = {"port canaveral": "PCN", "fort lauderdale": "FLL", miami: "MIA", tampa: "TPA", galveston: "GAL", "cape liberty": "BYE",
  baltimore: "BWI", "new orleans": "MSY", "los angeles": "LAX", "san juan": "SJU", seattle: "SEA", boston: "BOS", "san diego": "SAN"};

function addDays(iso, n) {
  const [y, m, d] = iso.split("-").map(Number);
  return iso_(new Date(y, m - 1, d + n));
}
const iso_ = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// The nearby-sailings search: the ports asked about (or the ports of the priced sailings), dates widened 5 days each way, short cruises.
function nearbySearch(form, readings, today = new Date()) {
  const names = form.ports.length ? form.ports : [...new Set(readings.map(r => r.port).filter(Boolean))];
  const codes = [...new Set(names.map(n => PORT_CODES[n.trim().toLowerCase()]).filter(Boolean))];
  if (!codes.length || !form.start) return null;
  const earliest = iso_(today);
  const start = addDays(form.start, -5) < earliest ? earliest : addDays(form.start, -5);
  const end = addDays(form.end || form.start, 5);
  const range = parseNights(form.nights);
  const maxNights = range && range[1] > 5 ? range[1] : 5;
  return {start, end, url: `https://www.royalcaribbean.com/cruises?search=startDate:${start}~${end}|port:${codes.join(",")}|nights:2~${maxNights}`};
}

// Table rows: each sailing found that isn't already in the quote, on the requested dates first, then by date.
// A card names one date with its price, and its first and last dates, so others show no price.
function otherOptionRows(links, readings, form, search) {
  const quoted = new Set(readings.map(r => r.shipCode + r.sailDate)), rows = new Map();
  for (const l of links) {
    const add = (date, price) => {
      const key = l.shipCode + date;
      if (quoted.has(key) || date < search.start || date > search.end) return;
      if (rows.has(key) && !price) return;
      rows.set(key, {shipCode: l.shipCode, sailDate: date, nights: l.cardNights || l.nights, port: l.port || "", price: price || "",
                     onDates: date >= form.start && date <= (form.end || form.start),
                     url: `https://www.royalcaribbean.com${l.itineraryPath}?sailDate=${date}&packageCode=${l.packageCode}&country=USA`});
    };
    if (l.firstDate && l.firstDate !== l.sailDate) add(l.firstDate, "");
    if (l.lastDate && l.lastDate !== l.sailDate) add(l.lastDate, "");
    add(l.sailDate, l.price);
  }
  return [...rows.values()].sort((a, b) => (b.onDates - a.onDates) || a.sailDate.localeCompare(b.sailDate) || a.shipCode.localeCompare(b.shipCode));
}

// Sailings with dates a card doesn't name: "View 3 Dates" gives only the first and last.
function hiddenDateCount(links) {
  return links.reduce((n, l) => n + Math.max(0, l.dateCount - (l.firstDate && l.lastDate && l.firstDate !== l.lastDate ? 2 : 1)), 0);
}

function parseCabins(text) {
  const out = [];
  for (const part of String(text).split(/[,;]/)) {
    const m = part.trim().match(/^(\d)\s*(?:\+\s*(\d))?$/);
    if (!m) return {error: `"${part.trim()}" should look like 2 (2 adults) or 2+1 (2 adults, 1 child).`};
    const a = Number(m[1]), c = Number(m[2] || 0);
    if (a < 1 || a + c > 4) return {error: `${part.trim()}: each cabin needs at least 1 adult and 4 guests at most.`};
    out.push([a, c]);
  }
  return {cabins: out};
}

// --- Basic message reader, the same rules as parse_request.py ---
const DISTINCT = ["Adventure", "Allure", "Anthem", "Brilliance", "Enchantment", "Grandeur", "Icon", "Mariner", "Navigator", "Oasis",
  "Odyssey", "Ovation", "Quantum", "Radiance", "Rhapsody", "Serenade", "Spectrum", "Symphony", "Utopia"];
const COMMON = ["Explorer", "Freedom", "Harmony", "Hero", "Independence", "Jewel", "Legend", "Liberty", "Star", "Vision", "Voyager", "Wonder"];
const PORTS = [[/port canaveral|canaveral|orlando/, "Port Canaveral"], [/(fort|ft\.?) lauderdale|lauderdale|port everglades/, "Fort Lauderdale"],
  [/\bmiami\b/, "Miami"], [/\btampa\b/, "Tampa"], [/\bgalveston\b/, "Galveston"], [/cape liberty|bayonne/, "Cape Liberty"],
  [/\bbaltimore\b/, "Baltimore"], [/new orleans/, "New Orleans"], [/los angeles|long beach/, "Los Angeles"], [/san juan/, "San Juan"],
  [/\bseattle\b/, "Seattle"], [/\bboston\b/, "Boston"], [/san diego/, "San Diego"]];
const MONTHS = {jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12};
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function nextOccurrence(month, day, year, today) {
  if (year) return new Date(year < 100 ? 2000 + year : year, month - 1, day);
  const d = new Date(today.getFullYear(), month - 1, day);
  const midnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return d >= midnight ? d : new Date(today.getFullYear() + 1, month - 1, day);
}

// Several cabins in one message. Returns {cabins: "2, 1+2", note} or null when the message doesn't list them.
// 1) A list after a label:          "Cabins: 2, 1+2, 2+2, 1"  /  "rooms - 2 and 2+1"
// 2) Several adult/kid groups:      "2 adults and 2 kids in one cabin, 1 adult and 1 kid in another"
// 3) A count of same-size cabins:   "3 cabins of 2"  /  "2 rooms with 4 each"
function readCabinList(low) {
  const listed = low.match(/\b(?:cabins?|rooms?|staterooms?|occupancy)\s*(?:[:=]|-\s)\s*([^\n]*)/);
  if (listed) {
    const text = listed[1].replace(/\s*(?:\band\b|&)\s*/g, ",").replace(/[.\s]+$/, "").replace(/,\s*,/g, ",");
    const parsed = /^[\d\s+,;]+$/.test(text) ? parseCabins(text) : {error: "no"};
    if (!parsed.error && parsed.cabins.length) return {cabins: parsed.cabins.map(([a, c]) => `${a}${c ? "+" + c : ""}`).join(", "), note: ""};
  }
  const groups = [...low.matchAll(/(\d+)\s+adults?(?:\s*(?:,|and|with|plus|\+|&)\s*(\d+)\s+(?:kids?|child(?:ren)?))?/g)];
  if (groups.length > 1) {
    const parts = groups.map(g => [Number(g[1]), Number(g[2] || 0)]);
    if (parts.every(([a, c]) => a >= 1 && a + c <= 4))
      return {cabins: parts.map(([a, c]) => `${a}${c ? "+" + c : ""}`).join(", "), note: `Read ${parts.length} cabins from the message.`};
  }
  const words = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10};
  const n = "(\\d+|one|two|three|four|five|six|seven|eight|nine|ten)";
  const same = low.match(new RegExp(`\\b${n}\\s+(?:cabins|rooms|staterooms)\\s+(?:of|with|for)\\s+${n}\\b`));
  if (same) {
    const count = words[same[1]] || Number(same[1]), size = words[same[2]] || Number(same[2]);
    if (count >= 1 && count <= 20 && size >= 1 && size <= 4) return {cabins: Array(count).fill(String(size)).join(", "), note: ""};
  }
  return null;
}

// One party too big for a cabin, spread over as few cabins as possible, sizes as even as possible, each with an adult.
function splitParty(adults, kids) {
  const total = adults + kids, n = Math.ceil(total / 4);
  if (adults < n) return "";
  const out = [];
  let a = adults, k = kids;
  for (let i = 0; i < n; i++) {
    const left = n - i, size = Math.ceil((a + k) / left), ca = Math.ceil(a / left), cc = Math.min(k, size - ca);
    out.push([ca, cc]); a -= ca; k -= cc;
  }
  return out.map(([x, y]) => `${x}${y ? "+" + y : ""}`).join(", ");
}

function readMessage(message, today = new Date()) {
  const cclShips = [];
  for (const [c, n] of Object.entries(CCL_SHIPS)) {
    const re = new RegExp(`\\b${n}\\b`, "gi");
    if (re.test(message)) { cclShips.push({name: n, code: "CCL:" + c}); message = message.replace(re, " "); }
  }
  const low = message.toLowerCase();
  const ships = [];
  for (const n of DISTINCT) if (new RegExp(`\\b${n}\\b`, "i").test(message)) ships.push(n);
  for (const n of COMMON) if (new RegExp(`\\b${n}\\b(?! of the seas)`).test(message) || new RegExp(`\\b${n} of the seas\\b`, "i").test(message)) ships.push(n);
  const codes = Object.fromEntries(Object.entries(SHIPS).map(([c, n]) => [n, c]));
  const ports = PORTS.filter(([re]) => re.test(low)).map(([, name]) => name);

  const dates = [];
  // "May 25 to July 10, 2028": a date without a year takes the year written on the other date, not the next one to come.
  const named = [...message.matchAll(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/gi)];
  const statedYear = (named.find(m => m[3]) || [])[3];
  for (const m of named) {
    const month = MONTHS[m[1].toLowerCase()];
    let year = m[3] ? Number(m[3]) : 0;
    if (!year && statedYear) {
      const ref = named.find(x => x[3]);
      year = Number(statedYear) - (month > MONTHS[ref[1].toLowerCase()] ? 1 : 0);   // "Dec 28 to Jan 4, 2028" → Dec 2027
    }
    dates.push(nextOccurrence(month, Number(m[2]), year, today));
  }
  for (const m of message.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g))
    if (Number(m[1]) <= 12 && Number(m[2]) <= 31) dates.push(nextOccurrence(Number(m[1]), Number(m[2]), m[3] ? Number(m[3]) : 0, today));
  const weekend = low.includes("weekend");
  let start = "", end = "";
  if (dates.length) {
    const first = new Date(Math.min(...dates)), last = new Date(Math.max(...dates));
    if (weekend) {                                   // Thursday before through Sunday after
      const py = d => (d.getDay() + 6) % 7;          // Monday = 0
      first.setDate(first.getDate() - (py(first) >= 3 ? py(first) - 3 : 1));
      last.setDate(last.getDate() + (py(last) >= 3 ? 6 - py(last) : 3));
    }
    start = iso(first); end = iso(last);
  }
  let nights = "";
  const range = low.match(/(\d+)\s*(?:-|to)\s*(\d+)[\s-]*nights?/), one = low.match(/(\d+)[\s-]*nights?/);
  if (range) nights = `${range[1]}-${range[2]}`;
  else if (one) nights = one[1];
  else if (weekend) nights = "2-4";

  const a = low.match(/(\d+)\s+adults?/), k = low.match(/(\d+)\s+(?:kids?|child(?:ren)?)/);
  let cabins = "", partyStated = true, partyNote = "";
  const read = readCabinList(low);
  if (read) ({cabins, note: partyNote} = read);
  else if (a || k) {
    const ad = a ? Number(a[1]) : 2, kd = k ? Number(k[1]) : 0;
    if (ad + kd > 4) {
      cabins = splitParty(ad, kd);
      partyNote = cabins ? `${plural(ad, "adult")}${kd ? ` and ${kd === 1 ? "1 child" : kd + " children"}` : ""} split into cabins of 4 or fewer: ${cabins}. Check who rooms with whom.`
                         : `${ad + kd} guests won't fit 4 to a cabin with at least 1 adult each. Enter the cabins by hand.`;
      if (!cabins) cabins = "2";
    } else cabins = `${ad}${kd ? "+" + kd : ""}`;
  }
  else if (low.match(/(\d)\s*(?:per|in a|in each|to a|each)\s*(?:cabin|room|stateroom)/)) cabins = low.match(/(\d)\s*(?:per|in a|in each|to a|each)\s*(?:cabin|room|stateroom)/)[1];
  else if (/\bcouple\b|\b(my|me and my) (husband|wife|spouse|partner)\b/.test(low)) cabins = "2";
  else { cabins = "2"; partyStated = false; }

  const rooms = [];
  if (/interior|inside/.test(low)) rooms.push("Interior");
  if (/ocean\s?view(?!\s+balc)/.test(low)) rooms.push("Oceanview");
  if (/balcon|\bbalc\b/.test(low)) rooms.push("Balcony");
  if (low.includes("suite")) rooms.push("Suite");
  return {ships: [...ships.map(n => ({name: `${n} of the Seas`, code: codes[n]})), ...cclShips], military: /\bmilitary\b/.test(low), ports, start, end, nights, cabins, partyStated, partyNote, rooms};
}

if (typeof module !== "undefined") module.exports = {carnivalSearchUrl, carnivalReadings, buildQuote, pickRate, linePlan, gratuityFor, readMessage, readCabinList, splitParty, parseCabins, roomPageUrl, searchUrl, partyLabel, niceDate, shipName, shipCodeFor, chooseSailings, parseNights, hasNeighborhood, sortReadings, money2, plural, sailingUrl, nearbySearch, otherOptionRows, hiddenDateCount, addDays};

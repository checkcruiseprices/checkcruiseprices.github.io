// Finds sailings by month, port or line, with today's lowest price of each room type. The app's own. It asks the cruise lines' public
// searches, the same ones their websites and the owner's price tracker use, and never a booking page.

const PCL_API = "https://gw.api.princess.com/pcl-web/internal/";
const homePort = name => HOME.find(p => p.name.toLowerCase() === name.trim().toLowerCase()) || HOME.find(p => p.re.test(name.toLowerCase()));

// Does a sailing leave from one of the ports asked for? field is that line's code in HOME.
function leavesFrom(ports, field, code, name) {
  if (!ports.length) return true;
  return ports.some(p => {
    const h = homePort(p);
    return h ? [].concat(h[field] || []).includes(code) || h.re.test(String(name || "").toLowerCase()) : String(name || "").toLowerCase().includes(p.toLowerCase());
  });
}
const fits = (form, date, nights) => {
  const n = parseNights(form.nights);
  return date >= form.start && date <= form.end && !(n && nights && (nights < n[0] || nights > n[1]));
};
async function ask_(url, opts) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return r.json();
}

// ---- Royal Caribbean: every sailing in the window. The price is for the whole cabin, taxes included.
const RC_QUERY = `query S($f: String, $q: String, $p: CruiseSearchPagination) { cruiseSearch(filters: $f, qualifiers: $q, pagination: $p) { results { total cruises {
  masterSailing { itinerary { name sailingNights ship { code name } departurePort { code name } } }
  sailings { id sailDate stateroomClassPricing { price { value } stateroomClass { id } category { id } } } } } } }`;
async function rcgCruises(url, form, code, [adults, children]) {
  const out = [], count = 500;
  for (let skip = 0, total = 1; skip < total && skip < 4 * count; skip += count) {
    const f = [code && `ship:${code}`, `startDate:${form.start}~${form.end}`, `adults:${adults}`, children && `children:${children}`].filter(Boolean).join("|");
    const d = await ask_(url, {method: "POST", headers: {"content-type": "application/json"}, body: JSON.stringify({query: RC_QUERY, variables: {f, q: null, p: {count, skip}}})});
    const r = ((d.data || {}).cruiseSearch || {}).results;
    if (!r) throw new Error("answered with something else");
    total = r.total;
    out.push(...r.cruises);
  }
  return out;
}
async function rcSailings(form, code, [adults, children]) {
  const out = [];
  for (const c of await rcgCruises("https://www.royalcaribbean.com/cruises/graph", form, code, [adults, children])) {
    const it = c.masterSailing.itinerary, port = it.departurePort || {}, nights = Number(it.sailingNights) || null;
    if (/cruise\s?tour/i.test(it.name) || !leavesFrom(form.ports, "rc", port.code, port.name)) continue;
    for (const s of c.sailings) {
      if (!fits(form, s.sailDate, nights)) continue;
      const lead = {}, balcony = (s.stateroomClassPricing || []).find(p => p.stateroomClass.id === "BALCONY");
      for (const p of s.stateroomClassPricing || []) if (p.price && p.price.value) lead[p.stateroomClass.id] = wholeCents(p.price.value * (adults + children));
      out.push({packageCode: s.id.split("_")[0], shipCode: it.ship.code, shipName: it.ship.name, sailDate: s.sailDate, nights, port: cleanPort_(port.name),
                from: cleanPort_(port.name), itineraryName: it.name, dateCount: 1, lead,
                // Neighborhood balconies (Central Park, Boardwalk) are their own class: say which kind the lowest one is
                balcony: !NEIGHBORHOOD_SHIPS.has(it.ship.code) || !balcony || !balcony.category ? "Balcony" : /^(XN|NQ|[1-9][IJ]|H[35]|F[1-9]|IF)$/.test(balcony.category.id) ? "Neighborhood balcony" : "Ocean view balcony"});
    }
  }
  const seen = new Set();
  return out.sort((a, b) => a.sailDate.localeCompare(b.sailDate) || a.shipCode.localeCompare(b.shipCode)).filter(l => !seen.has(l.shipCode + l.sailDate) && seen.add(l.shipCode + l.sailDate));
}
const wholeCents = n => Math.round(n * 100) / 100;
const places = (from, to) => cleanPort_(from) + (to && cleanPort_(to) !== cleanPort_(from) ? ` to ${cleanPort_(to)}` : "");
// One sailing in the shape buildQuote reads. rates: [[room type, the line's own name or "", price per guest]], cheapest type first
function leadReading(line, prefix, x, [adults, children], rates) {
  const n = adults + children;
  return {line, lineName: LINES[line].name, ...x, shipCode: prefix + x.shipCode, adults, children, portsOfCall: x.portsOfCall || [], when: Date.now(),
    rates: rates.filter(([, , p]) => p > 0).map(([type, label, p]) => ({cabin: CABINS[type], label, name: "lowest price", code: label || type, gty: true, lead: true, connecting: false, total: wholeCents(p * n), taxes: null, nrd: false}))};
}
// "Ft. Lauderdale, Florida" and "Orlando (Port Canaveral)" read the same way on every line
const cleanPort_ = name => (homePort(String(name || "")) || {name: String(name || "").split(/,| \(/)[0].trim()}).name;

// ---- Carnival: the search quote-logic.js already reads, without naming a ship
function carnivalAnyUrl(form, guests, page) {
  const my = d => d.slice(5, 7) + d.slice(0, 4), ports = form.ports.map(homePort).filter(Boolean).map(p => p.ccl).filter(Boolean);
  const q = new URLSearchParams({pageNumber: page, pagesize: 200, sort: "fromprice", currency: "USD", locality: 1, client: "cruisesearch", numadults: guests,
    datFrom: my(form.start), datTo: my(form.end)});
  if (ports.length) q.set("port", ports.join(","));
  if (form.military) q.set("military", "true");
  return "https://www.carnival.com/cruisesearch/api/search?" + q;
}
function carnivalAnyReadings(json, guests, form) {
  return (((json || {}).results || {}).itineraries || []).filter(it => leavesFrom(form.ports, "ccl", it.departurePortCode, it.departurePortName))
    .flatMap(it => carnivalReadings({results: {itineraries: [it]}}, "CCL:" + it.shipCode, guests, {...form, ports: []}, form.military).map(r => ({...r, itineraryName: it.itineraryTitle || it.name || ""})));
}

// ---- Princess: its list of voyages, then today's prices for the ones that fit
let pclHeaders = null, pclVoyages = null, pclPorts = null;
async function princessHeaders() {
  if (pclHeaders) return pclHeaders;
  // Princess's pricing wants the id its website sends for every visitor. The site publishes it in this script, so it's read from there.
  const r = await fetch("https://www.princess.com/assetroot/js/global/princess-libs.combined.js");
  const id = r.ok && ((await r.text()).match(/envir:"prod"[^{}]*?pclClientId:"([0-9a-f]+)"/) || [])[1];
  if (!id) throw new Error("its website has changed");
  return pclHeaders = {"pcl-client-id": id, ProductCompany: "PC", BookingCompany: "PC", ReqSrc: "W", Origin: "https://www.princess.com", Referer: "https://www.princess.com/",
    "content-type": "application/json", accept: "application/json",
    AppId: JSON.stringify({agencyId: "DIRPB", cruiseLineCode: "PCL", sessionId: "00000000-0000-0000-0000-000000000000", systemId: "PB", gdsCookie: "CO=US"})};
}
const iso8 = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
async function princessVoyages(form, codes) {
  const headers = await princessHeaders(), res = PCL_API + "resdb/p1.0/";
  if (!pclVoyages) {
    const [p, names] = await Promise.all([ask_(res + "products?agencyCountry=US&cruiseType=C&voyageStatus=A&webDisplay=Y&promoFilter=all&light=false", {headers}), ask_(res + "ports", {headers})]);
    pclPorts = Object.fromEntries((names.ports || []).map(x => [x.id, x.name]));
    pclVoyages = (p.products || []).flatMap(x => (x.cruises || []).map(c => ({id: c.id, name: `${x.name || ""}${(x.trades || []).some(t => t.id === "A") ? " (Alaska)" : ""}`, ship: c.voyage.ship.id, sailDate: iso8(c.voyage.sailDate), nights: c.voyage.duration,
      port: c.voyage.startPortId, ends: c.voyage.endPortId, stops: c.voyage.ports || []})));
  }
  return pclVoyages.filter(v => fits(form, v.sailDate, v.nights) && (!codes.length || codes.includes("PCL:" + v.ship)) && leavesFrom(form.ports, "pcl", v.port, pclPorts[v.port]))
    .sort((a, b) => a.sailDate.localeCompare(b.sailDate) || a.nights - b.nights);
}
const PCL_META = {I: ["Interior", ""], O: ["Oceanview", ""], B: ["Balcony", ""], M: ["Suite", "Mini-Suite"], S: ["Suite", ""]};
async function princessReadings(voyages, [adults, children]) {
  const guests = adults + children;
  const headers = await princessHeaders(), found = {};
  for (let i = 0; i < voyages.length; i += 60) {
    const booking = {bookingAgency: {id: "DIRPB", address: {stateId: "CA", countryId: "US"}, currencies: [{id: "USD"}]}, currencyCode: "USD",
      guests: Array(guests).fill({country: "US", homeCity: "MIA"}), couponCodes: []};
    const d = await ask_(PCL_API + "caps/pc/pricing/v1/cruises", {method: "POST", headers, body: JSON.stringify({booking,
      filters: {availabilities: ["Y", "G", "B"], cruiseType: "C", cruises: voyages.slice(i, i + 60).map(v => v.id), meta: "I", itinPorts: [], subTrades: []}, leadInBy: "voyages",
      retrieveFlags: {additionalGuestFare: true, averageFare: true, averageBrochureFare: true, includeMisc: true, includeTfpe: false, fareType: "BESTFARE", roundUpFare: true, brochureFare: true}})});
    for (const p of d.products || []) for (const c of p.cruises || []) found[c.id] = ((c.pricing || {}).fares || [])[0];
  }
  const place = id => cleanPort_(pclPorts[id] || id);
  return voyages.map(v => {
    const fare = found[v.id] || {}, cats = Object.fromEntries((fare.categories || []).map(c => [c.id, c]));
    // averageGuestPrice already has taxes and fees in it
    return leadReading("PRINCESS", "PCL:", {shipCode: v.ship, shipName: PCL_SHIPS[v.ship] || "Princess", sailDate: v.sailDate, nights: v.nights, port: places(pclPorts[v.port] || v.port, pclPorts[v.ends]),
      packageCode: v.id, itineraryName: v.name, portsOfCall: [...new Set(v.stops)].filter(s => s !== v.port).map(place), url: `https://www.princess.com/itinerary-details/?voyageCode=${v.id}`}, [adults, children],
      Object.keys(PCL_META).flatMap(k => { const m = (fare.metas || []).find(x => x.id === k), c = m && cats[m.bestCategory]; return c ? [[...PCL_META[k], c.averageGuestPrice]] : []; }));
  });
}
async function princessFind(form, codes, notes) {
  const voyages = byRegion((await princessVoyages(form, codes)).map(v => ({...v, itineraryName: v.name})), form.region), out = [];
  if (voyages.length > 60) notes.push(`Princess has ${voyages.length} sailings that fit. Showing the first 60: add a port, dates or nights to narrow it.`);
  for (const party of form.cabins) if (voyages.length) out.push(...await princessReadings(voyages.slice(0, 60), party));
  return out;
}

// ---- Celebrity: Royal Caribbean's search on Celebrity's site
const CEL_ROOMS = {INTERIOR: ["Interior", ""], OUTSIDE: ["Oceanview", ""], BALCONY: ["Balcony", "Veranda"], CONCIERGE: ["Balcony", "Concierge Class"], AQUA: ["Balcony", "AquaClass"], DELUXE: ["Suite", ""]};
async function celebrityFind(form, codes) {
  const out = [];
  for (const party of form.cabins) for (const code of codes.length ? codes : [""]) {
    for (const c of await rcgCruises("https://www.celebritycruises.com/graph", form, code.slice(4), party)) {
      const it = c.masterSailing.itinerary, port = it.departurePort || {}, nights = Number(it.sailingNights) || null;
      if (/cruise\s?tour/i.test(it.name) || !leavesFrom(form.ports, "rc", port.code, port.name)) continue;
      for (const s of c.sailings) if (fits(form, s.sailDate, nights)) {
        const by = Object.fromEntries((s.stateroomClassPricing || []).map(p => [p.stateroomClass.id, p.price && p.price.value]));
        out.push(leadReading("CELEBRITY", "CEL:", {shipCode: it.ship.code, shipName: it.ship.name, sailDate: s.sailDate, nights, port: cleanPort_(port.name), packageCode: s.id.split("_")[0], itineraryName: it.name,
          url: `https://www.celebritycruises.com/cruises?search=ship:${it.ship.code}|startDate:${s.sailDate}~${s.sailDate}`}, party, Object.keys(CEL_ROOMS).map(k => [...CEL_ROOMS[k], by[k]])));
      }
    }
  }
  return byRegion(out, form.region);
}

// ---- Norwegian: its search lists the itineraries of a month, then each itinerary gives its dates and prices
const NCL_ROOMS = {STUDIO: ["Interior", "Studio"], INSIDE: ["Interior", ""], OCEANVIEW: ["Oceanview", ""], BALCONY: ["Balcony", ""], MINISUITE: ["Suite", "Club Balcony Suite"], SUITE: ["Suite", ""], HAVEN: ["Suite", "The Haven"]};
const MOST_NCL = 24;
async function norwegianFind(form, codes, notes) {
  const out = [], n = parseNights(form.nights), months = [];
  for (let y = +form.start.slice(0, 4), m = +form.start.slice(5, 7); `${y}-${String(m).padStart(2, "0")}` <= form.end.slice(0, 7) && months.length < 6; m === 12 ? (y++, m = 1) : m++) months.push(`${FULL_MONTHS[m - 1].slice(0, 3)}-${y}`);
  const seen = new Map(), ships = codes.map(c => c.slice(4));
  for (const month of months) {
    const d = await ask_(`https://www.ncl.com/api/v2/vacations/search?dates=${month}&guests=2&limit=500${ships.length ? "&ships=" + ships.join(",") : ""}`);
    for (const i of d.itineraries || []) {
      const from = i.embarkationPort || {}, nights = (i.duration || {}).days;
      if (i.bundleType === "cruise" && !seen.has(i.code) && leavesFrom(form.ports, "ncl", from.code, from.title) && (!ships.length || ships.includes((i.ship || {}).code)) && !(n && (nights < n[0] || nights > n[1]))) seen.set(i.code, i);
    }
  }
  let list = byRegion([...seen.values()].map(i => ({...i, itineraryName: `${i.title} ${(i.destinations || []).map(x => x.title).join(" ")}`})), form.region);
  if (list.length > MOST_NCL) { notes.push(`Norwegian has ${list.length} itineraries that fit. Showing ${MOST_NCL} of them: add a port, ship or nights to narrow it.`); list = list.slice(0, MOST_NCL); }
  const parties = new Map(form.cabins.map(p => [p[0] + p[1], p]));                 // Norwegian counts guests, not ages
  for (const [guests, party] of parties) for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(async it => {
    const d = await ask_(`https://www.ncl.com/api/vacation-builder/v2/itinerary/${it.code}/sailings?numberOfGuests=${guests}`);
    for (const r of d.results || []) {
      const s = r.sailing, date = s.sailStartDate.slice(0, 10);
      if (!fits(form, date, it.duration.days)) continue;
      const by = Object.fromEntries((r.stateroomTypesPricing || []).filter(p => p.status === "AVAILABLE").map(p => [p.code, p.combinedPrice])), [y, m] = date.split("-");
      out.push(leadReading("NCL", "NCL:", {shipCode: it.ship.code, shipName: it.ship.title, sailDate: date, nights: it.duration.days, port: places(it.embarkationPort.title, (it.disembarkationPort || {}).title), packageCode: String(s.packageId),
        itineraryName: it.title, portsOfCall: (it.portsOfCall || []).map(p => cleanPort_(p.title)),
        url: `https://www.ncl.com/vacation-builder/planning/stateroom?itineraryCode=${it.code}&packageId=${s.packageId}&guests=${guests}&stateroomTypeCode=BALCONY&dates=${FULL_MONTHS[m - 1][0].toUpperCase() + FULL_MONTHS[m - 1].slice(1)}-${y}&numberOfGuests=${guests}`},
        party, Object.keys(NCL_ROOMS).map(k => [...NCL_ROOMS[k], by[k]])));
    }
  }));
  return out;
}

// ---- Holland America and Seabourn: one search between them. Its prices are for 2 guests; Holland America's room search gives others.
const HAL_ROOMS = {IN: ["Interior", ""], OV: ["Oceanview", ""], VN: ["Balcony", "Verandah"], LA: ["Oceanview", "Lanai"], SS: ["Suite", "Signature Suite"], VS: ["Suite", "Vista Suite"], NS: ["Suite", "Neptune Suite"], PS: ["Suite", "Pinnacle Suite"]};
const SBN_ROOMS = {OV: ["Oceanview", "Ocean View Suite"], VS: ["Balcony", "Veranda Suite"], VP: ["Balcony", "Panorama Veranda Suite"], PH: ["Suite", "Penthouse Suite"], PA: ["Suite", "Panorama Penthouse Suite"], PS: ["Suite", "Penthouse Spa Suite"], OW: ["Suite", "Owner's Suite and above"]};
const MOST_HAL = 12;
async function hollandFind(line, form, codes, notes) {
  const [host, path, rooms, prefix, brand] = line === "HAL" ? ["www.hollandamerica.com", "halcruisesearch", HAL_ROOMS, "HAL:", "hal"] : ["www.seabourn.com", "sbncruisesearch", SBN_ROOMS, "SBN:", "sbn"];
  const q = new URLSearchParams({start: 0, rows: 1000, country: "us", language: "en", fq: `departDate:[${form.start}T00:00:00Z TO ${form.end}T23:59:59Z]`,
    fl: "cruiseId,tourId,name,duration,departDate,contentPath,shipId,shipName,embarkPortCode,embarkPortName,disembarkPortName,price_USD_*"});
  const d = await ask_(`https://${host}/search/${path}?${q}`), by = new Map(), plain = s => String(s || "").split("#@#")[0];
  for (const x of ((d.response || {}).docs) || []) {
    if (x.tourId || by.has(x.cruiseId) || !leavesFrom(form.ports, "pcl", x.embarkPortCode, plain(x.embarkPortName)) || !fits(form, x.departDate.slice(0, 10), x.duration) || (codes.length && !codes.includes(prefix + x.shipId))) continue;
    by.set(x.cruiseId, x);
  }
  let list = byRegion([...by.values()].map(x => ({...x, itineraryName: x.name})), form.region).sort((a, b) => a.departDate.localeCompare(b.departDate));
  const out = [], others = form.cabins.filter(([a, c]) => a !== 2 || c);
  if (others.length && line === "SEABOURN") notes.push("Seabourn only shows prices for 2 adults, so only those are listed.");
  if (others.length && line === "HAL" && list.length > MOST_HAL) { notes.push(`Holland America has ${list.length} sailings that fit. Showing the first ${MOST_HAL}: add a port, dates or nights to narrow it.`); list = list.slice(0, MOST_HAL); }
  for (const party of form.cabins) {
    const [a, c] = party, two = a === 2 && !c;
    if (!two && line === "SEABOURN") continue;
    for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(async x => {
      const price = k => ["RESTRICTED", "FLEXIBLE"].map(f => x[`price_USD_${k}_${f}_d`]).find(p => p > 0);
      const own = two ? {} : await hollandParty(host, brand, x.cruiseId, a, c);
      out.push(leadReading(line, prefix, {shipCode: x.shipId, shipName: plain(x.shipName), sailDate: x.departDate.slice(0, 10), nights: x.duration, port: places(plain(x.embarkPortName), plain(x.disembarkPortName)), packageCode: x.cruiseId, itineraryName: x.name,
        url: `https://${host}/en/us${x.contentPath}`}, party, Object.keys(rooms).map(k => [...rooms[k], two ? price(k) : own[k]])));
    }));
  }
  return out;
}
// The room step of the booking page, for a party that isn't 2 adults: {room type: price per guest}
async function hollandParty(host, brand, voyage, adults, children) {
  const headers = {brand, country: "US", locale: "en_US", clientid: "WEB", Faretype: "lowestFare", currencycode: "USD", accept: "application/json"};
  const base = (await ask_(`https://${host}/api/v2/price/cruise/${voyage}`, {headers})).data;
  const fares = base.roomTypes.flatMap(t => t.categories.flatMap(c => c.price || [])), fare = fares.find(p => p.classification === "restricted") || fares[0];
  if (!fare) return {};
  const guests = [...Array(adults).fill({type: "A", age: "", dob: ""}), ...Array(children).fill({type: "C", age: "10", dob: ""})];
  const d = (await ask_(`https://${host}/api/v2/cruise/${voyage}/room/search`, {method: "POST", headers: {...headers, "content-type": "application/json"}, body: JSON.stringify({originalSailingId: "", departPortId: "", arrivalPortId: "",
    departPortSuffix: "", arrivalPortSuffix: "", duration: "", shipCode: base.shipCode, shipVersion: String(base.shipVersion || ""), sailingDate: base.sailingDate, cityCode: "MIA", rateCode: fare.fare, tourId: base.tourId || "",
    typeCode: "", categoryCode: "", tourDeparture: base.tourDeparture || base.departDate || base.sailingDate, searchBy: "ROOM_TYPE", roomTypeOption: "", cabinPreference: {accessibleType: "", insuranceCode: "", guests}, upgradeAmenities: true})})).data;
  return Object.fromEntries(d.roomTypes.filter(t => t.available && t.averageFromPrice).map(t => [t.typeCode.split("_").pop(), t.averageFromPrice]));
}
// The lowest price for each cabin asked about, in the room types that count. A Royal Caribbean search page gives none: [].
function lowestPrices(o, rooms, tips) {
  const types = rooms.map(r => CABINS[r]), low = (r, rates) => Math.min(...rates.filter(x => types.includes(x.cabin)).map(x => x.total + (tips ? gratuityFor(x, r.nights, r.adults + r.children, r) : 0)));
  if (o.readings) return o.readings.map(r => ({price: low(r, r.rates), guests: r.adults + r.children}));
  const [adults, children] = o.party;
  return o.link.lead ? [{price: low({...o.link, adults, children}, Object.entries(o.link.lead).map(([cabin, total]) => ({cabin, total}))), guests: adults + children}] : [];
}
const withinBudget = (o, b, rooms) => lowestPrices(o, rooms, b.tips).every(x => x.price <= b.max * (b.each ? x.guests : 1));
const cheapestOf = (o, rooms) => Math.min(...lowestPrices(o, rooms).map(x => x.price));

const FINDERS = {PRINCESS: princessFind, CELEBRITY: celebrityFind, NCL: norwegianFind, HAL: (f, c, n) => hollandFind("HAL", f, c, n), SEABOURN: (f, c, n) => hollandFind("SEABOURN", f, c, n)};

// Words like Alaska narrow the list by the sailings' names. Caribbean, Europe and the like are named loosely (Perfect Day,
// Greek Isles), so those only narrow it when some name has the word.
function byRegion(list, region) {
  if (!region) return list;
  const word = region === "Hawaii" ? /hawai/i : region === "Europe" ? /europe|norw|iceland|fjord|british|baltic|mediterr/i : region === "Mexico" ? /mexic|cabo|baja/i : new RegExp(region.split(" ")[0], "i");
  const hits = list.filter(x => word.test(x.itineraryName || ""));
  return hits.length || /^(Alaska|Bahamas|Bermuda|Hawaii|Panama|Canada|Trans)/.test(region) ? hits : list;
}

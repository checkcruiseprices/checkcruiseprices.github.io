// A second reader for what the rules in reader.js miss: Apple's model on the phone, through the app (OnDeviceAI.swift). It only
// suggests values for what the rules left empty, each one is checked here, and the panel marks them so they can be corrected.
const AI_LINES = FEEDS.map(l => LINES[l].name);
const AI_FIELDS = [
  {name: "cruiseLines", type: "list", options: AI_LINES, about: "Cruise lines the client asks for by name"},
  {name: "departurePorts", type: "list", options: [...new Set(HOME.map(p => p.name))], about: "Ports the client wants to sail from"},
  {name: "region", type: "text", options: REGIONS.map(([n]) => n), about: "Where the client wants to cruise"},
  {name: "earliest", type: "text", about: "First day they could sail, as YYYY-MM-DD"},
  {name: "latest", type: "text", about: "Last day they could sail, as YYYY-MM-DD"},
  {name: "fewestNights", type: "number", about: "Shortest cruise length in nights"},
  {name: "mostNights", type: "number", about: "Longest cruise length in nights"},
  {name: "adults", type: "number", about: "How many people aged 13 or older, the client included if going"},
  {name: "children", type: "number", about: "How many children aged 12 or under"},
  {name: "roomTypes", type: "list", options: ["Interior", "Oceanview", "Balcony", "Suite"], about: "Room types they want"},
  {name: "maxPrice", type: "number", about: "The most they will pay, in dollars"},
  {name: "priceIsFor", type: "text", options: ["whole room", "each person"], about: "What the price limit covers"},
];
const aiInstructions = today => `You read messages from people who want a cruise and pull out what they asked for. Today is ${today.toLocaleDateString("en-US", {weekday: "long", year: "numeric", month: "long", day: "numeric"})}. `
  + "Fill in a field only when the message says it or clearly means it. Leave out every field the message doesn't mention. Never guess. Dates are in the future.";

// The model's answer as reader.js would have said it, minus anything that can't be right
function checkAI(a, text, today) {
  const out = {}, low = text.toLowerCase(), iso = d => /^\d{4}-\d\d-\d\d$/.test(d || "") && !isNaN(new Date(d + "T12:00:00")) ? d : "", whole = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
  const now = today.toLocaleDateString("en-CA"), limit = `${today.getFullYear() + 3}-12-31`;
  const lines = [].concat(a.cruiseLines || []).filter(l => AI_LINES.includes(l) && low.includes(l.toLowerCase().split(" ")[0]));     // a line has to be in the message: small models like to add one
  if (lines.length) out.lines = [...new Set(lines)];
  const ports = [...new Set([].concat(a.departurePorts || []))].filter(n => HOME.some(p => p.name === n));
  if (ports.length && ports.length <= 5) out.ports = ports;
  if (REGIONS.some(([n]) => n === a.region)) out.region = a.region;
  let start = iso(a.earliest), end = iso(a.latest) || start;
  start = start || end;
  if (start && start < now && end >= now) start = now;
  if (start && start >= now && end >= start && end <= limit) { out.start = start; out.end = end; }
  const lo = a.fewestNights, hi = a.mostNights;
  if (/night|day|week|long|short/.test(low) && (whole(lo, 1, 60) || whole(hi, 1, 60))) {
    const from = whole(lo, 1, 60) ? lo : 1, to = whole(hi, 1, 60) ? hi : 60;
    if (from <= to) out.nights = from === to ? String(from) : `${from}-${to === 60 ? 30 : to}`;
  }
  if (whole(a.adults, 1, 4)) { const c = whole(a.children, 0, 3) ? a.children : 0; if (a.adults + c <= 4) out.cabins = `${a.adults}${c ? "+" + c : ""}`; }
  const rooms = [].concat(a.roomTypes || []).filter(r => ["Interior", "Oceanview", "Balcony", "Suite"].includes(r));
  if (rooms.length && rooms.length < 4) out.rooms = [...new Set(rooms)];
  if (whole(a.maxPrice, 200, 200000) && /\d|hundred|thousand|grand/.test(low) && !(a.maxPrice >= 2020 && a.maxPrice <= 2040 && low.includes(a.maxPrice))) out.budget = {max: a.maxPrice, each: a.priceIsFor === "each person", tips: false};
  return out;
}
// {found} | {unavailable}. Never throws: without it the rules still stand.
async function askAI(text, today = new Date()) {
  try {
    const r = await window.__cqAsk({op: "think", instructions: aiInstructions(today), prompt: `The message:\n"""${text.slice(0, 3000)}"""`, fields: AI_FIELDS});
    return r.answer ? {found: checkAI(r.answer, text, today)} : {unavailable: r.unavailable || ""};
  } catch (e) { return {unavailable: ""}; }
}

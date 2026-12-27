// Reads a client message the way a person would, and says what it understood. The app's own: it replaces the simpler readMessage
// in quote-logic.js. Pure functions, no browser needed. Anything not said stays empty, so nothing is made up.

// The cruise lines in the owner's price tracker, plus others people ask about. feed: the app can price it. The ship lists are the
// tracker's (Dec 2026).
const LINES = {
  RCCL: {name: "Royal Caribbean", feed: true, re: /\broyal(?:\s+(?:caribbean|carib+ean))?(?!\s+princess)\b|\brccl\b|\brci\b|\brc\b/},
  CELEBRITY: {name: "Celebrity", feed: true, re: /\bcelebrity\b/},
  CARNIVAL: {name: "Carnival", feed: true, re: /\bcarnival\b|\bccl\b/},
  NCL: {name: "Norwegian", feed: true, re: /\bnorwegian(?!\s+(?:fjord|coast|sea))\b|\bncl\b/},
  PRINCESS: {name: "Princess", feed: true, re: /\bprincess\b/},
  HAL: {name: "Holland America", feed: true, re: /\bholland(?:\s+america)?\b|\bhal\b/},
  SEABOURN: {name: "Seabourn", feed: true, re: /\bseabou?rn\b/},
  VIKING: {name: "Viking", re: /\bviking\b/},
  MSC: {name: "MSC", re: /\bmsc\b/},
  DISNEY: {name: "Disney", re: /\bdisney\b/},
  VIRGIN: {name: "Virgin Voyages", re: /\bvirgin(?:\s+voyages)?\b(?!\s+(?:island|gorda))/},
  COSTA: {name: "Costa", re: /\bcosta(?:\s+cruises?)\b/},
  CUNARD: {name: "Cunard", re: /\bcunard\b|\bqueen\s+(?:mary|victoria|elizabeth|anne)\b/},
};
const FEEDS = Object.keys(LINES).filter(l => LINES[l].feed);
const feedNames = () => FEEDS.map(l => LINES[l].name).join(", ").replace(/, ([^,]*)$/, " and $1");
const PCL_SHIPS = {ST: "Star Princess", SU: "Sun Princess", RU: "Ruby Princess", KP: "Crown Princess", DI: "Diamond Princess", IP: "Island Princess",
  GP: "Regal Princess", EP: "Emerald Princess", CO: "Coral Princess", SA: "Sapphire Princess", AP: "Grand Princess", EX: "Enchanted Princess",
  YP: "Sky Princess", XP: "Discovery Princess", MJ: "Majestic Princess", RP: "Royal Princess", CB: "Caribbean Princess"};
const CEL_SHIPS = {AX: "Celebrity Apex", AT: "Celebrity Ascent", BY: "Celebrity Beyond", RB: "Celebrity Boundless", RC: "Celebrity Compass", CS: "Celebrity Constellation", EC: "Celebrity Eclipse", EG: "Celebrity Edge", EQ: "Celebrity Equinox", FL: "Celebrity Flora", IN: "Celebrity Infinity", ML: "Celebrity Millennium", RF: "Celebrity Reflection", RR: "Celebrity Roamer", RS: "Celebrity Seeker", SI: "Celebrity Silhouette", SL: "Celebrity Solstice", SM: "Celebrity Summit", RW: "Celebrity Wanderer", XC: "Celebrity Xcel"};
const HAL_SHIPS = {ED: "Eurodam", KO: "Koningsdam", NA: "Nieuw Amsterdam", NS: "Nieuw Statendam", NO: "Noordam", OS: "Oosterdam", RN: "Rotterdam", VO: "Volendam", WE: "Westerdam", AA: "Zaandam", UU: "Zuiderdam"};
const SBN_SHIPS = {SE: "Seabourn Encore", SV: "Seabourn Ovation", PS: "Seabourn Pursuit", SQ: "Seabourn Quest", VN: "Seabourn Venture"};
const NCL_SHIPS = {AQUA: "Norwegian Aqua", AURA: "Norwegian Aura", BLISS: "Norwegian Bliss", BREAKAWAY: "Norwegian Breakaway", DAWN: "Norwegian Dawn", ENCORE: "Norwegian Encore", EPIC: "Norwegian Epic", ESCAPE: "Norwegian Escape", GEM: "Norwegian Gem", GETAWAY: "Norwegian Getaway", JADE: "Norwegian Jade", JEWEL: "Norwegian Jewel", JOY: "Norwegian Joy", LUNA: "Norwegian Luna", PEARL: "Norwegian Pearl", PRIMA: "Norwegian Prima", SPIRIT: "Norwegian Spirit", STAR: "Norwegian Star", SUN: "Norwegian Sun", VIVA: "Norwegian Viva", PRIDE_AMER: "Pride of America"};
// Ship codes carry their line, because lines reuse codes. Royal Caribbean's are bare, as in quote-logic.js.
const FLEETS = [["PRINCESS", "PCL:", PCL_SHIPS], ["CARNIVAL", "CCL:", CCL_SHIPS], ["CELEBRITY", "CEL:", CEL_SHIPS], ["NCL", "NCL:", NCL_SHIPS], ["HAL", "HAL:", HAL_SHIPS], ["SEABOURN", "SBN:", SBN_SHIPS]];
const lineOf = code => (FLEETS.find(([, p]) => code.startsWith(p)) || ["RCCL"])[0];
const NOT_OURS = [[/\bdisney\s+(?:adventure|destiny|dream|fantasy|magic|treasure|wish|wonder)\b/g, "DISNEY"],
  [/\bmsc\s+(?:world\s+(?:america|europa|asia|atlantic)|seascape|seaside|seashore|seaview|meraviglia|grandiosa|bellissima|virtuosa|divina|euribia)\b/g, "MSC"],
  [/\b(?:scarlet|valiant|resilient|brilliant)\s+lady\b/g, "VIRGIN"]];

// Where cruises start. codes are each line's own port codes (Royal Caribbean, Carnival, Princess), read from their searches Dec 26, 2026.
const HOME = [
  {name: "Port Canaveral", re: /port\s+canaveral|\bcanaveral\b|cape\s+canaveral|\borlando\b/, rc: "PCN", ccl: "PCV", pcl: "PCV"},
  {name: "Fort Lauderdale", re: /(?:fort|ft\.?)\s*lauderdale|\blauderdale\b|port\s+everglades/, rc: "FLL", pcl: "FLL"},
  {name: "Miami", re: /\bmiami\b/, rc: "MIA", ccl: "MIA", pcl: "MIA"},
  {name: "Tampa", re: /\btampa\b/, rc: "TPA", ccl: "TPA"},
  {name: "Jacksonville", re: /\bjacksonville\b/, ccl: "JAX"},
  {name: "Galveston", re: /\bgalveston\b|\bhouston\b/, rc: "GAL", ccl: "GAL", pcl: "GLS"},
  {name: "New Orleans", re: /\bnew\s+orleans\b|\bnola\b/, rc: "MSY", ccl: "MSY"},
  {name: "Mobile", re: /\bmobile,?\s+al(?:abama)?\b|(?:from|out of|leaving)\s+mobile\b/, ccl: "MOB"},
  {name: "Cape Liberty", re: /cape\s+liberty|\bbayonne\b|\bnew\s+jersey\b|\bnj\b/, rc: "BYE"},
  {name: "New York", re: /\bnew\s+york\b|\bnyc\b|\bbrooklyn\b|\bmanhattan\b/, rc: "BYE", ccl: "NYC", pcl: "NYC"},
  {name: "Baltimore", re: /\bbaltimore\b/, rc: "BWI", ccl: "BWI"},
  {name: "Norfolk", re: /\bnorfolk\b/, ccl: "ORF"},
  {name: "Boston", re: /\bboston\b/, rc: "BOS", pcl: "BOS"},
  {name: "Los Angeles", re: /\blos\s+angeles\b|\blong\s+beach\b|\bsan\s+pedro\b|\bl\.?a\.?\b(?=\s|$|,|\.)/, rc: "LAX", ccl: "LAX", pcl: "LAX"},
  {name: "San Diego", re: /\bsan\s+diego\b/, rc: "SAN", pcl: "SAN"},
  {name: "San Francisco", re: /\bsan\s+francisco\b/, ccl: "SFO", pcl: "SFO"},
  {name: "Seattle", re: /\bseattle\b/, rc: "SEA", ccl: "SEA", pcl: "SEA"},
  {name: "Vancouver", re: /\bvancouver\b/, rc: "YVR", pcl: "YVR"},
  {name: "Anchorage", re: /\banchorage\b|\bwhittier\b|\bseward\b/, pcl: "WH1"},
  {name: "Honolulu", re: /\bhonolulu\b/, rc: "HNL", pcl: "HNL"},
  {name: "San Juan", re: /\bsan\s+juan\b|\bpuerto\s+rico\b/, rc: "SJU", pcl: "SJU"},
  {name: "Barbados", re: /\bbarbados\b|\bbridgetown\b/, pcl: "BGI"},
  {name: "Quebec City", re: /\bquebec\b/, pcl: "YQB"},
  {name: "Barcelona", re: /\bbarcelona\b/, rc: "BCN", ccl: "BCN", pcl: "BCN"},
  {name: "Rome", re: /\brome\b|\bcivitavecchia\b/, rc: "CIV", ccl: "CIV", pcl: "ROM"},
  {name: "Athens", re: /\bathens\b|\bpiraeus\b/, pcl: "ATH"},
  {name: "Southampton", re: /\bsouthampton\b/, rc: "SOU", pcl: "SOU"},
  {name: "Copenhagen", re: /\bcopenhagen\b/, pcl: "CPH"},
  {name: "Reykjavik", re: /\breykjav[ií]k\b/, pcl: "REK"},
  {name: "Sydney", re: /\bsydney\b/, rc: "SYD", ccl: "SYD", pcl: "SYD"},
  {name: "Brisbane", re: /\bbrisbane\b/, rc: "BNE", ccl: "BNE", pcl: "BNE"},
  {name: "Melbourne", re: /\bmelbourne\b/, ccl: "MEL", pcl: "MEL"},
  {name: "Auckland", re: /\bauckland\b/, ccl: "AKL", pcl: "AKL"},
  {name: "Tokyo", re: /\btokyo\b|\byokohama\b/, ccl: "YOK", pcl: ["TYO", "YOK"]},
  {name: "Istanbul", re: /\bistanbul\b/}, {name: "Lisbon", re: /\blisbon\b/}, {name: "Amsterdam", re: /(?<!nieuw )\bamsterdam\b/}, {name: "Rotterdam", re: /\brotterdam\b/},
  {name: "London", re: /\blondon\b|\bdover\b/, rc: "SOU", ccl: "LON", pcl: ["SOU", "QQD"]}, {name: "Venice", re: /\bvenice\b|\bravenna\b|\btrieste\b/}, {name: "Montreal", re: /\bmontr[eé]al\b/},
  {name: "Halifax", re: /\bhalifax\b/}, {name: "Buenos Aires", re: /\bbuenos\s+aires\b/}, {name: "Santiago", re: /\bsantiago\b|\bvalpara[ií]so\b/}, {name: "Cape Town", re: /\bcape\s+town\b/},
  {name: "Hong Kong", re: /\bhong\s+kong\b/}, {name: "Seoul", re: /\bseoul\b|\bincheon\b/}, {name: "Dubai", re: /\bdubai\b/}, {name: "St. Maarten", re: /\bst\.?\s+(?:maarten|martin)\b|\bsint\s+maarten\b|\bphilipsburg\b/},
  {name: "Aruba", re: /\baruba\b|\boranjestad\b/}, {name: "Tahiti", re: /\btahiti\b|\bpapeete\b/}, {name: "Hamburg", re: /\bhamburg\b/}, {name: "Stockholm", re: /\bstockholm\b/}, {name: "Helsinki", re: /\bhelsinki\b/},
  {name: "Singapore", re: /\bsingapore\b/, rc: "SIN", ccl: "SIN", pcl: "SIN"},
];
// "from Florida" means any of these
const STATES = [[/\bflorida\b|\bfl\b/, ["Port Canaveral", "Fort Lauderdale", "Miami", "Tampa"]], [/\btexas\b|\btx\b/, ["Galveston"]],
  [/\bcalifornia\b|\bwest\s+coast\b/, ["Los Angeles", "San Diego", "San Francisco"]], [/\blouisiana\b/, ["New Orleans"]],
  [/\bmaryland\b/, ["Baltimore"]], [/\bhawaii\b/, ["Honolulu"]]];
const REGIONS = [["Alaska", /\balaska\b/], ["Bahamas", /\bbahamas\b|\bcoco\s?cay\b|\bnassau\b/], ["Bermuda", /\bbermuda\b/],
  ["Western Caribbean", /\bwestern\s+carib+ean\b/], ["Eastern Caribbean", /\beastern\s+carib+ean\b/], ["Southern Caribbean", /\bsouthern\s+carib+ean\b/],
  ["Caribbean", /(?<!royal )\bcaribbean\b(?!\s+princess)/], ["Mexico", /\bmexic(?:o|an)\b|\bcabo\b/], ["Hawaii", /\bhawaii\b/],
  ["Mediterranean", /\bmediterranean\b|\bmed\b|\bgreek\s+(?:isles|islands)\b/], ["Europe", /\beurope\b|\bnorway\b|\biceland\b|\bfjords?\b/],
  ["Panama Canal", /\bpanama\s+canal\b/], ["Canada & New England", /\bnew\s+england\b|\bcanada\b/], ["Transatlantic", /\btrans-?atlantic\b/]];

const NUM = {a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14};
const FULL_MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const monthNumber = s => MONTHS[s.slice(0, 3).toLowerCase()];

// Slips of the thumb: "Febuary", "Galvaston", "Symphany". Only long words, and only when one known word is that close.
const KNOWN = [...FULL_MONTHS.filter(m => m.length > 5), ...DISTINCT.map(s => s.toLowerCase()), "explorer", "freedom", "harmony", "independence", "voyager",
  "caribbean", "carnival", "princess", "celebrity", "norwegian", "galveston", "canaveral", "lauderdale", "baltimore", "orleans", "seattle",
  "barbados", "barcelona", "vancouver", "southampton", "jacksonville", "balcony", "oceanview", "interior", "weekend", "nights", "adults", "children", "florida"];
const REAL = new Set(["marine", "marines", "marina", "celebrate", "celebrated", "celebrates", "adult", "adults", "night", "nights", "princes", "exploring", "explore",
  "interiors", "interiors", "balcony's", "voyage", "voyages", "weekends", "weekend", "carnivals", "norwegians", "independent", "adventures", "radiant", "child's", "childrens"]);
function apart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({length: b.length + 1}, (_, i) => i), before = [];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
    }
    before = row; row = next;
  }
  return row[b.length];
}
function fixSpelling(text) {
  return text.replace(/[A-Za-z]{6,}/g, w => {
    const low = w.toLowerCase();
    if (KNOWN.includes(low) || REAL.has(low)) return w;
    const near = KNOWN.filter(k => k[0] === low[0] && apart(low, k) <= (low.length >= 9 ? 2 : 1));
    return near.length === 1 ? (w[0] === w[0].toUpperCase() ? near[0][0].toUpperCase() + near[0].slice(1) : near[0]) : w;
  });
}

const lastDay = (y, m) => new Date(y, m, 0).getDate();
const thanksgiving = y => { const d = new Date(y, 10, 1); return new Date(y, 10, 1 + (4 - d.getDay() + 7) % 7 + 21); };

// The window to sail in: [first, last] as Dates, or null. low is lower case.
function readDates(low, today) {
  const now = new Date(today.getFullYear(), today.getMonth(), today.getDate()), spans = [];
  let t = low.replace(/(\d)(?:st|nd|rd|th)\b/g, "$1");
  const years = [...t.matchAll(/\b(20[2-4]\d)\b/g)].map(m => Number(m[1]));
  const span = (a, b) => spans.push([a, b]);
  const cut = m => { t = t.slice(0, m.index) + " ".repeat(m[0].length) + t.slice(m.index + m[0].length); };
  const take = (re, use) => { let m; while ((m = t.match(re))) { if (use(m) !== false) { cut(m); } else break; } };
  const yearOf = (month, day, said) => said ? (said < 100 ? 2000 + said : said) : nextOccurrence(month, day, 0, now).getFullYear();
  // Every year in a range that names only one: "Dec 28 to Jan 4, 2028" starts in 2027
  const pair = (m1, d1, y1, m2, d2, y2) => {
    if (d1 > 31 || d2 > 31) return;
    if (y1 && y1 < 100) y1 += 2000;
    if (y2 && y2 < 100) y2 += 2000;
    if (!y1 && y2) y1 = m1 > m2 || (m1 === m2 && d1 > d2) ? y2 - 1 : y2;
    if (!y1) y1 = yearOf(m1, d1, 0);
    if (!y2) y2 = m2 < m1 || (m1 === m2 && d2 < d1) ? y1 + 1 : y1;
    span(new Date(y1, m1 - 1, d1), new Date(y2, m2 - 1, d2));
  };
  const day = (y, m, d, before = "") => {
    const at = new Date(y, m - 1, d), plus = n => new Date(y, m - 1, d + n);
    if (/week\s+of|week\s+beginning/.test(before)) span(at, plus(6));
    else if (/around|about|near|close|roughly|approx|ish/.test(before)) span(plus(-5), plus(5));
    else if (/after|starting|from|since/.test(before) && /after|starting/.test(before)) span(at, plus(30));
    else if (/before|by/.test(before)) span(new Date(Math.max(+now, +plus(-30))), at);
    else span(at, at);
  };
  const TO = "\\s*(?:-|–|—|to|through|thru|and|until|till|or)\\s*", Y = "(?:,?\\s*(?:of\\s+)?(20\\d\\d))?", BEFORE = "((?:week\\s+(?:of|beginning)|around|about|near|close\\s+to|roughly|after|starting(?:\\s+on)?|before|by)\\s+(?:the\\s+)?)?";
  // 2027-03-05
  take(/\b(20\d\d)-(\d\d)-(\d\d)\b/, m => day(+m[1], +m[2], +m[3]));
  // 3/5/27 - 3/12/27, 3/5-3/12, 3/5/2027
  take(new RegExp(`\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d\\d))?${TO}(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d\\d))?\\b`), m => +m[1] > 12 || +m[4] > 12 ? false : pair(+m[1], +m[2], +(m[3] || 0), +m[4], +m[5], +(m[6] || 0)));
  take(new RegExp(`${BEFORE}\\b(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}|\\d\\d))?\\b`), m => +m[2] > 12 || +m[3] > 31 ? false : day(yearOf(+m[2], +m[3], +(m[4] || 0)), +m[2], +m[3], m[1] || ""));
  // March 28 to April 4, 2027
  take(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})${Y}${TO}${MON}\\.?\\s+(\\d{1,2})\\b${Y}`), m => pair(monthNumber(m[1]), +m[2], +(m[3] || 0), monthNumber(m[4]), +m[5], +(m[6] || 0)));
  // March 5-12, 2027
  take(new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})${TO}(\\d{1,2})\\b(?!\\s*-?\\s*(?:night|day|nt|adult|people|guest|kid|cabin|of\\s+us))${Y}`), m => pair(monthNumber(m[1]), +m[2], +(m[4] || 0), monthNumber(m[1]), +m[3], +(m[4] || 0)));
  // March 5, 2027  (not "March 7 night")
  take(new RegExp(`${BEFORE}\\b${MON}\\.?\\s+(?:the\\s+)?(\\d{1,2})\\b(?!\\s*-?\\s*(?:night|day|nt|adult|people|guest|kid|cabin|of\\s+us|\\s*to\\s*\\d+\\s*night|\\s*-\\s*\\d+\\s*night))${Y}`), m => {
    const mo = monthNumber(m[2]);
    return +m[3] > 31 || +m[3] < 1 ? false : day(yearOf(mo, +m[3], +(m[4] || 0) || (years.length === 1 ? years[0] : 0)), mo, +m[3], m[1] || "");
  });
  // 5 March 2027, the 5 of March
  take(new RegExp(`${BEFORE}\\b(\\d{1,2})\\s+(?:of\\s+)?${MON}\\b${Y}`), m => +m[2] > 31 ? false : day(yearOf(monthNumber(m[3]), +m[2], +(m[4] || 0) || (years.length === 1 ? years[0] : 0)), monthNumber(m[3]), +m[2], m[1] || ""));

  const one = years.length ? years[years.length - 1] : 0;
  const part = (y, mo, what) => {
    const end = lastDay(y, mo), [a, b] = /first\s+week/.test(what) ? [1, 7] : /second\s+week/.test(what) ? [8, 14] : /third\s+week/.test(what) ? [15, 21] : /last\s+week/.test(what) ? [end - 6, end]
      : /early|begin|start/.test(what) ? [1, 10] : /mid/.test(what) ? [10, 20] : /late|end/.test(what) ? [20, end] : /first\s+half/.test(what) ? [1, 15] : /second\s+half|back\s+half/.test(what) ? [16, end] : [1, end];
    return [new Date(y, mo - 1, a), new Date(y, mo - 1, b)];
  };
  // A month on its own. "may" and "march" are ordinary words too, so they need a hint; so do "mar", "dec" and the like unless a year or "in" is there.
  if (!spans.length) {
    const WHEN = "((?:first|second|third|last)\\s+week\\s+(?:of|in)|early|(?:the\\s+)?(?:beginning|start|middle|end|first\\s+half|second\\s+half)\\s+of|mid(?:dle)?(?:\\s+of)?|late)?";
    let previous = null;
    for (const m of t.matchAll(new RegExp(`\\b${WHEN}[\\s-]*\\b${MON}\\b\\.?(?:\\s*,?\\s*(?:of\\s+|in\\s+)?(20\\d\\d|'\\d\\d))?`, "g"))) {
      const word = m[2], before = t.slice(0, m.index), hint = m[1] || m[3] || /(?:\b(?:in|for|of|during|this|next|sometime|by|to|or|and|between|through|until|from|after|before|around|cruise|cruises|sailing|sailings|trip|month)|[-,/&])\s*$/.test(before);
      if (/^may$/.test(word) && !(m[3] || m[1] || /\b(?:in|for|of|during|this|next|sometime|to|or|between|through|until|from|april|june)\s*$/.test(before) || /^\s*(?:or|to|through|and|-)\s*(?:apr|jun)/.test(t.slice(m.index + m[0].length)))) continue;
      if (word.length <= 5 && word !== "april" && !hint && t.trim() !== m[0].trim() && !(previous) && !/^(?:\s*(?:$|[,.;!?\n]|cruise|sailing|trip|from|out|to|for|with|on|or|and|\d+[\s-]*n))/.test(t.slice(m.index + m[0].length))) continue;
      const mo = monthNumber(word), said = m[3] ? Number(m[3].replace("'", "20")) : 0;
      previous = {mo, what: m[1] || "", said, at: m.index, end: m.index + m[0].length};
      spans.months = [...(spans.months || []), previous];
    }
    const ms = spans.months || [];
    // One year said once goes for all of them; "December or January 2028" starts the year before
    const known = ms.find(x => x.said);
    const yr = x => {
      if (x.said) return x.said;
      const base = known ? known.said + (ms.indexOf(x) < ms.indexOf(known) && x.mo > known.mo ? -1 : ms.indexOf(x) > ms.indexOf(known) && x.mo < known.mo ? 1 : 0) : one;
      if (base) return base;
      const y = now.getFullYear() + (/next\s+year/.test(t) ? 1 : 0);
      return new Date(y, x.mo, 0) < now ? y + 1 : y;
    };
    ms.forEach(x => span(...part(yr(x), x.mo, x.what)));
    for (let i = 1; i < spans.length; i++) if (spans[i][0] < spans[i - 1][0]) { const d = spans[i]; if (!ms[i].said && !known) { d[0] = new Date(d[0].getFullYear() + 1, d[0].getMonth(), d[0].getDate()); d[1] = new Date(d[1].getFullYear() + 1, d[1].getMonth() + 1, 0); } }
  }
  // Seasons and holidays
  if (!spans.length) {
    const from = (y, f) => { const s = f(y); return !one && s[1] < now ? f(y + 1) : s; };
    const y0 = one || now.getFullYear() + (/next\s+year/.test(t) ? 1 : 0);
    const D = (y, m, d) => new Date(y, m - 1, d);
    const say = [[/christmas\s+(?:and|&|to)\s+new\s+year/, y => [D(y, 12, 24), D(y, 12, 31)]], [/\bspring\s+break\b/, y => [D(y, 3, 1), D(y, 4, 15)]], [/\bthanksgiving\b/, y => { const d = thanksgiving(y); return [new Date(y, 10, d.getDate() - 6), new Date(y, 10, d.getDate())]; }],
      [/\bchristmas\b|\bxmas\b/, y => [D(y, 12, 18), D(y, 12, 25)]], [/\bnew\s+year'?s?\b(?!\w)/, y => [D(y, 12, 26), D(y, 12, 31)]], [/\bvalentine'?s?\b/, y => [D(y, 2, 8), D(y, 2, 14)]],
      [/\bmemorial\s+day\b/, y => { const d = 31 - (D(y, 5, 31).getDay() + 6) % 7; return [D(y, 5, d - 6), D(y, 5, d)]; }],
      [/\blabor\s+day\b/, y => { const d = 1 + (8 - D(y, 9, 1).getDay()) % 7; return [D(y, 9, d - 6), D(y, 9, d)]; }], [/\b(?:4th|fourth|4)\s+of\s+july\b/, y => [D(y, 6, 28), D(y, 7, 4)]],
      [/\bspring\b/, y => [D(y, 3, 20), D(y, 6, 15)]], [/\bsummer\b/, y => [D(y, 6, 1), D(y, 8, 31)]], [/\bfall\b|\bautumn\b/, y => [D(y, 9, 1), D(y, 11, 30)]],
      [/\bwinter\b/, y => [D(y, 12, 1), D(y + 1, 2, 28)]], [/\bnext\s+month\b/, () => [D(now.getFullYear(), now.getMonth() + 2, 1), D(now.getFullYear(), now.getMonth() + 3, 0)]]];
    const hit = say.find(([re]) => re.test(low));      // low, because "4th" lost its th above
    const slice = !hit && one && t.match(/\b(early|beginning\s+of|start\s+of|mid(?:dle\s+of)?|late|end\s+of)[\s-]*20\d\d/);
    if (hit) span(...from(y0, hit[1]));
    else if (slice) span(.../^(?:early|beg|start)/.test(slice[1]) ? [D(one, 1, 1), D(one, 3, 31)] : /^mid/.test(slice[1]) ? [D(one, 5, 1), D(one, 8, 31)] : [D(one, 10, 1), D(one, 12, 31)]);
  }
  if (!spans.length) return {year: one};
  let a = new Date(Math.min(...spans.map(s => s[0]))), b = new Date(Math.max(...spans.map(s => s[1])));
  if (low.includes("weekend") && b - a < 9 * 864e5) {           // Thursday before through Sunday after
    const py = d => (d.getDay() + 6) % 7;
    a = new Date(a.getFullYear(), a.getMonth(), a.getDate() - (py(a) >= 3 ? py(a) - 3 : 1));
    b = new Date(b.getFullYear(), b.getMonth(), b.getDate() + (py(b) >= 3 ? 6 - py(b) : 3));
  }
  if (a < now && b >= now) a = now;
  return {start: iso(a), end: iso(b)};
}

function readNights(low) {
  const n = "(\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)", num = s => NUM[s] || Number(s), unit = "[\\s-]*(?:nights?|nts?|days?)\\b";
  let m = low.match(new RegExp(`\\b${n}(?:${unit})?\\s*(?:-|–|to|or|and)\\s*${n}${unit}`));
  if (m && num(m[1]) < num(m[2])) return `${num(m[1])}-${num(m[2])}`;
  if ((m = low.match(new RegExp(`(?:at\\s+least|minimum(?:\\s+of)?|more\\s+than|over)\\s+${n}${unit}|\\b${n}\\+${unit}|\\b${n}${unit}\\s+(?:or\\s+(?:more|longer)|minimum|plus)`)))) return `${num(m[1] || m[2] || m[3])}-30`;
  if ((m = low.match(new RegExp(`(?:at\\s+most|up\\s+to|under|less\\s+than|no\\s+more\\s+than|max(?:imum)?(?:\\s+of)?)\\s+${n}${unit}|\\b${n}${unit}\\s+(?:or\\s+(?:less|shorter|fewer)|max)`)))) return `2-${num(m[1] || m[2])}`;
  if ((m = low.match(new RegExp(`\\b${n}${unit}(?!\\s+(?:old|before|after|early|ago))`)))) return String(num(m[1]));
  if (/\b(?:two|2)[\s-]+weeks?\b/.test(low)) return "12-15";
  if (/\bweek[\s-]*long\b|\b(?:a|one|1|full)[\s-]+week\b(?!\s*end)(?!\s+(?:of|before|after|in\s+\w+))/.test(low) || /\ba\s+week\s+in\b/.test(low)) return "6-8";
  if (/\bshort\s+(?:cruise|trip|one|sailing|getaway)\b|\blong\s+weekend\b/.test(low)) return "2-5";
  if (/\bweekend\b/.test(low)) return "2-4";
  return "";
}

// Who's going. {cabins, stated, note, ages}
function readParty(low) {
  const listed = readCabinList(low);
  if (listed) return {cabins: listed.cabins, stated: true, note: listed.note};
  const w = "(\\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)", num = s => NUM[s] || Number(s);
  // Ages, cut out first so "ages 5 and 8" isn't read as anything else
  let t = low, ages = [];
  t = t.replace(/\b(?:ages?|aged)\s*:?\s*(\d{1,2}(?:\s*(?:,|and|&|\/)\s*(?:and\s+)?\d{1,2})*)(?!\s*(?:night|day|adult|cabin|room))/g, (_, list) => { ages.push(...list.match(/\d+/g).map(Number)); return " "; });
  t = t.replace(/\b(\d{1,2})\s*(?:-|\s)?(?:years?|yrs?|yo|y\/o)(?:[\s-]*olds?)?\b/g, (_, a) => { ages.push(Number(a)); return " "; });
  t = t.replace(/\(\s*(\d{1,2}(?:\s*(?:,|and|&)\s*\d{1,2})*)\s*\)/g, (_, list) => { const a = list.match(/\d+/g).map(Number); if (a.every(x => x < 18)) ages.push(...a); return " "; });
  t = t.replace(/\b(kids?|child(?:ren)?)\s*:?\s*(\d{1,2}(?:\s*(?:,|and|&)\s*\d{1,2})+)(?!\s*(?:night|day|adult|cabin|room))/g, (_, k, list) => { ages.push(...list.match(/\d+/g).map(Number)); return k; });
  let kids = 0, adults = 0, said = false, m;
  if ((m = t.match(new RegExp(`\\b${w}\\s+(?:(?!nights?|days?|adults?|cabins?|rooms?)\\w+\\s+)?(?:kids?|child(?:ren)?|toddlers?|babies|baby|infants?|little\\s+ones?|teens?|teenagers?|grandkids?|grandchildren|minors?)\\b`)))) kids = num(m[1]);
  const pair = low.match(/\b(\d)\s*\+\s*(\d)\b/);                       // 2+1, as in the form
  if ((m = t.match(new RegExp(`\\b${w}\\s+(?:(?!nights?|days?|cabins?|rooms?)\\w+\\s+)?(?:adults?|grown\\s?-?ups?)\\b`)))) { adults = num(m[1]); said = true; }
  else if ((m = t.match(/\b(\d|two|three|four)\s+couples\b/))) return {cabins: Array(num(m[1])).fill("2").join(", "), stated: true, note: ""};
  else if ((m = t.match(new RegExp(`\\b(?:family|party|group)\\s+of\\s+${w}\\b|\\b${w}\\s+(?:people|persons?|guests?|passengers?|pax|travell?ers|friends|of\\s+us|ppl)\\b|\\bthere(?:'s|\\s+are|\\s+will\\s+be)\\s+${w}\\s+of\\s+us\\b`)))) {
    let all = num(m[1] || m[2] || m[3]);
    if (!kids) kids = Math.min(all - 1, ages.filter(a => a < 18).length);
    if (/friends/.test(m[0]) && /\bme\s+and\b|\bmyself\s+and\b/.test(t)) all++;
    adults = Math.max(1, all - kids); said = true;
  }
  else if (pair && !/[/]/.test(pair[0])) return {cabins: `${pair[1]}+${pair[2]}`, stated: true, note: ""};
  else if (/\bcouple\b(?!\s+(?:of|more))|\bhoneymoon\b|\banniversary\b|\b(?:my\s+)?(?:husband|wife|spouse|partner|fianc[eé]+|boyfriend|girlfriend)\b|\b(?:just|for)\s+(?:the\s+)?(?:two|2)\b(?!\s*(?:-|nights?|days?|cabins?|rooms?|weeks?|adults?|kids?|people|\d))/.test(t)) {
    adults = 2; said = true;
    if (/\bmy\s+parents\b|\bher\s+parents\b|\bhis\s+parents\b|\bin-?laws\b/.test(t)) adults = 4;
  }
  else if (/\bsolo\b|\bjust\s+me\b|\bby\s+myself\b|\btravell?ing\s+alone\b|\bfor\s+one\b|\bfor\s+myself\b|\bsingle\s+(?:traveler|cabin|person)\b/.test(t)) { adults = 1; said = true; }
  else {
    const rel = new Set([...t.matchAll(/\bmy\s+(?:\w+\s+)?(mom|mother|dad|father|sister|brother|friend|cousin|aunt|uncle|grandma|grandmother|grandpa|grandfather|roommate|son|daughter)\b/g)].map(x => x[1]));
    if (/\bmy\s+parents\b/.test(t)) { rel.add("p1"); rel.add("p2"); }
    if (rel.size) { adults = 1 + rel.size; said = true; if (!kids && /\bmy\s+(?:\w+\s+)?(?:son|daughter)\b/.test(t) && ages.length && ages.every(a => a < 13)) { kids = ages.length; adults = Math.max(1, adults - kids); } }
  }
  const young = ages.filter(a => a < 13).length, grown = ages.filter(a => a >= 13).length;
  if (!kids && young) kids = young;
  let note = "";
  if (kids && ages.length === kids && grown) { kids -= grown; adults = (adults || 2) + grown; note = `Anyone 13 or up is counted as an adult.`; }
  else if (kids && !ages.length) note = `No ages given: counting ${kids === 1 ? "the child" : "the kids"} as 12 or under.`;
  if (kids && !adults) { adults = 2; note = (note + " Adults not stated: using 2.").trim(); }
  if (!adults) {
    if ((m = low.match(/(\d)\s*(?:per|in a|in each|to a|each)\s*(?:cabin|room|stateroom)/))) return {cabins: m[1], stated: true, note: ""};
    adults = 2;
  }
  const rooms = (low.match(new RegExp(`\\b${w}\\s+(?:\\w+\\s+)?(?:cabins|rooms|staterooms|balconies|interiors|suites)\\b`)) || [])[1];
  const count = rooms ? num(rooms) : 1, all = adults + kids;
  if (!said && !kids) return {cabins: count > 1 && count <= 10 ? Array(count).fill("2").join(", ") : "2", stated: false, note: ""};
  if (count > 1 && count <= 10 && all <= 4 && /\b(?:adults?|kids?|child(?:ren)?|people|guests)\s+(?:in\s+)?each\b|\beach\s+(?:with|for|has|having)\b/.test(low)) return {cabins: Array(count).fill(`${adults}${kids ? "+" + kids : ""}`).join(", "), stated: true, note};
  if (count > 1 && count <= adults && all <= count * 4) {
    const out = [];
    let a = adults, k = kids;
    for (let i = 0; i < count; i++) { const left = count - i, size = Math.ceil((a + k) / left), ca = Math.ceil(a / left), ck = Math.min(k, size - ca); out.push(`${ca}${ck ? "+" + ck : ""}`); a -= ca; k -= ck; }
    return {cabins: out.join(", "), stated: true, note: `${note} Check who rooms with whom.`.trim()};
  }
  if (all > 4) {
    const cabins = splitParty(adults, kids);
    return {cabins: cabins || "2", stated: true, note: cabins ? `${note} ${all} guests split into cabins of 4 or fewer. Check who rooms with whom.`.trim() : `${all} guests won't fit 4 to a cabin with an adult in each. Enter the cabins by hand.`};
  }
  return {cabins: `${adults}${kids ? "+" + kids : ""}`, stated: true, note};
}

// "Under 5000 total", "$2,500 pp max", "budget of 4k", "3000-5000". {max, each, tips, text}, or null. each: per person rather than for the
// room. A price without $, "k" or a word like budget beside it isn't one.
const AMOUNT = "(\\$)?\\s*(\\d{1,3}(?:,\\d{3})+|\\d+(?:\\.\\d+)?)\\s*(k|grand)?(?![\\d,/]*\\d)\\b";
function readBudget(low) {
  const cash = (sign, n, k) => ({sign, k, v: Number(n.replace(/,/g, "")) * (k ? 1000 : 1)}), not = "(?!\\s*(?:-\\s*)?(?:nights?|nts?|days?|weeks?|people|persons|ppl|guests|adults|kids|cabins|rooms)\\b)";
  const least = "(?:under|below|less\\s+than|lower\\s+than|cheaper\\s+than|max(?:imum)?(?:\\s+(?:of|is|price|budget))?\\s*:?|up\\s+to|(?:no|not|nothing)\\s+(?:more\\s+than|over|above)|at\\s+most|within|capped\\s+at|(?:cap|limit)\\s+(?:of|is|at)|budget(?:\\s+(?:is|of|for\\s+(?:this|it)|around|about|max|under|up\\s+to))*\\s*[:=]?|spend(?:ing)?(?:\\s+(?:up\\s+to|about|around|over|more\\s+than))?|price\\s+(?:limit|cap)\\s*(?:of|is|:)?)";
  const year = c => !c.sign && !c.k && c.v >= 2020 && c.v <= 2040, real = c => c.v >= 200 && !year(c);
  let hit = null, m;
  const use = (m, c) => { if (!hit && real(c)) hit = {c, at: m.index, end: m.index + m[0].length}; };
  if ((m = low.match(new RegExp(`(between\\s+|budget[^\\d$]{0,20})?${AMOUNT}\\s*(?:-|–|to|and)\\s*${AMOUNT}${not}`))) && (m[1] || m[2] || m[4] || m[5] || m[7])) use(m, cash(m[5], m[6], m[7]));
  for (m of low.matchAll(new RegExp(`\\b${least}\\s*${AMOUNT}${not}`, "g"))) use(m, cash(m[1], m[2], m[3]));
  for (m of low.matchAll(new RegExp(`${AMOUNT}\\s*(?:dollars|usd|bucks)?\\s*(?:(?:pp|p/p|each|per\\s+(?:person|guest|room|cabin)|a\\s+person)\\s*)?(?:(?:in\\s+)?total\\s+)?(?:or\\s+(?:less|under|below)|and\\s+under|max(?:imum)?|budget|tops|limit|total|all[\\s-]in)\\b`, "g"))) use(m, cash(m[1], m[2], m[3]));
  if (!hit) return null;
  const tail = low.slice(hit.end).split(/[.;\n]/)[0].slice(0, 45), near = low.slice(Math.max(0, hit.at - 20), hit.end) + tail;
  return {max: hit.c.v, each: /\bpp\b|p\/p|\bper\s+(?:person|guest|adult|head)\b|\beach\b(?!\s+(?:room|cabin))|\ba\s+(?:person|head)\b|\/\s*(?:person|guest|pp)\b/.test(near),
    tips: (/\b(?:gratuit\w*|tips)\b/.test(low) && !/\b(?:plus|exclud\w*|without|before|no|not\s+(?:including|counting))\s[^.\n]{0,25}\b(?:gratuit|tips)/.test(low)) || /\ball[\s-]in(?:clusive)?\b/.test(low),
    text: low.slice(hit.at, hit.end)};
}
// The form's box: "5000", "$2,500 per person"
function parseBudget(text) {
  if (!text.trim()) return null;
  const m = text.toLowerCase().match(new RegExp(AMOUNT));
  return m ? {max: Number(m[2].replace(/,/g, "")) * (m[3] ? 1000 : 1), each: /\bpp\b|person|guest|each|head/.test(text.toLowerCase())} : {error: `Max price "${text.trim()}" should look like 5000 or 2500 per person.`};
}
const budgetText = b => `${money0(b.max)} ${b.each ? "per person" : "per room"}`;

function readRooms(low, budget) {
  if (/\b(?:all|every|each)\s+(?:room|cabin|stateroom)?\s*(?:types?|categor(?:y|ies)|options?)\b|\beach\s+type\b/.test(low)) return ["Interior", "Oceanview", "Balcony", "Suite"];
  const no = re => new RegExp(`\\b(?:no|not|don'?t\\s+want|without|avoid|except)\\s+(?:an?\\s+|the\\s+)?(?:${re.source})`).test(low), out = [];
  const kinds = [["Interior", /interiors?|inside(?!\s+(?:the|of))|studios?\b/], ["Oceanview", /ocean\s?-?views?(?!\s+balc)|window(?:s)?\b/], ["Balcony", /balcon(?:y|ies)|\bbalc\b|verandas?h?|concierge\s+class|aqua\s?class/], ["Suite", /suites?|\bhaven\b|penthouses?|neptune/]];
  for (const [name, re] of kinds) if (re.test(low) && !no(re)) out.push(name);
  if (/mini\s?-?suite/.test(low) && !out.includes("Suite")) out.push("Suite");
  if (!out.length && !budget && /\bcheapest\b|\blowest\s+price\b/.test(low) && /\bany\s+(?:room|cabin)\b|\bcheapest\s+(?:room|cabin|option)\b/.test(low)) out.push("Interior");
  return out;
}

function readShips(text) {
  const ours = [], theirs = [];
  for (const [line, prefix, fleet] of FLEETS) for (const [code, name] of Object.entries(fleet)) {
    const re = new RegExp(`\\b${name}\\b`, "gi");
    // "Caribbean Princess" is a ship; "Royal Caribbean, Princess or Carnival" isn't. Rotterdam is also a port.
    if (!re.test(name === "Caribbean Princess" ? text.replace(/royal\s+caribbean/gi, "") : text) || (name === "Rotterdam" && /\b(?:from|to|in|of)\s+rotterdam\b/i.test(text))) continue;
    ours.push({name, code: prefix + code, line});
    text = text.replace(re, " ");
  }
  for (const [re, line] of NOT_OURS) text = text.replace(new RegExp(re.source, "gi"), m => { theirs.push({name: m.replace(/\b\w/g, c => c.toUpperCase()), line}); return " "; });
  // "NCL Prima" or "Norwegian Aqua or Luna": a ship's short name counts once its line is named and Royal Caribbean isn't
  const said = text.toLowerCase(), named = l => LINES[l].re.test(said) || ours.some(s => s.line === l);
  if (!LINES.RCCL.re.test(said)) for (const [line, prefix, fleet] of FLEETS) if (named(line)) for (const [code, name] of Object.entries(fleet)) {
    const short = name.replace(/^(?:Carnival|Celebrity|Norwegian|Seabourn) | Princess$/, "");
    if (short === name || /^(?:Caribbean|Island|Grand)$/.test(short) || !new RegExp(`\\b${short}\\b(?!\\s+(?:Island|Lauderdale))`).test(line === "CARNIVAL" ? text.replace(/cape\s+liberty/gi, "") : text)) continue;
    ours.push({name, code: prefix + code, line});
    text = text.replace(new RegExp(`\\b${short}\\b`, "g"), " ");
  }
  text = text.replace(/cape\s+liberty/gi, " ");                         // a port, not the Liberty
  const rc = !Object.entries(LINES).some(([k, l]) => k !== "RCCL" && l.re.test(text.toLowerCase())) || LINES.RCCL.re.test(text.toLowerCase());
  for (const [code, name] of Object.entries(SHIPS)) {
    const full = new RegExp(`\\b${name}(?:\\s+of\\s+the\\s+seas)\\b`, "i").test(text);
    const alone = DISTINCT.includes(name) ? new RegExp(`\\b${name}\\b`, "i").test(text) && (name !== "Adventure" || /\bAdventure\b/.test(text) || /\b(?:on|the)\s+adventure\b/.test(text))
      : new RegExp(`\\b${name}\\b`).test(text) || new RegExp(`\\b(?:on|aboard|ship|the|about)\\s+(?:the\\s+)?${name}\\b(?!\\s+(?:of(?!\\s+the\\s+seas)|to|that))|\\b${name}\\s+(?:in\\s+)?(?:\\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\b)`, "i").test(text);
    if (full || (rc && alone)) ours.push({name: `${name} of the Seas`, code, line: "RCCL"});
  }
  return {ours, theirs};
}

function readOnce(message, today) {
  const text = fixSpelling(message.replace(/[’‘]/g, "'").replace(/[“”]/g, '"'));
  const {ours, theirs} = readShips(text);
  // Ship names go, so "Carnival Miami" or "Norwegian Sky" can't be read as something else
  let plain = text;
  for (const s of [...ours, ...theirs]) plain = plain.replace(new RegExp(`\\b${s.name}\\b`, "gi"), " ");
  let low = plain.toLowerCase().replace(/[ \t]+/g, " ");
  const budget = readBudget(low);
  if (budget) low = low.replace(budget.text, " ");       // so 5000 can't be read as anything else
  // A line named, or given away by a ship. "not Carnival" doesn't count.
  const lines = new Set([...ours, ...theirs].map(s => s.line));
  for (const [k, l] of Object.entries(LINES)) {
    const m = low.match(l.re);
    if (m && !/\b(?:not|no|except|besides|avoid|don'?t\s+(?:like|want))\s+(?:the\s+|on\s+)?$/.test(low.slice(0, m.index))) lines.add(k);
  }
  // "to Barbados" is a stop, "from Barbados" or just "Barbados" is where it leaves. Flying or driving to a port means leaving from it.
  const ports = [], stops = [], leave = /\b(?:from|out\s+of|leav(?:e|es|ing)(?:\s+(?:from|out\s+of))?|depart(?:s|ing|ure)?(?:\s+from)?|sail(?:s|ing)?\s+(?:from|out\s+of)|port\s*:?)\s+(?:the\s+)?(?:port\s+of\s+)?$/;
  for (const p of HOME) for (const m of low.matchAll(new RegExp(p.re.source, "g"))) {
    const before = low.slice(0, m.index);
    const stop = /\b(?:to|visit(?:s|ing)?|see(?:ing)?|stops?\s+(?:in|at)|stopping\s+(?:in|at)|goes\s+to|going\s+to|includ(?:es|ing))\s+(?:the\s+)?$/.test(before) && !/\b(?:fly(?:ing)?|drive|driving|close|closest|near|next|get(?:ting)?|travel(?:ing)?)\s+(?:\w+\s+)?to\s+(?:the\s+)?$/.test(before);
    const away = ["St. Maarten", "Aruba", "Halifax", "Tahiti"].includes(p.name) && !leave.test(before) && ports.length;
    const list = stop || away ? stops : ports;
    if (!list.includes(p.name)) list.push(p.name);
  }
  for (const [re, names] of STATES) { const m = low.match(re); if (m && !ports.length && (leave.test(low.slice(0, m.index)) || /florida|texas|california/.test(m[0]) && !/\b(?:live|resident|residents|lives|living)\b/.test(low.slice(Math.max(0, m.index - 25), m.index + 30)))) ports.push(...names); }
  if (ports.includes("Cape Liberty") && ports.includes("New York")) ports.splice(ports.indexOf("New York"), 1);
  const region = (REGIONS.find(([, re]) => re.test(low)) || [""])[0];
  const when = readDates(low, today), party = readParty(low);
  return {lines: [...lines], anyLine: /\bany\s+(?:cruise\s+)?line\b|\ball\s+(?:cruise\s+)?lines\b|\bwhichever\s+line\b/.test(low), ships: ours, theirs, ports, stops: stops.filter(s => !ports.includes(s)), region,
    start: when.start || "", end: when.end || "", year: when.year || 0, nights: readNights(low), cabins: party.cabins, partyStated: party.stated, partyNote: party.note, rooms: readRooms(low, budget), budget,
    military: /\bmilitary\b|\bveterans?\b|\bactive\s+duty\b/.test(low) && !/\b(?:not|no|isn'?t)\s+(?:in\s+the\s+)?(?:military|veteran)/.test(low),
    noShip: /(?:don'?t|do\s+not|not\s+sure|unsure|no\s+idea|unknown|any)\b[^.\n]{0,25}\bship\b/.test(low), military_: /\bmilitary\b|\bveteran/.test(low)};
}

// The whole message, then anything after "actually" or "make it" on top: the later word wins.
function readMessage(message, today = new Date()) {
  const parts = message.split(/\b(?:actually|scratch\s+that|correction|make\s+(?:it|that)|change\s+(?:it|that)\s+to|on\s+second\s+thought)\b[,:]?/i);
  const m = readOnce(parts[0], today);
  for (const later of parts.slice(1)) {
    const n = readOnce(later, today);
    if (n.start) { m.start = n.start; m.end = n.end; }
    for (const k of ["ports", "rooms", "ships", "lines", "stops"]) if (n[k].length) m[k] = n[k];
    if (n.ships.length) m.lines = n.lines;
    for (const k of ["nights", "region", "budget"]) if (n[k]) m[k] = n[k];
    if (n.partyStated) { m.cabins = n.cabins; m.partyStated = true; m.partyNote = n.partyNote; }
    if (n.military_) m.military = n.military;
  }
  return m;
}

const shortDate = s => new Date(s + "T12:00:00").toLocaleDateString("en-US", {month: "short", day: "numeric"});
function windowText(start, end) {
  if (!start) return "";
  const y = s => s.slice(0, 4), [ys, ms, ds] = start.split("-").map(Number);
  if (!end || end === start) return `${shortDate(start)}, ${y(start)}`;
  if (start.slice(0, 7) === end.slice(0, 7) && ds === 1 && Number(end.slice(8)) === lastDay(ys, ms)) return new Date(ys, ms - 1, 1).toLocaleDateString("en-US", {month: "long", year: "numeric"});
  return `${shortDate(start)}${y(start) === y(end) ? "" : ", " + y(start)} to ${shortDate(end)}, ${y(end)}`;
}

// Builds the Word quote: the letterhead template plus a body written here. No network and no outside library.
// Prices come from the same picks as the text quote, in quote-logic.js.
const xmlEscape = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const cents = n => "$" + n.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2});

function para(text, o = {}) {
  const pPr = `<w:pPr>${o.keepNext ? "<w:keepNext/>" : ""}${o.bullet ? '<w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="6"/></w:numPr>' : ""}` +
    `${o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>` : ""}<w:spacing w:before="${o.before || 0}" w:after="${o.after || 0}" w:line="240" w:lineRule="auto"/>` +
    `${o.center ? '<w:jc w:val="center"/>' : ""}</w:pPr>`;
  const rPr = (o.bold ? "<w:b/>" : "") + (o.size ? `<w:sz w:val="${o.size}"/>` : "");
  return `<w:p>${pPr}${(o.runs || [[text, rPr]]).map(([t, r]) => `<w:r>${r ? `<w:rPr>${r}</w:rPr>` : ""}<w:t xml:space="preserve">${xmlEscape(t)}</w:t></w:r>`).join("")}</w:p>`;
}

// One sailing's table: each ticked room type, then every kind of room the page lists for it, cheapest first, as room totals.
const ROOM_COLUMNS = [5160, 2400, 1800];
const SOFT_BORDERS = "<w:tblBorders>" + ["top", "bottom", "insideH"].map(s => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`).join("") + "</w:tblBorders>";
const DOC_TYPES = [["Interior", "INTERIOR"], ["Oceanview", "OUTSIDE"], ["Balcony", "BALCONY"], ["Suite", "DELUXE"]];

function roomCell(text, width, o = {}) {
  const shade = o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>` : "";
  const span = o.span ? `<w:gridSpan w:val="${o.span}"/>` : "";
  const p = para(text, {keepNext: !!o.keepNext, bold: o.bold, size: o.size || 20}).replace("</w:pPr>", o.right ? '<w:jc w:val="right"/></w:pPr>' : "</w:pPr>");
  return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${span}${shade}<w:vAlign w:val="center"/></w:tcPr>${p}</w:tc>`;
}

// Which rooms to list under one type (connecting staterooms left out), per Justin's rules:
// Interior: cheapest GTY, the basic Interior room selection, and other kinds only if cheaper than that basic room.
// Balcony on neighborhood ships: Neighborhood GTY (or its cheapest selection if no GTY), Ocean View GTY, Ocean View selection.
// Balcony on other ships: same rule as Interior, using the basic Ocean View Balcony room.
// Oceanview and Suite: every kind the page shows, GTY and cheapest first.
function roomsOfType(reading, cabin) {
  if (reading.rates.every(r => r.lead)) return reading.rates.filter(r => r.cabin === cabin);      // the other lines' searches: one lowest price per room type
  const all = reading.rates.filter(r => r.cabin === cabin && !r.connecting && !/connect/i.test(r.name)).sort((a, b) => a.total - b.total);
  const picks = list => [...new Set(list.filter(Boolean))];
  if (cabin === "INTERIOR") {
    const selections = all.filter(r => !r.gty);
    const basic = selections.find(r => /^interior$/i.test(r.name.trim()));
    const shown = basic ? selections.filter(r => r.total <= basic.total) : selections.slice(0, 1);
    return picks([all.find(r => r.gty), ...shown]);
  }
  if (cabin === "BALCONY" && !hasNeighborhood(reading)) {
    const selections = all.filter(r => !r.gty);
    const basic = selections.find(r => /^(ocean view )?balcony$/i.test(r.name.trim()));
    return picks([all.find(r => r.gty), ...(basic ? selections.filter(r => r.total <= basic.total) : selections.slice(0, 1))]);
  }
  if (cabin === "BALCONY") {
    const neighborhoodGty = pickRate(all, cabin, true, true);
    return picks([neighborhoodGty || pickRate(all, cabin, true, false), pickRate(all, cabin, false, true), pickRate(all, cabin, false, false)]);
  }
  return picks([all.find(r => r.gty), ...all]);
}

function roomTotal(reading, rate, opts) {
  const guests = reading.adults + reading.children;
  return rate.total + (opts.gratuities && reading.nights ? gratuityFor(rate, reading.nights, guests, reading) : 0);
}

function roomTable(reading, opts) {
  const row = cells => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`;
  const total = ROOM_COLUMNS.reduce((a, b) => a + b, 0);
  let rows = "";
  for (const [label, cabin] of DOC_TYPES) {
    if (!opts.rooms.includes(label)) continue;
    rows += row(roomCell(label, ROOM_COLUMNS[0], {bold: true, shade: "EFEFEF", keepNext: true}) + roomCell("", ROOM_COLUMNS[1], {shade: "EFEFEF", keepNext: true}) +
      roomCell("Room total", ROOM_COLUMNS[2], {bold: true, shade: "EFEFEF", right: true, size: 18, keepNext: true}));
    const list = roomsOfType(reading, cabin);
    if (!list.length) rows += row(roomCell("Not available", total, {span: 3}));
    for (const r of list) {
      rows += row(roomCell(r.lead ? r.label || label : `${r.name} (${r.code})`, ROOM_COLUMNS[0]) + roomCell(r.lead ? "Lowest price" : r.gty ? "GTY" : "Select your room", ROOM_COLUMNS[1], {size: 18}) +
        roomCell(cents(roomTotal(reading, r, opts)), ROOM_COLUMNS[2], {right: true}));
    }
  }
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:jc w:val="center"/>${SOFT_BORDERS}<w:tblLayout w:type="fixed"/>` +
    `<w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${ROOM_COLUMNS.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>`;
}

function sailingHeading(r) {
  const parts = [shipName(r.shipCode, r.shipName)];
  const nights = r.nights ? `${r.nights} Night` : "";
  const trip = [nights, r.itineraryName].filter(Boolean).join(", ");
  if (trip) parts.push(trip);
  if (r.port) parts.push(r.port);
  parts.push(niceDate(r.sailDate));
  return parts.join(" – ");
}

// Royal Caribbean's published policy for reservations created on or after Oct 11, 2026, read from royalcaribbean.com/faq
// (booking-cancellation-refund-policy, final-payment-schedule-policy) on the date below. Re-check it and update this
// date when the policy changes. Exception not modeled: 10-14 night Alaska, Hawaii, Transpacific, Panama Canal and Pacific
// Coastal sailings departing on or after Apr 11, 2028 have final payment at 120 days, not 90.
const POLICY_CHECKED = "Nov 4, 2026";
const CANCELLATION = [
  {min: 1, max: 4, label: "FOR 1 TO 4 NIGHTS CRUISES (including Holiday sailings)", rows: [
    ["75 days or more prior to the first day of the Cruise", "No charge (except for Nonrefundable Deposit amounts)"],
    ["74 to 61 days", "50% of total price"], ["60 to 31 days", "75% of total price"], ["30 days or less", "100% of total price (No refund)"]]},
  {min: 5, max: 9, label: "FOR 5 TO 9 NIGHTS CRUISES (including Holiday sailings and Cruisetours)", rows: [
    ["90 days or more prior to the first day of the Cruise", "No charge (except for Nonrefundable Deposit amounts)"],
    ["89 to 61 days", "50% of total price"], ["60 to 31 days", "75% of total price"], ["30 days or less", "100% of total price (No refund)"]]},
  {min: 10, max: Infinity, label: "FOR 10 NIGHTS OR LONGER CRUISES (including Holiday sailings and Cruisetours)", rows: [
    ["120 days or more prior to the first day of the Cruise", "No charge (except for Nonrefundable Deposit amounts)"],
    ["119 to 61 days", "50% of total price"], ["60 to 31 days", "75% of total price"], ["30 days or less", "100% of total price (No refund)"]]},
];
const FINAL_PAYMENT = [{min: 1, max: 4, days: 75, label: "1 to 4 night cruises"}, {min: 5, max: 14, days: 90, label: "5 to 14 night cruises"},
                       {min: 15, max: Infinity, days: 120, label: "15 night or longer cruises"}];

function finalPaymentSentence(nightsList) {
  const used = FINAL_PAYMENT.filter(f => nightsList.some(n => n >= f.min && n <= f.max));
  if (!used.length) return "";
  if (used.length === 1) return `Final payment is due ${used[0].days} days before sailing.`;
  return `Final payment is due ${used.map(f => `${f.days} days before sailing for ${f.label}`).join(", ")}.`;
}

function policyTable(section) {
  const small = 16, border = '<w:tblBorders>' + ["top", "left", "bottom", "right", "insideH", "insideV"].map(s => `<w:${s} w:val="single" w:sz="6" w:space="0" w:color="000000"/>`).join("") + "</w:tblBorders>";
  const c = (t, bold) => `<w:tc><w:tcPr><w:tcW w:w="4680" w:type="dxa"/></w:tcPr>${para(t, {bold, size: small})}</w:tc>`;
  const rows = [["IF CANCELLATION IS MADE", "CANCELLATION CHARGE"], ...section.rows];
  return para(section.label, {bold: true, size: small, before: 60, after: 20, keepNext: true}) +
    `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/>${border}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="4680"/><w:gridCol w:w="4680"/></w:tblGrid>` +
    rows.map((r, i) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${c(r[0], i === 0)}${c(r[1], i === 0)}</w:tr>`).join("") + "</w:tbl>";
}

// Justin's closing paragraph, with the final-payment days matching these sailings, then each cancellation table they need.
function policySection(readings, allNrd) {
  const nights = [...new Set(readings.map(r => r.nights).filter(Boolean))];
  const text = [
    allNrd ? "" : "Some of the pricings above are REFUNDABLE deposit, based on booking class.",
    "Information on refundable/non-refundable will be provided on request.",
    "All sailings can have REFUNDABLE deposit for higher cost, based on availability.",
    finalPaymentSentence(nights),
    "In the event of a change to Ship or Sail Date, Royal Caribbean charges a $100/person fee.",
    "In the event of cancellation, the standard Royal Caribbean cancellation policy will be in effect, listed below.",
    "Ships Afloat Travel does not charge fees for any reason.",
  ].filter(Boolean).join(" ");
  const tables = CANCELLATION.filter(s => nights.some(n => n >= s.min && n <= s.max));
  return para(text, {size: 16, before: 140, after: 30}) + tables.map(policyTable).join("") +
    para(`Royal Caribbean policy as of ${POLICY_CHECKED}.`, {size: 14, before: 30});
}

// The other lines' own rules aren't written out here, so the document doesn't quote any
function otherPolicies(lines, alone) {
  if (!lines.length) return "";
  const names = lines.map(l => GRATUITY[l].name).join(" and ");
  return para(`For ${names}, deposit, final payment, change and cancellation terms are the cruise line's own and will be provided on request.` +
    (alone ? " Ships Afloat Travel does not charge fees for any reason." : ""), {size: 16, before: 140, after: 30});
}

// How much gratuities change each room, stated once at the top. It depends on guests and nights, and suites pay a higher rate.
function gratuityNote(readings, opts) {
  const standard = {cabin: "INTERIOR"}, suite = {cabin: "DELUXE"};
  const trips = new Map();
  for (const r of readings) {
    if (r.nights) trips.set(`${r.adults + r.children}|${r.nights}`, [r.adults + r.children, r.nights]);
  }
  if (!trips.size) return "";
  const hasSuites = opts.rooms.includes("Suite"), hasOthers = opts.rooms.some(t => t !== "Suite");
  const base = (guests, nights) => cents(gratuityFor(hasOthers ? standard : suite, nights, guests));
  const suites = (guests, nights) => cents(gratuityFor(suite, nights, guests));
  const both = hasOthers && hasSuites;
  const list = [...trips.values()];
  const direction = opts.gratuities ? "less" : "more";
  const lead = opts.gratuities ? "Without gratuities, each room would be" : "With gratuities, each room would be";
  if (list.length === 1) {
    const [g, n] = list[0];
    return `${lead} ${base(g, n)} ${direction}${both ? ` (${suites(g, n)} ${direction} for suites)` : ""}.`;
  }
  list.sort((x, y) => x[1] - y[1] || x[0] - y[0]);
  return `${lead} ${direction}: ` + list.map(([g, n]) =>
    `${base(g, n)}${both ? ` (${suites(g, n)} for suites)` : ""} for ${plural(g, "guest")} on ${plural(n, "night")}`).join("; ") + ".";
}

// A sailing's heading, linked to its public page. links collects the addresses for the document's relationships file.
function headingWithLink(reading, opts, links) {
  const url = sailingUrl(reading, opts.paths);
  links.push(url);
  const run = `<w:r><w:rPr><w:b/><w:color w:val="0563C1"/><w:sz w:val="21"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${xmlEscape(sailingHeading(reading))}</w:t></w:r>`;
  return `<w:p><w:pPr><w:keepNext/><w:spacing w:before="140" w:after="0" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr><w:hyperlink r:id="rIdSailing${links.length}" w:history="1">${run}</w:hyperlink></w:p>`;
}

// The simple "other options" table: sailing (linked), nights and port, starting price.
function otherOptionsSection(rows, links) {
  if (!rows || !rows.length) return "";
  const widths = [4560, 2880, 1920];
  const cellXml = (inner, w, shade) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${shade ? '<w:shd w:val="clear" w:color="auto" w:fill="EFEFEF"/>' : ""}<w:vAlign w:val="center"/></w:tcPr>${inner}</w:tc>`;
  const plain = (t, o = {}) => para(t, {size: 18, ...o});
  const header = ["Sailing", "Nights / port", "From (per person)"].map((t, i) => cellXml(plain(t, {bold: true, keepNext: true}), widths[i], true)).join("");
  const body = rows.map(r => {
    links.push(r.url);
    const name = `${shipName(r.shipCode)} – ${niceDate(r.sailDate)}`;
    const linked = `<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr><w:hyperlink r:id="rIdSailing${links.length}" w:history="1"><w:r><w:rPr><w:color w:val="0563C1"/><w:sz w:val="18"/><w:u w:val="single"/></w:rPr><w:t xml:space="preserve">${xmlEscape(name)}</w:t></w:r></w:hyperlink></w:p>`;
    const where = [r.nights ? `${r.nights} nights` : "", r.port].filter(Boolean).join(" from ");
    return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cellXml(linked, widths[0])}${cellXml(plain(where), widths[1])}${cellXml(plain(r.price || "Not shown"), widths[2])}</w:tr>`;
  }).join("");
  return para("Other Options Nearby", {bold: true, center: true, before: 160, keepNext: true, size: 21}) +
    para("Starting prices are per person for 2 guests, with taxes and fees. Gratuities are not included.", {center: true, size: 16, after: 30, keepNext: true}) +
    `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:jc w:val="center"/>${SOFT_BORDERS}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map(w => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid><w:tr><w:trPr><w:cantSplit/></w:trPr>${header}</w:tr>${body}</w:tbl>`;
}

function documentBody(readings, opts, title, today = new Date(), links = []) {
  const sailings = new Map();
  for (const r of sortReadings(readings)) {
    const key = r.shipCode + r.sailDate + (r.line ? r.packageCode : "");
    if (!sailings.has(key)) sailings.set(key, []);
    sailings.get(key).push(r);
  }
  const nrd = [], blocks = [], royal = readings.filter(r => !r.line), others = [...new Set(readings.map(r => r.line).filter(Boolean))];
  for (const group of sailings.values()) {
    const first = group[0];
    for (const r of group) for (const [label, cabin] of DOC_TYPES) {
      if (opts.rooms.includes(label)) roomsOfType(r, cabin).forEach(x => x.lead || nrd.push(x.nrd));
    }
    let block = headingWithLink(first, opts, links);
    const oneParty = group.length === 1 ? `Priced for ${partyLabel(first.adults, first.children)}` : "";
    const portsText = first.portsOfCall && first.portsOfCall.length ? first.portsOfCall.join(" • ") : "";
    if (portsText || oneParty) {
      const runs = [];
      if (portsText) runs.push(["Ports of Call: ", '<w:b/><w:sz w:val="18"/>'], [portsText, '<w:sz w:val="18"/>']);
      if (oneParty) runs.push([portsText ? ` • ${oneParty}` : oneParty, '<w:b/><w:sz w:val="18"/>']);
      block += para("", {center: true, before: 10, after: 30, keepNext: true, runs});
    }
    for (const r of group) {
      if (!oneParty) block += para(`Priced for ${partyLabel(r.adults, r.children)}`, {bold: true, size: 18, before: 30, after: 10, keepNext: true});
      block += roomTable(r, opts);
    }
    blocks.push(block);
  }
  const notes = [opts.gratuities
    ? "Prices are the total for the whole room and include taxes, fees and gratuities."
    : "Prices are the total for the whole room and include taxes and fees. Gratuities are not included.", (others.length && royal.length ? "Royal Caribbean: " : "") + gratuityNote(royal, opts),
    ...others.map(l => gratuityText(l).replace(":", " gratuities:")), "Insurance is not included.",
    royal.length ? "GTY means Royal Caribbean assigns your room. Select your room lets you choose your own." : ""];
  if (nrd.length && nrd.every(Boolean)) notes.push("Rates are non-refundable deposit rates.");
  else if (nrd.some(Boolean)) notes.push("Some rates are non-refundable deposit rates. Ask for details.");
  notes.push(`Prices as of ${niceDate(today.toLocaleDateString("en-CA"))} and can change until booked.`);
  return para(title, {bold: true, center: true, after: 40, size: 26}) + para("Room Prices:", {bold: true, keepNext: true, size: 20}) +
    notes.filter(Boolean).map(n => para(n, {bullet: true, size: 19})).join("") + blocks.join("") +
    otherOptionsSection(opts.others, links) +
    (royal.length ? policySection(royal, nrd.length > 0 && nrd.every(Boolean)) : "") + otherPolicies(others, !royal.length);
}

// --- Minimal .zip writer (stored, not compressed); Word reads these fine. ---
const CRC = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xFFFFFFFF; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

function zipFiles(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const u16 = n => [n & 255, (n >>> 8) & 255], u32 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
  const common = (crc, size, nameLen) => [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(33), ...u32(crc), ...u32(size), ...u32(size), ...u16(nameLen), ...u16(0)];
  for (const [name, data] of files) {
    const nameBytes = enc.encode(name), crc = crc32(data);
    const local = Uint8Array.from([...u32(0x04034b50), ...common(crc, data.length, nameBytes.length)]);
    central.push(Uint8Array.from([...u32(0x02014b50), ...u16(20), ...common(crc, data.length, nameBytes.length), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset)]), nameBytes);
    parts.push(local, nameBytes, data);
    offset += local.length + nameBytes.length + data.length;
  }
  const size = central.reduce((n, p) => n + p.length, 0);
  const end = Uint8Array.from([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(size), ...u32(offset), ...u16(0)]);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of all) { out.set(p, at); at += p.length; }
  return out;
}

// template is the parsed docx-template.json: {wrap, files: {path: base64}}. Content types first, as Word writes it.
function docxFiles(template, readings, opts, title, today) {
  const enc = new TextEncoder(), wrap = template.wrap;
  const files = Object.entries(template.files).map(([n, b64]) => [n, Uint8Array.from(atob(b64), c => c.charCodeAt(0))]);
  const links = [];
  files.push(["word/document.xml", enc.encode(wrap.head + documentBody(readings, opts, title, today, links) + wrap.sect + wrap.tail)]);
  const rels = files.find(f => f[0] === "word/_rels/document.xml.rels");
  const extra = links.map((url, i) => `<Relationship Id="rIdSailing${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlEscape(url)}" TargetMode="External"/>`).join("");
  rels[1] = enc.encode(new TextDecoder().decode(rels[1]).replace("</Relationships>", extra + "</Relationships>"));
  files.sort((a, b) => (a[0] === "[Content_Types].xml" ? -1 : b[0] === "[Content_Types].xml" ? 1 : 0));
  return files;
}
const buildDocx = (...args) => zipFiles(docxFiles(...args));

if (typeof module !== "undefined") module.exports = {finalPaymentSentence, policySection, buildDocx, documentBody, otherOptionsSection, zipFiles, crc32, roomsOfType, roomTotal, gratuityNote, sailingHeading, xmlEscape};

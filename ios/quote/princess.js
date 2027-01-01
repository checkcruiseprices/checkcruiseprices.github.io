// Princess: reads every category's price from the room-type page you open. One page is enough: no clicks. The sailing comes
// from the page's own storage, and the prices from princess-state.js, which reads what the page has already loaded.
// Prices are for the whole room with taxes & fees, for the party and the currency the page shows. The tracker's side is
// princess.py. No requests of its own, and no cabin is ever selected.
//
// The tracker's links end in a note to this file, which the site ignores:
//   #ccp=CAD                          this booking is in Canadian dollars
//   #ccp=CAD_EX_2027-05-11_2          ... and only its ship, date and guests are known: find the voyage, open its room types
// Princess's site can show US or Canadian dollars. It keeps the choice in this tab's storage, so this changes it there and
// loads the page once more. Other tabs are left alone.

const PCL_KEY = "pcl-ube-search-US-", PCL_NOTE = "ccp-note";
const PCL_PATIENCE = 8;          // looks (1.5 seconds each) at a page whose full price list doesn't show up, before settling for less
let pclLooks = 0;

function pclStored(store, name) {
  try { const o = JSON.parse(store.getItem(PCL_KEY + name)); return o && o.value !== undefined ? o.value : o; } catch (e) { return null; }
}

function pclAsk(question) {      // princess-state.js, in the page's own world
  return new Promise(resolve => {
    const id = Math.random().toString(36).slice(2);
    const done = out => { window.removeEventListener("message", on); resolve(out); };
    const on = e => { if (e.source === window && e.data && e.data.ccp === "princess-state" && e.data.id === id) done(e.data); };
    window.addEventListener("message", on);
    window.postMessage({ccp: "read-princess", id, ...question}, location.origin);
    setTimeout(() => done({error: "no answer from the page"}), 1000);
  });
}

// The link's note, kept for this tab because the site can drop it from the address
function pclNote() {
  const m = /#ccp=([A-Z]{3})(?:_([A-Z]{2})_(\d{4}-\d\d-\d\d)_(\d))?$/.exec(location.hash);
  if (m) {
    const old = JSON.parse(sessionStorage.getItem(PCL_NOTE) || "{}");
    if (old.hash !== location.hash) sessionStorage.setItem(PCL_NOTE, JSON.stringify({hash: location.hash, cur: m[1], ship: m[2], sail: m[3], guests: m[4], tries: 0}));
  }
  return JSON.parse(sessionStorage.getItem(PCL_NOTE) || "{}");
}

// On the search page: the voyage for the ship and date in the link. The shortest is the plain voyage; longer ones (N714A)
// are that one combined with the next.
async function pclFind(note) {
  const r = await pclAsk({ship: note.ship});
  if (r.error) return ++pclLooks > 40 ? {error: "the list of sailings didn't load. Reload this page (⌘R)"} : {busy: "Finding the sailing…"};
  const day = note.sail.replace(/-/g, ""), when = d => Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6, 8));
  const hits = r.voyages.filter(v => v[1] === day).sort((a, b) => a[2] - b[2] || a[0].length - b[0].length);
  if (hits.length) {
    location.replace(`/cruise-search/stateroom-type/?voyageCode=${hits[0][0]}&resType=C&guestCount=${note.guests}#ccp=${note.cur}`);
    return {busy: `Opening voyage ${hits[0][0]}…`};
  }
  const say = d => new Date(when(d)).toLocaleDateString("en-US", {timeZone: "UTC", month: "short", day: "numeric", year: "numeric"});
  const near = [...new Set(r.voyages.map(v => v[1]))].sort((a, b) => Math.abs(when(a) - when(day)) - Math.abs(when(b) - when(day))).slice(0, 2).sort();
  return {error: `no Princess cruise on this ship leaves ${say(day)}` + (near.length ? `. The closest leave ${near.map(say).join(" and ")}` : "")};
}

function pclSwitch(note, cur) {
  if (note.tries >= 2) return {error: `this booking is in ${note.cur}, but the page stays in ${cur}. Nothing was saved`};
  try {
    const a = JSON.parse(sessionStorage.getItem(PCL_KEY + "admin")), at = a.value.ube.bookingLocation;
    if (![at.primaryCurrency, at.secondaryCurrency, "USD"].includes(note.cur)) throw 0;
    at.primaryCurrency = note.cur;
    sessionStorage.setItem(PCL_KEY + "admin", JSON.stringify(a));
  } catch (e) { return {error: `couldn't switch this page to ${note.cur}. Nothing was saved`}; }
  sessionStorage.setItem(PCL_NOTE, JSON.stringify({...note, tries: note.tries + 1}));
  location.reload();
  return {busy: note.cur === "CAD" ? "Switching to Canadian dollars…" : `Switching to ${note.cur}…`};
}

async function readPrincess() {
  const note = pclNote();
  if (note.ship && /\/cruise-search\/results/.test(location.pathname)) return pclFind(note);
  if (!/\/cruise-search\/stateroom-type/.test(location.pathname)) return {wait: true};
  const s = pclStored(sessionStorage, "currentBookingSession"), cr = s && s.currentCruise, v = cr && cr.voyage;
  if (!s || !v || !v.ship || !Array.isArray(s.allAvailableMetasSubMetas)) return {wait: true};
  // the stored sailing must be the one in the address (it is replaced a moment after the page opens)
  const q = new URLSearchParams(location.search), voyage = q.get("voyageCode"), tour = q.get("tourCode");
  const id = String(s.id || ""), guests = Number(s.guestCount) || 0;
  if (voyage && id !== voyage + (tour ? "-" + tour : "")) return {wait: true};
  if (!guests || (q.get("guestCount") && Number(q.get("guestCount")) !== guests)) return {wait: true};
  const line = /Price in ([A-Z]{3}), avg\/person, (\d+) guest/.exec(document.body.innerText);      // what its prices are for
  if (!line || Number(line[2]) !== guests) return {wait: true};
  const cur = line[1];
  if (note.cur && note.cur !== cur) return pclSwitch(note, cur);

  const all = pclStored(localStorage, "categories") || {};
  const list = ((all[`${v.ship.id}_${v.ship.version}`] || {}).categories || []);    // this ship's categories: id, name, meta, subMeta
  const inType = code => list.filter(c => String(c.meta) + String(c.subMeta) === code).map(c => c.id);
  const byId = Object.fromEntries(list.map(c => [c.id, c]));
  const d8 = x => `${String(x).slice(0, 4)}-${String(x).slice(4, 6)}-${String(x).slice(6, 8)}`;
  const money = x => Math.round(x * 100) / 100;
  // The page shows a rounded average per person; each guest's own fare adds up to the exact total
  const total = f => {
    const sum = f.each.length >= guests && f.each.slice(0, guests).every(x => x > 0) ? f.each.slice(0, guests).reduce((a, b) => a + b, 0) : 0;
    return money(Math.abs(sum / guests - f.pp) <= 1 ? sum : f.pp * guests);
  };
  const st = await pclAsk({voyage: id}), cats = st.cats || {};
  const rows = [], sold = [];
  let agree = Object.keys(cats).length > 0;
  for (const m of s.allAvailableMetasSubMetas) for (const t of m.subMetas || []) {
    const gty = /GUAR$/.test(t.id), lead = t.category || {}, pp = Number(lead.averageGuestPrice || t.price) || 0;
    if (t.isSoldOut) { if (!gty) sold.push(`${t.id}=${inType(t.id).join("+")}`); continue; }
    if (!(pp > 0)) continue;
    const own = Object.entries(cats).filter(([c, x]) => x.fare && x.fare.pp === pp);
    if (!own.length) agree = false;                       // the list and the screen must be from the same moment
    rows.push({cabin: m.id, code: t.id, name: t.nameAEM || t.name, category: "T:" + t.id, guarantee: gty, room_total: money(pp * guests), per_person: pp,
      fare_code: gty || !inType(t.id).length ? "" : "cats:" + inType(t.id).join(","), refundability: ""});
  }
  if (!rows.length) return sold.length ? {error: "every room type on this page is sold out for this party"} : {wait: true};
  if (!agree && ++pclLooks < PCL_PATIENCE) return {wait: true};
  if (agree) {
    pclLooks = 0;
    for (const [c, x] of Object.entries(cats)) {
      if (!x.fare) continue;
      const extra = ["plus", "premier"].filter(k => x[k]).map(k => `${k}=${total(x[k])}`).join(",");
      rows.push({cabin: (byId[c] || {}).meta || c[0], code: "CAT", name: (byId[c] || {}).name || c, category: c, guarantee: x.gty, room_total: total(x.fare),
        per_person: money(total(x.fare) / guests), fare_code: "", refundability: extra});
    }
  }
  return {capture: {line: "PRINCESS", ship_code: v.ship.id, sail_date: d8(v.sailDate || cr.startDate), adults: guests, children: 0,
    quals: `voyage=${id},cur=${cur},nights=${Number(v.duration) || 0},page=${agree ? "all" : "type"} | soldout:${sold.join(";")}`,
    subtypes: rows}};
}

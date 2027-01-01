// Runs in the Princess page's own JavaScript context (manifest "world": "MAIN"). The room-type page already holds the price
// of every category on the sailing, and of each with Princess Plus and Princess Premier; only some of them are on screen.
// The search results page holds every sailing with its voyage number. This reads what the page has loaded and posts it to
// princess.js. No requests, no clicks.

(() => {
  const KINDS = {BESTFARE: "fare", BESTVALUE: "plus", PREMIER: "premier"};      // "Princess Standard / Plus / Premier"
  let store = null;

  function pageStore() {
    if (store) return store;
    const root = document.getElementById("__next") || document.body;
    const key = Object.keys(root).find(k => k.startsWith("__reactContainer"));
    let f = key && root[key];
    if (f && f.stateNode && f.stateNode.current) f = f.stateNode.current;
    const stack = [f];
    for (let n = 0; stack.length && n < 20000; n++) {
      const x = stack.pop(), p = x && x.memoizedProps;
      if (!x) continue;
      const s = p && (p.store || (p.value && p.value.store));
      if (s && typeof s.getState === "function") return store = s;
      if (x.sibling) stack.push(x.sibling);
      if (x.child) stack.push(x.child);
    }
    return null;
  }

  function read(voyage) {
    const s = pageStore(), p = s && s.getState().pricing;
    if (!p || p.isPricingLoading || !Array.isArray(p.data)) return {error: "the prices haven't loaded yet"};
    const cruise = p.data.flatMap(d => (d && d.cruises) || []).find(c => String(c.id) === voyage);
    if (!cruise || !cruise.pricing) return {error: "the prices haven't loaded yet"};
    const cats = {};
    for (const f of cruise.pricing.fares || []) {
      const kind = KINDS[f.fareType];
      if (!kind) continue;
      for (const c of f.categories || []) {
        const pp = Number(c.averageGuestPrice) || 0;
        if (!(pp > 0) || !/^[YGB]$/.test(c.status)) continue;                  // on sale; G = a guarantee
        const x = cats[c.id] = cats[c.id] || {gty: c.status === "G"};
        x[kind] = {pp, each: (c.guests || []).map(g => Number(g.fare) || 0)};
      }
    }
    const ship = (s.getState().stateroomLocation || {}).deckData || {}, byId = {};      // this ship's categories: BA is a Balcony (B)
    for (const c of ship.categories || []) byId[c.id] = {name: String(c.name || c.id), meta: String(c.meta || "")};
    return {cats, byId};
  }

  // Every sailing of one ship: [voyage, "20270511", days]
  function voyages(ship) {
    const s = pageStore(), c = s && (s.getState().products || {}).cruises, list = c && c.data;
    if (!Array.isArray(list) || !list.length || c.isLight) return {error: "the list of sailings hasn't loaded yet"};
    return {voyages: list.flatMap(p => p.cruises || []).filter(x => x.voyage && x.voyage.ship && x.voyage.ship.id === ship)
      .map(x => [String(x.id), String(x.voyage.sailDate), Number(x.voyage.duration) || 0])};
  }

  window.addEventListener("message", e => {
    if (e.source !== window || !e.data || e.data.ccp !== "read-princess") return;
    let out;
    try { out = e.data.ship ? voyages(String(e.data.ship)) : read(String(e.data.voyage)); } catch (err) { out = {error: String(err && err.message || err)}; }
    window.postMessage({ccp: "princess-state", id: e.data.id, ...out}, location.origin);
  });
})();

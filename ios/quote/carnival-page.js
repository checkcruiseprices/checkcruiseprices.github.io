// Runs in the Carnival booking page's own JavaScript context (manifest "world": "MAIN"), because the room-type prices live
// only in the page's React state. Adapted from the price tracker's capture-extension/carnival-state.js.
// It reads what the page already loaded and posts it to carnival.js. It makes no requests: Carnival's booking API can
// hold cabins, so it must never be called by us.
(() => {
  function bookingState() {
    const root = [...document.querySelectorAll("body, body > *, #root, [id]")]
      .find(e => Object.keys(e).some(k => k.startsWith("__reactContainer")));
    if (!root) return null;
    let fiber = root[Object.keys(root).find(k => k.startsWith("__reactContainer"))];
    if (fiber && fiber.stateNode && fiber.stateNode.current) fiber = fiber.stateNode.current;
    const stack = [fiber];
    let n = 0;
    while (stack.length && n++ < 50000) {
      const f = stack.pop();
      if (!f) continue;
      let s = f.memoizedState, i = 0;
      while (s && i++ < 30) {
        const v = s.memoizedState;
        if (v && typeof v === "object" && Array.isArray(v.cabins) && v.cabins[0] && v.cabins[0].options) return v;
        s = s.next;
      }
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
    return null;
  }

  function read() {
    const st = bookingState();
    if (!st) return {error: "no room types on this page yet"};
    const o = st.cabins[0].options || {};
    const types = (o.stateroomTypes || []).filter(t => t && t.code && Number(t.selfServiceDisplayPrice) > 0);
    // metas: the lowest price of each cabin type (Interior, Ocean View, Balcony, Suite), shown before you pick one
    const metas = (o.metas || []).filter(m => m && Number(m.selfServiceDisplayPrice) > 0)
      .map(m => ({meta: m.code || m.metaCode, total: Number(m.selfServiceDisplayPrice), rate: String((m.rate && (m.rate.name || m.rate.code)) || "")}));
    if (!types.length && !metas.length) return {error: "no room types on this page yet"};
    const q = st.cabins[0].qualifiers || {};
    return {
      guests: Number(q.numberOfGuests || st.numberOfGuests) || null,
      types: types.map(t => ({code: t.code, name: t.name, meta: t.metaCode, gtee: !!t.isGtee,
                              total: Number(t.selfServiceDisplayPrice), rate: String((t.rate && t.rate.name) || ""),
                              guests: (t.guestsPrices || []).length || null})),
      metas,
    };
  }

  window.addEventListener("message", e => {
    if (e.source !== window || !e.data || e.data.cq !== "read-carnival") return;
    let out;
    try { out = read(); } catch (err) { out = {error: String(err && err.message || err)}; }
    window.postMessage({cq: "carnival-state", id: e.data.id, ...out}, location.origin);
  });
})();

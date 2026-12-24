// Runs in the Carnival page's own JavaScript context (manifest "world": "MAIN"), because the room-type offers live only
// in the page's React state — nothing is embedded in the HTML, and the booking API they came from must never be called
// by us (it can hold cabins). This reads what the page already loaded and posts it to capture.js. No requests.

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
    if (!types.length) return {error: "no room types on this page yet"};
    // Party and rate qualifiers as the page has them NOW — changing them in the flow doesn't update the address bar.
    const q = st.cabins[0].qualifiers || {};
    const rateNames = types.map(t => String((t.rate && t.rate.name) || ""));
    return {
      guests: Number(q.numberOfGuests || st.numberOfGuests) || null,
      quals: {military: !!q.isMilitary, senior: !!q.isSenior, pastGuest: !!q.isPastGuest,
              // a state is always filled in; it only changes the price when the page offers a resident rate
              resident: rateNames.some(n => /RESIDENT/i.test(n))},
      types: types.map(t => ({code: t.code, name: t.name, meta: t.metaCode, gtee: !!t.isGtee,
                              total: Number(t.selfServiceDisplayPrice), pp: Number(t.price) || "",
                              rate: (t.rate && t.rate.code) || "",
                              guests: (t.guestsPrices || []).length || null})),
    };
  }

  window.addEventListener("message", e => {
    if (e.source !== window || !e.data || e.data.ccp !== "read-carnival") return;
    let out;
    try { out = read(); } catch (err) { out = {error: String(err && err.message || err)}; }
    window.postMessage({ccp: "carnival-state", id: e.data.id, ...out}, location.origin);
  });
})();

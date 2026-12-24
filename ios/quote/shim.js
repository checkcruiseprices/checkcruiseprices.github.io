// Stands in for the parts of Chrome's extension API that Cruise Quote and Category Capture use. The app (QuoteBrowser.swift)
// answers: storage, tabs, sharing and the tracker's bridge. Runs in the panel and in the app's own world on cruise-line pages,
// where the pages' own scripts can't reach it.
(() => {
  const ask = async m => { const r = JSON.parse(await webkit.messageHandlers.cq.postMessage(JSON.stringify(m))); if (r.error) throw new Error(r.error); return r; };
  const listeners = [];
  const local = {
    get: async keys => (await ask({op: "get", keys: keys == null ? null : [].concat(keys)})).values,
    set: async values => { await ask({op: "set", values}); },
    remove: async keys => { await ask({op: "remove", keys: [].concat(keys)}); },
  };
  window.__cqChanged = changes => listeners.forEach(f => f(changes, "local"));

  // Same matching key as the tracker (form_sync.py capture_key) and the Chrome extension's background.js
  const DISCOUNT = {t: "senior", r: "police", q: "military"};
  function captureKey(c) {
    let extra = [];
    if (c.line === "RCCL") {
      const [flags, rest = ""] = String(c.quals || "").split(" | ");
      extra = flags.split(",").map(p => p.trim().split("=")).filter(([, v]) => (v || "").toLowerCase() === "y").map(([k]) => DISCOUNT[k] || `unknown:${k}`);
      const st = rest.match(/(?:^|&)r0k=([A-Za-z]{2})(?:&|\s|$)/);
      if (st) extra.push(`resident:${st[1].toUpperCase()}`);
    }
    return [c.line, c.ship_code, c.sail_date, c.adults, c.children].join("|") + (extra.length ? "|" + extra.sort().join("+") : "");
  }
  async function sendMessage(msg) {
    if (!msg || msg.type !== "capture") return {ok: false, error: "unknown message"};
    try {
      const {added} = await ask({op: "capture", capture: msg.capture});
      const {done = {}} = await local.get("done");
      done[captureKey(msg.capture)] = new Date().toLocaleDateString("en-CA");
      await local.set({done});
      return {ok: true, added};
    } catch (e) { return {ok: false, error: e.message}; }
  }

  window.chrome = {
    runtime: {id: "cruise-prices", getURL: p => "app:" + p, sendMessage},
    storage: {local, onChanged: {addListener: f => listeners.push(f)}},
    tabs: {
      create: ({url, active}) => ask({op: "open", url: String(url), active: active !== false}),
      remove: id => ask({op: "close", id}),
      update: (id, {active}) => ask({op: "front", id: active ? id : 0}),
      query: async () => [{id: (await ask({op: "which"})).id}],
      sendMessage: async (id, msg) => { const r = await ask({op: "search", id, url: msg.url}); return r.problem ? {error: r.problem} : r; },
    },
  };
  window.__cqAsk = ask;
})();

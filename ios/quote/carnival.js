// Runs on carnival.com booking pages. Carnival can't be priced in background tabs like Royal Caribbean (its booking
// pages hold cabins), so you click through yourself: choose the sailing, set guests, go to the room type step and pick
// Interior, Ocean View, Balcony... Each cabin type you pick is added to the quote. Nothing is clicked or loaded here.
let lastCarnival = "";

function cqBadge(text, color) {
  let el = document.getElementById("cq-badge");
  if (!el) {
    el = document.createElement("div");
    el.id = "cq-badge";
    el.style.cssText = "position:fixed;left:16px;bottom:16px;z-index:2147483647;padding:10px 14px;border-radius:10px;" +
      "font:600 14px -apple-system,Helvetica,Arial,sans-serif;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.25);max-width:320px";
    document.body.appendChild(el);
  }
  el.textContent = text;
  el.style.background = color;
}

function carnivalState() {
  return new Promise(resolve => {
    const id = Math.random().toString(36).slice(2);
    const done = out => { window.removeEventListener("message", on); resolve(out); };
    const on = e => { if (e.source === window && e.data && e.data.cq === "carnival-state" && e.data.id === id) done(e.data); };
    window.addEventListener("message", on);
    window.postMessage({cq: "read-carnival", id}, location.origin);
    setTimeout(() => done({error: "no answer from the page"}), 1500);
  });
}

async function checkCarnivalPage() {
  if (!(globalThis.chrome && chrome.runtime && chrome.runtime.id)) return;
  if (!/^\/booking\/room-(type|location)/.test(location.pathname)) return;
  const st = await carnivalState();
  if (st.error) return;
  const r = carnivalReading(st, location.search, location.href);
  if (r.error) return cqBadge("Cruise Quote: " + r.error, "#B7791F");
  const sig = location.href + JSON.stringify(r.reading.rates.map(x => [x.code, x.total]));
  if (sig === lastCarnival) return;
  lastCarnival = sig;
  const {readings = []} = await chrome.storage.local.get("readings");
  await chrome.storage.local.set({readings: mergeReading(readings, {...r.reading, when: Date.now()})});
  const kinds = [...new Set(r.reading.rates.map(x => x.cabin.toLowerCase()))].join(", ");
  cqBadge(`Added to quote ✓ ${kinds} · ${r.reading.adults} guests`, "#1E7B4F");
}

setInterval(checkCarnivalPage, 1500);

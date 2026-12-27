// What the phone does differently from Chrome's side panel: the letterhead comes from the app, a finished document opens the
// share sheet, and text is copied or shared by iOS. Loaded before panel.js.
(() => {
  const ask = window.__cqAsk;
  // The letterhead's footer is a picture whose email address lacks the second "t" of "afloattravel". This copies the "t" that is
  // there and moves the rest of the line over. Any other picture (a new letterhead) is left as it is.
  async function mendFooter(files) {
    const name = "word/media/image8.png", b64 = files[name] || "";
    if (b64.length !== 48836) return;
    try {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), c => c.charCodeAt(0))], {type: "image/png"}));
      if (picture.width !== 988 || picture.height !== 162) return;
      const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
      canvas.width = 988; canvas.height = 162;
      g.drawImage(picture, 0, 0);
      const top = 78, tall = 26, put = (from, wide, to) => g.drawImage(picture, from, top, wide, tall, to, top, wide, tall);
      put(255, 329, 252); put(577, 7, 581); put(584, 150, 588);
      files[name] = canvas.toDataURL("image/png").split(",")[1];
    } catch (e) { /* the document still works with the picture as it was */ }
  }
  window.fetch = async (url, opts = {}) => {
    if (url === "app:docx-template.json") { const t = await ask({op: "template"}); await mendFooter(t.files || {}); return {ok: true, json: async () => t}; }
    // The cruise lines' public searches go through the app; it allows only those addresses
    const r = await ask({op: "fetch", url: String(url), method: opts.method || "GET", headers: opts.headers || {}, body: opts.body || ""});
    return {ok: r.status === 200, status: r.status, text: async () => r.text, json: async () => JSON.parse(r.text)};
  };
  const share = async text => { if (text) await ask({op: "shareText", text}); };
  Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: text => ask({op: "copy", text})}});

  let made = null;
  URL.createObjectURL = blob => { made = blob; return "#"; };
  URL.revokeObjectURL = () => {};
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!this.download || !made) return click.call(this);
    const reader = new FileReader(), name = this.download;
    reader.onload = () => ask({op: "shareFile", name, data: String(reader.result).split(",")[1]}).catch(e => { document.getElementById(document.body.classList.contains("previewing") ? "previewNote" : "err").textContent = e.message; });
    reader.readAsDataURL(made);
    made = null;
  };
  document.getElementById("shareText").addEventListener("click", () => share(currentQuote().client));
  for (const id of ["getQuotes", "newQuote", "priceAll"]) document.getElementById(id).addEventListener("click", () => document.activeElement && document.activeElement.blur());
})();

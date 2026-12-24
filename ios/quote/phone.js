// What the phone does differently from Chrome's side panel: the letterhead comes from the app, a finished document opens the
// share sheet, and text is copied or shared by iOS. Loaded before panel.js.
(() => {
  const ask = window.__cqAsk;
  window.fetch = async url => {
    if (url === "app:docx-template.json") { const t = await ask({op: "template"}); return {ok: true, json: async () => t}; }
    throw new Error("only cruise-line tabs load anything");      // Carnival's search then runs inside a carnival.com tab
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
    reader.onload = () => ask({op: "shareFile", name, data: String(reader.result).split(",")[1]}).catch(e => { document.getElementById("err").textContent = e.message; });
    reader.readAsDataURL(made);
    made = null;
  };
  document.getElementById("shareText").addEventListener("click", () => share(buildQuote(state.readings, state.prefs).client));
  for (const id of ["getQuotes", "newQuote", "priceAll"]) document.getElementById(id).addEventListener("click", () => document.activeElement && document.activeElement.blur());
})();

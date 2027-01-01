"""Builds CruisePrices/QuoteWeb.json: the Cruise Quote and Category Capture extensions' own code, packed for the app.

The .js files in quote/ are copies from Dropbox (Claude/Cruise Quote/extension and Claude/Cruise Price Tracker/
capture-extension). After changing an extension, copy its files here and run: python3 ios/make_quote.py
shim.js, phone.js, reader.js, finder.js, ai.js, preview.js, panel.js and panel.html are the app's own; quote-logic.js has Princess added. Keep those when copying. Xcode would try to compile loose .js files, hence one JSON file.
"""
import json
import time
from pathlib import Path

HERE = Path(__file__).parent
SRC = HERE / "quote"
# Wording that only fits Chrome on a Mac. Each must be found, so a changed extension can't slip through half-patched.
WORDS = {
    "panel.js": [("Its tab is still open.`);\n  return {links", "Try again in a few minutes.`);\n  return {links"),
                 ("so I stopped. Its tab is still open.", "so I stopped. Its page is still open under Open pages."),
                 ("so I stopped. The carnival.com tab is still open.", "so I stopped."),
                 ("Open a sailing's room page and its prices appear here.", "Prices appear here."),
                 ("check it opens normally in a tab of your own.", "check it opens normally in Safari.")],
    "content.js": [("reload the page (⌘R)", "tap reload")],
    "capture.js": [("the extension was updated — reload this page (⌘R)", "tap reload"), ("reload this page (⌘R) to read its prices", "tap reload to read its prices"),
                   ("(details in the extension's panel)", "")],
    "princess.js": [("didn't load. Reload this page (⌘R)\"} : {busy", "didn't load. Tap reload\"} : {busy"),
                    ("price list didn't load. Reload this page (⌘R)", "price list didn't load. Tap reload")],
}


def read(name):
    s = (SRC / name).read_text()
    for old, new in WORDS.get(name, []):
        assert old in s, f"{name}: {old!r} is gone, update WORDS"
        s = s.replace(old, new)
    return s


def on(host, *names):
    """Extension scripts that Chrome would run only on one site."""
    return f'if (location.hostname === "{host}") {{\n' + "\n".join(read(n) for n in names) + "\n}\n"


RC, CCL, CEL, PCL = "www.royalcaribbean.com", "www.carnival.com", "www.celebritycruises.com", "www.princess.com"
panel = (SRC / "panel.html").read_text().replace(
    "<!--SCRIPTS-->", "".join(f"<script>\n{read(n)}\n</script>\n" for n in ("shim.js", "quote-logic.js", "reader.js", "finder.js", "ai.js", "docx-builder.js", "preview.js", "phone.js", "panel.js")))
out = {
    "panel": panel,
    "shim": read("shim.js"),
    "quote": on(RC, "page-read.js", "content.js") + on(CCL, "page-read.js", "carnival.js"),
    "quotePage": on(CCL, "carnival-page.js"),        # reads Carnival's page state, so it runs in the page's own world
    "capture": "".join(on(h, "capture.js") for h in (RC, CEL, CCL)) + on(PCL, "princess.js", "capture.js"),
    "capturePage": on(CCL, "carnival-state.js") + on(PCL, "princess-state.js"),
    "template": (SRC / "docx-template.json").read_text(),
    # The template's parts with contact details, encrypted (AES-GCM): the app file is public. APP_LETTERHEAD_KEY in AppApi.gs opens it.
    "letterhead": (SRC / "letterhead.enc").read_text(),
}
# The app loads the newest copy of this file from the public site (QuoteBrowser.refresh), so merging a change here is publishing it.
# made: newer wins. needs: the lowest app build that can run it; raise it when shim.js or finder.js asks the app for something new.
target = HERE / "CruisePrices" / "QuoteWeb.json"
old = json.loads(target.read_text()) if target.exists() else {}
out["needs"] = "14"
out["made"] = old.get("made", "0")
if out != old:
    out["made"] = str(int(time.time()))
target.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
print({k: len(v) for k, v in out.items()})

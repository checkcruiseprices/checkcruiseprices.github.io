# Check Cruise Prices — site

One static page. Email links (confirm, stop alerts, feedback) open it; it passes the click to the
Check Cruise Prices bridge and shows the answer. Opened on its own, it's a small landing page that points to the sign-up form.
Link details sit after `#`, so they stay in the visitor's browser and are never sent to this server.

`app/` is a SideStore source for the Cruise Prices iPhone app: `source.json`, the install file it points to, and the icon.
For a new version, add its `.ipa` and put a new entry first in `versions` (version, build and size must match the file).

`app/alerts/` is a page for the iPhone Home Screen that receives the owner's own tracker alerts (web push). It holds nothing private: a
one-time code from the app connects it. Its address and `id` must stay the same, or connected phones stop getting alerts.

`ios/` is that app's source, built by the *iPhone app* workflow. Everything in this repository is public: see `ios/README.md`.

`watch/` is a separate sign-up page for Ships Afloat Travel's free price watch, where a person checks each price by hand. The form posts to
its own Apps Script web app, not to the bridge. Nothing a visitor types is stored in this repository.

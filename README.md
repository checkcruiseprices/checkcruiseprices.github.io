# Check Cruise Prices — site

One static page. Email links (confirm, stop alerts, feedback) open it; it passes the click to the
Check Cruise Prices bridge and shows the answer. Opened on its own, it's a small landing page that points to the sign-up form.
Link details sit after `#`, so they stay in the visitor's browser and are never sent to this server.

`app/` is a SideStore source for the Cruise Prices iPhone app: `source.json`, the install file it points to, and the icon.
For a new version, add its `.ipa` and put a new entry first in `versions` (version, build and size must match the file).

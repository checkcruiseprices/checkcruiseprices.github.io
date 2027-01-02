# Cruise Prices, the iPhone app

A personal app for the owner's cruise price tracker. SwiftUI, iOS 17+, no third-party code.

**This repository is public. Never put client details, real bookings, keys, tokens or contact details here**, also not in demo data,
test files, screenshots or pull request text. The tracker, its data and its emails are in a private repository.

- **Data** comes from the tracker's bridge. The app holds no key: it signs in with an emailed code, and the token stays in the phone's Keychain.
- **Key dates** (`KeyDates.swift`): worked out on the phone from each line's usual rules (looked up Dec 23, 2026). Lines change these,
  so recheck the table now and then.
- **Quote tab and Rooms to check** (`QuoteBrowser.swift`): the owner's two Chrome extensions, running their own code in the app's web
  views. Copies live in `quote/`; after changing an extension, copy its files there and run `python3 ios/make_quote.py`. Since 1.13 the
  quote has grown past its extension: `reader.js` (understands the message), `finder.js` (finds sailings and lowest prices on seven lines'
  public searches), `panel.js` and `panel.html` are the app's own, and `quote-logic.js` has small additions. The Word
  letterhead (`letterhead.enc`) is encrypted; the bridge gives a signed-in phone the key.
- **Quote changes without an app update**: since 1.13 the app loads the newest `CruisePrices/QuoteWeb.json` from this public site, so merging a
  rebuilt one publishes it. Raise `needs` in `make_quote.py` when it relies on something new in the app itself.
- **Cruises list, a cruise's page (since 1.15) and Updates (since 1.17)** (`CruisePrices/CruisePages.html`): one web page the app draws with. The app hands it the
  cruises on the phone; it can't load or send anything itself, and can only ask for what `CruiseDetailView.ask` allows. Merging a change
  publishes it to phones within minutes, with no app update: raise `made` each time, and `needs` when it relies on something new in the app.
  The list switches between the owner's cruises and everyone else's sign-ups. The bridge sends those marked `other` and stopped, so the app
  leaves them out of reminders, key dates and room checks; `wake` in the page puts back what that hides, by the rules in `Models.swift`.
- **A sign-up's alert** opens the alerts page (`app/alerts/`), which hands over to `cruiseprices://signup?row=…` or `?lead=…`
  (`SignUp.swift`, since 1.27). Links carry only a row number or code, never who it is.
- **Ship lists**: `python3 ios/make_catalog.py <tracker folder>` after a fleet refresh.
- **Builds**: the *iPhone app* workflow makes the install file (unsigned, SideStore signs it) and, for the screens named in `ios/shots.only`, pictures with made-up data.
  It runs here because builds are free in a public repository; in the private one they use up the tracker's monthly allowance.
- **New version**: raise the version and build in the project, then put the install file in `app/` and a new entry first in `app/source.json`.
- **Try it without the tracker**: run a Debug build with the launch argument `-demo`.

## On-device AI in the Quote tab

`quote/ai.js` asks Apple's model on the phone (`OnDeviceAI.swift`, app 1.16 on iOS 26 with Apple Intelligence) about what the rules in
`quote/reader.js` left empty, checks each answer and marks it as a guess. The questions live in `ai.js`, so changing them is a web change.
Building needs Xcode 26; `UIDesignRequiresCompatibility` keeps the app's look. `quote/preview.js` draws the Word document on screen.

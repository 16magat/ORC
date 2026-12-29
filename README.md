# Order Risk Check for Shoptet
Version 0.1.1 — local Chrome extension prototype (development branch).

A small, read-only order-history assistant for Shoptet merchants. It compares current orders with earlier orders from the **same shop**, reports the matching fields, and helps a human decide whether to contact a buyer before dispatching a COD parcel.

> This is an early developer preview, not an official Shoptet addon. Automated checks use synthetic order histories and simulated administration pages. Live automatic export synchronisation, detail-page extraction and shop configuration compatibility still require validation. No customer data or credentials are included.

## Installation (developer preview)

1. Unzip the archive.
2. Open `chrome://extensions` in desktop Chrome. Enable Developer mode, select **Load unpacked**, and choose the **extension** directory (not the ZIP).
3. Click the extension icon. Enter your own HTTPS administration URL, for example `https://example.invalid/admin/`. Approve access only to the configured site/export domains.
4. Save the settings and reload the existing administration tab. The extension adds a small panel at the bottom right and badges beside recognised order links.
5. Configure the exact statuses of your shop. Use only a verified delivery outcome for **Nevyzvednuté / vrácené po odeslání**. Normal cancellations and returns after a legitimate collection are not proof of non-collection.
6. Import a CSV or connect a permanent export URL as described below.

For a local test, use `examples/demo.csv`, set the uncollected status to `Nevyzvednuto` and look up `DEMO-003` and `DEMO-004`. The sample dates are December 2026; if the sample is outside the configured lookback, adjust the dates in a local copy. The data are fictitious; example.invalid addresses, fabricated names/locations and synthetic phone numbers are only for testing.

## Connecting an export

Shoptet supports custom CSV exports under **Objednávky → Export**. Configure the order data you need, ideally with headers.

The parser accepts common field names and Czech labels. Use these canonical names for a custom CSV if available in the shop's export designer:

| Required / recommended | CSV header(s) |
| --- | --- |
| Order identity | `id`, `code` (both recommended) |
| Order creation date | `date` or `creationTime` |
| Exact order status | `statusName` |
| Contact | `email`, `phone` |
| Name | `billFullName`, `deliveryFullName` |
| Billing address | `billStreet`, `billCity`, `billZip`, `billCountryCode` |
| Delivery address | `deliveryStreet`, `deliveryCity`, `deliveryZip`, `deliveryCountryCode` |
| Optional | `billHouseNumber`, `deliveryHouseNumber`, `paymentForm` / `paymentMethod`, `cashOnDeliveryFlag` |
| Additional evidence | `customerIpAddress`, `remark`, `shopRemark` |
| Country | `billCountryName`, `deliveryCountryName` or country codes |
| Optional order total | `totalPrice` / `priceTotal` / `totalPriceWithVat`, `currencyCode` / `currency` |

The parser accepts the standard Shoptet headers directly; no renaming is needed. It retains the old aliases, ignores extra columns, and accepts missing optional fields (only ID/code, date and status are required). Missing contact or identity fields mean insufficient evidence, not a clean result. Updates from a reduced CSV preserve previously stored optional fields when their columns are absent; an explicit empty field clears that field. The parser accepts UTF-8/Windows-1250, comma, semicolon or tab CSV, quoted values and repeated order lines. Totals are optional and used only when a recognised total field parses as a nonnegative amount; review the reported currency and amount before preparing a message.

- For the automatic option, select **Jen nové nebo změněné objednávky** and copy your dedicated, protected permanent HTTPS export link into settings. The extension requests the initial lookback and subsequent updates using the documented `updateTimeFrom` parameter, with five minutes of overlap. **Celá dostupná historie** removes that parameter for the first request (and after expanding/changing retention); subsequent requests use the last successful cursor. A permanent export might still restrict the server-side response. If necessary, manually import older CSV snapshots.
- A successful update advances the timestamp. A failed request or malformed response leaves the last good data and timestamp untouched.
- Default history: 180 days. Choose 30/90/180 days, 1/3/5/10 years (365 days per year), a custom number of days, or the entire available history, with no age cutoff. The entire history is opt-in. The 40 MB per-import/response limit is a memory safeguard, not a total-history cap. Split larger exports into several files with the same headers. Automatic updates default to five minutes while Chrome is running; manually imported histories without automatic export are marked stale after 24 hours. Clicking **Obnovit** requests immediate synchronisation. One export runs at a time.
- The extension rejects redirects, oversized files and non-HTTPS URLs. A source must return CSV directly; check this on the real shop.
- Important: enabling partner-specific export security for the first time may invalidate old export URLs. Check existing accounting/carrier integrations before enabling it. Treat export URLs as secrets; never publish them.
- [Shoptet export documentation](https://podpora.shoptet.cz/export-objednavek/) · [Securing exports](https://podpora.shoptet.cz/zabezpeceni-exportu/).

## Review logic

- Exact email or phone: strong identity evidence.
- Name plus full delivery/billing address: strong match. Shared household addresses, same name and locality, or changed house number: tentative signals.
- Name alone: weak match; same street alone does not trigger a risk indicator. An exact IPv4 or IPv6 match is supplementary context (`Stejná IP adresa`); an IP-only match never raises the risk level, even with multiple previous adverse orders. Shared IPs do not establish identity.
- Internal/customer notes are normalised locally (case and diacritics ignored) and reduced to compact evidence categories. Explicit non-collection phrases, returned-to-sender, repeated cancellations, prepayment notes and configurable phrases may prompt review when corroborated by another matching field. Generic `Storno`/`Vratka`, complaints, pre-dispatch cancellations, return after collection, and obvious negations are not non-collection evidence. Free-text analysis is heuristic, so human verification is required; custom phrases apply on the next import/update. Raw note bodies are not retained.
- Evidence of strong matching with at least two distinct prior orders explicitly marked uncollected: higher risk. A cancellation is a reason for review only, not a confirmed uncollected delivery. Successful deliveries are shown for balance.
- The current order is excluded, as are future orders. No predicted probability or automatic denial. If the source is stale or no uncollected statuses are configured, a clear result is not presented as definitive.
- List indicators are clickable and appear only on recognised order-list paths/rows, including the standard Shoptet `/admin/prehled-objednavek/` route. The detail page contains one review panel, not badges in product or price tables. Orange **Prověřit** and red **Vyšší riziko** are explained by matching evidence; **Čeká na export** and **Nedostatek údajů** are neutral. A missing outcome-status mapping is shown once in the panel. With sufficient current history, **Bez zjištěných shod** (no matches) or **Shody bez varování** (matches without warnings) stays neutral rather than falsely positive; **Nedostatek údajů** is reserved for genuinely insufficient or stale data.
- A newly opened detail page can compare visible order fields against cached history. Actual field names in Shoptet must be verified before depending on this instant path. If not recognised or not in history, refresh the export or enter the order number in the in-page panel. Orders not yet available are labelled as waiting for export, not low risk.

## Customer messages
Open a particular order and select **Připravit zprávu**. Choose a verified reason (previous cancellations, prior uncollected parcels, high value, last item, deposit, prepayment, or custom), Czech greeting and email/SMS. The default deposit is 10%; confirm or enter the order total and currency, or leave them blank to use only the percentage. An explicit deposit amount may override the percentage. No gender is inferred from names, no prices or bank details are fabricated. The text is editable and can be copied to the clipboard. Templates for each reason/channel can be edited in settings and are stored locally. Do not enter real customer information in reusable templates. Nothing is sent, and no order, payment or status is changed by the extension.

## Data handling and upgrading from 0.1.0

Version 0.1.1 migrates the existing local snapshot (including settings and history) to an extension-origin IndexedDB database on startup. The old storage key is removed only after the new transaction succeeds; failed writes retain the last committed snapshot. Older extension versions do not read this database; keep a separately protected export if you need to downgrade. Reloading the extension or browser restores the database. The worker caches a contact/address/IP index for repeated lookups. The 7.8 MB application-level Chrome storage limit is removed; actual IndexedDB space is browser-dependent. The default retention remains 180 days; shortening it deletes old records on save. Increasing it cannot restore records already removed but allows re-importing them. A complete disconnect removes the persisted snapshot data and access permissions.

The extension uses local storage/database restricted to trusted extension contexts; it does not use cloud sync, analytics, a remote AI model, or a backend. Normalised contact fields, IP addresses, status and evidence categories are still personal data. Configure necessary retention, use a protected browser profile, and keep the export link private. The link is stored locally, not independently encrypted by the extension. No cross-store data sharing; disconnect before switching shops. Only configured HTTPS origins are requested, and injection is restricted to their administration paths. Settings include a full deletion and disconnect action. Open-source code should contain synthetic fixtures only.

## Development

No runtime dependencies or build step. `npm test` runs the core and mocked worker tests, including synthetic original-format CSV, 50,000 orders, retention, matching, migration failures and message templates. `CHROMIUM=/path/to/chrome python tests/panel.py` runs browser integration on a synthetic administration page and real IndexedDB with mocked Chrome extension APIs (requires Playwright). The test exercises 50,000 records, persistence, settings, product-row isolation, message copying and deletion. It does not exercise a real extension service worker or a live shop. All fixtures are fictitious.

## Known limitations and next steps

- Automatic synchronisation with a dedicated real shop export, the detail-page extraction path and compatibility with other shop configurations still require authorised, independent merchant testing. The synthetic tests do not read real customer data.
- The full-history option cannot override a server export's own retention policy; old files may need separate imports. Large imports require free browser disk space; the worker reads/caches a snapshot and writes it atomically, so very large installations may eventually benefit from per-record IndexedDB storage.
- Note rules are conservative text heuristics rather than a proof of collection/non-collection. Actual configured outcome statuses and corroborating identity fields determine high risk. The order-list detector deliberately recognises only the known order-list routes and up to 100 rows per page.
- Review necessary retention, data minimisation and false positives before wider rollout.

## Future official Shoptet addon

The matcher is browser-independent in `extension/core/match.js` and can be imported directly by a Node backend. The order model and status mapping are platform-independent. See [docs/future-addon.md](docs/future-addon.md). No server or token storage is implemented in this version.

AI-assisted implementation at the maintainer's request. License: MIT.

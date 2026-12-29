# Order Risk Check for Shoptet
Version 0.1.0 — local Chrome extension prototype.

A small, read-only order-history assistant for Shoptet merchants. It compares current orders with earlier orders from the **same shop**, reports the matching fields, and helps a human decide whether to contact a buyer before dispatching a COD parcel.

> This is an early developer preview, not an official Shoptet addon. The manual CSV import and order-list badges have been observed working in desktop Chrome on one authorised Shoptet shop. Automatic export synchronisation, the detail-page extraction path and compatibility with other shop configurations still require live testing. No customer data or credentials are included.

## Installation (developer preview)

1. Unzip the archive.
2. Open `chrome://extensions` in desktop Chrome. Enable Developer mode, select **Load unpacked**, and choose the **extension** directory (not the ZIP).
3. Click the extension icon. Enter your own HTTPS administration URL, for example `https://your-shop.example/admin/`. Approve access only to the configured site/export domains.
4. Save the settings and reload the existing administration tab. The extension adds a small panel at the bottom right and badges beside recognised order links.
5. Configure the exact statuses of your shop. Use only a verified delivery outcome for **Nevyzvednuté / vrácené po odeslání**. Normal cancellations and returns after a legitimate collection are not proof of non-collection.
6. Import a CSV or connect a permanent export URL as described below.

For a local test, use `examples/demo.csv`, set the uncollected status to `Nevyzvednuto` and look up `DEMO-003` and `DEMO-004`. The sample dates are December 2026; if the sample is outside the configured lookback, adjust the dates in a local copy. The data are fictitious.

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
| Optional | `billHouseNumber`, `deliveryHouseNumber`, `paymentMethod` |

These are accepted parser aliases, not a guarantee of available fields in every Shoptet export template. Version 0.1.0 accepts the standard core Shoptet fields for IDs, dates, status, email, phone, names and street addresses. The default `paymentForm`, `billCountryName` and `deliveryCountryName` headers are not yet mapped; `customerIpAddress`, `remark`, `shopRemark` and `cashOnDeliveryFlag` are not analysed in this version. No column renaming is needed to test the basic matching workflow. Inspect the exported headers and map aliases in `core/csv.js` if needed. No product lines or prices are required. The parser accepts UTF-8/Windows-1250, comma, semicolon or tab CSV, quoted values and repeated order lines.

- For the automatic option, select **Jen nové nebo změněné objednávky** and copy your dedicated, protected permanent HTTPS export link into settings. The extension requests the initial lookback and then the updates using the documented `updateTimeFrom` parameter, with five minutes of overlap. If the first response does not contain the historical window, import a regular CSV snapshot first.
- A successful update advances the timestamp. A failed request or malformed response leaves the last good data and timestamp untouched.
- Default history: 180 days; limit can be adjusted between 30 and 365 days. Automatic updates default to five minutes while Chrome is running. Clicking **Obnovit** requests immediate synchronisation. One export runs at a time.
- The extension rejects redirects, oversized files and non-HTTPS URLs. A source must return CSV directly; check this on the real shop.
- Important: enabling partner-specific export security for the first time may invalidate old export URLs. Check existing accounting/carrier integrations before enabling it. Treat export URLs as secrets; never publish them.
- [Shoptet export documentation](https://podpora.shoptet.cz/export-objednavek/) · [Securing exports](https://podpora.shoptet.cz/zabezpeceni-exportu/).

## Review logic

- Exact email or phone: strong identity evidence.
- Name plus full delivery/billing address: strong match. Shared household addresses, same name and locality, or changed house number: tentative signals.
- Name alone: weak match; same street alone does not trigger a risk indicator.
- Evidence of strong matching with at least two distinct prior orders explicitly marked uncollected: higher risk. A cancellation is a reason for review only, not a confirmed uncollected delivery. Successful deliveries are shown for balance.
- The current order is excluded, as are future orders. No predicted probability or automatic denial. If the source is stale or no uncollected statuses are configured, a clear result is not presented as definitive.
- A newly opened detail page can compare visible order fields against cached history. Actual field names in Shoptet must be verified before depending on this instant path. If not recognised or not in history, refresh the export or enter the order number in the in-page panel. Orders not yet available are labelled as waiting for export, not low risk.

## Data handling

The extension uses Chrome local storage restricted to trusted extension contexts; it does not use cloud sync, analytics, a remote AI model, or a backend. Normalised contact fields and statuses are still personal data. Configure necessary retention, use a protected browser profile, and keep the export link private. The link is stored locally, not independently encrypted by the extension. No cross-store data sharing; disconnect before switching shops. Only configured HTTPS origins are requested, and injection is restricted to their administration paths. Settings include a full deletion and disconnect action. Open-source code should contain synthetic fixtures only.

## Development

No runtime dependencies or build step. `npm test` runs the core and mocked worker tests. `CHROMIUM=/path/to/chrome python tests/panel.py` runs the browser UI test on a synthetic administration page with mocked extension messaging (requires Playwright). The synthetic test does not exercise a real extension service worker. The shop owner subsequently installed the extension in desktop Chrome and verified manual import and order-list badges. The live automatic sync and detailed match correctness have not yet been independently verified.

## Known limitations and next steps

- In a shop with no distinct non-collection status, orders without a warning may show `Nastavit stavy`. This is a reminder of incomplete delivery-outcome information, not a risk classification.
- Improve support for default Shoptet export headers, merchant-defined status workflows and evidence from relevant internal notes; consider IP matching only as supplementary context, never a proof of identity.
- Verify automatic sync on a dedicated export access and test the detailed match reasons against known cases.
- Review history retention, data minimisation and false positives before wider rollout.

## Future official Shoptet addon

The matcher is browser-independent in `extension/core/match.js` and can be imported directly by a Node backend. The order model and status mapping are platform-independent. See [docs/future-addon.md](docs/future-addon.md). No server or token storage is implemented in this version.

AI-assisted implementation at the maintainer's request. License: MIT.

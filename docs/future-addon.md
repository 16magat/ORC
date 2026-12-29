# Migration to an official Shoptet addon

The first version uses a Chrome service worker and CSV export, with a browser-local store. The future addon should reuse the tested core; do not duplicate or change the risk rules merely to change the deployment.

| Component | Chrome now | Official addon later |
| --- | --- | --- |
| Input | Custom export CSV, current visible form | Authorised Shoptet REST API |
| Normalisation | `normalizeOrder(raw)` | Map API fields into the same raw contract |
| Comparison | `makeIndex(history)` and `assess(order, candidates, rules)` | Same functions on a server |
| Synchronisation | `exportSince()`, Chrome alarms | Per-shop new/update event webhooks plus periodic reconciliation |
| Storage | One shop in Chrome local storage | Tenant-isolated persisted records with retention |
| UI | Content script panel and settings page | Approved HTTPS settings iframe under Connections |
| Authentication | Merchant provides an export link | OAuth installation and verification; protected server-side tokens |

## Shared order contract

A source supplies `{id, code, date, status, payment, name, email, phone, billing, shipping}`. Addresses contain `{street, house, city, zip, country}`. Normalised records use `at` (timestamp), normalized email/phone/name, and normalized addresses. Status names are mapped per shop to `uncollected`, `cancelled`, `successful` or unknown. Each result includes explicit reasons, confidence, matched order IDs and review level. It does not contain a probability or modify the order.

## Later integration steps

1. Obtain Shoptet partner approval, a test shop and read-only orders scopes. As of the design, Shoptet's official site reports a pause in new addon proposals.
2. Implement OAuth installation, per-shop credentials with secret storage, and uninstallation/deletion.
3. Build an API adapter using authorized order retrieval and an initial historical import. Handle webhook duplication, authenticated callbacks, failures, retries and reconciliations. Implement the actual provider-specific verification process using current official docs when access is available.
4. Stream the normalized records into each shop's isolated data store and invoke the same comparison module.
5. Expose read-only findings via an approved administration iframe. Confirm with Shoptet whether custom indicators in the native list are supported; do not assume they are.
6. Document lawful processing, per-shop identity, local and server retention, access separation, and export/deletion. No shared blacklist. Keep a human decision.
7. Run the existing unit tests against synthetic API records and end-to-end testing against the partner test shop.

References:
- https://developers.shoptet.com/addons/documentation/installing-the-addon/
- https://developers.shoptet.com/api/documentation/webhooks/
- https://developers.shoptet.com/api/documentation/addon-settings-in-shoptet-administration/
- https://developers.shoptet.com/addons/faq/

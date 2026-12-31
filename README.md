# TripMesh Pi · offline safety candidate

**Local simulation only.** Trip planning under a private budget and a simulated consent cap. The consent-card idea comes from TripMesh.

Version 2 binds the displayed parties, cap, ordered stops, card ID and issue time
to the private preferences using a fresh, non-exportable HMAC key for each local
preview. Only the original frozen card instance can pass the simulated charge
check. After a reload, generate a new preview. Copied JSON and older cards are
display data only. Anyone controlling the page can run the demo, so a real
merchant must never use this check to authorize a transaction.

Open the local Vite preview with a disposable desktop profile. Use only synthetic data. No Pi account, wallet, signing, blockchain transaction or recovery service is connected. No key is needed. The original [contest URL](https://dividendforensics.github.io/tripmesh-pi/) is historical and does not host this candidate.

The optional in-memory test adapter requires a final HTTP 200 JSON reply
at each stage. It rejects duplicate fields, contradictory status flags,
amounts that need rounding and responses over 16 KiB. A cancelled or stalled
exchange stops the simulation. Each fixture stage has a three-second limit
and no automatic retry. The default preview uses no exchange.

This offline ZIP omits the deployment-specific domain validation file.
Do not copy a domain registration from a contest build into a new deployment.

## Run locally

Use Node 24 with npm. Installation needs access to the package registry. The tests use local fixtures.

~~~sh
npm ci --ignore-scripts
node --test verification/offline-regression.mjs verification/payment-safety.mjs verification/payment-boundaries.mjs
npm test
npm run typecheck
npm run build
npm run dev
~~~

Select **Use demo profile**. Change the budget and time limits. On Consent Checkout, compare the plan total to the cap and simulate an over-cap request. The local card contains a checksum. It cannot authorize a payment or certify dietary safety. Click **Cancel simulation** during a preview to stop it. If the browser exposes a Pi SDK or its user agent identifies Pi Browser, the payment preview is disabled. A missing, rejected, cancelled or incomplete payment produces no new receipt.

The smallest unit is 0.000001 π. Use a positive plain decimal with no more than six fractional digits. Edit invalid input instead of rounding it. If a simulation fails, review the amount and the remaining limit. Reloading the page resets local demo state.

## Separate HTTP test fixture

The frontend does not call this fixture. The optional command `npm run server` listens only on loopback. Only `GET /api/health` is public. The CLI provisions no grants. A test harness can supply synthetic bearer tokens bound to an owner, a cumulative cap and immutable payment identifiers and amounts in integer micro-Pi. The endpoint `GET /api/payments` returns completed simulations for the authorized owner only. No real API access token is accepted as a credential. Setting `PI_API_KEY` or opting out of sandbox mode disables ledger requests.

Approval reserves the amount. Completion requires the same amount and a unique synthetic transaction ID. Matching retries are idempotent. Cancel, failure and incomplete events stop the intent and create no credit. Restarting the server clears all simulated entries. See the [in-memory tests](verification/payment-safety.mjs) for examples.

Local checksums and mathematical model tests do not establish funds, settlement, identity, provider authenticity or production safety. Live operation remains blocked pending an independently reviewed provider integration, durable records and a separate release decision.

[Contest materials and restrictions](docs/MUSE-SUBMISSION-PACK.md) · [MIT license](LICENSE)

## Offline verification

A charge needs a finite, non-negative integer cap and spend, plus a positive integer charge. These quantities use micro-Pi. A cap check does not authenticate a merchant.

The server identifies itself as `tripmesh-pi-fixture`. It rejects browser origins and preflights. The optional `previewExchange` callback exercises HTTP failures on the desktop simulation. The separate server option `providerFixtures` supplies synthetic parsed responses keyed by payment ID. When supplied, approval and completion check identity, amount and status before updating the ledger. Completion also checks the transaction ID and verification flags. Missing or conflicting evidence fails closed. Without that option, only the original local simulation runs. See [boundary tests](verification/payment-boundaries.mjs). Neither path contacts Pi or authenticates real receipts.

## License and reuse

TripMesh Pi shares code with [PactPi](https://github.com/dividendforensics/pactpi-network), including the offline payment fixture, preview and regression tests. The original [MIT notice](LICENSE) naming PactPi Contributors is retained for this shared code. That notice does not identify the author of every TripMesh Pi file. Confirm ownership of project-specific contributions and media, and review dependency licenses before redistribution.

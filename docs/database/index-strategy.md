# Index Strategy

Status: proposed index plan for the BloodMama MongoDB database. Index names
and key patterns are authoritative for implementation and migration scripts.

Related documents:

- [Database design](./database-design.md)
- [Collection schemas](./collection-schemas.md)
- [Relationships and integrity](./relationships.md)

## 1. Principles

1. **Index the access path, not every field.** Each index below maps to a
   concrete API query, authorization scope, background job or dashboard
   aggregation. No speculative indexes on free-text/bio/description fields.
2. **Scope first, then filter, then sort.** User-owned lists always lead with
   the server-resolved owner field (`requesterId`, `donorId`, `ownerId`,
   `userId`) so authorization and pagination stay index-backed.
3. **Equality before sort.** Compound indexes place equality-filter fields
   before the sort field; range fields (for example `neededBy` or `paidAt`) are
   placed according to the query pattern described below.
4. **Uniqueness is a correctness control.** Unique indexes prevent duplicate
   identity emails, donor profiles, pledges, upload URLs, payment sessions,
   payment intents, idempotency keys and webhook events. Do not drop them for
   write performance without replacing the invariant in another safe way.
5. **Prefer partial/sparse unique indexes for optional provider IDs.** Empty or
   missing `providerPaymentIntentId` values are allowed for many transactions;
   the partial unique index applies only to string values.
6. **TTL only for disposable operational data.** Sessions, verification tokens
   and rate-limit buckets may expire; financial, donation, upload and audit
   records are never auto-deleted by TTL.
7. **Name every custom index explicitly.** Use the names in this document so
   migrations and tests can assert them. BetterAuth adapter-managed indexes
   should be reused, not duplicated with a different name for the same key.
8. **Keep write cost bounded.** Target a small set of high-value indexes per
   collection (generally 3–8); review with `$indexStats` after launch and
   remove unused indexes.

## 2. Query-to-Index Mapping

| # | Query pattern | Collection | Index used |
| --- | --- | --- | --- |
| 1 | Find user for JWT/RBAC by id | `users` | `_id` (built-in) |
| 2 | Sign-in / unique email lookup | `users` | unique `{ email: 1 }` (adapter managed) |
| 3 | Admin users by role + status, newest first | `users` | `users_role_status_createdAt` |
| 4 | Admin users by status, newest first | `users` | `users_status_createdAt` |
| 5 | Recent registrations / registration trend | `users` | `users_createdAt` |
| 6 | Session by cookie token | `sessions` | unique `{ token: 1 }` (adapter managed) |
| 7 | Sessions for a user | `sessions` | `{ userId: 1 }` (adapter managed) |
| 8 | OAuth account by provider identity | `accounts` | `accounts_provider_account_unique` |
| 9 | Accounts for a user | `accounts` | `{ userId: 1 }` (adapter managed) |
| 10 | Verification lookup by identifier | `verifications` | `{ identifier: 1 }` (adapter managed) |
| 11 | Own donor profile | `donorProfiles` | `donorProfiles_userId_unique` |
| 12 | Admin donor list by verification status, recent | `donorProfiles` | `donorProfiles_verification_updatedAt` |
| 13 | Filtered verified/available donor views | `donorProfiles` | `donorProfiles_verification_availability_filters` |
| 14 | Own requests / recipient request list | `donationRequests` | `donationRequests_requester_createdAt` |
| 15 | Open requests sorted by deadline / expiry sweep | `donationRequests` | `donationRequests_open_neededBy` |
| 16 | Open requests filtered by blood group + area | `donationRequests` | `donationRequests_open_bloodGroup_area_neededBy` |
| 17 | Admin/status lists by status + creation date | `donationRequests` | `donationRequests_status_createdAt` |
| 18 | Global recent requests (admin) | `donationRequests` | `donationRequests_createdAt` |
| 19 | Fulfillment time statistics | `donationRequests` | `donationRequests_fulfilledAt` (partial) |
| 20 | Own donation history, newest first | `donations` | `donations_donor_createdAt` |
| 21 | Pledges for a request filtered by status | `donations` | `donations_request_status_createdAt` |
| 22 | Duplicate pledge prevention | `donations` | unique `donations_request_donor_unique` |
| 23 | Admin donation moderation by status | `donations` | `donations_status_createdAt` |
| 24 | Completed donation trends | `donations` | `donations_status_completedAt` |
| 25 | Validate/upload URL lookup by URL | `uploads` | unique `uploads_url_unique` |
| 26 | Own upload list | `uploads` | `uploads_owner_createdAt` |
| 27 | Own upload list filtered by purpose | `uploads` | `uploads_owner_purpose_createdAt` |
| 28 | Own payment history | `fundingTransactions` | `fundingTransactions_user_createdAt` |
| 29 | Stripe webhook session lookup | `fundingTransactions` | unique `fundingTransactions_providerSessionId_unique` |
| 30 | Stripe webhook intent lookup | `fundingTransactions` | unique `fundingTransactions_providerPaymentIntentId_unique` (partial) |
| 31 | Retry/Create checkout idempotency lookup | `fundingTransactions` | unique `fundingTransactions_user_idempotency_unique` |
| 32 | Admin payment list by status | `fundingTransactions` | `fundingTransactions_status_createdAt` |
| 33 | Recent transactions / conversion trend | `fundingTransactions` | `fundingTransactions_createdAt` |
| 34 | Payments for a referenced intent | `fundingTransactions` | `fundingTransactions_reference` (partial) |
| 35 | Paid date range / revenue stats | `fundingTransactions` | `fundingTransactions_paidAt` (partial) |
| 36 | Webhook idempotency lookup | `paymentEvents` | unique `paymentEvents_eventId_unique` |
| 37 | Webhook retry/monitoring backlog | `paymentEvents` | `paymentEvents_status_receivedAt` |
| 38 | Events for a transaction | `paymentEvents` | `paymentEvents_transaction_receivedAt` |
| 39 | Event-type monitoring | `paymentEvents` | `paymentEvents_type_receivedAt` |
| 40 | Rate-limit bucket increment/lookup | `rateLimits` | unique `rateLimits_key_unique` |
| 41 | Rate-limit key expiry cleanup | `rateLimits` | TTL `rateLimits_expiresAt_ttl` |
| 42 | Audit history for a target | `auditEvents` | `auditEvents_target_createdAt` |
| 43 | Audit history for an actor | `auditEvents` | `auditEvents_actor_createdAt` |
| 44 | Audit history for an action | `auditEvents` | `auditEvents_action_createdAt` |
| 45 | Recent audit feed | `auditEvents` | `auditEvents_createdAt` |
| 46 | Verify upload not already attached / find requests referencing upload | `donationRequests` | `donationRequests_attachmentIds` |
| 47 | Reclaim stale processing webhook lease | `paymentEvents` | `paymentEvents_processing_lock` (partial) |
| 48 | Donation funnel/trends across all statuses by creation date | `donations` | `donations_createdAt` |
| 49 | Webhook health/latency across all statuses by received date | `paymentEvents` | `paymentEvents_receivedAt` |
| 50 | Resolve transaction from verified Checkout metadata `transactionId` fallback | `fundingTransactions` | `_id` (built-in) |

## 3. Index Catalog

Legend:

- **U** = unique; **TTL** = time-to-live; **Partial** = partial filter;
  **Managed** = created by BetterAuth adapter; reuse existing index if present.
- **Priority:** Core = required for correctness or a primary flow; Stats =
  aggregation/dashboard support; Secondary = operational/admin convenience
  that can be deferred if write cost becomes a concern.

### 3.1 `users`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| adapter email unique | `{ email: 1 }` | U, Managed | Auth sign-in/lookup, duplicate prevention | Core |
| `users_role_status_createdAt` | `{ role: 1, status: 1, createdAt: -1 }` | — | Admin list filter role/status, sorted newest; role/status counts | Core |
| `users_status_createdAt` | `{ status: 1, createdAt: -1 }` | — | Admin filter by status only | Core |
| `users_createdAt` | `{ createdAt: -1 }` | — | Registration trends, recent users | Stats |

**Why not index `name`, `phone`, `area` or `bio`:** no exact lookup/range
query requires them; admin filtering is by role/status; free-text search is not
in the API contract.

### 3.2 `sessions`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| adapter session token unique | `{ token: 1 }` | U, Managed | Session lookup by cookie token | Core |
| adapter session userId | `{ userId: 1 }` | Managed | Sessions for one user, logout/revoke | Core |
| `sessions_expiresAt_ttl` | `{ expiresAt: 1 }` | TTL `expireAfterSeconds: 0` | Cleanup expired session records | Secondary |

Check `getIndexes()` before adding `sessions_expiresAt_ttl`; if BetterAuth
creates its own TTL/cleanup index in a future version, reuse it. Expired
sessions are rejected by BetterAuth regardless of cleanup timing.

### 3.3 `accounts`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| adapter account userId | `{ userId: 1 }` | Managed | Accounts for a user | Core |
| `accounts_provider_account_unique` | `{ providerId: 1, accountId: 1 }` | U | OAuth/provider identity uniqueness and login lookup | Core |

If the installed BetterAuth version already creates an equivalent unique key,
reuse that index instead of creating a duplicate with a different name.

### 3.4 `verifications`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| adapter verification identifier | `{ identifier: 1 }` | Managed | Lookup verification token by identifier | Core |
| `verifications_expiresAt_ttl` | `{ expiresAt: 1 }` | TTL `expireAfterSeconds: 0` | Cleanup expired verification tokens | Secondary |

### 3.5 `jwks`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| (none required) | `_id` | Built-in | Plugin returns all keys; collection is tiny | Core |
| `jwks_expiresAt` | `{ expiresAt: 1 }` | — | Optional maintenance/cleanup of rotated keys | Secondary |

Do not index or query private key material from Express; Express uses the JWKS
HTTP endpoint, not this collection.

### 3.6 `donorProfiles`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `donorProfiles_userId_unique` | `{ userId: 1 }` | U | Own donor profile lookup, one profile per user | Core |
| `donorProfiles_verification_updatedAt` | `{ verificationStatus: 1, updatedAt: -1 }` | — | Default admin verification list sorted by recent update | Core |
| `donorProfiles_verification_availability_filters` | `{ verificationStatus: 1, isAvailable: 1, bloodGroup: 1, area: 1, updatedAt: -1 }` | — | Filtered verified/available donor views; availability aggregates | Core |
| `donorProfiles_updatedAt` | `{ updatedAt: -1 }` | — | Admin recent list without verification filter | Secondary |

**Why no public donor-directory index:** the architecture intentionally has no
public donor search. If a donor-matching feature is approved later, add a
purpose-built index starting with `bloodGroup + isAvailable + area` in that
phase rather than maintaining one speculatively.

### 3.7 `donationRequests`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `donationRequests_requester_createdAt` | `{ requesterId: 1, createdAt: -1 }` | — | Recipient own request list, ownership-scoped pagination | Core |
| `donationRequests_open_neededBy` | `{ status: 1, neededBy: 1 }` | — | Open requests sorted by deadline, expiry job (`status: open`, `neededBy < now`) | Core |
| `donationRequests_open_bloodGroup_area_neededBy` | `{ status: 1, bloodGroup: 1, area: 1, neededBy: 1 }` | — | Open requests filtered by blood group and area, sorted by deadline | Core |
| `donationRequests_status_createdAt` | `{ status: 1, createdAt: -1 }` | — | Status-filtered admin lists sorted newest | Core |
| `donationRequests_createdAt` | `{ createdAt: -1 }` | — | Global recent list / admin default view | Secondary |
| `donationRequests_fulfilledAt` | `{ fulfilledAt: -1 }` | Partial `{ status: "fulfilled" }` | Fulfillment time range and average-time statistics | Stats |
| `donationRequests_attachmentIds` | `{ attachmentIds: 1 }` | Multikey | Verify an upload is referenced by at most one request; find references before upload deletion | Core |

**Query note:** for `donationRequests_open_bloodGroup_area_neededBy`, equality
filters on `status`, `bloodGroup`, `area` followed by sort `neededBy` use the
index efficiently. If `area` is omitted, the query can still use the
`status + bloodGroup` prefix but may need an in-memory sort; prefer the
`donationRequests_open_neededBy` index for unfiltered/status-only browsing.

### 3.8 `donations`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `donations_request_donor_unique` | `{ requestId: 1, donorId: 1 }` | U | One pledge per donor/request; duplicate/double-submit prevention | Core |
| `donations_donor_createdAt` | `{ donorId: 1, createdAt: -1 }` | — | Donor own history, newest first | Core |
| `donations_createdAt` | `{ createdAt: -1 }` | — | All-status donation funnels/trends over creation date | Stats |
| `donations_request_status_createdAt` | `{ requestId: 1, status: 1, createdAt: -1 }` | — | Pledges for a request filtered by status; counts | Core |
| `donations_status_createdAt` | `{ status: 1, createdAt: -1 }` | — | Admin moderation/status queues | Core |
| `donations_status_completedAt` | `{ status: 1, completedAt: -1 }` | — | Completed donation trends, average completion time | Stats |

### 3.9 `uploads`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `uploads_url_unique` | `{ url: 1 }` | U | Ownership/purpose verification by URL, duplicate URL prevention | Core |
| `uploads_owner_createdAt` | `{ ownerId: 1, createdAt: -1 }` | — | Own upload list | Core |
| `uploads_owner_purpose_createdAt` | `{ ownerId: 1, purpose: 1, createdAt: -1 }` | — | Own uploads filtered by purpose | Core |

### 3.10 `fundingTransactions`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `fundingTransactions_providerSessionId_unique` | `{ providerSessionId: 1 }` | U, Partial `{ providerSessionId: { $type: "string" } }` | Stripe Checkout Session lookup, duplicate prevention once assigned | Core |
| `fundingTransactions_providerPaymentIntentId_unique` | `{ providerPaymentIntentId: 1 }` | U, Partial `{ providerPaymentIntentId: { $type: "string" } }` | PaymentIntent lookup, uniqueness when assigned | Core |
| `fundingTransactions_user_idempotency_unique` | `{ userId: 1, idempotencyKey: 1 }` | U | Idempotent checkout creation, duplicate retry prevention | Core |
| `fundingTransactions_user_createdAt` | `{ userId: 1, createdAt: -1 }` | — | Own payment history | Core |
| `fundingTransactions_status_createdAt` | `{ status: 1, createdAt: -1 }` | — | Admin payment list by status | Core |
| `fundingTransactions_createdAt` | `{ createdAt: -1 }` | — | Recent transactions, conversion/funnel statistics | Stats |
| `fundingTransactions_reference` | `{ "reference.type": 1, "reference.id": 1, status: 1 }` | Partial `{ reference: { $exists: true } }` | Payments for a referenced intent, paid-status checks | Core |
| `fundingTransactions_paidAt` | `{ paidAt: -1 }` | Partial `{ paidAt: { $type: "date" } }` | Paid-date range and revenue aggregations | Stats |

**Why partial unique providerPaymentIntent:** a transaction has no PaymentIntent
ID until Stripe assigns one during payment/processing. A partial unique index
blocks duplicates only once the string exists, without forcing placeholder
values. The crash-window fallback in verified Checkout metadata stores
`transactionId = fundingTransactions._id.toString()`, so it resolves through the
built-in `_id` index with no extra index.

### 3.11 `paymentEvents`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `paymentEvents_eventId_unique` | `{ eventId: 1 }` | U | Webhook idempotency; replay detection | Core |
| `paymentEvents_status_receivedAt` | `{ status: 1, receivedAt: -1 }` | — | Retry/worker backlog, failure monitoring | Core |
| `paymentEvents_receivedAt` | `{ receivedAt: -1 }` | — | All-status webhook health and latency ranges | Stats |
| `paymentEvents_processing_lock` | `{ status: 1, lockedUntil: 1 }` | Partial `{ status: "processing" }` | Stale processing lease reclaim (`lockedUntil <= now`) | Core |
| `paymentEvents_transaction_receivedAt` | `{ transactionId: 1, receivedAt: -1 }` | — | Event audit history for a transaction | Core |
| `paymentEvents_type_receivedAt` | `{ type: 1, receivedAt: -1 }` | — | Event-type monitoring and latency analysis | Secondary |

No TTL is defined for this collection; retention/archival is a finance/audit
policy decision. Never drop processed event IDs while Stripe could still retry
or while audit retention is required.

### 3.12 `rateLimits`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `rateLimits_key_unique` | `{ key: 1 }` | U | Atomic fixed-window bucket lookup/increment | Core |
| `rateLimits_expiresAt_ttl` | `{ expiresAt: 1 }` | TTL `expireAfterSeconds: 0` | Cleanup expired window buckets | Core |

### 3.13 `auditEvents`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| `auditEvents_target_createdAt` | `{ targetType: 1, targetId: 1, createdAt: -1 }` | — | Target audit history | Core |
| `auditEvents_actor_createdAt` | `{ actorId: 1, createdAt: -1 }` | — | Actor activity history | Core |
| `auditEvents_action_createdAt` | `{ action: 1, createdAt: -1 }` | — | Action monitoring | Core |
| `auditEvents_createdAt` | `{ createdAt: -1 }` | — | Recent audit feed | Core |

### 3.14 Conditional BetterAuth `rateLimit`

| Index name | Key pattern | Options | Supports | Priority |
| --- | --- | --- | --- | --- |
| plugin key unique | `{ key: 1 }` | U, Managed | Auth rate-limit bucket lookup | Core |

Do not duplicate or rename BetterAuth's plugin index.

## 4. Aggregation Index Backing

| Dashboard/query concern | Pipeline starting stage | Backing index |
| --- | --- | --- |
| Users by role/status | `users`: `$match { status? }` or no match | `users_role_status_createdAt` / collection scan (small collection) |
| Registrations over time | `users`: `$match { createdAt: range }` | `users_createdAt` |
| Open requests by blood group/area | `donationRequests`: `$match { status: "open", bloodGroup?, area?, neededBy: { $gte: now } }` | `donationRequests_open_bloodGroup_area_neededBy` or `donationRequests_open_neededBy` |
| Open demand in units | `donationRequests`: `$match { status: "open" }` | `donationRequests_open_neededBy` |
| Fulfillment time | `donationRequests`: `$match { status: "fulfilled", fulfilledAt: range }` | `donationRequests_fulfilledAt` partial |
| Request status funnel | `donationRequests`: `$match { createdAt: range, status? }` | `donationRequests_createdAt` / `donationRequests_status_createdAt` |
| Donation status funnel | `donations`: `$match { createdAt: range }` | `donations_createdAt` |
| Completed donations by time | `donations`: `$match { status: "completed", completedAt: range }` | `donations_status_completedAt` |
| Pledges/donations per request | `donations`: `$match { requestId }` | `donations_request_donor_unique` prefix or `donations_request_status_createdAt` |
| Donations by blood group | `donations`: `$match { status: "completed", completedAt: range }` then `$lookup donationRequests` on `_id` | `donations_status_completedAt`; `donationRequests._id` built-in |
| Top donors | `donations`: `$match { status: "completed", completedAt: range }` then group | `donations_status_completedAt` |
| Available verified donors | `donorProfiles`: `$match { isAvailable: true, verificationStatus: "verified" }` | `donorProfiles_verification_availability_filters` prefix `verificationStatus` |
| Funding gross/net by time/purpose | `fundingTransactions`: `$match { status: paid-ish, paidAt: range }` | `fundingTransactions_paidAt` partial |
| Checkout conversion | `fundingTransactions`: `$match { createdAt: range }` | `fundingTransactions_createdAt` |
| Payments for reference | `fundingTransactions`: `$match { "reference.type", "reference.id", status? }` | `fundingTransactions_reference` |
| Webhook health/backlog | `paymentEvents`: `$match { status?, receivedAt: range }` | `paymentEvents_status_receivedAt` (with status) or `paymentEvents_receivedAt` (all statuses) |
| Webhook stale lease reclaim | `paymentEvents`: `$match { status: "processing", lockedUntil: { $lte: now } }` | `paymentEvents_processing_lock` partial |
| Audit feed | `auditEvents`: `$match { createdAt: range }` / target / actor / action | matching `auditEvents_*` index |

Pipeline rules:

- Put `$match` first and back it with an index when one exists. Only small
  low-cardinality collections (for example `users` grouped by role/status with
  no selective filter) may scan when there is no applicable index, and only
  with a bounded result shape. Never start a dashboard pipeline with `$group`
  or `$lookup` across the full collection.
- For `$lookup`, match on `_id` (built-in index) or an indexed foreign field,
  and project only the fields needed by the chart. Do not `$lookup` full user
  documents into results that leave the server.
- For large time-series aggregates, constrain the date range and consider a
  nightly rollup collection only when measurements show it is needed; none is
  created now.
- Group monetary values by `currency`; never sum across currencies.
- Set `allowDiskUse: true` only on admin analytics queries after verifying the
  expected dataset; avoid in request-critical paths.
- Use `$facet` only after an indexed `$match` and with bounded input; otherwise
  run separate indexed queries.

## 5. Unique Constraint Handling

Repositories must translate duplicate-key errors (`code: 11000`) into stable API
outcomes instead of leaking driver errors:

| Collection / unique key | Duplicate scenario | Expected handling |
| --- | --- | --- |
| `users.email` | Concurrent sign-up with same email | BetterAuth handles auth error; Express profile endpoints never write email |
| `accounts (providerId, accountId)` | Duplicate OAuth link | BetterAuth/auth conflict; do not create duplicate account |
| `donorProfiles.userId` | Second profile creation race for same donor | Return existing profile or `409 Conflict`; PUT `/donors/me` is idempotent |
| `donations (requestId, donorId)` | Double-submit/double pledge | Return `409 CONFLICT` (or idempotent existing pledge response if product prefers) |
| `uploads.url` | Provider returns same URL for a concurrent/duplicate upload | Treat as conflict/retry provider; never create two owner records for one URL |
| `fundingTransactions.providerSessionId` | Webhook/creation retry with same session | Resolve to existing transaction; idempotent processing |
| `fundingTransactions.providerPaymentIntentId` | Duplicate intent association | Log anomaly; do not overwrite existing transaction; return safe error |
| `fundingTransactions (userId, idempotencyKey)` | Retried checkout creation | Return the existing pending/active transaction/session response (idempotent) or `409` if unusable |
| `paymentEvents.eventId` | Replayed/concurrent webhook delivery | Existing `processed`/`ignored`: acknowledge no-op; `failed`/stale: reclaim safely; in-flight: do not double-fulfill |
| `rateLimits.key` | Concurrent first request in same bucket | Upsert/retry atomic increment; never fail the request with an unhandled duplicate error |

`E11000` messages from MongoDB include index/key values in some cases; never
return raw error text to clients. Log only safe identifiers and map to
`409`/`422` as appropriate.

## 6. TTL Summary

| Collection.index | Field | TTL | Reason |
| --- | --- | --- | --- |
| `sessions_expiresAt_ttl` | `expiresAt` | `0` | Expired login sessions are disposable |
| `verifications_expiresAt_ttl` | `expiresAt` | `0` | Verification/reset tokens expire |
| `rateLimits_expiresAt_ttl` | `expiresAt` | `0` | Fixed-window buckets expire |
| No TTL | — | — | Financial transactions, payment events, donations, requests, uploads, audit events and JWKS keys require explicit retention/archival policy |

TTL monitor runs asynchronously (MongoDB TTL deletions can lag); code must
always check `expiresAt` explicitly for correctness.

## 7. Build, Migration and Verification

### 7.1 Creation order

1. Back up the target database or confirm snapshot/restore point.
2. Create collections and their validators first (or together with indexes),
   then create indexes with explicit names via a versioned migration script.
   Do not create indexes per request at runtime.
3. Create non-unique indexes first if desired for large backfills; create
   unique indexes after confirming no duplicates exist. Clean duplicates with a
   documented, idempotent data migration before building a unique index.
4. Verify BetterAuth adapter indexes with `db.collection.getIndexes()` before
   adding documented adapter-adjacent indexes to avoid duplicate-key same-name
   conflicts.
5. Test migrations against a production-like dataset and measure build time.

### 7.2 Example index build command

```js
// Illustrative migration snippet for one collection.
db.donations.createIndexes([
  {
    key: { requestId: 1, donorId: 1 },
    name: "donations_request_donor_unique",
    unique: true,
  },
  {
    key: { donorId: 1, createdAt: -1 },
    name: "donations_donor_createdAt",
  },
  {
    key: { requestId: 1, status: 1, createdAt: -1 },
    name: "donations_request_status_createdAt",
  },
  {
    key: { status: 1, createdAt: -1 },
    name: "donations_status_createdAt",
  },
  {
    key: { status: 1, completedAt: -1 },
    name: "donations_status_completedAt",
  },
])
```

### 7.3 Query verification

- Run `explain("executionStats")` for every query pattern in Section 2 against a
  seeded test database. Confirm an `IXSCAN`/index-backed plan where expected
  and compare `totalKeysExamined` and `totalDocsExamined` with returned rows.
- Verify sort avoidance for primary list queries (no blocking in-memory `SORT`
  beyond small result sets).
- Run aggregation pipelines with `.explain("executionStats")` on representative
  ranges; confirm the first `$match` uses an index.
- After deployment, inspect `$indexStats` for unused indexes and Atlas/DB
  slow-query logs; remove or redesign indexes that show no usage after a
  meaningful observation window.
- Revisit indexes whenever a new API query, filter, sort or dashboard metric is
  added; update this document in the same change.

## 8. Anti-Patterns and Rejected Indexes

- **No index on `bio`, `description`, `note`, `responseNote`, `address` or
  `originalName`:** not queried as equality/range in the API; regex/substring
  search would be slow and leak-sensitive. Add Atlas Search or a dedicated
  search design only if product requires it.
- **No public donor-search index now:** architecture explicitly has no donor
  directory; avoid speculative `bloodGroup + area` donor indexes until the
  feature is approved.
- **No TTL on business/financial/audit data:** never auto-delete paid
  transactions, payment events, donations, requests or audit evidence.
- **No unique index on `phone`:** phone is optional and not guaranteed unique in
  current requirements; adding uniqueness would reject valid accounts/families.
- **No index on every status field alone:** compound indexes begin with the
  query's equality/range pattern; redundant single-field indexes increase write
  cost without covering the actual sort/filter shape.
- **No `sparse` + non-sparse duplicate index pair:** choose one index strategy;
  use partial unique for optional provider IDs rather than maintaining two.
- **No storing indexes in application startup code:** serverless cold starts
  and concurrent instances create races; use migrations/CI.

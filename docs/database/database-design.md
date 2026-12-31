# BloodMama Database Design

Status: proposed MongoDB database design for the BloodMama Blood Donation
Platform. This document defines the data model only; it does not implement API
endpoints or create collections.

Related documents:

- [System overview](../architecture/system-overview.md)
- [Backend architecture](../architecture/backend-architecture.md)
- [Authentication and JWT flow](../architecture/authentication-flow.md)
- [API design](../architecture/api-design.md)
- [Security architecture](../architecture/security-architecture.md)
- [Collection schemas](./collection-schemas.md)
- [Index strategy](./index-strategy.md)
- [Relationships and integrity](./relationships.md)

## 1. Design Goals

1. **Server-owned truth.** Roles, statuses, ownership, prices, payment state and
   transaction uniqueness are stored and enforced by trusted server code. No
   authorization or monetary decision is accepted from a client payload.
2. **Separate identity from the blood-donation domain.** BetterAuth owns
   credentials, sessions, accounts and signing keys; Express owns donor
   profiles, requests, donations, uploads, funding transactions and audit data.
3. **Least data, clear sensitivity.** Health-related and contact data is kept
   minimal, scoped to the collections that need it and protected by restricted
   projections.
4. **One canonical identifier type.** MongoDB `ObjectId` is used for every
   document ID and internal reference. API clients treat IDs as opaque strings.
   Legacy string-vs-ObjectId dual handling is intentionally not carried forward.
5. **Query-driven indexing.** Every index maps to a named query or aggregation
   pattern. Lists are paginated and always scoped by server-resolved user IDs.
6. **Safe concurrency.** Status transitions use atomic filters, unique
   constraints prevent duplicate donations/payments, and multi-document
   transitions use MongoDB transactions where the deployment supports them.
7. **Auditable money and administration.** Financial records, processed webhook
   events and administrative audit events are append-only or server-only; card
   data and raw provider payloads are never stored.
8. **Portable across local and Atlas deployments.** The design works on a
   standalone MongoDB for local development with documented atomic fallbacks;
   production should run a replica set so transactions are available.

## 2. Key Design Decisions

### 2.1 Canonical collection names

The collection names requested for BloodMama are canonical:

| Domain concept | API resource / module | Physical collection |
| --- | --- | --- |
| Platform user, role and status | `/api/v1/users`, auth middleware | `users` |
| BetterAuth session | BetterAuth `/api/auth/*` | `sessions` |
| BetterAuth credential / OAuth account | BetterAuth | `accounts` |
| BetterAuth verification token | BetterAuth | `verifications` |
| BetterAuth JWT signing keys | BetterAuth JWT plugin JWKS | `jwks` |
| Donor health/availability profile | `/api/v1/donors` | `donorProfiles` |
| Blood donation request | `/api/v1/blood-requests` | `donationRequests` |
| Donor pledge / donation record | `/api/v1/donations` | `donations` |
| Uploaded image metadata | `/api/v1/uploads` | `uploads` |
| Funding / payment transaction | `/api/v1/payments` | `fundingTransactions` |
| Processed payment webhook events | `/api/v1/webhooks/stripe` | `paymentEvents` |
| Shared API rate-limit counters | Express middleware | `rateLimits` |
| Security and admin audit log | admin / service actions | `auditEvents` |

The architecture documents use conceptual names such as `donors`,
`blood_requests`, `payments`, `payment_events` and `rate_limits`. Those refer to
the same domains; the physical names above are the database source of truth.

### 2.2 BetterAuth collection alignment

BetterAuth's MongoDB adapter defaults to singular collection names (`user`,
`session`, `account`, `verification`, `jwks`). The target schema uses the
explicit names `users`, `sessions`, `accounts`, `verifications` and lets the
JWT plugin keep its plugin-owned `jwks` collection.

This requires configuring BetterAuth's core model names in the auth
implementation phase:

```ts
// Target configuration shape; not implemented in this phase.
user: { modelName: "users" },
session: { modelName: "sessions" },
account: { modelName: "accounts" },
verification: { modelName: "verifications" },
```

The existing `user` collection and legacy HandiGo data need an explicit
migration before cutover (see Section 10). The target design does not maintain
two user collections.

### 2.3 Ownership refinement for admin actions

The architecture states that BetterAuth owns auth collections and Express reads
the user record to resolve role and account status. The API design also exposes
admin actions to change role and status. To keep both requirements consistent,
the write boundary is refined as follows:

- **BetterAuth writes:** user registration fields, name/email/image/password
  credentials, accounts, sessions, verification tokens and JWKS keys.
- **Express reads:** `users` on every authenticated request for current role
  and status.
- **Express admin service writes (narrow exception):** only the audited
  administrative fields `role`, `status`, `statusReason`, `statusChangedAt`,
  `statusChangedBy` and `updatedAt` on `users`. The change and its
  `auditEvents` entry are committed together where transactions are available.
- Express never writes credentials, email, session or account documents.

This boundary is documented here because it clarifies the earlier
"BetterAuth-only writes" wording; the identity owner remains BetterAuth and the
admin exception is limited to audited account moderation fields.

### 2.4 Embedding vs referencing

| Data | Decision | Reason |
| --- | --- | --- |
| Donor health/availability fields | Separate `donorProfiles` document referencing `users._id` | Avoids widening every user lookup with sensitive health data; keeps donor-only indexes small; 1:1 unique constraint. |
| Request attachments | `donationRequests.attachmentIds[]` of `uploads._id` references | Bounded list (maximum 5) read with the request; upload records remain authoritative for ownership/URL metadata. |
| Donation status history | Embedded `statusHistory[]` in `donations` | Bounded lifecycle, always returned with the donation, updated atomically with the status field. |
| Donation request totals | Denormalized `donationRequests.unitsFulfilled` | Enables fast list/detail display and fulfillment checks; maintained transactionally from completed donations. |
| Requester/donor identity and contact data | Referenced via `users._id`; not copied into requests/donations | Avoids stale duplicated PII and lets projections decide when contact details become visible. |
| Payment purpose target | Embedded `fundingTransactions.reference { type, id }` | Supports a generic server-priced payable intent before the exact paid feature is finalized. |
| Stripe webhook events | Separate `paymentEvents` collection | One unique Stripe event ID is global, may arrive before/without a transaction match, and must be deduplicated independently of transaction state. |
| Audit and security evidence | Separate `auditEvents` collection | Cross-domain, append-only and queried by target/actor/action/time. |
| Chat history | Not persisted in v1 | Architecture defines the chatbot as stateless with no database write tools; no collection is added until a retention requirement exists. |
| Notifications, blood inventory, hospital accounts | Not added | No requirement or module in the current architecture; avoid speculative collections. |

## 3. Collection Inventory

### 3.1 BetterAuth-owned collections

| Collection | Purpose | Ownership rule |
| --- | --- | --- |
| `users` | Identity, profile summary, role, account status | BetterAuth writes normal fields; Express admin exception for audited role/status fields; Express reads for auth/RBAC |
| `sessions` | BetterAuth login sessions and session cookie tokens | BetterAuth only |
| `accounts` | Credential and Google OAuth account links, password hash, provider tokens | BetterAuth only |
| `verifications` | Email verification / password reset / OTP tokens | BetterAuth only |
| `jwks` | BetterAuth JWT plugin asymmetric signing keys | BetterAuth only; Express only consumes public JWKS over HTTP |

### 3.2 Express-owned domain collections

| Collection | Why it is necessary |
| --- | --- |
| `donorProfiles` | Donor-specific health/eligibility/availability data must be separate from identity and indexed for donor/admin queries. |
| `donationRequests` | Recipient-owned blood requests with lifecycle, privacy-scoped contact/location and attachment links. |
| `donations` | Many-to-many donor-to-request pledge/donation records with a controlled status machine and unique donor/request constraint. |
| `uploads` | Server-verified ImageBB upload metadata (owner, purpose, MIME, size) so arbitrary URLs cannot be attached to domain records. |
| `fundingTransactions` | Authoritative payment transaction record with server-owned amount, Stripe identifiers, verification state and refund totals. |
| `paymentEvents` | Idempotency and audit trail for signed Stripe webhooks; prevents duplicate fulfillment. |
| `rateLimits` | Shared fixed-window counters for Express rate limits across stateless Vercel instances. |
| `auditEvents` | Append-only administrative/security audit trail. |

### 3.3 Conditional BetterAuth collection

If BetterAuth's database rate-limit storage is enabled for production auth
protection, BetterAuth creates its own plugin-managed `rateLimit` collection
(fields `key`, `count`, `lastRequest`). Its schema and algorithm differ from
the Express `rateLimits` collection, so the two must not be merged. It is
documented as conditional in [collection-schemas.md](./collection-schemas.md).

## 4. Domain Model Overview

```mermaid
flowchart TB
    subgraph Auth["BetterAuth-owned collections"]
        users["users"]
        sessions["sessions"]
        accounts["accounts"]
        verifications["verifications"]
        jwks["jwks"]
    end

    subgraph Domain["Express-owned domain collections"]
        donorProfiles["donorProfiles"]
        donationRequests["donationRequests"]
        donations["donations"]
        uploads["uploads"]
        fundingTransactions["fundingTransactions"]
        paymentEvents["paymentEvents"]
        auditEvents["auditEvents"]
        rateLimits["rateLimits"]
    end

    users -->|"1 : 0..1"| donorProfiles
    users -->|"1 : 0..*"| donationRequests
    users -->|"1 : 0..*"| donations
    users -->|"1 : 0..*"| uploads
    users -->|"1 : 0..*"| fundingTransactions
    donationRequests -->|"1 : 0..*"| donations
    donationRequests -->|"0..5 attachment refs"| uploads
    fundingTransactions -->|"0..* events"| paymentEvents
    users -->|"actor (optional)"| auditEvents
    sessions -.->|"userId"| users
    accounts -.->|"userId"| users
```

The authoritative relationship details, deletion rules and transaction
boundaries are in [relationships.md](./relationships.md).

## 5. State Machines

### 5.1 Account status (`users.status`)

- `active` is the default and required for JWT-authenticated requests.
- `active -> suspended` or `active -> disabled` is an audited admin action.
- `suspended -> active` or `suspended -> disabled` is allowed by admin policy.
- `disabled -> active` requires explicit admin reactivation and audit.
- Users cannot self-change `role`; admin role changes are audited and protected
  by the last-active-admin rule. Any role change away from `donor` must make
  the donor profile unavailable or remove it in the same operation.

### 5.2 Donation request status (`donationRequests.status`)

```mermaid
stateDiagram-v2
    [*] --> open
    open --> fulfilled: unitsFulfilled reaches unitsRequired
    open --> cancelled: requester owner / admin closes early
    open --> expired: neededBy passed / expiry job
    fulfilled --> [*]
    cancelled --> [*]
    expired --> [*]
```

- `fulfilled` means the required units were collected: `unitsFulfilled === unitsRequired`; closing an under-filled request uses `cancelled`.
- `fulfilled`, `cancelled` and `expired` are terminal in v1.
- Status transitions are atomic: update only when the current status matches
  the expected status; a mismatch returns `409 Conflict`.
- Requests with donations are never hard-deleted; they are closed through a
  status transition to preserve donation history.

### 5.3 Donation status (`donations.status`)

```mermaid
stateDiagram-v2
    [*] --> pending: donor pledges
    pending --> accepted: recipient owner / admin moderation
    pending --> declined: recipient owner / admin moderation
    pending --> cancelled: donor cancels / admin moderation
    accepted --> completed: recipient owner marks completed
    accepted --> cancelled: donor cancels / admin moderation
    declined --> [*]
    cancelled --> [*]
    completed --> [*]
```

- `pending` creation sets `donorId` from `req.auth.userId`, never from the
  request body.
- The unique `(requestId, donorId)` constraint allows one donation record per
  donor/request pair; duplicate or double-submitted pledges fail with `409`.
- Completion requires the parent request to still be `open` with
  `unitsFulfilled < unitsRequired`; the completion atomically increments
  `donationRequests.unitsFulfilled` and, when it reaches `unitsRequired`, sets
  the request to `fulfilled` with `fulfilledAt` in the same transaction.
- Once the request is terminal, accepting or completing a donation is rejected
  (`409`); remaining open pledges can only be declined/cancelled under policy.

### 5.4 Funding transaction status (`fundingTransactions.status`)

```mermaid
stateDiagram-v2
    state "partially-refunded" as partiallyRefunded
    [*] --> pending: pending transaction created
    pending --> processing: verified webhook reports processing
    pending --> paid: verified webhook
    pending --> failed: pre-session failure / verified webhook
    pending --> expired: verified webhook (session expired)
    pending --> cancelled: pre-session attempt cancelled
    processing --> paid: verified webhook
    processing --> failed: verified webhook
    paid --> partiallyRefunded: verified partial refund
    paid --> refunded: verified full refund
    partiallyRefunded --> partiallyRefunded: further verified partial refund
    partiallyRefunded --> refunded: verified remaining/full refund
    failed --> [*]
    expired --> [*]
    cancelled --> [*]
    refunded --> [*]
```

- Clients and Checkout success/cancel redirects never change status; redirects
  are UI hints only.
- Before a `providerSessionId` exists, the payment service may mark a failed or
  abandoned checkout attempt `failed`/`cancelled`. Once a provider session
  exists, only a signature-verified, idempotent Stripe webhook may move the
  transaction to `processing`, `paid`, `failed`, `expired`, `partially-refunded`
  or `refunded`.
- `refundedAmountMinor` is cumulative and must satisfy
  `0 <= refundedAmountMinor <= amountMinor`; a partially refunded transaction
  can receive multiple verified partial refunds before becoming `refunded`.
- `fulfillmentStatus` is independent of payment status and records whether the
  domain fulfillment hook for a paid transaction completed.

## 6. Transaction and Consistency Boundaries

MongoDB transactions require a replica set. Production (Atlas or equivalent)
must provide one. Local standalone MongoDB may use the single-document atomic
fallback paths documented below, but multi-document operations should be tested
against a replica set before release.

| Operation | Documents affected | Required consistency rule |
| --- | --- | --- |
| Donation completion | `donations`, `donationRequests` | Require request `open` and `unitsFulfilled < unitsRequired`; update donation `accepted -> completed`, increment `unitsFulfilled`, and set request `fulfilled`/`fulfilledAt` when the threshold is reached in one transaction. |
| Donation request status change | `donationRequests`, `auditEvents` | Guard update with expected current status; append audit entry for admin moderation in the same transaction. |
| Admin role/status change | `users`, optional `donorProfiles`, `auditEvents` | Admin field update, donor profile cleanup when leaving the donor role, and audit entry in one transaction; last-active-admin check prevents orphaning the platform. |
| Stripe webhook processing | `paymentEvents`, `fundingTransactions`, fulfillment target | Claim/insert event uniquely, resolve transaction (provider IDs with verified metadata fallback), verify provider-reported amount/currency against the stored transaction, update using an expected-status guard, run the idempotent fulfillment handler, and mark the event processed. |
| Checkout session creation | `fundingTransactions` then Stripe API | Insert a `pending` transaction with a stable idempotency key and set server-owned Checkout metadata `transactionId` when calling Stripe; persist the session ID after Stripe responds. On pre-session failure mark `failed`/`cancelled`; never create a second transaction for the same user/idempotency key and reconcile via metadata before retrying. |
| User registration | BetterAuth-managed `users`, `accounts`, `sessions` | BetterAuth's transaction option may cover its adapter writes; Express must not interfere. |
| Upload record | `uploads` then optional domain link | Upload metadata is inserted only after ImageBB succeeds; domain service verifies owner/purpose/URL when attaching. |

Single-document atomic patterns are required even when transactions are not
available:

```js
// Example guarded donation transition.
db.donations.findOneAndUpdate(
  { _id: donationId, status: "accepted" },
  {
    $set: { status: "completed", completedAt: now, updatedAt: now },
    $push: {
      statusHistory: {
        status: "completed",
        changedAt: now,
        changedBy: actorUserId,
      },
    },
  },
  { returnDocument: "after" }
)
```

If the filter does not match, the service returns `409 Conflict` (after an
ownership/existence check) rather than retrying blindly.

## 7. Validation Layers

1. **Request validation (authoritative external boundary):** Zod schemas in
   Express validate `params`, `query` and `body`. Inputs that are server-owned
   (`role`, `requesterId`, `donorId`, `ownerId`, `status`, `amountMinor`,
   `currency`, `refundedAmountMinor`, `unitsFulfilled`, `paymentStatus`) are
   rejected or stripped from normal user payloads.
2. **Service/domain invariants:** state-transition rules, ownership/participant
   checks, time bounds (`neededBy` in the future), age/eligibility policy,
   `unitsFulfilled <= unitsRequired`, refund bounds and provider response
   validation are enforced in services and covered by tests.
3. **Database validators (defense in depth):** `$jsonSchema` validators on
   Express-owned collections enforce BSON types, required fields, enums, string
   lengths, numeric minimums and array limits with `validationAction: "error"`.
   Cross-field comparisons are enforced in services (and optionally `$expr` for
   critical invariants such as `unitsFulfilled <= unitsRequired` and
   `refundedAmountMinor <= amountMinor`).
4. **Unique indexes:** `_id`, email, provider session/payment intent IDs,
   idempotency key, upload URL, donor profile userId and donation
   `(requestId, donorId)` duplicates are rejected by MongoDB with `E11000`,
   mapped by repositories to `409` or an idempotent no-op where appropriate.
5. **Auth collection caution:** BetterAuth collections must not use strict
   `additionalProperties: false` validators until tested against the installed
   BetterAuth/plugin schema; adapter-managed fields must remain writable. Apply
   documented validators through migrations whenever BetterAuth is upgraded.

Detailed field rules are in [collection-schemas.md](./collection-schemas.md).

## 8. Security, Privacy and Data Classification

| Collection | Security-sensitive fields | Handling rule |
| --- | --- | --- |
| `users` | `email`, `phone`, `area`, `bio`, `image`; `role`, `status`, `statusReason`, `statusChangedBy` | Return only safe projections; role/status are server/admin-only writes; never expose in public responses; redact in logs. |
| `sessions` | `token`, `ipAddress`, `userAgent` | Never returned by the Express API; BetterAuth handles cookie; redact logs. |
| `accounts` | `password` hash, `accessToken`, `refreshToken`, `idToken` | Never selected by business queries; never logged; BetterAuth-only writes. |
| `verifications` | `value` (verification/reset token) | Short-lived; never logged or returned; TTL cleanup. |
| `jwks` | `privateKey` | Critical secret; BetterAuth-only; encrypted by the JWT plugin using the auth secret by default; never disable encryption in production or expose it through the public JWKS endpoint. |
| `donorProfiles` | `dateOfBirth`, `bloodGroup`, `lastDonationDate`, `availabilityNote`, `area`, `verificationNote` | Health/PII data; no public donor directory; donor own/admin access; minimal projections in participant views. |
| `donationRequests` | `patientName`, `hospitalName`, `address`, `description`, `attachmentIds`, `requesterId` | Contact/location details remain hidden from browsing donors until a pledge is accepted; owner/admin/authorized participant projections only. |
| `donations` | `donorId`, `requestId`, `note`, `responseNote`, `cancelReason`, `statusHistory.changedBy` | Only donor own, recipient owner or admin may see a donation; contact details gated by accepted status. |
| `uploads` | `ownerId`, `url`, `originalName`, `providerAssetId` | Owner/admin only; server-side ImageBB API key never stored in the database. |
| `fundingTransactions` | `userId`, `amountMinor`, `currency`, `checkoutUrl`, Stripe IDs, refund fields | Owner/admin projections only; no card data; writes only by payment service/webhook. |
| `paymentEvents` | `eventId`, `type`, `transactionId`, `lastError` | Server/webhook only; raw provider payloads not stored; admin monitoring sees safe fields. |
| `rateLimits` | `key` (hashed subject identifier) | Server-only; TTL expiry; no user-facing API. |
| `auditEvents` | `actorId`, `action`, `targetType`, `targetId`, `changes` | Admin/security only; append-only; changes must be redacted/allowlisted by the service. |

Additional rules:

- Never store passwords in `users`; password hashes live only in `accounts`
  (BetterAuth-managed).
- Never store raw card data, Stripe webhook secrets, ImageBB API keys, JWTs or
  full provider payloads in MongoDB.
- No public donor listing or direct donor search is supported by this schema;
  donor discovery happens only through a pledge/acceptance workflow.
- Use least-privilege database users; BetterAuth and Express may be given
  separate credentials limited to their owned collections where deployment
  tooling permits.

## 9. Dashboard Aggregation Requirements

All aggregations are admin-only audits unless stated otherwise. Pipelines start
with an indexed `$match` where an applicable index exists and project only
required fields; only small low-cardinality collections without a selective
filter (for example grouping `users` by role/status) may use a bounded scan.
Monetary aggregations are always grouped by `currency`; amounts are never summed
across currencies.

| Dashboard metric | Source collection(s) | Required grouping/filter |
| --- | --- | --- |
| Users by role and status | `users` | `$match` on optional `status`; `$group` by `role`/`status` |
| New registrations over time | `users` | `$match` `createdAt` range; `$group` by UTC day/week |
| Requests by status/blood group/area | `donationRequests` | `$match` status/date range; `$group` by blood group, area, urgency |
| Fulfillment rate and average time to fulfill | `donationRequests` | `$match` status `fulfilled` and `fulfilledAt` range; average `fulfilledAt - createdAt` |
| Open demand in units | `donationRequests` | `$match` `status: open`; sum `unitsRequired - unitsFulfilled` |
| Donations by status (funnel) | `donations` | `$match` `createdAt` range; `$group` by `status` |
| Completed donations over time | `donations` | `$match` `status: completed`, `completedAt` range; group by day/week |
| Average pledge-to-completion time | `donations` | `$match` completed; average `completedAt - createdAt` |
| Donations by blood group | `donations` + `donationRequests` | Completed donations grouped after `$lookup` on request `_id` (or future snapshot if scale requires) |
| Top donors (admin only) | `donations` + `users` | Group completed donations by `donorId`, limit, then project `name`/`image` |
| Available verified donors by blood group/area | `donorProfiles` | `$match` `isAvailable: true`, `verificationStatus: verified`; group by blood group/area |
| Funding gross/net by day/purpose/currency | `fundingTransactions` | `$match` paid-ish statuses and `paidAt` range; sum `amountMinor` and `refundedAmountMinor` |
| Checkout conversion rate | `fundingTransactions` | `$match` `createdAt` range; group by `status` |
| Failed webhook/retry backlog | `paymentEvents` | `$match` `status` in `failed`/`processing` with stale lock; group by type/status |
| Latest admin/sensitive activity | `auditEvents` | `$match` action/actor/target; sort `createdAt` descending, limit |

Example net-funding aggregation:

```js
db.fundingTransactions.aggregate([
  {
    $match: {
      status: { $in: ["paid", "partially-refunded", "refunded"] },
      paidAt: { $gte: startDate, $lt: endDate },
    },
  },
  {
    $group: {
      _id: {
        day: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone: "UTC" } },
        purpose: "$purpose",
        currency: "$currency",
      },
      grossMinor: { $sum: "$amountMinor" },
      refundedMinor: { $sum: "$refundedAmountMinor" },
      netMinor: {
        $sum: { $subtract: ["$amountMinor", "$refundedAmountMinor"] },
      },
      transactions: { $sum: 1 },
    },
  },
  { $sort: { "_id.day": 1 } },
])
```

Detailed pipelines and index backing are covered in
[index-strategy.md](./index-strategy.md) and per-collection sections in
[collection-schemas.md](./collection-schemas.md).

## 10. Migration from Current State

Current repositories use the legacy HandiGo data model and BetterAuth's default
singular collection names. Before BloodMama production data is created:

| Current data | Target | Migration note |
| --- | --- | --- |
| BetterAuth `user` | `users` | Configure BetterAuth `modelName`; map legacy roles: `customer -> recipient`, `technician -> donor`, `admin -> admin`; add default `status: active`; preserve `_id`, email, sessions/accounts references. |
| BetterAuth `session`, `account`, `verification` | `sessions`, `accounts`, `verifications` | Rename via controlled migration alongside BetterAuth modelName configuration; verify adapter reads before deleting old collections. |
| `jwks` | `jwks` | Keep plugin-owned collection; rotate keys if needed; never copy private keys into documentation or logs. |
| Legacy `user.role` values and unknown roles | `users.role` enum | Explicit mapping script; unknown roles must not silently become `admin`; default low-privilege mapping only after review. |
| Legacy `services` | No direct target | HandiGo domain is retired; do not migrate into BloodMama collections. |
| Legacy `bookings` | No direct target; optionally map to `donationRequests`/`donations` only if product confirms historical value | Legacy documents may contain mixed string/ObjectId IDs and denormalized PII; prefer archive-only unless a data migration is explicitly approved. |
| Legacy `payments` | `fundingTransactions` | If historical finance records must be retained, map with new `_id`, preserve external session IDs only when verified, normalize amounts/currency explicitly; never import unverified payment status as paid. |
| Legacy direct client access | No target | All new business writes go through Express; remove direct client MongoDB access. |

Migration steps: backup -> dry-run/validation report -> create target
collections/indexes/validators -> migrate users/roles and auth collections ->
verify BetterAuth login and JWT issuance -> migrate any approved business data
-> switch application configuration -> monitor -> archive/delete legacy
collections after retention approval. All migrations must be idempotent and
re-runnable.

## 11. Open Decisions and Assumptions

These decisions are intentionally deferred and must not be guessed by
implementation code:

1. **Payment purpose / paid feature:** the payable purposes and prices are not
   finalized. `fundingTransactions.purpose` and `reference.type` remain an
   application allowlist that is extended when product decides. The collection
   supports generic server-priced intents today without committing to a
   feature.
2. **AI chatbot persistence:** no chat collection is designed because the
   architecture defines chat as stateless in v1. If history/audit becomes a
   requirement, add a dedicated collection with retention policy.
3. **Donor eligibility thresholds:** `dateOfBirth` and `lastDonationDate` are
   stored, but age/weight/interval rules are policy configuration enforced by
   services, not hard-coded in DB validators.
4. **Multi-role users:** the design keeps one primary `role` per user to match
   the architecture (`donor`, `recipient`, `admin`). If users must both donate
   and request blood, replace this with a capabilities/multi-role model before
   creating dependent UI.
5. **Hospital/staff role:** not included; admin moderation covers oversight. If
   a hospital role is introduced later, add it through an explicit role and
   ownership-policy migration.
6. **Payment refunds granularity:** cumulative refund fields on
   `fundingTransactions` plus individual `paymentEvents` cover totals. If a
   per-refund ledger is needed, add a dedicated `refunds` collection rather
   than embedding unbounded arrays.
7. **Retention policy:** financial/audit records have no TTL by default; upload
   and chat/audit retention must be decided before production. Rate-limit and
   session/verification TTL cleanup are safe operational defaults.
8. **Upload limit:** the design assumes a 5 MiB maximum image size and
   `image/jpeg`, `image/png`, `image/webp`; changing these requires updating
   validators and configuration together.

## 12. Review Summary

- The required collections `users`, `donationRequests` and `fundingTransactions`
  are present with explicit ownership, validation, uniqueness and aggregation
  support.
- Additional collections are limited to those required by the architecture:
  BetterAuth support collections, `donorProfiles`, `donations`, `uploads`,
  `paymentEvents`, `rateLimits` and `auditEvents`.
- Every frequent read/write path is mapped to an index in
  [index-strategy.md](./index-strategy.md); unique constraints protect
  identities, donor profiles, duplicate pledges, upload URLs, payment sessions,
  payment intents, idempotency keys and webhook events.
- Relationships and transaction boundaries are defined in
  [relationships.md](./relationships.md), including deletion/anonymization
  behavior and legacy migration constraints.
- Known product decisions are isolated as explicit open decisions rather than
  being embedded as assumptions in the schema.

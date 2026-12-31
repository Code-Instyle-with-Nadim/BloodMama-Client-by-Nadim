# Relationships and Integrity

Status: proposed relationship, ownership and integrity model for BloodMama
MongoDB. MongoDB does not enforce foreign keys; every relationship below is
validated by the owning Express service, protected by unique indexes where
appropriate and covered by integration tests.

Related documents:

- [Database design](./database-design.md)
- [Collection schemas](./collection-schemas.md)
- [Index strategy](./index-strategy.md)

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o| donorProfiles : "has donor profile"
    users ||--o{ sessions : "owns sessions"
    users ||--o{ accounts : "owns accounts"
    users ||--o{ donationRequests : "creates requests"
    users ||--o{ donations : "pledges donations"
    users ||--o{ uploads : "owns uploads"
    users ||--o{ fundingTransactions : "pays"
    users |o--o{ auditEvents : "acts in"
    donationRequests ||--o{ donations : "receives pledges"
    donationRequests }o--o{ uploads : "references attachments"
    fundingTransactions |o--o{ paymentEvents : "resolved from events"
```

Notes:

- `users |o--o{ auditEvents` is optional on the user side because system and
  webhook actors may have no `actorId`.
- `donationRequests }o--o{ uploads` is implemented by
  `donationRequests.attachmentIds[]` referencing `uploads._id` (bounded to 5);
  an upload is expected to attach to at most one request in v1 (service rule).
- `users.image` soft-references `uploads.url` for avatar images; ownership and
  purpose are validated when the profile image is updated.
- `jwks` and `verifications` have no domain foreign keys. `verifications.identifier`
  commonly matches `users.email`, but this is an auth-layer correlation rather
  than an enforced relationship.
- Conditional BetterAuth `rateLimit` is standalone operational data and is not
  shown in the domain diagram.

## 2. Relationship Matrix

| Parent collection.field | Child collection.field | Cardinality | Delete/update rule | Enforcement |
| --- | --- | --- | --- | --- |
| `users._id` | `sessions.userId` | 1 : 0..* | Cascade/remove sessions on account deletion/logout-all; sessions are disposable | BetterAuth + unique/indexed lookup |
| `users._id` | `accounts.userId` | 1 : 0..* | Remove/anonymize accounts with account deletion; auth-owned | BetterAuth; unique `(providerId, accountId)` |
| `users._id` | `donorProfiles.userId` | 1 : 0..1 | Remove or anonymize donor profile on user deletion/role change; never leave searchable health data | Unique index on `userId`; donors service |
| `users._id` | `donationRequests.requesterId` | 1 : 0..* | Do not hard-delete users with requests; anonymize user PII, keep request ownership id for history/admin | Service ownership check; index `requesterId` |
| `users._id` | `donations.donorId` | 1 : 0..* | Do not delete completed donation history; anonymize user PII; retain donorId reference | Unique `(requestId, donorId)`; index `donorId` |
| `users._id` | `uploads.ownerId` | 1 : 0..* | Remove/anonymize upload metadata under retention policy; never leave dangling public URLs | Owner-scoped upload service |
| `users._id` | `fundingTransactions.userId` | 1 : 0..* | Never hard-delete financial records; anonymize user PII while retaining payer reference for audit/accounting | Payment service; user index |
| `users._id` | `auditEvents.actorId` | 1 : 0..* (optional) | Actor id remains for audit integrity even if user is disabled/anonymized | Append-only audit service |
| `users._id` | `donorProfiles.verifiedBy` / `users.statusChangedBy` | 1 : 0..* | Keep admin id for audit; do not expose in user DTOs | Admin service |
| `uploads._id` | `donationRequests.attachmentIds[]` | 0..5 : 0..1 | Upload must be owned by requester and purpose `request-attachment`; request cancel/expire keeps history; deleting upload must be blocked if referenced | Service validation; `donationRequests_attachmentIds` index; no DB foreign key |
| `donationRequests._id` | `donations.requestId` | 1 : 0..* | Requests with donations are never hard-deleted; close with status | Service + unique/index |
| `users._id` | `donations.statusHistory.changedBy` | 1 : 0..* | Keep actor reference for history; redact in public DTOs | Service sets server-side |
| `fundingTransactions._id` | `paymentEvents.transactionId` | 1 : 0..* | Never delete financial events/transactions; transactionId optional until resolved | Unique eventId; service update |
| `fundingTransactions.reference.id` | `donationRequests._id` when `reference.type = "donation-request"` | 0..* : 0..1 | Polymorphic; verify target exists, belongs to payer and is payable for purpose | Payment service + owning module |

## 3. Ownership and Authorization Map

MongoDB stores ownership fields; Express derives the acting user from the
verified JWT and never accepts ownership from request bodies.

| Resource | Owner field(s) | Read access | Write access |
| --- | --- | --- | --- |
| `users` profile | `_id` | Self; admin safe projection; participants get limited contact only via accepted workflow | Self for allowed fields; admin audited for role/status; BetterAuth for auth/profile fields |
| `donorProfiles` | `userId` | Donor self; admin; authorized recipient only via accepted donation projection | Donor self (profile/availability); admin for verification only |
| `donationRequests` | `requesterId` | Recipient own; donors browse limited active projection; accepted donor sees shared contact/address; admin | Recipient owner (allowed fields/status transitions); admin moderation; system expiry; server totals |
| `donations` | `donorId` + request `requesterId` | Donor own; request owner; admin | Donor own cancellation/note where policy permits; recipient owner accept/decline/complete; admin moderation |
| `uploads` | `ownerId` | Owner; admin; request attachment viewers via request projection | Owner-initiated upload via server; domain services only validate/attach; server marks deleted |
| `fundingTransactions` | `userId` | Owner; admin safe projection | Payment service/webhook only; owner can create checkout intent (server prices amount) |
| `paymentEvents` | — (system) | Admin monitoring only | Webhook handler only after signature verification |
| `auditEvents` | — (append-only) | Admin/security only | Service/admin actions append only |
| `rateLimits` | `key` (hashed subject) | Server middleware only | Server middleware only |

### Ownership scoping examples

- Recipient "my requests": `{ requesterId: req.auth.userId, ...filters }`.
- Donor browsing active requests: `{ status: "open", neededBy: { $gte: now } }`
  with donor-safe projection (no requester email/phone/address before
  acceptance).
- Request detail by a donor: fetch request, verify a donation exists linking
  `donorId = req.auth.userId` and request id; if not, return a privacy-limited
  public/active projection or `404`/`403` according to API policy.
- Donation status update: fetch donation and request; owner check depends on
  actor role and transition:
  - donor can cancel own `pending`/`accepted` donation;
  - request owner can accept/decline `pending` and complete `accepted` donation;
  - admin can moderate via audited endpoint.
- Funding transaction detail: `{ _id, userId: req.auth.userId }` for owner; admin
  may query by id with safe projection.
- Payment checkout intent: verify `reference.id` belongs to caller before
  creating the `pending` transaction; amount/currency resolved from server.

## 4. Referential Integrity Rules

MongoDB references are not foreign keys. Services must enforce:

1. **Reference existence:** every `ObjectId` reference is validated as an
   existing document before insert/update where the relation is required
   (for example `requestId` when pledging, `attachmentIds` when creating a
   request, `reference.id` when creating checkout).
2. **Ownership matches actor:** verifying existence is not enough; the target
   must be owned/participated by the correct user for the operation.
3. **No dangling required references:** e.g. a donation cannot be inserted for a
   deleted/nonexistent request; a second donor profile cannot be inserted for a
   user.
4. **Polymorphic reference validation:** `fundingTransactions.reference.type`
   selects the allowed target collection; unknown types are rejected until a
   purpose is explicitly added.
5. **No cross-module repository imports:** a module resolves related entities
   through the owning module's service, preserving authorization and
   invariants (see [backend-architecture.md](../architecture/backend-architecture.md)).
6. **Read joins:** use `$lookup` only in read projections/aggregations with
   narrow field projections, or prefer batched service-level joins; never let
   raw joined documents leave the server.

### Orphan prevention checklist

| Event | Required cleanup/verification |
| --- | --- |
| User disabled/deleted | Revoke/delete sessions; if deleting, remove/anonymize `accounts`, `donorProfiles`, `uploads` under policy; keep financial/audit records with anonymized references. |
| User role changed away from donor | Mark donor profile unavailable/remove per policy and audit in same operation. |
| Request cancelled/expired/fulfilled | Keep donations for history; reject new pledges and any accept/complete transition once terminal; remaining open pledges are declined/cancelled under policy; do not allow attachment deletion while referenced. |
| Upload deleted | Reject if referenced by an active request or user image; otherwise mark deleted and purge provider asset per policy. |
| Donation completed | Increment request `unitsFulfilled` and set request `fulfilled`/`fulfilledAt` when equality is reached, atomically with donation status update. |
| Refund processed | Update transaction `refundedAmountMinor`/status atomically with event processing; never create duplicate refund totals. |
| Admin role/status change | Write whitelisted `users` fields, donor profile cleanup when leaving donor role, and audit event in the same transaction; enforce "last active admin" invariant before commit. |

## 5. Deletion and Anonymization Policy

| Collection | Allowed delete strategy | Reason |
| --- | --- | --- |
| `users` | Prefer `status: disabled`/anonymization over hard delete when financial/donation/audit history exists. If a user has no retained history, BetterAuth/Express may delete dependent sessions/accounts/donor profile. | Preserve referential integrity and financial/audit records. |
| `sessions`, `verifications`, `rateLimits` | Hard delete or TTL expiry | Disposable operational/auth data. |
| `accounts` | Delete with user deletion/BetterAuth; anonymize if audit requires | Auth credentials/provider tokens. |
| `jwks` | Expire/rotate via BetterAuth; retain grace period keys until tokens expire | JWT verification continuity. |
| `donorProfiles` | Remove/anonymize on user deletion or role change; never public after removal | Sensitive health data minimization. |
| `donationRequests` | No hard delete in v1; status `cancelled`/`expired`; historical retention | Donation history references request. |
| `donations` | No hard delete; retained history | Audit/health/financial integrity. |
| `uploads` | Soft-delete metadata (`status: deleted`) and provider cleanup per retention; never break referenced request/profile | Media retention policy. |
| `fundingTransactions` | Never delete; retain minimum ledger fields; anonymize unrelated PII | Accounting/audit/refund/reconciliation. |
| `paymentEvents` | Never TTL-delete; archive per finance retention policy | Webhook idempotency and audit. |
| `auditEvents` | Append-only; retain per security/legal policy; no app delete | Evidence integrity. |

Anonymization means replacing PII (name, email, phone, image, bio, donor
health fields, uploaded files) while retaining `_id` references and minimal
non-identifying financial/donation/audit fields required for integrity. The
exact retention period is an open policy decision from
[database-design.md](./database-design.md#11-open-decisions-and-assumptions).

## 6. Denormalization and Derived Data

| Derived/denormalized field | Source of truth | Maintenance rule |
| --- | --- | --- |
| `donationRequests.unitsFulfilled` | Count of `donations` with status `completed` for `requestId` | Incremented only inside the guarded donation-completion transaction; never accepted from client. Recompute/audit query for reconciliation: `$match { requestId, status: "completed" } -> $count`. |
| `donationRequests.status` when fulfilled | `unitsFulfilled === unitsRequired` rule | Set in the same transaction as the final completed donation (or by owner/admin action only after equality); under-filled early closure uses `cancelled`. Terminal status protects against later pledge/complete races. |
| `fundingTransactions.refundedAmountMinor` | Verified refund events | Updated atomically from verified webhook events, guarded by status; recompute from Stripe/refund events for reconciliation. |
| `fundingTransactions.status` refund variants | `refundedAmountMinor` vs `amountMinor` | Service sets `partially-refunded`/`refunded` atomically with refund total. |
| `fundingTransactions.fulfillmentStatus` | Owning domain fulfillment result | Payment service records after idempotent handler completes; retry reconciles pending/failed. |
| User contact in request/donation DTOs | `users` collection | Joined/projected at read time only; not copied, avoiding stale/inconsistent PII. |
| Blood group in donation stats | `donationRequests.bloodGroup` | Joined via `$lookup` on `_id`; no snapshot field until performance measurements justify it. |

Invariant checks (for tests/periodic audit):

```js
// Requests whose unitsFulfilled disagrees with completed donations.
db.donationRequests.aggregate([
  {
    $lookup: {
      from: "donations",
      let: { requestId: "$_id" },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$requestId", "$$requestId"] },
                { $eq: ["$status", "completed"] },
              ],
            },
          },
        },
        { $count: "completedCount" },
      ],
      as: "completed",
    },
  },
  {
    $set: {
      expected: { $ifNull: [{ $first: "$completed.completedCount" }, 0] },
    },
  },
  { $match: { $expr: { $ne: ["$unitsFulfilled", "$expected"] } } },
  { $project: { requesterId: 1, unitsRequired: 1, unitsFulfilled: 1, expected: 1 } },
])
```

Reconciliation should also flag any `donationRequests` document where
`status: "fulfilled"` and `unitsFulfilled !== unitsRequired`, or where
`status: "open"` and `unitsFulfilled >= unitsRequired`.

## 7. Cross-Collection Transaction Boundaries

Use a MongoDB session/transaction when the cluster is a replica set:

| Boundary | Transaction contents | On failure |
| --- | --- | --- |
| Complete donation | Require request `open` and `unitsFulfilled < unitsRequired`; update `donations` (`accepted -> completed`, history, `completedAt`); increment `donationRequests.unitsFulfilled`; set request `fulfilled`/`fulfilledAt` when threshold is reached. | Abort all; return `409`/retry only after checking current state. |
| Cancel/decline pledge | Update `donations` status/history; no request totals change (only completed contributions count). | Abort/retry once; status guard prevents double transition. |
| Request moderation/status | Update `donationRequests` status/timestamps; insert `auditEvents` for admin actions. | Abort both; never leave an unaudited admin action. |
| Admin role/status | Update whitelisted fields on `users`; clean up `donorProfiles` when leaving the donor role; insert `auditEvents`; check last-active-admin condition first. | Abort all; return safe conflict if last admin. |
| Stripe webhook | Claim `paymentEvents` (unique eventId) -> resolve transaction by provider IDs or verified metadata `transactionId` fallback -> verify amount/currency against stored transaction -> update `fundingTransactions` state/refund -> run domain fulfillment -> mark `paymentEvents` processed. | If transaction supports it, commit together; if external/provider or cross-document failure occurs, keep event `failed` with sanitized error and let Stripe retry/reconciliation resume idempotently. Never mark processed before fulfillment succeeds. |
| Checkout creation | Insert `fundingTransactions` pending with unique `(userId, idempotencyKey)` -> call Stripe (external, outside DB transaction) with server-set `metadata.transactionId` -> update provider session ID/URL/expiry. | If pre-session creation fails, mark `failed`/`cancelled`; if outcome is unknown, reconcile by idempotency key and metadata before retrying. Never create a second transaction for the same key. |
| Upload + attach | Insert `uploads` for provider result -> domain service validates ownership/purpose and updates request/profile. | A failed attach leaves an owned upload record; cleanup/retention job may mark it deleted later. |

For standalone local MongoDB without transactions, use the guarded single-document
updates described in [database-design.md](./database-design.md#6-transaction-and-consistency-boundaries)
and reconcile derived fields with the invariant queries above. Do not enable
`MONGODB_TRANSACTIONS=true` against a standalone server.

## 8. Concurrency and Race Conditions

| Race | Protection |
| --- | --- |
| Two donors submit the same pledge concurrently | Unique `donations_request_donor_unique`; second insert fails `E11000` -> `409`. |
| Donor completes/cancels while recipient completes | Atomic filter on current `status` in `donations`; only one transition succeeds, other gets `409`. |
| Two recipients/admin complete donations concurrently | Transaction/atomic guard on request `status: "open"` and `unitsFulfilled < unitsRequired`; increment once and set request `fulfilled`/`fulfilledAt` only on the transition that reaches equality; the loser receives `409`. |
| Duplicate checkout POST (retry) | Unique `(userId, idempotencyKey)`; service returns existing checkout transaction/session rather than creating another. |
| Stripe sends the same event twice | Unique `paymentEvents_eventId_unique`; processed/ignored duplicate is acknowledged no-op; failed event reclaim is atomic with lease. |
| Stripe sends concurrent events for same transaction (paid + refund) | Transaction update uses current status/refund guards; event processing serialized/idempotent; totals recomputed or incremented atomically; conflicts logged/retried. |
| Admin demotes/disables another admin concurrently | Last-active-admin check inside transaction/atomic guard on `users`; second action fails with conflict. |
| User changes role while donor profile update in flight | Admin role change transaction updates user + profile availability; donor service re-checks current role/status and request auth context; stale token role is ignored (DB user wins). |
| Request becomes fulfilled while donor tries to pledge | Pledge service re-reads request status inside write; unique/transaction guard rejects pledge when request is no longer open with `409`. |
| Request is cancelled/expired while donation completion is retried | Completion transaction re-reads request and requires `status: "open"` plus `unitsFulfilled < unitsRequired`; terminal requests reject completion with `409`. |

## 9. Legacy and Migration Relationships

| Legacy source | Target relationship impact |
| --- | --- |
| Legacy `user` collection | Map `_id` to `users._id` so sessions/accounts and new references preserve identity; map roles explicitly. |
| Legacy `bookings`/`services` | Not carried into BloodMama relationships unless an approved historical archive mapping is designed; do not create cross-domain foreign keys to retired collections. |
| Legacy `payments` | Never map unverified status to `paid`; if migrating historical finance, map only verified Stripe records with new internal `_id` and explicit provenance. |
| BetterAuth singular collections | Rename/configure model names together and verify all `userId` references still resolve after migration. |
| Legacy mixed string/ObjectId IDs | Normalize to ObjectId references in target; do not keep dual-format lookups from legacy code in new repositories. |

## 10. Review Checklist

- [ ] Every required relationship has an owning service check and test.
- [ ] No hard delete path exists for users with financial/donation/audit history.
- [ ] Cross-collection writes use transactions on replica sets and guarded
      single-document updates on standalone development.
- [ ] Unique constraints are mapped to deterministic API responses without raw
      MongoDB error leakage.
- [ ] Derived totals (`unitsFulfilled`, refund totals, fulfillment status) are
      updated only by their owning services.
- [ ] No personal/health data is copied into read models beyond the documented
      bounded exceptions.
- [ ] Ownership checks run before existence-leaking responses where privacy
      requires `404`/generic `403`.

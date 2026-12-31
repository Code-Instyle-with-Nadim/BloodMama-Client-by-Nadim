# Collection Schemas

Status: proposed MongoDB schema reference for BloodMama. This document defines
the document shape and rules for every collection; it does not implement
models, migrations or endpoints.

Related documents:

- [Database design](./database-design.md)
- [Index strategy](./index-strategy.md)
- [Relationships and integrity](./relationships.md)

## 1. Conventions

| Convention | Rule |
| --- | --- |
| Primary key | `_id: ObjectId` on every document; API returns it as a string. |
| Internal references | `ObjectId` in the referenced collection's `_id`; never store two ID formats as legacy HandiGo code does. |
| Dates | BSON `Date`, stored in UTC. Relative rules (for example `neededBy` must be in the future) are enforced by services at write time. |
| Integer values | BSON `int`/`long` (never `double`); services must write integer values for counts, units, byte sizes and monetary minor units. |
| Money | `amountMinor` / `refundedAmountMinor` are integer minor units (for example cents) plus ISO 4217 lowercase `currency`. Amounts are never accepted from clients. |
| Optional fields | Omit fields that have no value; do not store empty strings as placeholders. Fields documented as nullable allow `null` only when the table says so. |
| Required vs default | "Required" means the persisted document must contain the field. Defaults are applied by the service or BetterAuth adapter on create; DB validators enforce required/enum/type/limits. |
| Server-only fields | Fields marked **server-only** can never be mass-assigned from a request body. Zod schemas reject/strip them; only the owning service sets them. |
| Validation | Zod at the API boundary is the primary input validator. `$jsonSchema` on Express-owned collections is defense in depth. Service invariants enforce cross-field and state rules. |
| Indexes | Key definitions and names are authoritative in [index-strategy.md](./index-strategy.md); each collection below lists its logical keys. |

### BetterAuth collections

BetterAuth's core collections (`users`, `sessions`, `accounts`,
`verifications`) must be mapped with explicit `modelName` configuration so the
physical names match this document. BetterAuth owns their normal writes; the
Express admin service has one narrow audited exception on `users` described in
[Section 2.1](#21-users). `jwks` is plugin-owned and keeps its plugin name.

---

## 2. BetterAuth-Owned Collections

### 2.1 `users`

**Purpose:** Identity and platform account record used by BetterAuth and by
Express for authentication context, RBAC and safe profile views. This is the
`users` collection requested by the domain requirements.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key; API exposes as string user id (`sub` in JWT). |
| `name` | `string` | Yes | — | Trimmed; 2–80 characters. |
| `email` | `string` | Yes | — | Unique; normalized lowercase; valid email shape; max 254. Auth-owned. |
| `emailVerified` | `boolean` | Yes | `false` | Auth-owned. |
| `image` | `string` | No | omitted | Hosted image URL; if present, must be an `https://` URL recorded in `uploads` (purpose `avatar`) or an allowed hosted URL. Max 2048. |
| `role` | `string` | Yes | `donor` | Enum: `donor`, `recipient`, `admin`. Server-assigned; public sign-up allows only `donor`/`recipient`; admin is provisioned. Self-service immutable; only an audited admin action may change it. |
| `status` | `string` | Yes | `active` | Enum: `active`, `suspended`, `disabled`. **server-only**; Express rejects requests for non-active users. |
| `statusReason` | `string` | No | omitted | Max 500; admin-only visibility; **server-only**. |
| `statusChangedAt` | `Date` | No | omitted | Set with status change; **server-only**. |
| `statusChangedBy` | `ObjectId` | No | omitted | References `users._id` of the admin actor; **server-only**. |
| `phone` | `string` | No | omitted | Max 30; normalized format; PII. Never returned in public lists. |
| `area` | `string` | No | omitted | Max 80; general area/city, not exact address. |
| `bio` | `string` | No | omitted | Max 500; plain text. |
| `createdAt` | `Date` | Yes | now | Adapter/auth managed. |
| `updatedAt` | `Date` | Yes | now | Updated on any change. |

**Required / optional:** `_id`, `name`, `email`, `emailVerified`, `role`,
`status`, `createdAt`, `updatedAt` are required; contact/profile fields are
optional.

**Enums and validation rules**

- `role` enum: `donor | recipient | admin`. Reject any other value, including
  legacy `customer`, `technician` or unknown roles after migration.
- `status` enum: `active | suspended | disabled`.
- `email`: unique and lowercase; BetterAuth enforces uniqueness and the adapter
  creates the unique index. Email is not editable through the profile API.
- Email/phone/area/bio lengths mirror the existing BetterAuth hooks and must be
  updated together when role values change.
- Do not add `banned`/`banReason` fields alongside `status`; pick one account
  status model to avoid conflicting sources of truth.
- BetterAuth collections should use a permissive validator (or no strict
  `additionalProperties: false`) until verified against the installed BetterAuth
  schema; otherwise adapter upgrades can fail to write new fields.

**Relationships**

- 1 : 0..1 with `donorProfiles.userId` (only meaningful for donors).
- 1 : 0..* with `sessions.userId`, `accounts.userId`, `donationRequests.requesterId`,
  `donations.donorId`, `uploads.ownerId`, `fundingTransactions.userId`,
  `auditEvents.actorId`, and `users.statusChangedBy` / `donorProfiles.verifiedBy`.
- `image` softly references an `uploads.url` (ownership validated on update).

**Indexes and unique constraints (summary)**

- Unique `{ email: 1 }` (BetterAuth adapter managed).
- `users_role_status_createdAt` on `{ role: 1, status: 1, createdAt: -1 }` for
  admin user lists and role/status statistics.
- `users_status_createdAt` on `{ status: 1, createdAt: -1 }` for admin status
  filters.
- `users_createdAt` on `{ createdAt: -1 }` for recent registrations and
  time-range registration aggregates.

**Security-sensitive fields:** `email`, `phone`, `area`, `bio`, `image`;
`role`, `status`, `statusReason`, `statusChangedAt`, `statusChangedBy`. Never
serialize the raw user document; use explicit DTO projections. Never expose
email/phone in donor browsing or public pages. Role/status writes go through
the audited admin service (or BetterAuth for normal profile fields).

**Aggregation requirements**

- Users by role and status: `$match { status? }` -> `$group` by `role`/`status`.
- New registrations over time: `$match { createdAt: { $gte, $lt } }` -> group
  by UTC day/week.
- Active user counts: `$match { status: "active" }` -> count/group by role.
- Admin list search by role/status sorted by `createdAt`.

---

### 2.2 `sessions`

**Purpose:** BetterAuth session records backing the HttpOnly session cookie.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `userId` | `ObjectId` | Yes | — | References `users._id`; cascade on user removal is application-managed. |
| `token` | `string` | Yes | — | Unique session token; **critical secret**; never logged or returned by Express. |
| `expiresAt` | `Date` | Yes | — | Session expiry; expired sessions are invalid even before cleanup. |
| `ipAddress` | `string` | No | omitted | PII/security metadata; max 64. |
| `userAgent` | `string` | No | omitted | Max 500. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Relationships:** Many sessions belong to one `users` document via `userId`.

**Indexes and unique constraints:**

- Unique `{ token: 1 }` (BetterAuth adapter managed).
- `{ userId: 1 }` (BetterAuth adapter managed).
- TTL `sessions_expiresAt_ttl` on `{ expiresAt: 1 }` with
  `expireAfterSeconds: 0` as an operational cleanup index; verify against the
  installed BetterAuth version before adding. Expired sessions are rejected by
  session lookup regardless.

**Security-sensitive fields:** `token`, `ipAddress`, `userAgent`. Only
BetterAuth reads/writes sessions; Express never accepts session tokens.

**Aggregation requirements:** Active-session counts by user/date are optional
operational metrics only; no business dashboard depends on them. If queried,
`$match { expiresAt: { $gt: now } }` then group/count; do not expose IP/user
agent in admin summaries.

---

### 2.3 `accounts`

**Purpose:** BetterAuth credential and OAuth account links (password hash,
Google OAuth identifiers/tokens) per user.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `userId` | `ObjectId` | Yes | — | References `users._id`. |
| `accountId` | `string` | Yes | — | Provider account identifier (OAuth subject or local id); max 255. |
| `providerId` | `string` | Yes | — | Provider key, e.g. `credential`, `google`; max 64. |
| `accessToken` | `string` | No | omitted | OAuth access token; **critical secret**, server-only, never returned. |
| `refreshToken` | `string` | No | omitted | OAuth refresh token; **critical secret**, server-only. |
| `idToken` | `string` | No | omitted | OAuth ID token; **critical secret**, server-only. |
| `accessTokenExpiresAt` | `Date` | No | omitted | |
| `refreshTokenExpiresAt` | `Date` | No | omitted | |
| `scope` | `string` | No | omitted | OAuth scopes; max 500. |
| `password` | `string` | No | omitted | Password hash for credential accounts; **critical secret**, server-only, never logged. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Enums and validation rules**

- `providerId` is controlled by BetterAuth configuration; expected values are
  `credential` and `google`. Unknown providers require explicit config review.
- One credential or Google account per provider/accountId combination; enforce
  unique `(providerId, accountId)`.
- Password policy (minimum 6, upper/lowercase) is enforced by BetterAuth hooks
  and registration validation, not by reading `password` from business APIs.

**Relationships:** Many accounts belong to one `users` document. Removing a
user must remove/link-anonymize accounts and sessions through BetterAuth or a
controlled admin deletion flow.

**Indexes and unique constraints:**

- `{ userId: 1 }` (BetterAuth adapter managed).
- Unique `accounts_provider_account_unique` on `{ providerId: 1, accountId: 1 }`
  (design-added; verify it does not conflict with an adapter-created index).

**Security-sensitive fields:** `password`, `accessToken`, `refreshToken`,
`idToken`, `scope`. Business repositories must never select these fields; logs
must redact them; password hashes are never returned by any API.

**Aggregation requirements:** Sign-up method counts (credential vs Google) can
be computed by `$group` on `providerId`; do not expose tokens or per-user
provider account IDs in dashboards.

---

### 2.4 `verifications`

**Purpose:** Short-lived BetterAuth verification values (email verification,
password reset, OTP-like tokens).

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `identifier` | `string` | Yes | — | Usually email or a scoped identifier; max 255; indexed. |
| `value` | `string` | Yes | — | Secret token/hash; **critical secret**; never logged/returned. |
| `expiresAt` | `Date` | Yes | — | Expiry time. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Relationships:** No mandatory `ObjectId` foreign key; `identifier` commonly
matches `users.email` for account-related verification. Do not assume a
referential constraint; validate identifier format in BetterAuth/service.

**Indexes and unique constraints:**

- `{ identifier: 1 }` (BetterAuth adapter managed; not necessarily unique).
- TTL `verifications_expiresAt_ttl` on `{ expiresAt: 1 }` with
  `expireAfterSeconds: 0` as an operational cleanup index; expired values are
  rejected by BetterAuth even before cleanup.

**Security-sensitive fields:** `value`, `identifier` when it contains an email.
Server/BetterAuth only; never expose through Express endpoints.

**Aggregation requirements:** None required for business dashboards. Optional
operational count of expired verification rows for cleanup monitoring only.

---

### 2.5 `jwks`

**Purpose:** BetterAuth JWT plugin asymmetric signing keys used to issue JWTs
from Next.js and publish public keys through `/api/auth/jwks` for Express
verification.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Key id; the adapter/plugin exposes the string form as the JWT `kid`. |
| `publicKey` | `string` | Yes | — | JSON-serialized public JWK; public but still server data. |
| `privateKey` | `string` | Yes | — | JSON-serialized private JWK, encrypted by the JWT plugin using the auth secret by default; **critical secret**. Never disable encryption in production. |
| `createdAt` | `Date` | Yes | now | |
| `expiresAt` | `Date` | No | omitted | Key rotation expiry; rotation grace period must exceed JWT TTL. |
| `alg` | `string` | No | plugin default (`EdDSA`) | Algorithm such as `EdDSA`; must match Express accepted algorithm list. |
| `crv` | `string` | No | plugin default (`Ed25519`) | Curve such as `Ed25519`. |

**Enums and validation rules:** `alg`/`crv` are configured by the JWT plugin;
Express verifier accepts only the configured algorithms and rejects `none` or
unexpected algorithms. Never copy private keys to application collections,
logs or documentation. Key rotation is managed by the plugin; the grace period
must exceed the maximum JWT lifetime (for example JWT `15m`, grace period well
above that). The stored `privateKey` value is encrypted ciphertext under the
default plugin configuration and must never be returned by the public JWKS
endpoint.

**Relationships:** No domain foreign keys. Express does not read this
collection directly; it fetches public keys from the BetterAuth JWKS endpoint
and caches them.

**Indexes and unique constraints:** `_id` only is required. Optional
non-unique `{ expiresAt: 1 }` (`jwks_expiresAt`) for maintenance/cleanup of
expired keys; the collection is tiny, so no other index is justified.

**Security-sensitive fields:** `privateKey` (critical). `publicKey` is
published only through the JWKS endpoint and must never include private key
material.

**Aggregation requirements:** None. Key count/age monitoring is operational
only; never expose key material in dashboards.

---

### 2.6 Conditional `rateLimit` (BetterAuth plugin-managed)

If BetterAuth's database-backed rate limiting is enabled
(`rateLimit.storage = "database"`), BetterAuth creates its own `rateLimit`
collection. It is separate from Express's `rateLimits` collection.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | |
| `key` | `string` | Yes | — | Unique rate-limit bucket key; **server-only**; may contain hashed subject data. |
| `count` | `number` | Yes | — | Request count in current window; BetterAuth managed. |
| `lastRequest` | `number`/`long` | Yes | now (ms) | Last request timestamp in milliseconds; BetterAuth managed. |

**Indexes:** unique `{ key: 1 }` (plugin managed). BetterAuth's database
storage prunes rows using `lastRequest` and its configured windows, so no TTL
index is part of the plugin schema; do not add a TTL index without checking
that cleanup behavior on upgrade.

**Security-sensitive fields:** `key` (bucket identifier). Never expose to
clients; BetterAuth-only writes.

**Aggregation requirements:** None for business dashboards; optional
operational monitoring of auth throttling only.

---

## 3. Express-Owned Domain Collections

### 3.1 `donorProfiles`

**Purpose:** Donor-specific health/eligibility and availability information,
kept separate from the identity/user document. One document per donor.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `userId` | `ObjectId` | Yes | — | References `users._id`; immutable; unique. **server-only**. |
| `bloodGroup` | `string` | Yes | — | Enum: `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`. |
| `dateOfBirth` | `Date` | Yes | — | Must be in the past; age/eligibility thresholds applied by service as policy. Health data. |
| `area` | `string` | Yes | — | 2–80 characters; general city/area for matching, not exact address. |
| `isAvailable` | `boolean` | Yes | `false` | Donor opt-in availability; default false until donor explicitly enables. |
| `availabilityNote` | `string` | No | omitted | Max 200 characters; plain text. |
| `lastDonationDate` | `Date` | No | omitted | Must not be in the future; used for eligibility interval policy. |
| `verificationStatus` | `string` | Yes | `unverified` | Enum: `unverified`, `verified`, `rejected`. **server/admin-only** for transitions. |
| `verifiedAt` | `Date` | No | omitted | Set when verified. **server-only**. |
| `verifiedBy` | `ObjectId` | No | omitted | References `users._id` of admin. **server-only**. |
| `verificationNote` | `string` | No | omitted | Max 500; admin-only reason/note; **server-only**. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** Required fields as above; profile creation requires
the donor's own `bloodGroup`, `dateOfBirth` and `area`. `userId` and
verification fields are service/admin controlled.

**Enums and validation rules**

- Blood groups are exactly the eight standard values listed above.
- `verificationStatus` transitions are admin-only; reject a public/donor write
  (mass assignment is rejected by Zod schema).
- Eligibility: `dateOfBirth` must be before today; `lastDonationDate` must not
  be in the future; exact minimum age, maximum age and donation interval are
  service policy constants to be confirmed. Do not hard-code unconfirmed
  medical thresholds in the database validator.
- `isAvailable` must be explicit in availability updates; default false on
  create.

**Relationships**

- `userId` -> `users._id`, exactly one profile per donor (unique). Deleting a
  user must remove or anonymize the donor profile; do not leave searchable
  health data behind.
- `verifiedBy` -> `users._id` (admin actor, optional).

**Indexes and unique constraints:**

- Unique `donorProfiles_userId_unique` on `{ userId: 1 }`.
- `donorProfiles_verification_updatedAt` on
  `{ verificationStatus: 1, updatedAt: -1 }` for default admin verification
  queues/lists.
- `donorProfiles_verification_availability_filters` on
  `{ verificationStatus: 1, isAvailable: 1, bloodGroup: 1, area: 1, updatedAt: -1 }`
  for filtered admin/verified-available views and availability aggregates.
- `donorProfiles_updatedAt` on `{ updatedAt: -1 }` (secondary, admin recent
  list).

**Security-sensitive fields:** `dateOfBirth`, `bloodGroup`, `lastDonationDate`,
`area`, `availabilityNote`, `verificationStatus`, `verificationNote`,
`verifiedBy`. No public donor directory or donor search endpoint; recipients
see donor details only through an accepted pledge. Return safe DTOs; never log
health payloads.

**Aggregation requirements**

- Available verified donors by blood group/area:
  `$match { isAvailable: true, verificationStatus: "verified" }` -> `$group`
  on `bloodGroup`/`area`.
- Verification backlog: count by `verificationStatus`, index-backed by
  `donorProfiles_verification_updatedAt`.
- Not used for public blood bank inventory (no inventory collection is
  designed because none is in architecture requirements).

---

### 3.2 `donationRequests`

**Purpose:** Recipient-owned blood donation requests (API resource
`/api/v1/blood-requests`), including need details, privacy-scoped location,
status lifecycle and bounded attachments.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `requesterId` | `ObjectId` | Yes | — | References `users._id`; owner; immutable; **server-only** from `req.auth.userId`. |
| `bloodGroup` | `string` | Yes | — | Enum: eight standard blood groups. |
| `unitsRequired` | `int` | Yes | `1` | Min 1, max 20. |
| `unitsFulfilled` | `int` | Yes | `0` | Min 0, max `unitsRequired`; **server-only**; maintained from completed donations. |
| `patientName` | `string` | No | omitted | Max 80; sensitive; restrict DTO exposure. |
| `hospitalName` | `string` | No | omitted | Max 120; can be restricted with address. |
| `area` | `string` | Yes | — | 2–80; general area/city for matching. |
| `address` | `string` | No | omitted | Max 200; exact location/hospital address; sensitive; reveal only to owner, accepted donor and admin. |
| `neededBy` | `Date` | Yes | — | Must be in the future at creation; service may enforce a reasonable maximum horizon. |
| `urgency` | `string` | Yes | `normal` | Enum: `normal`, `urgent`, `critical`. |
| `description` | `string` | No | omitted | Max 1000; plain text; shown only in role-appropriate projections. |
| `attachmentIds` | `ObjectId[]` | Yes | `[]` | Max 5 unique IDs referencing `uploads._id`; must belong to `requesterId` with purpose `request-attachment`; **server-validated**. |
| `status` | `string` | Yes | `open` | Enum: `open`, `fulfilled`, `cancelled`, `expired`; **server-only** transitions. |
| `fulfilledAt` | `Date` | No | omitted | Set when status becomes `fulfilled`; **server-only**. |
| `cancelledAt` | `Date` | No | omitted | Set when status becomes `cancelled`; **server-only**. |
| `cancelReason` | `string` | No | omitted | Max 500; **server-only** on status change. |
| `expiredAt` | `Date` | No | omitted | Set when status becomes `expired`; **server-only**. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** `_id`, `requesterId`, `bloodGroup`, `unitsRequired`,
`unitsFulfilled`, `area`, `neededBy`, `urgency`, `attachmentIds`, `status`,
`createdAt`, `updatedAt` are required; PII/notes/timestamps for optional
statuses are optional.

**Enums and validation rules**

- `bloodGroup`: eight standard values.
- `urgency`: `normal | urgent | critical`.
- `status`: `open | fulfilled | cancelled | expired`; only allowed transitions
  in [database-design.md](./database-design.md#52-donation-request-status-donationrequestsstatus):
  `open -> fulfilled`, `open -> cancelled`, `open -> expired`; terminal states
  are immutable.
- `fulfilled` is allowed only when `unitsFulfilled === unitsRequired`; closing
  an under-filled request is `cancelled` (or `expired` by the expiry job), never
  `fulfilled`.
- Creation validation: `unitsRequired` integer 1–20; `unitsFulfilled` always 0
  on insert regardless of payload; `neededBy` after now; `area` non-empty;
  `attachmentIds` array of ≤5 unique ObjectIds owned by requester and purpose
  `request-attachment`; `requesterId` and `status` come from server, never body.
- Updates use status-guarded atomic updates; owner can update allowed request
  fields only while `open`; admin moderation is audited.
- Cross-field invariant: `0 <= unitsFulfilled <= unitsRequired`; status
  `fulfilled` implies `unitsFulfilled === unitsRequired` and `fulfilledAt` is
  set; `cancelled` sets `cancelledAt`; `expired` sets `expiredAt`.
- Requests with existing donations are never hard-deleted; DELETE is either
  disabled or mapped to cancel by the service.

**Relationships**

- `requesterId` -> `users._id` (one recipient user owns many requests).
- 1 : 0..* with `donations.requestId` (pledges/donations against the request).
- `attachmentIds[]` -> `uploads._id` (0–5 referenced uploads; service enforces
  ownership/purpose and prevents attaching another user's upload).
- `requesterId` is used for ownership; requester phone/email come from `users`
  and are exposed only per privacy policy.

**Indexes and unique constraints:**

- `donationRequests_requester_createdAt` on `{ requesterId: 1, createdAt: -1 }`
  for recipient "my requests" lists.
- `donationRequests_open_neededBy` on `{ status: 1, neededBy: 1 }` for active
  browse sorted by deadline and expiry sweeps.
- `donationRequests_open_bloodGroup_area_neededBy` on
  `{ status: 1, bloodGroup: 1, area: 1, neededBy: 1 }` for filtered donor
  browsing.
- `donationRequests_status_createdAt` on `{ status: 1, createdAt: -1 }` for
  admin/status lists.
- `donationRequests_createdAt` on `{ createdAt: -1 }` (secondary, global recent
  admin list).
- `donationRequests_fulfilledAt` partial index on `{ fulfilledAt: -1 }` with
  `partialFilterExpression: { status: "fulfilled" }` for fulfillment time
  statistics.
- `donationRequests_attachmentIds` on `{ attachmentIds: 1 }` (multikey) to
  verify an upload is referenced by at most one request and to find references
  before upload deletion/retention cleanup.
- No unique business key beyond `_id`; duplicate submissions are prevented by
  idempotency/route UX and are tolerable as separate requests unless product
  defines a dedupe key later.

**Security-sensitive fields:** `requesterId`, `patientName`, `hospitalName`,
`address`, `description`, `attachmentIds`, `neededBy` (combined with location),
`unitsFulfilled`, `status`, timestamps, `cancelReason`. Donor browsing
projection must hide requester contact/email/phone and exact `address` until a
pledge is accepted; admin/owner projections are explicit. Never accept
`requesterId`, `status`, `unitsFulfilled` or timestamps from client writes.

**Aggregation requirements**

- Active requests by blood group/area/urgency:
  `$match { status: "open", neededBy: { $gte: now } }` -> `$group` by blood
  group/area/urgency; index `donationRequests_open_neededBy` or
  `donationRequests_open_bloodGroup_area_neededBy`.
- Demand in units: sum `{ $subtract: ["$unitsRequired", "$unitsFulfilled"] }`
  after matching open requests.
- Fulfillment rate and average time to fulfill: match `status: "fulfilled"` and
  `fulfilledAt` range; compute count and average of
  `fulfilledAt - createdAt`; backed by the partial fulfilledAt index.
- Overdue/expiring requests: `{ status: "open", neededBy: { $lte: cutoff } }`;
  index `donationRequests_open_neededBy`.
- Request status distribution over time: `{ status }` filtered by
  `createdAt`/`fulfilledAt`.

---

### 3.3 `donations`

**Purpose:** Donor pledge and blood donation record linking one donor to one
donation request, with controlled status transitions and lifecycle timestamps.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `requestId` | `ObjectId` | Yes | — | References `donationRequests._id`; immutable; **server-only**. |
| `donorId` | `ObjectId` | Yes | — | References `users._id`; immutable; **server-only** from `req.auth.userId`. |
| `status` | `string` | Yes | `pending` | Enum: `pending`, `accepted`, `declined`, `cancelled`, `completed`; **server-only** transitions. |
| `note` | `string` | No | omitted | Max 500; donor's pledge message. |
| `responseNote` | `string` | No | omitted | Max 500; recipient/admin response; restrict visibility. |
| `cancelReason` | `string` | No | omitted | Max 500; set on cancellation. |
| `acceptedAt` | `Date` | No | omitted | Set when status becomes `accepted`. |
| `declinedAt` | `Date` | No | omitted | Set when status becomes `declined`. |
| `cancelledAt` | `Date` | No | omitted | Set when status becomes `cancelled`. |
| `completedAt` | `Date` | No | omitted | Set when status becomes `completed`. |
| `statusHistory` | `array<object>` | Yes | `[]` | Append-only max 20 entries; each `{ status: enum, changedAt: Date, changedBy: ObjectId, note?: string }`; `changedBy` references `users._id`; **server-only**. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** `_id`, `requestId`, `donorId`, `status`,
`statusHistory`, `createdAt`, `updatedAt` required; all optional notes and
status-specific timestamps depend on transitions.

**Enums and validation rules**

- `status` enum: `pending | accepted | declined | cancelled | completed`.
- Allowed transitions:
  - `pending -> accepted`, `pending -> declined`, `pending -> cancelled`
  - `accepted -> completed`, `accepted -> cancelled`
  - `declined`, `cancelled`, `completed` are terminal.
- Status updates must be atomic with filter `{ _id, status: expectedStatus }`;
  on success push a `statusHistory` entry and set the matching timestamp; a
  failed filter returns `409` (after ownership/existence handling).
- Unique constraint prevents a donor pledging twice to the same request; if
  product later allows re-pledging after cancellation/decline, replace the
  unique index with a documented active-pledge strategy in a migration.
- `completedAt` only present when status is `completed`; `acceptedAt` when
  accepted/completed (accepted timestamp preserved if completed).
- `accepted -> completed` is allowed only while the parent request is `open`
  and `unitsFulfilled < unitsRequired`. Completion must atomically increment
  the request counter and set request `fulfilled`/`fulfilledAt` on reaching
  `unitsRequired`; never complete a donation for a terminal request.
- Donor cannot set `status`, `donorId`, timestamps, response notes or history
  entries directly. Recipient owner/admin controls accept/decline/complete;
  donor may cancel own pending/accepted pledge; admin moderation is audited.

**Relationships**

- `requestId` -> `donationRequests._id` (many donations per request).
- `donorId` -> `users._id` (many donations per donor over time; one per
  request due to unique pair).
- `statusHistory.changedBy` -> `users._id` (actor).
- Ownership is derived: donor sees own donations; recipient owner sees
  donations for their requests; admin sees all via admin policy.

**Indexes and unique constraints:**

- Unique `donations_request_donor_unique` on `{ requestId: 1, donorId: 1 }`.
- `donations_donor_createdAt` on `{ donorId: 1, createdAt: -1 }` for donor
  history.
- `donations_createdAt` on `{ createdAt: -1 }` for all-status creation-date
  funnels and trends.
- `donations_request_status_createdAt` on
  `{ requestId: 1, status: 1, createdAt: -1 }` for request pledges and
  completion counts.
- `donations_status_createdAt` on `{ status: 1, createdAt: -1 }` for admin
  moderation/pending queues.
- `donations_status_completedAt` on `{ status: 1, completedAt: -1 }` for
  completed-donation statistics and date-range aggregation.

**Security-sensitive fields:** `donorId`, `requestId`, `note`, `responseNote`,
`cancelReason`, `statusHistory.changedBy`, status/timestamps. Donor contact
details must not be exposed to requesters before acceptance; other donors must
not see a donor's pledges. Never accept `donorId`/`status` from request body.

**Aggregation requirements**

- Completed donations over time: match `{ status: "completed", completedAt:
  range }`, group by day/week; index `donations_status_completedAt`.
- Donation funnel: match `createdAt` range (or requestId), group by `status`.
- Average pledge-to-completion time: completed donations, average
  `completedAt - createdAt`.
- Donations per request: match `requestId`, group by `status` or count
  `completed`; index `donations_request_status_createdAt`.
- Donations by blood group: completed donations + `$lookup` to
  `donationRequests` on `_id`; project only `bloodGroup`.
- Top donors: group completed by `donorId`, sort/limit, then `$lookup` to
  `users` and project only `name`, `image`, `area`.

---

### 3.4 `uploads`

**Purpose:** Metadata and ownership records for images uploaded to ImageBB.
Prevents arbitrary remote image URLs from being attached to user/domain
records and keeps the ImageBB API key server-side.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `ownerId` | `ObjectId` | Yes | — | References `users._id`; immutable; **server-only**. |
| `purpose` | `string` | Yes | — | Enum: `avatar`, `request-attachment`. |
| `provider` | `string` | Yes | `imagebb` | Enum: `imagebb` (only supported provider in v1). |
| `url` | `string` | Yes | — | Unique hosted HTTPS URL returned by ImageBB; max 2048; never accepted from client. |
| `providerAssetId` | `string` | No | omitted | ImageBB asset identifier; server-only; max 255. |
| `mimeType` | `string` | Yes | — | Enum: `image/jpeg`, `image/png`, `image/webp`. |
| `sizeBytes` | `int` | Yes | — | 1 to 5,242,880 (5 MiB); configurable only if validator/config updated together. |
| `width` | `int` | No | omitted | Min 1 if present. |
| `height` | `int` | No | omitted | Min 1 if present. |
| `originalName` | `string` | No | omitted | Sanitized filename; max 255; do not trust for path logic. |
| `status` | `string` | Yes | `active` | Enum: `active`, `deleted`. **server-only** transitions. |
| `deletedAt` | `Date` | No | omitted | Set when status becomes `deleted`. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** `_id`, `ownerId`, `purpose`, `provider`, `url`,
`mimeType`, `sizeBytes`, `status`, `createdAt`, `updatedAt` required; provider
dimensions/filename/deletedAt optional.

**Enums and validation rules**

- Allowed MIME types: `image/jpeg`, `image/png`, `image/webp`; server must
  inspect magic bytes before upload, not trust filename/Content-Type alone.
- `sizeBytes` bounded by configured limit (5 MiB assumed); one file per upload
  request in v1.
- `url` must be from the server-configured ImageBB host and returned by the
  server-side adapter; client-supplied URL strings are rejected.
- `purpose` must be in the allowlist; domain services check the upload exists
  with matching `ownerId`, `purpose`, `status: "active"` before attaching.
- Never store the ImageBB API key, raw file bytes, or provider delete URLs in
  this collection; if deletion support is added later, store delete credentials
  in a separate server-only secret mechanism, not in client-readable fields.
- `providerAssetId` and `originalName` are server-only in DTOs.

**Relationships**

- `ownerId` -> `users._id` (one user owns many uploads).
- Referenced optionally by `donationRequests.attachmentIds[]` and softly by
  `users.image` (URL ownership validated on update). An upload should be
  attached to at most one request in v1; enforce in service.

**Indexes and unique constraints:**

- Unique `uploads_url_unique` on `{ url: 1 }` (also used for ownership/URL
  verification lookups).
- `uploads_owner_createdAt` on `{ ownerId: 1, createdAt: -1 }` for own upload
  lists.
- `uploads_owner_purpose_createdAt` on
  `{ ownerId: 1, purpose: 1, createdAt: -1 }` for filtered by-purpose lists.

**Security-sensitive fields:** `ownerId`, `url`, `providerAssetId`,
`originalName`, `sizeBytes`/dimensions (metadata), `status`. URLs should be
returned only to owner/admin/authorized viewers; access is server-mediated and
no signed URL/token is stored.

**Aggregation requirements**

- Upload counts by purpose/status for admin operational dashboards:
  `$group` by `purpose`/`status`.
- Orphan/retention reporting: count active uploads older than a retention
  window; attachment reference check requires querying referencing records and
  is deferred until a retention policy exists.
- Storage totals from `sizeBytes` grouped by day/purpose (operational only).

---

### 3.5 `fundingTransactions`

**Purpose:** Authoritative funding/payment transaction ledger for server-priced
Stripe Checkout flows. One document per Checkout Session/payment attempt; no
client-supplied amount, currency or payment status is trusted.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `userId` | `ObjectId` | Yes | — | References `users._id`; payer/owner; immutable; **server-only**. |
| `purpose` | `string` | Yes | — | Lowercase kebab-case 2–64 (`^[a-z][a-z0-9-]{1,63}$`); must match server-side payable-purpose allowlist. Actual paid purposes are pending product decision. |
| `reference` | `object` | No | omitted | Optional/conditional `{ type: string, id: ObjectId }`; both required together; identifies the owned payable target (initial allowed `type`: `donation-request` when a purpose requires it). **server-validated ownership**. |
| `amountMinor` | `int` | Yes | — | Integer minor units; min 1, max 100,000,000 per transaction (policy constant); resolved server-side, never from payload. |
| `currency` | `string` | Yes | — | ISO 4217 lowercase 3-letter code (`^[a-z]{3}$`), e.g. `usd`; must be in server-configured Stripe currency allowlist. |
| `provider` | `string` | Yes | `stripe` | Enum: `stripe`. |
| `providerSessionId` | `string` | No | omitted | Stripe Checkout Session ID (`cs_...`); omitted while the pending transaction is inserted, then set after Stripe responds; unique when present (partial unique); **server-only**; max 255. |
| `providerPaymentIntentId` | `string` | No | omitted | Stripe PaymentIntent ID (`pi_...`); unique when present; **server-only**; max 255. |
| `checkoutUrl` | `string` | No | omitted | Hosted Checkout URL returned by Stripe; max 2048; **server-only/owner-only**; never logged. |
| `checkoutExpiresAt` | `Date` | No | omitted | Checkout Session expiry; useful for reconciliation. |
| `idempotencyKey` | `string` | Yes | — | Unique per user; stable per checkout intent from a validated `Idempotency-Key` header or generated server-side; max 128; `(userId, idempotencyKey)` prevents duplicate transaction creation on retries. Never used as amount/status authority. |
| `status` | `string` | Yes | `pending` | Enum: `pending`, `processing`, `paid`, `failed`, `expired`, `cancelled`, `partially-refunded`, `refunded`. **Server/webhook-only**; before `providerSessionId` exists the payment service may set `failed`/`cancelled`; after it exists only verified webhooks change payment state. |
| `fulfillmentStatus` | `string` | Yes | `pending` | Enum: `pending`, `fulfilled`, `not-required`, `failed`. **server-only**; tracks domain fulfillment after payment. |
| `fulfilledAt` | `Date` | No | omitted | Set when domain fulfillment completes; **server-only**. |
| `refundedAmountMinor` | `int` | Yes | `0` | Min 0; must be `<= amountMinor`; cumulative from verified webhook events; **server-only**. |
| `failureCode` | `string` | No | omitted | Sanitized provider failure code (no raw payload/PII); max 100; **server-only**. |
| `paidAt` | `Date` | No | omitted | Set when verified paid; **server-only**. |
| `refundedAt` | `Date` | No | omitted | Set when status becomes `refunded` (full refund); **server-only**. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** Required fields listed above; `reference` depends on
`purpose`; provider payment-intent, checkout URL/expiry, failure code and
status timestamps are optional until relevant events occur.

**Enums and validation rules**

- `status` lifecycle is defined in
  [database-design.md](./database-design.md#54-funding-transaction-status-fundingtransactionsstatus).
  Before `providerSessionId` exists, the payment service may mark a failed or
  abandoned attempt `failed`/`cancelled`; once a provider session exists, only
  the signature-verified webhook handler may change payment status. Allowed
  transitions use guarded updates (`findOneAndUpdate` with current status
  filter); invalid transitions are logged and ignored/return `409` in API
  flows.
- `providerSessionId` partial unique when string; `providerPaymentIntentId`
  partial unique when string; `(userId, idempotencyKey)` unique. Both provider
  IDs are optional at insert because the `pending` transaction is created
  before Stripe returns its session ID. A duplicate `(userId, idempotencyKey)`
  returns the existing transaction/session when reusable or `409`.
- When creating the Stripe Checkout Session, set server-controlled
  `metadata.transactionId = _id.toString()`. Webhooks resolve by provider ID
  first and use this metadata as a fallback only when the session ID was not
  persisted before a crash; amounts/currency/status are still read from this
  stored transaction, never from metadata.
- `amountMinor` and `currency` come from server pricing; a request body
  containing `amount`, `currency`, `status`, `providerSessionId`,
  `providerPaymentIntentId`, `refundedAmountMinor` or `userId` is rejected.
- `purpose` allowlist and price catalog live in server configuration; DB
  validates pattern, service validates the exact allowed purpose/amount for
  the referenced resource.
- `reference` when present requires both `type` and `id`; `id` is validated as
  ObjectId and ownership-checked by the owning module. The checkout API's
  `referenceId` populates `reference.id`, while the server derives
  `reference.type` from the allowlisted purpose. Polymorphic relationships are
  application-managed (no DB foreign key).
- `paidAt` is set when status moves to `paid` and retained through refunds;
  `refundedAt` is set only when status becomes `refunded`;
  `refundedAmountMinor <= amountMinor` invariant; status `partially-refunded`
  iff `0 < refundedAmountMinor < amountMinor`; `refunded` iff
  `refundedAmountMinor === amountMinor` (assuming no other adjustments).
- Never store card numbers, CVC, raw Stripe request/response bodies or webhook
  secrets in this collection.

**Relationships**

- `userId` -> `users._id` (one user has many funding transactions).
- `reference { type: "donation-request", id }` optionally points to
  `donationRequests._id` (ownership/payability checked by service).
- 1 : 0..* with `paymentEvents.transactionId` (webhook events that resolved to
  this transaction).
- Fulfillment handler in the owning domain (for example a future paid request
  feature) runs idempotently and records `fulfillmentStatus`/`fulfilledAt` on
  this document.

**Indexes and unique constraints:**

- Unique partial `fundingTransactions_providerSessionId_unique` on
  `{ providerSessionId: 1 }`, `partialFilterExpression: { providerSessionId: { $type: "string" } }`.
- Unique partial `fundingTransactions_providerPaymentIntentId_unique` on
  `{ providerPaymentIntentId: 1 }`, `partialFilterExpression: { providerPaymentIntentId: { $type: "string" } }`.
- Unique `fundingTransactions_user_idempotency_unique` on
  `{ userId: 1, idempotencyKey: 1 }`.
- `fundingTransactions_user_createdAt` on `{ userId: 1, createdAt: -1 }` for
  own payment history.
- `fundingTransactions_status_createdAt` on `{ status: 1, createdAt: -1 }` for
  admin status filters.
- `fundingTransactions_createdAt` on `{ createdAt: -1 }` for recent transaction
  lists and conversion stats.
- Partial `fundingTransactions_reference` on
  `{ "reference.type": 1, "reference.id": 1, status: 1 }` with
  `partialFilterExpression: { reference: { $exists: true } }` for payments on a
  referenced intent.
- Partial `fundingTransactions_paidAt` on `{ paidAt: -1 }` with
  `partialFilterExpression: { paidAt: { $type: "date" } }` for paid-date range
  and revenue aggregations.

**Security-sensitive fields:** `userId`, `purpose`/`reference` (business
intent), all provider IDs, `checkoutUrl`, `amountMinor`, `currency`,
`refundedAmountMinor`, `status`, `fulfillmentStatus`, `failureCode`, all
timestamps. Owner/admin projections only; never log checkout URLs, full
provider objects or access tokens. Provider IDs and amount/status writes are
server/webhook-only.

**Aggregation requirements**

- Gross/net funding by day/purpose/currency:
  `$match { status: { $in: ["paid", "partially-refunded", "refunded"] }, paidAt: { $gte, $lt } }`
  -> `$group` sums `amountMinor` and `refundedAmountMinor`; index
  `fundingTransactions_paidAt`.
- Checkout conversion/funnel: match `createdAt` range, group by `status`;
  index `fundingTransactions_createdAt` or status index.
- Per-user payment history: match `userId`, sort `createdAt`; unique/compound
  user indexes.
- Pending/failed reconciliation: match `status` in `pending`/`failed` and
  `createdAt` range; group by purpose; never sum across currencies.
- Fulfillment backlog: match `{ status: "paid", fulfillmentStatus: { $in:
  ["pending", "failed"] } }`; count/list for admin operations.

---

### 3.6 `paymentEvents`

**Purpose:** Idempotency, processing state and audit record for signed Stripe
webhook events. Ensures replaying an event never duplicates payment state or
domain fulfillment.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `eventId` | `string` | Yes | — | Stripe event ID (`evt_...`); unique; max 255; **server-only**. |
| `provider` | `string` | Yes | `stripe` | Enum: `stripe`. |
| `type` | `string` | Yes | — | Stripe event type, e.g. `checkout.session.completed`, `payment_intent.succeeded`, `charge.refunded`; max 120. |
| `transactionId` | `ObjectId` | No | omitted | References `fundingTransactions._id`; set when event resolves to a transaction; **server-only**. |
| `status` | `string` | Yes | `received` | Enum: `received`, `processing`, `processed`, `ignored`, `failed`; **server-only**. |
| `attempts` | `int` | Yes | `0` | Min 0; incremented atomically when a worker claims processing. |
| `lockedUntil` | `Date` | No | omitted | Lease expiry for stale `processing` recovery; **server-only**. |
| `receivedAt` | `Date` | Yes | now | When the verified webhook was first recorded. |
| `providerCreatedAt` | `Date` | No | omitted | Stripe event creation timestamp, for ordering/audit. |
| `processedAt` | `Date` | No | omitted | Set when status becomes `processed` or `ignored`. |
| `lastError` | `string` | No | omitted | Sanitized error code/message only; max 500; no secrets/PII/raw payload. |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** `_id`, `eventId`, `provider`, `type`, `status`,
`attempts`, `receivedAt`, `updatedAt` required; resolution/lease/processed/
error fields optional.

**Enums and validation rules**

- `status` enum: `received | processing | processed | ignored | failed`.
- Status transitions are `received -> processing -> processed|ignored|failed`;
  `failed` and stale `processing` rows (where `lockedUntil` is in the past) may
  be reclaimed to `processing`; `processed` and `ignored` are terminal.
- Signature verification happens before insert; only verified events are
  recorded. Never store raw webhook body or full Stripe payload in this
  collection (contains customer/payment PII and billing details); store only
  safe identifiers and sanitized error text.
- Insert is idempotent: unique `eventId`. Duplicate delivery of an event with
  status `processed`/`ignored` returns success no-op. `failed` events may be
  reclaimed; stale `processing` events are reclaimed when `lockedUntil` is in
  the past. Claiming uses an atomic update that sets `status: "processing"`,
  increments `attempts` and sets a new `lockedUntil`.
- Resolve the transaction by `providerPaymentIntentId`, then
  `providerSessionId`, then the verified Checkout metadata `transactionId`
  fallback. Verify the provider-reported amount/currency against the stored
  transaction before any state change. An expected payment event that cannot
  yet resolve a transaction is marked `failed` (retryable/reconciliation), not
  permanently `ignored`; ignore only event types the service deliberately does
  not handle.
- `processedAt` is set when status becomes `processed` or `ignored`;
  `transactionId` stays optional for ignored event types that never map to a
  transaction.
- Webhook handler errors must update status/`lastError` safely and return a
  non-2xx response when Stripe should retry; if a valid event is permanently
  ignored, record `ignored` and acknowledge.

**Relationships**

- `transactionId` -> `fundingTransactions._id` (many events per transaction over
  its lifecycle; optional for unresolved events).
- The event row is the idempotency gate around payment transaction updates and
  fulfillment.

**Indexes and unique constraints:**

- Unique `paymentEvents_eventId_unique` on `{ eventId: 1 }`.
- `paymentEvents_status_receivedAt` on `{ status: 1, receivedAt: -1 }` for
  retry/worker backlog and monitoring.
- `paymentEvents_receivedAt` on `{ receivedAt: -1 }` for all-status webhook
  health and processing-latency ranges.
- `paymentEvents_processing_lock` on `{ status: 1, lockedUntil: 1 }` with
  `partialFilterExpression: { status: "processing" }` for stale lease reclaim.
- `paymentEvents_transaction_receivedAt` on
  `{ transactionId: 1, receivedAt: -1 }` for payment event audit per
  transaction.
- `paymentEvents_type_receivedAt` on `{ type: 1, receivedAt: -1 }` (secondary,
  monitoring by event type).

**Security-sensitive fields:** `eventId`, `type`, `transactionId`, `status`,
`lastError`, `lockedUntil`, timestamps. No raw payload, customer email/address
or card details are stored. Webhook endpoint verifies signatures before writing;
clients never read/write this collection (admin monitoring uses safe views).

**Aggregation requirements**

- Webhook processing health: match `receivedAt` range, group by
  `status`/`type`; compute failure/ignore rates and average processing latency
  (`processedAt - receivedAt`).
- Retry backlog: match `{ status: { $in: ["received", "processing", "failed"] } }`,
  sorted/limited; index `paymentEvents_status_receivedAt`. Stale lease reclaim
  queries `{ status: "processing", lockedUntil: { $lte: now } }` using
  `paymentEvents_processing_lock`.
- Events per transaction: match `transactionId`, sort `receivedAt` descending.

---

### 3.7 `rateLimits`

**Purpose:** Shared fixed-window counters for Express rate limits (uploads,
chat, checkout creation, sensitive admin/state mutations) across stateless
Vercel/serverless instances. Not used for BetterAuth's own auth limiter, which
uses its plugin-managed collection when database storage is enabled.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `key` | `string` | Yes | — | Unique bucket key: scope + hashed subject identifier + window bucket; max 200; **server-only**. Do not put raw emails/tokens; hash user IDs/IPs with a server secret if included. |
| `count` | `int` | Yes | `0` | Min 0; incremented atomically with `$inc`. |
| `windowStart` | `Date` | Yes | now | Start of fixed window bucket; encoded in key or stored for diagnostics. |
| `expiresAt` | `Date` | Yes | — | Window expiry; TTL-cleanup target. |
| `createdAt` | `Date` | Yes | now | |
| `updatedAt` | `Date` | Yes | now | |

**Required / optional:** All listed fields are required.

**Enums and validation rules**

- Keys are constructed server-side per scope (`chat`, `upload`,
  `payment-checkout`, `admin-mutation`, etc.) and never accept raw user input
  as a key.
- Fixed-window algorithm: include the window bucket in `key`; atomically
  upsert/`findOneAndUpdate` with `$inc: { count: 1 }` and
  `$setOnInsert: { windowStart, expiresAt, createdAt }`; check count against
  configured limit; return `429` with safe retry guidance when exceeded.
- `expiresAt = windowStart + windowDuration`; TTL index cleans expired buckets
  asynchronously. TTL cleanup is not used for correctness; expired keys also do
  not match the current bucket key.

**Relationships:** No foreign keys; optional hashed subject reference only. It
is operational infrastructure, not domain data.

**Indexes and unique constraints:**

- Unique `rateLimits_key_unique` on `{ key: 1 }`.
- TTL `rateLimits_expiresAt_ttl` on `{ expiresAt: 1 }` with
  `expireAfterSeconds: 0`.

**Security-sensitive fields:** `key` (may encode hashed user/IP identity);
server-only, never returned to clients; do not log raw keys if subject values
could be sensitive.

**Aggregation requirements:** Optional operational stats only (request counts
by scope/window); no business dashboard metrics. Never use rate-limit data as
authorization evidence.

---

### 3.8 `auditEvents`

**Purpose:** Append-only security and administrative audit trail for sensitive
actions: role/status changes, donor verification, admin moderation, payment
manual/refund operations, and other high-risk service actions.

| Field | BSON type | Required | Default | Validation / notes |
| --- | --- | --- | --- | --- |
| `_id` | `ObjectId` | Yes | Generated | Primary key. |
| `actorId` | `ObjectId` | No | omitted | References `users._id`; omitted for system/webhook actors. **server-only**. |
| `actorType` | `string` | Yes | `user` | Enum: `user`, `admin`, `system`, `webhook`. Must be consistent with `actorId`: admin/user actors have actorId; system/webhook may omit. |
| `action` | `string` | Yes | — | Stable lowercase dot action name; pattern `^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$`; max 100; e.g. `user.role.changed`, `user.status.changed`, `donor.verification.updated`, `donation-request.moderated`, `funding-transaction.refund.recorded`. |
| `targetType` | `string` | Yes | — | Enum: `user`, `donorProfile`, `donationRequest`, `donation`, `upload`, `fundingTransaction`. |
| `targetId` | `ObjectId` | Yes | — | ID of target document. Polymorphic reference; validate against targetType in service. |
| `changes` | `object` | No | omitted | Safe before/after allowlisted fields only; must be redacted by service; never include passwords, tokens, health details, card data or full request bodies. |
| `requestId` | `string` | No | omitted | Correlates with API request log; max 100. |
| `source` | `string` | Yes | `api` | Enum: `api`, `webhook`, `system`, `migration`. |
| `createdAt` | `Date` | Yes | now | Immutable timestamp. |

**Required / optional:** `_id`, `actorType`, `action`, `targetType`,
`targetId`, `source`, `createdAt` required; `actorId`, `changes`, `requestId`
optional.

**Enums and validation rules**

- `actorType`: `user | admin | system | webhook`.
- `targetType`: `user | donorProfile | donationRequest | donation | upload |
  fundingTransaction`.
- `source`: `api | webhook | system | migration`.
- Append-only: repository exposes insert/query only; no update/delete methods.
  DB-level role restrictions (where deployment allows) should prevent app
  updates/deletes on this collection.
- `changes` is sanitized/allowlisted per action; never store raw request bodies
  or secrets. For example, role change records `{ before: { role }, after:
  { role } }`; status change records safe status values only.
- Administrative actions must write the audit event in the same transaction as
  the business change where supported; otherwise fail closed/retry.

**Relationships**

- `actorId` -> `users._id` (nullable for system/webhook).
- `targetId` polymorphic -> one of `users._id`, `donorProfiles._id`,
  `donationRequests._id`, `donations._id`, `uploads._id`,
  `fundingTransactions._id`, determined by `targetType`.
- Not used for domain foreign-key integrity; it is evidence history.

**Indexes and unique constraints:**

- `auditEvents_target_createdAt` on
  `{ targetType: 1, targetId: 1, createdAt: -1 }` for target history.
- `auditEvents_actor_createdAt` on `{ actorId: 1, createdAt: -1 }` for actor
  activity.
- `auditEvents_action_createdAt` on `{ action: 1, createdAt: -1 }` for action
  monitoring.
- `auditEvents_createdAt` on `{ createdAt: -1 }` for global recent audit list.
- No unique business key; duplicate audit events are prevented by the service
  performing one write per action. No TTL by default; retention policy must be
  decided before production.

**Security-sensitive fields:** The entire collection is admin/security
sensitive. `actorId`, `changes`, `requestId`, `targetId` may reveal internal
activity; restrict reads to admin/security tooling, redact logs, never expose
to non-admin APIs.

**Aggregation requirements**

- Admin action counts by action/actor over time:
  match `createdAt` range/action; `$group` by action/actor.
- Sensitive target history: `targetType`/`targetId` sorted by `createdAt`;
  index `auditEvents_target_createdAt`.
- Failed/sensitive action monitoring for security dashboards; no raw PII in
  returned results.

---

## 4. Representative `$jsonSchema` Validators

Full production validators should be created through migration scripts and
versioned in code. The following snippets show the intended style for
Express-owned collections; they are illustrative, not yet applied.

### 4.1 `fundingTransactions` core validator shape

```js
db.createCollection("fundingTransactions", {
  validator: {
    $jsonSchema: {
      bsonType: "object",
      required: [
        "userId",
        "purpose",
        "amountMinor",
        "currency",
        "provider",
        "idempotencyKey",
        "status",
        "fulfillmentStatus",
        "refundedAmountMinor",
        "createdAt",
        "updatedAt",
      ],
      additionalProperties: false,
      properties: {
        _id: { bsonType: "objectId" },
        userId: { bsonType: "objectId" },
        purpose: { bsonType: "string", pattern: "^[a-z][a-z0-9-]{1,63}$" },
        reference: {
          bsonType: "object",
          required: ["type", "id"],
          additionalProperties: false,
          properties: {
            type: { bsonType: "string", minLength: 2, maxLength: 40 },
            id: { bsonType: "objectId" },
          },
        },
        amountMinor: { bsonType: ["int", "long"], minimum: 1, maximum: 100000000 },
        currency: { bsonType: "string", pattern: "^[a-z]{3}$" },
        provider: { enum: ["stripe"] },
        providerSessionId: { bsonType: "string", minLength: 1, maxLength: 255 },
        providerPaymentIntentId: { bsonType: "string", maxLength: 255 },
        checkoutUrl: { bsonType: "string", maxLength: 2048 },
        checkoutExpiresAt: { bsonType: "date" },
        idempotencyKey: { bsonType: "string", minLength: 8, maxLength: 128 },
        status: {
          enum: [
            "pending",
            "processing",
            "paid",
            "failed",
            "expired",
            "cancelled",
            "partially-refunded",
            "refunded",
          ],
        },
        fulfillmentStatus: {
          enum: ["pending", "fulfilled", "not-required", "failed"],
        },
        fulfilledAt: { bsonType: "date" },
        refundedAmountMinor: { bsonType: ["int", "long"], minimum: 0 },
        failureCode: { bsonType: "string", maxLength: 100 },
        paidAt: { bsonType: "date" },
        refundedAt: { bsonType: "date" },
        createdAt: { bsonType: "date" },
        updatedAt: { bsonType: "date" },
      },
    },
  },
  validationLevel: "strict",
  validationAction: "error",
})
```

### 4.2 Cross-field invariants (service + optional `$expr`)

The following cannot be expressed cleanly with `$jsonSchema` alone and must be
enforced in services (and may be added as `$expr` rules in collection
validators after testing):

- `donationRequests.unitsFulfilled <= donationRequests.unitsRequired`;
  status `fulfilled` implies equality, while under-filled requests may only be
  `cancelled`/`expired`.
- When `donationRequests.status` is `fulfilled`/`cancelled`/`expired`, the
  matching timestamp is set; terminal states do not revert, and donations
  cannot be accepted/completed for terminal requests.
- `fundingTransactions.refundedAmountMinor <= fundingTransactions.amountMinor`;
  refund status matches the refunded total.
- Status-dependent timestamps (`acceptedAt`, `completedAt`, `paidAt`,
  `processedAt`, etc.) are set by the transition service, not by arbitrary
  update payloads.
- `paymentEvents.processedAt` is set for `processed`/`ignored` status.
- `auditEvents` is append-only.

## 5. Collection / Model Matrix

| Collection | Primary owner | Key unique constraint(s) | Primary query shape |
| --- | --- | --- | --- |
| `users` | BetterAuth (+ Express admin exception) | `email` | Auth by id, admin role/status lists |
| `sessions` | BetterAuth | `token` | Session by token, sessions by user |
| `accounts` | BetterAuth | `(providerId, accountId)` | Accounts by user/provider |
| `verifications` | BetterAuth | None beyond `_id` (identifier indexed) | Verification by identifier |
| `jwks` | BetterAuth JWT plugin | `_id` (kid) | Fetch all JWKS keys |
| `donorProfiles` | Express donors module | `userId` | Own profile, admin verification filters |
| `donationRequests` | Express blood-requests module | None beyond `_id` | Own requests, open browse, expiry job |
| `donations` | Express donations module | `(requestId, donorId)` | Own donations, request pledges, stats |
| `uploads` | Express uploads module | `url` | Ownership/URL validation, own uploads |
| `fundingTransactions` | Express payments module | `providerSessionId`, `providerPaymentIntentId`, `(userId, idempotencyKey)` | Own payments, webhook lookup, revenue stats |
| `paymentEvents` | Express payments module | `eventId` | Webhook idempotency, retry backlog |
| `rateLimits` | Express middleware | `key` | Atomic increment/check by key |
| `auditEvents` | Express admin/services | None beyond `_id` | Target/actor/action history |

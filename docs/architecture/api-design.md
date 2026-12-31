# API Design

Status: proposed REST contract for the BloodMama Express API. Endpoints are
implemented in later phases; this document is the contract those phases should
follow.

## 1. Base URLs and Versioning

| Environment | Express base URL | Browser-facing BFF |
| --- | --- | --- |
| Local | `http://localhost:5000/api/v1` | `http://localhost:3000/api/backend` |
| Production | Server Vercel origin + `/api/v1` | Client Vercel origin + `/api/backend` |

Rules:

- All new business endpoints live under `/api/v1`.
- Auth endpoints stay under BetterAuth's `/api/auth/*` on the Next.js origin.
- The browser calls `/api/backend/<path>`; the BFF forwards to
  `/api/v1/<path>` with a Bearer JWT. The browser does not call Express
  directly for authenticated domain operations.
- Non-versioned operational endpoints are limited to `/health` and `/` status.
- Legacy `/service`, `/bookings` and `/payments/*` routes are not part of v1,
  must not receive new features and are removed after client cutover.

## 2. Conventions

### Naming and URLs

- Resources are plural nouns in kebab-case: `blood-requests`, `donations`,
  `payments`, `checkout-sessions`.
- Path parameters are identifiers: `:id`; never accept an email as a resource
  identifier.
- Maximum nesting is one level: `/blood-requests/:id/donations`.
- Use query parameters for filters, sorting and pagination.
- Use `PATCH` for partial updates and state-transition payloads, `PUT` only for
  full idempotent replacement such as `/donors/me`, and `POST` for creation or
  side-effecting workflows.
- Do not put verbs in resource paths. Workflow endpoints are limited to clear
  action sub-resources such as `/payments/checkout-sessions` and
  `/chat/messages`.

### Authentication

- Protected endpoints require `Authorization: Bearer <jwt>` from the BFF.
- `401` is missing/invalid/expired authentication. `403` is authenticated but
  not permitted. Clients must not treat `403` as a reason to retry with a
  different role.
- The Stripe webhook uses provider signature verification instead of a JWT and
  is explicitly excluded from auth middleware.

### Identifiers, dates and enums

- IDs are MongoDB ObjectId strings; clients treat them as opaque.
- Dates/timestamps are ISO 8601 UTC strings; the client formats them for the
  user's locale.
- Enums are lowercase kebab-case where multi-word (`in-progress`), except
  blood groups (`A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`).
- Monetary amounts are never accepted from clients. They are represented in the
  smallest currency unit internally and returned with a currency code.

### Pagination, filtering and sorting

List endpoints accept:

| Query parameter | Default | Constraints |
| --- | --- | --- |
| `page` | `1` | Integer ≥ 1 |
| `limit` | `20` | Integer 1–100 |
| `sort` | Endpoint default | Allowlisted field names only, optional `-` prefix for descending |
| filters | None | Endpoint-specific allowlist; unknown filters are rejected |

List `meta.pagination` shape:

```json
{
  "page": 1,
  "limit": 20,
  "total": 84,
  "totalPages": 5,
  "hasNextPage": true
}
```

### Request body rules

- JSON bodies must be valid JSON and within the configured size limit.
- Authentication/authorization fields (`userId`, `role`, `ownerId`,
  `requesterId`, `donorId`, `status` where not an explicit transition,
  `paymentStatus`, `amount`) are ignored or rejected, never trusted.
- Unknown fields are rejected for write schemas unless an endpoint documents
  otherwise. This prevents accidental privilege or ownership mutation.
- Empty PATCH bodies are invalid.

## 3. Response Contract

### Success

```json
{
  "success": true,
  "data": {},
  "meta": {
    "requestId": "req_01J..."
  }
}
```

List endpoints add pagination metadata under `meta.pagination`. `204 No
Content` is used only for operations that intentionally return no body (for
example, a successful delete with no response data).

### Error

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [
      { "path": "body.bloodGroup", "message": "Invalid blood group." }
    ],
    "requestId": "req_01J..."
  }
}
```

`details` is omitted or empty for internal errors. Error messages are safe for
end users; stack traces, database errors and provider payloads stay in logs.

### Status codes

| Code | Meaning |
| --- | --- |
| `200` | Read/update/action succeeded |
| `201` | Resource created |
| `204` | Success with no response body |
| `400` | Malformed request/JSON or invalid identifier format |
| `401` | Missing, expired or invalid authentication |
| `403` | Authenticated but forbidden (role, ownership or account state) |
| `404` | Resource not found or intentionally hidden from the caller |
| `409` | Conflict (duplicate pledge, invalid concurrent state, already processed) |
| `422` | Schema/semantic validation failure (for example invalid blood group or date range) |
| `429` | Rate limit exceeded; include safe retry guidance |
| `502` | Upstream provider (ImageBB/Stripe/AI) returned an invalid/failed response |
| `503` | Dependency unavailable or not configured (JWKS, provider outage) |
| `500` | Unexpected server error; generic message only |

The implementation should use `400` for malformed syntax and `422` for
schema/business validation consistently; controllers must not invent ad-hoc
codes. Stable examples: `AUTH_REQUIRED`, `TOKEN_INVALID`, `FORBIDDEN`,
`VALIDATION_ERROR`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`,
`PAYMENT_NOT_CONFIGURED`, `PROVIDER_UNAVAILABLE`.

## 4. Resource Model and Authorization Scope

### Roles

`donor`, `recipient`, `admin`. A resource is always scoped by server-stored
owner/requester/donor IDs and `req.auth.userId`, never by a client-supplied
owner field.

### Endpoint Overview

`Auth` means a valid JWT is required. `Own` means the service must apply
ownership scoping in addition to the role guard. `Admin` means the `admin` role
is required.

#### System

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Liveness/readiness status; no secrets |
| `GET` | `/` | Public | Safe API identity/version response |

#### Users

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/users/me` | Auth | Current user's safe profile projection |
| `PATCH` | `/api/v1/users/me` | Auth | Update allowed self-service fields only (`name`, `phone`, `area`, `bio`, `image`); role/email/status are immutable here |

#### Donors

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/donors/me` | Donor | Own donor profile |
| `PUT` | `/api/v1/donors/me` | Donor | Create or replace own donor profile: blood group, date of birth/eligibility inputs, location, availability, last donation date |
| `PATCH` | `/api/v1/donors/me/availability` | Donor | Toggle availability with an explicit boolean and optional note |
| `GET` | `/api/v1/admin/donors` | Admin | Paginated donor list with filters |

There is intentionally no public donor directory endpoint. Recipients discover
donors only through a donor's explicit pledge to their request.

#### Blood Requests

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/blood-requests` | Auth | Donors browse active requests; recipients are scoped to own requests; admin sees all with allowed filters |
| `POST` | `/api/v1/blood-requests` | Recipient | Create an own blood request; `requesterId` and initial status are set by the server |
| `GET` | `/api/v1/blood-requests/:id` | Auth + Own/participant/Admin | Request detail with role-appropriate privacy projection |
| `PATCH` | `/api/v1/blood-requests/:id` | Recipient + Own; Admin moderation | Update allowed fields and permitted status transitions (`open`, `fulfilled`, `cancelled`, `expired`) |
| `GET` | `/api/v1/blood-requests/:id/donations` | Recipient owner or Admin | Pledges/donations attached to the request; donor sees only own pledge through the donor endpoint |
| `POST` | `/api/v1/blood-requests/:id/donations` | Donor | Create a pledge for the request; server sets donor identity and pending status |
| `DELETE` | `/api/v1/blood-requests/:id` | Recipient owner or Admin | Optional soft-delete/cancel policy; use `PATCH` status if business rules prefer preserving history |

Request list/detail DTOs must not expose requester phone/email or exact private
location to donors until a pledge is accepted. Contact sharing policy is
applied in the service projection layer.

#### Donations

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/donations/me` | Donor | Own pledges and donation history, paginated |
| `PATCH` | `/api/v1/donations/:id/status` | Donor, Recipient owner, Admin | State transition only: donor cancels own pledge; recipient accepts/declines/completes requests they own; admin moderates; invalid transitions return `409` |

A pledge/creation must enforce uniqueness/idempotency for the same donor and
request so double-submit does not create duplicate active donations.

#### Uploads

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/uploads/images` | Auth | `multipart/form-data` with `file` and allowed `purpose` (`avatar`, `request-attachment`); returns hosted image URL and upload record id |
| `GET` | `/api/v1/uploads/me` | Auth | Optional own upload metadata list for management UI |

Validation: allowed image MIME types and magic-byte checks, size limit (for
example 5 MB, configurable), filename sanitization, one file per request in v1.
The API key remains server-side; only ImageBB URLs returned and recorded by the
server can be attached to domain records.

#### Payments (architecture defined; implementation deferred)

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/payments/checkout-sessions` | Auth + own payable intent | Create a Stripe Checkout Session for `{ purpose, referenceId }`; price and currency are resolved server-side |
| `GET` | `/api/v1/payments/me` | Auth | Own payment history, paginated |
| `GET` | `/api/v1/payments/:id` | Auth + Own/Admin | Payment status and safe metadata |
| `POST` | `/api/v1/webhooks/stripe` | Stripe signature only | Raw-body webhook; verify signature, deduplicate event, update payment and run fulfillment handler; no JWT and no CORS browser use |

Checkout request body must not contain `amount`, `currency`, `paymentStatus`,
`userId` or redirect success state. `referenceId` is validated against the
caller's ownership and an allowlisted payable purpose. The success URL is only
a UI hint; the webhook is authoritative.

#### AI Chat

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/api/v1/chat/messages` | Auth | Send a bounded message plus recent history; return assistant reply |

Request shape:

```json
{
  "message": "How can I prepare for a blood donation?",
  "history": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ]
}
```

Limits are enforced by schema (for example 2,000 characters per message, at most
10 history messages and a total input budget). The server prepends its system
policy, never forwards raw user text as a system message and does not expose
provider credentials. Chat is rate-limited per user and has no write tools in
v1. Provider failures return a safe `502`/`503`.

#### Admin

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/users` | Admin | Paginated users with safe projections and status filters |
| `PATCH` | `/api/v1/admin/users/:id/status` | Admin | Activate/disable/suspend with audit record and last-admin protection |
| `PATCH` | `/api/v1/admin/users/:id/role` | Admin | Controlled role change with audit; cannot demote the last active admin |
| `PATCH` | `/api/v1/admin/donors/:id/verification` | Admin | Set verified/rejected verification state with reason |
| `GET` | `/api/v1/admin/blood-requests` | Admin | Moderation list across requests |
| `GET` | `/api/v1/admin/payments` | Admin | Read-only payment list/summary; no client-side status mutation |
| `GET` | `/api/v1/admin/stats` | Admin | Aggregate counts for dashboard; no raw sensitive documents |

Admin actions require an audit event containing actor id, action, target id,
safe before/after values and request id. Admin endpoints cannot use a
client-supplied role to bypass checks.

## 5. BFF Mapping

| Browser request | BFF action | Express request |
| --- | --- | --- |
| `GET /api/backend/blood-requests?status=open` | Require session, mint JWT | `GET /api/v1/blood-requests?status=open` + Bearer |
| `POST /api/backend/blood-requests` | Same-origin check, forward JSON | `POST /api/v1/blood-requests` + Bearer |
| `POST /api/backend/uploads/images` | Forward multipart within size limit | `POST /api/v1/uploads/images` + Bearer |
| `POST /api/backend/payments/checkout-sessions` | Forward intent body | `POST /api/v1/payments/checkout-sessions` + Bearer |
| `POST /api/backend/chat/messages` | Forward bounded JSON | `POST /api/v1/chat/messages` + Bearer |
| `POST /api/webhooks/stripe` (Stripe only) | Not proxied through browser BFF | Stripe calls Express `/api/v1/webhooks/stripe` directly |

The BFF forwards only paths under the v1 API surface, preserves the JSON error
envelope and refuses to forward `Authorization`, `Cookie` or `Host` from the
browser request.

## 6. Idempotency and Concurrency

- `POST` create operations that can be retried (pledges, checkout sessions,
  webhook processing) use idempotency keys or unique database constraints.
- Donation status transitions use optimistic concurrency (compare current status
  with allowed transition) and return `409` on conflicting state.
- Stripe webhook processing records `event.id` uniquely before fulfillment and
  makes the fulfillment handler idempotent.
- List endpoints never rely on client-side sorting for authorization; filters
  are applied in MongoDB after server-side scoping.

## 7. Legacy API Migration

The current client calls legacy `/service`, `/bookings` and `/payments` routes
and direct MongoDB actions. During implementation:

1. Add `/api/v1` routers and BFF first; do not break the existing deployment
   until the replacement UI is ready.
2. Migrate users/roles, then donors/requests/donations, then uploads/payments/chat.
3. Remove legacy routes and direct client writes only after no active UI depends
   on them.
4. Keep one API contract source (server schemas/docs); do not create a second
   divergent contract in client actions.

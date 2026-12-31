# Backend Architecture

Status: proposed target architecture for the Express API. The current
`src/controllers`, `src/routes` and `src/utils` folders contain the migrated
legacy HandiGo implementation; they are not the target module structure.

## 1. Goals

- Enforce authentication, authorization and ownership on the server.
- Separate HTTP handling, business rules and MongoDB access.
- Make each blood-donation domain module independently understandable and
  testable.
- Keep ImageBB, Stripe, AI and JWKS integrations behind explicit adapters.
- Produce consistent validation, error and response contracts.
- Remain deployable as a single stateless Vercel function.

## 2. Target Directory Structure

```text
src/
|-- app.ts                         # Express app and middleware composition
|-- server.ts                      # Local listener + graceful shutdown
|-- routes.ts                      # Mounts /api/v1 and non-versioned ops routes
|-- config/
|   |-- env.ts                     # Validated, typed environment configuration
|   |-- db.ts                      # MongoClient, Db and collection factory
|   |-- auth.ts                    # JWKS client and JWT verification settings
|   |-- stripe.ts                  # Stripe client
|   |-- imagebb.ts                 # ImageBB client/configuration
|   `-- ai.ts                      # AI provider client/configuration
|-- middleware/
|   |-- request-context.ts         # requestId, logger context, response timing
|   |-- authenticate.ts            # JWT verification + current user lookup
|   |-- authorize.ts               # requireRole / requirePermission guards
|   |-- validate.ts                # Zod validation for params/query/body
|   |-- rate-limit.ts              # Shared MongoDB-backed rate limiter
|   `-- error-handler.ts           # notFound + central error mapping
|-- modules/
|   |-- users/
|   |-- donors/
|   |-- blood-requests/
|   |-- donations/
|   |-- uploads/
|   |-- payments/
|   |-- chat/
|   `-- admin/
|-- shared/
|   |-- errors/                    # ApiError and error codes
|   |-- http/                      # success envelope, pagination helpers
|   |-- validation/                # common Zod schemas (ObjectId, pagination)
|   `-- types/                     # Express request augmentation and shared types
`-- legacy/                        # Temporary home for old HandiGo modules
```

Legacy code should be moved behind a clearly named boundary and deleted module
by module as BloodMama replacements are implemented. No new feature imports from
legacy controllers, repositories or utils.

### Module anatomy

```text
modules/<module>/
|-- <module>.routes.ts             # Express router and middleware chains only
|-- <module>.controller.ts         # req/res adapter; no business logic
|-- <module>.service.ts            # Business rules and transactions
|-- <module>.repository.ts         # MongoDB queries only
|-- <module>.schema.ts             # Zod request schemas and DTO types
|-- <module>.types.ts              # Module domain types
|-- <module>.policy.ts             # Ownership/state-transition rules where useful
`-- __tests__/                     # Unit and integration tests
```

Small modules may collapse `types` into `schema`; they should not collapse
service into controller or repository into service.

## 3. Layer Responsibilities and Dependency Direction

```mermaid
flowchart LR
    R["Route"] --> M["Middleware: request context, auth, RBAC, validation"]
    M --> C["Controller"]
    C --> S["Service / domain policy"]
    S --> Repo["Repository"]
    S --> Adapter["Provider adapter"]
    Repo --> DB[("MongoDB")]
    Adapter --> Ext["ImageBB / Stripe / AI"]
    S --> Shared["Shared errors, DTOs, pagination"]
```

| Layer | Owns | Must not do |
| --- | --- | --- |
| Route | URL, HTTP method, middleware chain | Business decisions, DB calls |
| Middleware | Request context, auth, role guard, schema validation, rate limits | Module-specific business rules |
| Controller | Reading validated input and auth context, calling one service, choosing HTTP status/response | Querying MongoDB, calculating prices, checking ownership inline |
| Service | Business rules, ownership/state-transition policies, orchestration, calling repositories/adapters, starting transactions | Reading `req`/`res`, constructing Express responses |
| Repository | MongoDB collection names, filters, projections, indexes, updates | Business authorization, HTTP knowledge |
| Policy/domain helper | Pure decisions such as `canCancelRequest(actor, request)` | I/O |
| Adapter | Provider request/response mapping, timeouts, provider error translation | Persisting domain state directly |

Dependency direction is one-way: routes/controllers depend on services;
services depend on repository interfaces/adapters; repositories depend on the
MongoDB driver. A module must not import another module's repository. Cross-
module work goes through the owning module's service.

## 4. Request Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant N as Next.js BFF
    participant R as Express route
    participant MW as Middleware
    participant C as Controller
    participant S as Service
    participant Repo as Repository
    participant DB as MongoDB

    N->>R: HTTPS request + Bearer JWT + request body
    R->>MW: requestId, CORS, body parser
    MW->>MW: verify JWT signature/claims
    MW->>DB: load current user and status
    MW->>MW: requireRole + validate params/query/body
    MW->>C: validated request + req.auth
    C->>S: call service with DTO and actor
    S->>S: ownership + state transition rules
    S->>Repo: read/write
    Repo->>DB: MongoDB query
    DB-->>Repo: result
    Repo-->>S: domain data
    S-->>C: result or ApiError
    C-->>N: 2xx JSON envelope
    MW-->>N: mapped error envelope on failure
```

The response must include `requestId` in both success metadata and error
bodies so client reports can be correlated with server logs.

## 5. Domain Modules

| Module | Responsibility | Key stored data | Main callers |
| --- | --- | --- | --- |
| `users` | Safe profile read/update, current-user projection, account status exposure | User profile fields managed through BetterAuth plus safe application fields | All authenticated roles |
| `donors` | Donor profile, blood group, location, eligibility/availability fields, donor verification state | `donors` keyed by `userId` | Donors, admin |
| `blood-requests` | Create, list, inspect, update, cancel/fulfill/expire requests; enforce privacy projections | `blood_requests` | Recipients, donors browsing, admin |
| `donations` | Donor pledges against a request, accept/decline/cancel/complete transitions, donation history | `donations` | Donors, recipients, admin |
| `uploads` | Authenticated image validation, ImageBB upload, upload ownership records | `uploads` metadata | All authenticated roles |
| `payments` | Checkout Session creation for server-priced intents, payment read APIs, webhook processing, fulfillment hooks | `payments`, `payment_events` | Recipients/owners, Stripe webhook, admin |
| `chat` | System prompt, bounded conversation input, provider call, safety/rate-limit enforcement | No required chat history in v1; optional bounded audit metadata | Authenticated users |
| `admin` | User status/role management, donor verification, moderation views, aggregate stats | Reads owning module data through services; writes only admin-owned audit records | Admin |

### Domain boundaries

- **Donor vs user:** BetterAuth/user data holds identity and contact fields;
  `donors` holds donor-specific fields and a reference to `userId`.
- **Request vs donation:** A blood request belongs to a recipient. A donation
  record is a donor's pledge/contribution to one request. Status changes are
  validated in the owning service, not by direct collection updates.
- **Role changes:** Admin role/status changes are performed through `admin`
  services and audited. Role checks in every request still use the current user
  record, not a stale JWT claim.
- **Payment fulfillment:** The payment service marks payment state; a registered
  fulfillment handler in the owning domain (for example, activating a paid
  request feature) runs idempotently from the verified webhook.

## 6. MongoDB Access and Data Integrity

- All access goes through repositories. Services never import the MongoDB
  `Db` or construct collection filters.
- Store `ObjectId` for internal references; convert route parameters with a
  shared schema/helper and return `400`/`422` for malformed IDs.
- Return DTO projections from repositories/services. Never serialize a raw
  user, donor or payment document directly.
- Use indexes for every list/filter/sort path. Tentative core indexes:
  - `donors`: unique `userId`; `bloodGroup + isAvailable + location`.
  - `blood_requests`: `requesterId + createdAt`; `status + bloodGroup + createdAt`;
    `neededBy + status`.
  - `donations`: unique `requestId + donorId` for active pledges; `donorId + createdAt`;
    `requestId + status`.
  - `uploads`: `ownerId + createdAt`; unique `url`.
  - `payments`: unique `stripeSessionId`; unique `stripePaymentIntentId` when present;
    `userId + createdAt`; `status`.
  - `payment_events`: unique `eventId` for idempotency; TTL only if retention
    policy permits.
  - `rate_limits`: TTL index on `expiresAt`.
- Multi-document writes (payment state plus fulfillment, donation completion
  plus request fulfillment) should use a MongoDB session/transaction when the
  deployment is a replica set. For standalone development, use atomic
  single-document state transitions and idempotency keys rather than pretending
  transactions are available.
- Pagination is mandatory for list endpoints. Default `page=1`, `limit=20`,
  maximum `limit=100`; sort fields are allowlisted.

## 7. External Integration Adapters

### 7.1 Auth/JWKS adapter

- Configure a remote JWKS client from `BETTER_AUTH_JWKS_URL` and issuer/audience
  values.
- Cache keys with bounded refresh/retry behavior; never verify with an
  unverified decode or accept `none`/unexpected algorithms.
- Translate `TokenExpiredError`/invalid-signature into `401` without exposing
  library details.

### 7.2 ImageBB adapter

- `uploadImage(buffer, mimeType)` uses `IMAGE_BB_API_KEY` on the server only.
- Validate extension/MIME/magic bytes and maximum size before calling ImageBB.
- Set explicit timeouts; map provider failures to `502 Bad Gateway` or
  `503 Service Unavailable` with a safe message.
- Persist a record of the returned URL, owner, purpose and provider metadata.
  Domain services accept only URLs recorded for the same actor and purpose.

### 7.3 Stripe adapter

- Create Checkout Sessions from server-owned prices and metadata; never accept
  an amount from the client.
- Webhook route is mounted before the global JSON body parser, uses the raw
  request body and verifies `stripe-signature` with `STRIPE_WEBHOOK_SECRET`.
- Store `event.id` uniquely before fulfillment; replaying a webhook is a no-op
  after the first successful processing.
- Map Stripe errors into safe API errors and log only non-secret identifiers.

### 7.4 AI adapter

- Provider-neutral interface: `completeChat(messages, options) -> { content, model, usage }`.
- Provider selection and credentials come from server environment values.
- Fixed timeout and token limit; no provider SDK/types leak into controllers or
  domain services.
- The chat service has no database write tools and no function-calling access to
  platform mutations.

## 8. Validation, Errors and Responses

- Request validation uses Zod at the route boundary for `params`, `query` and
  `body`. Parsed values replace raw request values before the controller runs.
- Write schemas reject or strip unknown fields. Fields such as `role`,
  `ownerId`, `requesterId`, `status`, `approvalStatus`, `amount` and
  `paymentStatus` are never accepted from a normal user request unless the
  endpoint is explicitly an admin/state-transition action with policy checks.
- `ApiError` carries `statusCode`, stable machine-readable `code`, safe
  `message`, optional `details`, and `isOperational`.
- One central error handler maps validation errors, malformed JSON, duplicate
  MongoDB keys, JWT failures, Stripe/ImageBB/AI failures and unknown errors.
  Unknown 5xx errors return a generic message and log the full error with the
  request id.
- Success bodies use `{ success: true, data, meta }`; errors use
  `{ success: false, error: { code, message, details?, requestId } }`. Exact
  contracts are in [api-design.md](./api-design.md).

## 9. Middleware Order

Recommended order in `app.ts`:

1. Request context (`requestId`, timing, structured logger).
2. Security headers and CORS for allowed origins.
3. Raw-body webhook route, mounted before `express.json()`.
4. JSON body parser with a bounded limit.
5. Public routes (`/health`, `/`, public metadata if needed).
6. Versioned `/api/v1` router:
   - auth verification,
   - rate limiter where required,
   - role/ownership middleware,
   - validation,
   - controller.
7. Not-found handler.
8. Central error handler last.

Authentication must not be applied blindly to webhooks or health checks, and
webhook routes must never be wrapped in user-JWT auth.

## 10. Scalability and Operations

- Keep handlers stateless and rely on MongoDB for shared state.
- Reuse one `MongoClient` per process; set reasonable pool and server-selection
  timeouts.
- Use bounded provider clients and timeouts; do not hold database sessions open
  while waiting on external HTTP calls.
- Add structured logs with request id, user id, module, outcome and duration;
  redact tokens, passwords, connection strings, API keys and health details.
- Add `/health` (liveness) and a readiness/dependency check that reports only
  safe booleans/status, never credentials.
- Configure graceful shutdown for local Node; on serverless, release resources
  through normal request completion.

## 11. Legacy Migration Rules

1. Do not add BloodMama features to the current `/service`, `/bookings` or
   `/payments/checkout-verify` controllers.
2. Introduce the module skeleton and shared middleware first.
3. Implement health/auth/user foundation, then donors, blood requests and
   donations.
4. Move or delete legacy code only after the client no longer calls it.
5. Remove duplicate validation/query helpers rather than keeping two copies.
6. Any old route kept temporarily must be explicitly marked legacy and must
   not be used by new UI flows.

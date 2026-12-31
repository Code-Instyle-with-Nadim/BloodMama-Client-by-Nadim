# System Overview

Status: proposed architecture for the BloodMama Blood Donation Platform. This
document defines architecture only; application features are not implemented
by this phase.

Related documents:

- [Backend architecture](./backend-architecture.md)
- [Frontend architecture](./frontend-architecture.md)
- [Authentication and JWT flow](./authentication-flow.md)
- [API design](./api-design.md)
- [Security architecture](./security-architecture.md)

## 1. Purpose and Scope

BloodMama is a full-stack blood donation platform that connects donors,
recipients and administrators. The target system provides:

- Account registration, sign-in, Google sign-in and role-based access.
- Donor profiles and availability management.
- Recipient blood requests and donor pledges/donation records.
- Admin moderation and user management.
- Image uploads through ImageBB.
- Stripe payment processing (deferred implementation, architecture defined).
- An AI assistant for platform guidance (architecture defined).
- Central validation, error handling, rate limiting and audit logging.

Business rules that are not yet specified by the assignment (for example, the
exact paid feature or donation eligibility rules) are intentionally left as
policy decisions for the phase that implements them. The architecture provides
extension points for those rules rather than inventing them here.

## 2. Phase 01 Baseline

Both applications already exist and are initialized as separate Git
repositories.

| Area | Current state | Target state |
| --- | --- | --- |
| Client | Next.js 16 App Router, strict TypeScript, shadcn/Base UI, BetterAuth in Next.js | Same UI stack, BloodMama route structure, server components and BFF |
| Client data access | Legacy server actions/components read and write MongoDB directly for HandiGo data | Business data goes through the Express API only; Next.js keeps MongoDB access for BetterAuth |
| Server | Express 5, strict TypeScript, legacy HandiGo service/booking/payment routes | Modular `src/modules/*` architecture with `/api/v1` routes |
| Authentication | BetterAuth email/password + Google; cookie session in Next.js; Express has no auth middleware | BetterAuth issues short-lived JWT; Express verifies JWT via JWKS and enforces RBAC |
| Roles | `customer`, `technician`, `admin` | `donor`, `recipient`, `admin` |
| Uploads | Legacy Next.js upload routes use ImageBB server-side | Express upload module validates files and calls ImageBB |
| Payments | Legacy Stripe checkout/verification code exists; implementation deferred | Server-owned Stripe Checkout, webhook-confirmed state and idempotent fulfillment |
| AI chatbot | None | Server-side provider adapter behind the authenticated API |
| Tests | No automated test suite | Unit, integration and API tests added with each implemented module |

The existing HandiGo contracts (`/service`, `/bookings`, legacy
`/payments/checkout-verify`) are treated as a legacy surface. New BloodMama
functionality must not be built on top of those unauthenticated routes.

## 3. Architectural Principles

1. **The backend is the authority.** Express owns business rules, ownership
   checks, role checks, payment state and persistence. Next.js is not a second
   business backend.
2. **Never trust the client.** Roles, ownership IDs, amounts, payment status,
   approval status and provider results are derived or verified on the server.
3. **Keep identity and business logic separate.** BetterAuth owns identity;
   Express owns blood-donation domain rules. They share MongoDB infrastructure
   but not business-table write responsibilities.
4. **Browser code never holds server secrets or JWTs.** The Next.js BFF obtains
   a short-lived JWT on the server and forwards it to Express.
5. **Modular monolith first.** One deployable Express API with clear module
   boundaries is simpler to operate and test than microservices at this size.
6. **Provider adapters isolate external systems.** ImageBB, Stripe and the AI
   provider are called behind server-side adapters with explicit errors and
   timeouts.
7. **Validate at the boundary.** Every external input is validated before it
   reaches a service. TypeScript types alone are not runtime validation.
8. **Fail closed and do not leak internals.** Authentication, payment and upload
   failures return safe errors; provider and database details stay in logs.
9. **Accessibility and responsive UX are requirements.** Every dashboard and
   public flow has loading, empty, error and success states.
10. **No feature is complete without verification.** Lint, typecheck, build,
    tests and endpoint checks are required for implementation phases.

## 4. System Context

```mermaid
flowchart TB
    Browser["User browser"]

    subgraph VercelClient["Vercel: Next.js client"]
        Web["Next.js App Router pages and components"]
        BFF["Next.js Route Handler /api/backend/*"]
        BetterAuth["BetterAuth identity layer"]
        JWT["JWT plugin and JWKS endpoint"]
    end

    subgraph VercelServer["Vercel: Express API"]
        API["Modular Express API /api/v1/*"]
        AuthMW["JWT verification, RBAC, validation, error middleware"]
    end

    Mongo[("MongoDB")]
    ImageBB["ImageBB"]
    Stripe["Stripe Checkout and Webhooks"]
    AI["AI provider"]

    Browser -->|"HTTPS, same-origin requests"| Web
    Browser -->|"HTTPS, same-origin API requests"| BFF
    Web --> BetterAuth
    BFF --> BetterAuth
    BetterAuth --> JWT
    BetterAuth -->|"auth collections"| Mongo
    JWT -->|"JWT + public JWKS"| BFF
    BFF -->|"HTTPS + Bearer JWT"| API
    API --> AuthMW
    AuthMW -->|"JWKS public keys"| JWT
    API -->|"business collections"| Mongo
    API -->|"server-side image upload"| ImageBB
    API -->|"Checkout Sessions and webhook verification"| Stripe
    Browser -->|"Hosted Checkout redirect"| Stripe
    Stripe -->|"Signed webhook"| API
    API -->|"server-side chat completion"| AI
```

### Trust zones

- **Browser zone:** untrusted; may be modified, inspected or automated.
- **Next.js server zone:** trusted to authenticate the user and proxy requests,
  but not trusted to make business decisions.
- **Express API zone:** trusted policy enforcement point for the domain.
- **Data zone:** MongoDB; only server processes receive credentials.
- **External providers:** semi-trusted; responses and webhooks are verified
  before they affect domain state.

More detail is in [security-architecture.md](./security-architecture.md).

## 5. Component Responsibilities

| Component | Responsibilities | Explicitly not responsible for |
| --- | --- | --- |
| Next.js pages/components | Rendering, responsive UI, accessible forms, loading/error/empty states, client-side UX validation | Authoritative authorization, business rules, database writes for domain data |
| Next.js BFF (`/api/backend/*`) | Read BetterAuth session, obtain short-lived JWT server-side, forward allowed requests to Express with `Authorization: Bearer`, enforce same-origin/CSRF checks, normalize proxy errors | Domain decisions, direct MongoDB business queries, holding provider secrets |
| BetterAuth | Email/password and Google sign-in, sessions, password policy, user profile fields, JWT signing through its JWT plugin, JWKS exposure | Blood-donation domain permissions, payment state, donor/request business rules |
| Express API | Authentication verification, RBAC, ownership checks, validation, domain services, persistence, uploads, payments, chatbot calls, audit logs | Rendering UI, owning login sessions, directly serving static pages |
| MongoDB | Durable storage for auth collections and business collections | Business rule enforcement through ad-hoc client queries |
| ImageBB | Stores uploaded images and returns hosted URLs | Authorization or ownership decisions |
| Stripe | Hosted Checkout, payment events and signed webhooks | Being trusted from a browser redirect alone |
| AI provider | Generates assistant text from server-supplied prompts | Reading the database, authorizing users or executing platform mutations |

## 6. Runtime and Deployment Topology

### Local development

| Service | Default URL | Notes |
| --- | --- | --- |
| Next.js client | `http://localhost:3000` | Pages, BetterAuth and BFF |
| Express API | `http://localhost:5000` | `/api/v1/*` and health checks |
| MongoDB | Local or Atlas URI | `MONGODB_DB` selected by each app |

The browser calls `http://localhost:3000/api/backend/*`. The Next.js server
calls `http://localhost:5000/api/v1/*`. The browser never needs the Express URL.

### Production

| Service | Deployment | Notes |
| --- | --- | --- |
| Next.js client | Vercel project `blood-mama-client-by-nadim` | Public origin, BetterAuth, BFF |
| Express API | Vercel project `blood-mama-server-by-nadim` | Serverless Express handler; stateless |
| MongoDB | Managed replica set, for example MongoDB Atlas | Production should support transactions |
| ImageBB, Stripe, AI provider | External HTTPS APIs | Called only by Express |

Because the API is stateless on Vercel, in-memory rate limits and caches are not
shared between instances. Shared rate limits use MongoDB-backed counters;
JWKS and HTTP clients may use bounded per-instance caches.

## 7. Key End-to-End Flows

### 7.1 Authenticated domain request

1. Browser sends a same-origin request to `/api/backend/<resource>`.
2. Next.js BFF reads the BetterAuth session cookie and rejects unauthenticated
   requests with `401`.
3. BFF obtains a short-lived BetterAuth JWT and calls Express
   `/api/v1/<resource>` with `Authorization: Bearer <jwt>`.
4. Express verifies the JWT with BetterAuth's JWKS, loads the current user from
   MongoDB, and applies role/ownership rules.
5. Express validates the request, executes the module service, persists the
   change and returns a consistent JSON envelope.
6. BFF forwards the response; browser state updates.

### 7.2 Image upload

1. Browser submits a `multipart/form-data` image to the BFF.
2. Express authenticates the user, validates size, MIME type and file signature,
   and enforces upload rate limits.
3. Express sends the file buffer to ImageBB using the server-only API key.
4. Express records the returned URL, owner and purpose in `uploads`; only hosted
   URLs owned by the same user and matching the intended purpose can later be
   attached to a profile, request or donation.

### 7.3 Payment

1. Browser asks the API to create a Checkout Session for a server-defined
   payable intent (`purpose` + `referenceId`). No amount is accepted from the
   client.
2. Express validates ownership and price, creates a Stripe Checkout Session with
   server metadata and returns the hosted Checkout URL.
3. The browser redirects to Stripe. The success redirect is treated only as a
   UI hint.
4. Stripe sends a signed webhook to Express. Express verifies the signature,
   stores the event idempotently, updates payment state and runs the matching
   domain fulfillment handler.
5. Only the verified webhook can mark a payment paid or fulfill a paid feature.

### 7.4 AI chatbot

1. Browser posts a user message and bounded recent history to the BFF.
2. Express authenticates the user, applies per-user rate limits, validates and
   bounds the input, prepends a fixed system policy and calls the AI provider.
3. The provider adapter returns text; Express returns it in the standard API
   envelope. The assistant has no database access, no tools and no write
   permissions.

## 8. Data Ownership

MongoDB hosts two logically separate data areas:

- **Auth area (BetterAuth-owned):** `user`, `session`, `account`,
  `verification`, `jwks`. Only BetterAuth writes these collections. Express may
  read the user record to resolve current role and account status.
- **Business area (Express-owned):** donor profiles, blood requests, donations,
  uploads metadata, payments, processed webhook events, rate-limit records and
  audit events. Only Express writes these collections. Next.js business
  components and server actions must not query them directly.

## 9. Cross-Cutting Concerns

| Concern | Approach | Reference |
| --- | --- | --- |
| Authentication | BetterAuth session in Next.js, short-lived JWT, Express JWKS verification | [authentication-flow.md](./authentication-flow.md) |
| Authorization | Role middleware plus service-level ownership/policy checks | [backend-architecture.md](./backend-architecture.md) |
| API contract | Versioned REST under `/api/v1`, plural kebab-case resources, standard envelope | [api-design.md](./api-design.md) |
| Validation | Zod schemas at route boundary; maybe shared runtime contracts later | [backend-architecture.md](./backend-architecture.md) |
| Errors | `ApiError` plus central error middleware and request IDs | [backend-architecture.md](./backend-architecture.md) |
| Uploads | Authenticated image module and ImageBB adapter | [backend-architecture.md](./backend-architecture.md) |
| Payments | Stripe Checkout and signed, idempotent webhook processing | [backend-architecture.md](./backend-architecture.md) |
| AI | Server-side adapter with rate limits, bounded input and no tools | [backend-architecture.md](./backend-architecture.md) |
| Security | Trust boundaries, secret ownership, rate limits and audit logging | [security-architecture.md](./security-architecture.md) |

## 10. Architecture Evaluation

| Criterion | Assessment | Reasoning |
| --- | --- | --- |
| Maintainability | Strong | One modular Express API with routes, controllers, services and repositories; Next.js UI and BFF are separated from domain rules; provider adapters isolate ImageBB, Stripe and AI. |
| Scalability | Good for assignment and small production | Stateless Next.js and Express deployments, indexed MongoDB queries and pagination. Shared rate limits need a MongoDB-backed store. A single MongoDB cluster is a shared bottleneck and needs proper indexes and connection limits. |
| Security | Strong if controls are implemented | Browser never receives JWTs or provider secrets; Express verifies signatures and current user state; ownership and price decisions are server-side; webhooks are signed and idempotent. Residual risk remains in XSS, prompt injection and third-party provider availability. |
| Assignment suitability | High | Uses the required stack (Next.js, Express, TypeScript, MongoDB, BetterAuth, RBAC/JWT, ImageBB, Stripe, AI chatbot) without microservice overhead. The only extra moving part is the BFF, which materially reduces token and CORS exposure. |
| Testability | Strong | Domain services can be unit-tested without HTTP; repositories can be integration-tested against a test database; Express endpoints can be tested through HTTP; BFF can be tested as a route handler. |
| Operational complexity | Moderate | Three external providers plus MongoDB and two Vercel projects. Provider failures must map to safe `502`/`503` errors and be monitored. |

### Known trade-offs and follow-up decisions

- **BFF hop:** every browser API call adds one server-side hop, but avoids
  exposing JWTs to browser JavaScript and simplifies CORS/CSRF handling.
- **Single primary role:** `donor`, `recipient` and `admin` are mutually
  exclusive roles for the first implementation. If users must both donate and
  request blood under one account, the model should move to multi-role
  capabilities before building the UI.
- **Payment purpose:** the architecture supports any server-priced payable
  intent, but the actual paid feature is a product decision for the payment
  phase.
- **AI provider:** the interface is provider-agnostic. A specific provider and
  model must be chosen through environment values in the AI phase.
- **Legacy data:** existing HandiGo collections and roles need an explicit
  migration/cleanup decision before BloodMama data is created in production.

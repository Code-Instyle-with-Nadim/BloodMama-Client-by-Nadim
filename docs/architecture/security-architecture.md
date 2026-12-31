# Security Architecture

Status: proposed security model for BloodMama. It complements the architecture
documents and defines the trust boundaries, controls and pre-launch checks that
implementation phases must satisfy.

## 1. Security Objectives

1. Only authenticated, active users can access protected data.
2. A user can only read or mutate resources allowed by their role and ownership.
3. The browser never holds server secrets or long-lived backend credentials.
4. Payments and provider state are trusted only after server-side verification.
5. Personal and health-related data is minimized, redacted from logs and
   exposed only to authorized participants.
6. Failures fail closed, do not leak internals and produce auditable evidence.

## 2. Trust Boundaries

```mermaid
flowchart TB
    subgraph TB1["Trust boundary 1: untrusted browser"]
        B["Browser JavaScript, cookies, URLs, form input"]
    end

    subgraph TB2["Trust boundary 2: Next.js server"]
        N["App Router RSC + BetterAuth + BFF"]
    end

    subgraph TB3["Trust boundary 3: Express API"]
        E["JWT verification + RBAC + validation + domain services"]
    end

    subgraph TB4["Trust boundary 4: data and providers"]
        M[("MongoDB")]
        I["ImageBB"]
        S["Stripe"]
        A["AI provider"]
    end

    B -->|"HTTPS: session cookie, forms, JSON"| N
    N -->|"HTTPS: Bearer JWT, server-to-server"| E
    E -->|"driver connection, least privilege"| M
    E -->|"server-side API key"| I
    E -->|"server-side API key + webhook signature"| S
    E -->|"server-side API key"| A
    S -.->|"signed webhook directly to Express"| E
```

Boundary rules:

- **Browser → Next.js:** all input is untrusted. Cookies are HttpOnly; state-
  changing BFF requests require same-origin checks.
- **Next.js → Express:** JWT proves user identity from BetterAuth, but Express
  still validates every input and loads current account state. Next.js is not
  allowed to set trusted role/owner headers.
- **Express → MongoDB:** Express uses a dedicated database user with read/write
  access only to the BloodMama database and only required collections/actions.
- **Express → providers:** provider credentials exist only in server
  environment. Responses are validated and mapped to safe errors.
- **Stripe → Express:** the webhook is an unauthenticated network caller until
  the raw-body signature is verified. It bypasses user-JWT middleware but never
  bypasses signature verification or idempotency.

## 3. Assets and Data Classification

| Data | Classification | Handling |
| --- | --- | --- |
| Passwords, BetterAuth secrets, JWKS private keys, provider API keys, webhook secrets | Critical secret | Never logged, never returned, never shipped to browser; managed via environment/secret store |
| Email, phone, address/area, requester contact details | Personal data | Access only to owner, authorized participants and admin; redact in logs |
| Blood group, date of birth, eligibility inputs, donation history | Sensitive health-related data | Minimum necessary collection, restricted DTO projections, no public listing, no log payloads |
| Request location/hospital details | Personal/sensitive | Reveal only to owner, accepted donors/admin or approved policy |
| JWT/session identifiers | Authentication secret | HttpOnly session cookie; JWT server-side only; never put tokens in URLs or logs |
| Payment metadata | Financial data | Store Stripe IDs, amount/currency, status and safe references; never store card data |
| Uploaded images | User content | Owner/purpose metadata; URL validation; sanitize metadata and limit types/size |
| Audit events | Security evidence | Append-only access for admin/service; protect from client writes |

## 4. Threat Model and Controls

| Threat | Boundary / vector | Required control | Residual risk |
| --- | --- | --- | --- |
| Forged JWT / `alg: none` | Browser or stolen token to Express | Verify signature with JWKS, allowlist algorithms, check `iss`, `aud`, `exp`, `nbf`, `sub`; reject unexpected keys | Stolen valid token can be used until expiry unless user is disabled; keep TTL short and never expose token to browser |
| Stale role or disabled account | Token issued before role/status change | Express loads current user from MongoDB per request and authorizes from current role/status | Database compromise; availability cost of user lookup |
| Privilege escalation / mass assignment | Body includes `role`, `ownerId`, `status`, `amount` | Zod schemas strict; server sets ownership/roles/status; admin-only endpoints; audit role changes | Misconfigured new endpoint forgetting schema/policy; require code review and tests |
| IDOR / broken object authorization | Changing `:id` in URL | Service-level ownership/participant checks on every read/write; scoped repository queries; return 404 where existence is sensitive | Logic bugs; tests must cover each role against each resource |
| CSRF against BFF | Cross-site request leveraging cookies | SameSite cookies, Origin/Host validation on mutating BFF requests, no state changes on GET, no wildcard CORS | Browser/client bugs; verify in BFF tests |
| XSS and token theft | Malicious input rendered in UI | React escaping, safe markdown rendering, CSP/security headers, no JWT in browser storage, no secrets in client bundle | Third-party script compromise; keep CSP strict |
| NoSQL injection / operator injection | `$gt`, `$where`, nested objects in JSON | Runtime validation and DTO shaping; never spread request body into Mongo filters; cast ObjectId/allowlisted fields | Future endpoints bypassing shared validation |
| CORS misconfiguration | Browser calling Express directly | Browser uses same-origin BFF; Express CORS allows only explicit client origins, never `*` with credentials; CORS is not an auth control | Misconfigured env; add config validation |
| File upload abuse | Oversized, executable, SVG/HTML, malformed images | Auth, rate limit, size limit, MIME + magic-byte validation, image re-encode/allowlist, server-side ImageBB key, ownership metadata | Provider-side malware scanning not under our control; add if required |
| Malicious remote image URL | Attaching arbitrary URL to profile/request | Accept only ImageBB URLs recorded in `uploads` for same owner/purpose; URL host allowlist | Compromised provider/account; review periodically |
| Payment price tampering | Client sends amount or marks paid | Server-owned price catalog; ignore/reject client amount; status updated only by verified webhook | Pricing configuration mistake; restrict config and test |
| Forged/replayed Stripe webhook | Attacker posts fake webhook | Raw body, `stripe-signature` verification, timestamp tolerance, unique `event.id`, idempotent fulfillment | Webhook secret leakage; rotate secret and monitor failures |
| Payment fulfillment race | Duplicate/concurrent webhooks | Unique event record, atomic status transition, idempotent handler, transactions where supported | Partial failure if handler not idempotent; test replay cases |
| AI prompt injection / data exfiltration | User asks assistant to reveal secrets or act | Server-held system prompt, no tools/DB access, no secrets in prompt, bounded input/output, output is untrusted text, rate limits | Model jailbreaks and misinformation; label as informational only |
| AI abuse / cost exhaustion | Automated chat requests | Auth requirement, per-user rate limit, input/output token caps, timeouts, provider budget monitoring | Distributed accounts; add CAPTCHA/anomaly controls if public access is enabled |
| Provider outage or slow response | ImageBB, Stripe, AI, JWKS, MongoDB | Timeouts, bounded retries where safe, fail closed for auth, safe 502/503 errors, no secret leakage | Availability degradation; monitor and degrade UI clearly |
| Secret leakage in logs/repos | Debug logs, errors, client bundles | Server-only env vars, no `NEXT_PUBLIC_` for secrets, structured redacted logging, secret scanning, `.env*` ignored, separate Vercel envs | Human error; enforce review/CI secrets scanning |
| Dependency supply chain | Vulnerable npm package | Lockfiles, pinned compatible versions, `npm audit`, review before upgrades | Zero-day vulnerabilities; monitor and patch |
| Brute force / credential stuffing | Auth endpoints | BetterAuth rate limits, strong password policy, generic login errors, optional lockout/CAPTCHA, HTTPS only | Account takeover if user reuses passwords; encourage strong credentials |

## 5. Secret and Environment Ownership

### Next.js client (server-side only unless marked public)

| Variable | Exposure | Notes |
| --- | --- | --- |
| `BETTER_AUTH_SECRET` | Server only | Long random secret; never in client bundle or logs |
| `BETTER_AUTH_URL` | Server only | Public origin used by BetterAuth |
| `NEXT_PUBLIC_BETTER_AUTH_URL` | Public | Browser-visible base URL only; not a secret |
| `MONGODB_CONNECT_URI`, `MONGODB_DB`, `MONGODB_TRANSACTIONS` | Server only | Used by BetterAuth/auth infrastructure |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Server only | OAuth credentials; client ID may be exposed by OAuth flow only as needed |
| `BLOODMAMA_API_URL` (replacement for legacy `MONGODB_BACKEND_URI`) | Server only | BFF upstream; never `NEXT_PUBLIC_` |
| `IMAGE_BB_API_KEY`, `IMAGE_BB_API_URL` | Server only | Move to Express in the upload phase; remove from client |

### Express API (all server-side only)

| Variable | Purpose |
| --- | --- |
| `PORT`, `NODE_ENV`, `CLIENT_APP_URL` | Runtime and allowed browser origin |
| `MONGODB_CONNECT_URI`, `MONGODB_DB` | Dedicated least-privilege database access |
| `BETTER_AUTH_ISSUER`, `BETTER_AUTH_JWKS_URL`, `BETTER_AUTH_AUDIENCE` | JWT verification trust settings |
| `CORS_ORIGIN` | Explicit client origin(s); no wildcard in production |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Payment API and webhook verification |
| `IMAGE_BB_API_KEY`, `IMAGE_BB_API_URL` | ImageBB uploads |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, optional provider base URL/timeouts | Chatbot provider |
| Rate-limit and upload-size settings | Operational controls, validated at startup |

Rules:

- `.env.example` contains placeholders only; `.env*` files are ignored except
  the example.
- `BETTER_AUTH_SECRET` is not shared with the Express service; Express only
  needs public JWKS material and trust settings.
- `JWT_SECRET` is not used for the target asymmetric JWT design.
- Environment values are validated at startup; missing required values fail
  fast in server startup/build validation rather than failing open at request
  time.

## 6. Access Control Defense in Depth

| Layer | Control | Why it is not sufficient alone |
| --- | --- | --- |
| UI | Hide links/routes for wrong role; `requireRole` server layout | UI can be bypassed or modified |
| BFF | Require session for `/api/backend/*`; same-origin checks | BFF does not know domain ownership; a valid user can call wrong IDs |
| Express middleware | JWT verification, current user lookup, `requireRole` | Role-level guard does not prove object ownership |
| Service/domain policy | Ownership, participant and state-transition checks; server-side pricing | Bugs must be tested per role/resource; not a substitute for auth middleware |
| Repository | Scoped filters using server-resolved user IDs; projections | Must not be bypassed by other modules importing repo directly |
| MongoDB | Least-privilege app database user; no public network access; backups | Database cannot express all application policy |

Response policy: prefer `404`/generic `403` where resource existence is private;
never return another user's contact details, addresses, donor health data or
payment internals in list responses.

## 7. Privacy and Data Handling

- Collect only fields required for the assignment workflow. Do not store full
  medical records, diagnoses or government IDs unless explicitly required.
- Donor search is not public. Recipients receive contact/location details only
  through the pledge/acceptance workflow and only for participants.
- Logs include request id, user id, module/action, outcome and duration. Never
  log request bodies for auth, profile, health, payment or chat endpoints.
- Provide retention/deletion policy for uploads, chat metadata and audit logs
  before production launch. Deleting a user should anonymize or remove
  personal data while preserving required audit/financial records.
- Payment card data never reaches BloodMama servers; Stripe Checkout hosts card
  entry.

## 8. Operational Security Requirements

- HTTPS everywhere; HSTS and sensible security headers from Next.js/Vercel
  (CSP, `X-Content-Type-Options`, `Referrer-Policy`, frame restrictions).
- No source maps/stack traces or detailed provider errors in production
  responses.
- Rate limits: auth handled by BetterAuth; Express limits uploads, chat,
  payment session creation and sensitive admin/state mutations. Multi-instance
  rate limits use a shared MongoDB store, not in-memory counters.
- Request size limits: JSON bounded; multipart bounded and validated before
  forwarding to ImageBB.
- Provider timeouts and safe retries only for idempotent reads; never blindly
  retry payment creation or webhook fulfillment.
- Audit events for admin role/status changes, donor verification, payment
  refunds/manual changes and authentication anomalies.
- Backups and restore tests for MongoDB; rotate provider keys and webhook
  secrets; monitor error rates, auth failures, webhook failures and AI usage.
- CI/PR checks: typecheck, lint, tests, dependency audit, secret scan and
  review for any new public endpoint or environment variable.

## 9. Pre-Launch Security Checklist

- [ ] Express JWT middleware verifies signature, algorithm, issuer, audience,
      expiration and loads current active user from MongoDB.
- [ ] Every protected route has role + ownership tests, including horizontal
      and vertical privilege attempts.
- [ ] BFF rejects missing session, cross-origin mutations and disallowed paths;
      JWT never reaches browser code.
- [ ] No secrets in `NEXT_PUBLIC_*`, client bundles, logs, docs or Git history.
- [ ] CORS uses explicit origins; production has no wildcard with credentials.
- [ ] Stripe webhook raw-body verification and idempotency are tested with
      replayed and invalid signatures.
- [ ] Upload validation covers type, magic bytes, size, rate limits and URL
      ownership.
- [ ] AI chat has system policy, input/output limits, rate limits, no tools and
      safe rendering.
- [ ] Security headers, CSP and HTTPS are configured on Vercel.
- [ ] Legacy unauthenticated `/service`, `/bookings` and `/payments` routes are
      removed or disabled before public production launch.
- [ ] MongoDB least-privilege user, network restrictions and backups are in
      place.
- [ ] Audit logging and redaction are verified with representative requests.
- [ ] `npm audit`, typecheck, lint, unit and integration tests pass in CI.

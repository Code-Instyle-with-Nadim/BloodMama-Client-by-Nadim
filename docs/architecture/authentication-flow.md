# Authentication and JWT Verification Flow

Status: proposed design. BetterAuth already handles login in the Next.js client,
but its JWT plugin, backend verification middleware and RBAC policy are not yet
implemented.

## 1. Design Decision

- **Identity provider:** BetterAuth stays in the Next.js application with the
  MongoDB adapter.
- **Access credential:** BetterAuth's JWT plugin issues short-lived asymmetric
  JWTs. Express verifies them using BetterAuth's public JWKS endpoint.
- **Token carrier:** the Next.js BFF obtains the JWT on the server and sends it
  to Express. The browser does not receive or store the JWT.
- **Authorization authority:** Express loads the current user record from
  MongoDB and enforces RBAC and ownership. A role claim in a JWT is not enough
  on its own.
- **Roles:** `donor`, `recipient`, `admin`.

This follows the confirmed direction: BetterAuth in Next.js plus JWT
verification and RBAC in Express.

## 2. Actors

| Actor | Role in the flow |
| --- | --- |
| Browser | Holds the HttpOnly BetterAuth session cookie; calls same-origin BFF endpoints |
| BetterAuth | Authenticates users, manages sessions/accounts, signs JWTs, publishes JWKS |
| Next.js BFF | Reads session, obtains a short-lived JWT, proxies API requests with a Bearer token |
| JWKS endpoint | Public keys at `/api/auth/jwks` used by Express to verify signatures |
| Express auth middleware | Verifies JWT and loads the current active user; creates `req.auth` |
| MongoDB `user` collection | Authoritative current role and account status |

## 3. BetterAuth Configuration Plan

In `lib/auth.ts`, keep existing email/password and Google configuration and add
the BetterAuth JWT plugin:

- Use an asymmetric key pair managed by BetterAuth's JWT plugin (the installed
  plugin defaults to EdDSA/Ed25519). Keys are stored by BetterAuth in its `jwks`
  collection and exposed through the plugin's JWKS endpoint.
- Set explicit `issuer` and `audience` values. The audience must match the
  Express verifier configuration.
- Set a short expiration, for example `15m`. The BFF obtains a fresh token from
  the active session as needed.
- Use `definePayload` to include only necessary claims: `role`, `email`, `name`
  are optional convenience claims; `sub` is the user id. Never put passwords,
  phone numbers, health details, provider secrets or full user documents in a
  JWT.
- Keep `/api/auth/jwks` public; it contains public keys only.
- Keep the token endpoint same-origin under BetterAuth (`/api/auth/token`) and
  use it from the Next.js server, not from untrusted browser code.

Because BetterAuth uses asymmetric JWKS signing, Express does **not** need a
shared `JWT_SECRET`. The `JWT_SECRET` placeholder in the Phase 01 server env
example is superseded by JWKS/issuer/audience settings and should be removed
when the auth phase is implemented. BetterAuth's `BETTER_AUTH_SECRET` remains a
client-side-only server secret used for BetterAuth internals.

## 4. Sign-In and API Call Sequence

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant N as Next.js app
    participant BA as BetterAuth
    participant M as MongoDB auth collections
    participant E as Express API
    participant K as JWKS endpoint
    participant D as MongoDB user record

    B->>N: Sign in via /api/auth/*
    N->>BA: Authenticate credentials or Google callback
    BA->>M: Read/write user, account, session
    BA-->>B: Set HttpOnly session cookie + session response

    B->>N: POST /api/backend/blood-requests
    N->>BA: Read session from request cookies
    BA-->>N: Valid session for user
    N->>BA: Obtain short-lived JWT via server-side token endpoint
    BA-->>N: Signed JWT
    N->>E: POST /api/v1/blood-requests + Authorization: Bearer JWT
    E->>K: Fetch cached JWKS public key
    K-->>E: Public JWK
    E->>E: Verify signature, alg, iss, aud, exp, nbf
    E->>D: Load current user by sub
    D-->>E: Current role + account status
    E->>E: Require role and service-level ownership policy
    E-->>N: 201 JSON response
    N-->>B: 201 JSON response
```

### Token acquisition details

1. Browser signs in with email/password or Google OAuth through BetterAuth.
2. BetterAuth sets the same-origin HttpOnly session cookie.
3. On each BFF request, Next.js reads the session. If there is no session, the
   BFF returns `401`.
4. Next.js calls BetterAuth's token endpoint on the server with the incoming
   session headers (or the equivalent BetterAuth server API) to obtain a fresh
   JWT.
5. BFF sends the mobile-safe Bearer header to Express. The token never enters
   browser storage, `localStorage`, URL parameters or React props.

If the JWT endpoint fails because the session is missing/expired, the BFF
returns `401` and the browser redirects to sign-in. If the session is valid but
token minting fails, return `503`; do not fall back to an unauthenticated call.

## 5. JWT Verification Rules in Express

`src/middleware/authenticate.ts` uses a maintained JWT/JWKS library (for example
`jose`) and performs all of the following before setting `req.auth`:

| Check | Required behavior |
| --- | --- |
| Header | Exactly one `Authorization: Bearer <token>` credential |
| Algorithm | Accept only the algorithm(s) configured for the BetterAuth JWKS keys; reject `none` and unexpected algorithms |
| Signature | Verify using the key selected by `kid` from the JWKS; reject unknown keys |
| Issuer | Must equal `BETTER_AUTH_ISSUER` |
| Audience | Must equal `BETTER_AUTH_AUDIENCE` |
| Expiration | `exp` required and current time must be before it; bounded clock tolerance |
| Not-before | Reject if `nbf` is in the future beyond tolerance |
| Subject | `sub` must be a non-empty valid user id |
| Current user | Load the user by `sub`; reject if missing, deleted, banned or otherwise inactive |
| Role | Use the current database role for authorization; log if the token role differs |

`req.auth` should contain a minimal trusted projection:

```ts
type AuthContext = {
  userId: string;
  role: "donor" | "recipient" | "admin";
  email: string;
  name: string;
};
```

If any verification step fails, return `401` (or `403` for an authenticated but
disabled account as appropriate) with a safe error code such as
`AUTH_REQUIRED`, `TOKEN_INVALID` or `ACCOUNT_DISABLED`. Do not include token
contents, keys or stack traces in the response.

### JWKS cache and key rotation

- Cache JWKS keys per process with a bounded TTL and a refresh-on-unknown-`kid`
  path.
- If the JWKS endpoint is unavailable and no usable cached key exists, fail
  closed with `503`; never skip verification.
- BetterAuth's key rotation grace period should exceed the JWT lifetime so
  recently issued tokens remain valid during rotation.

## 6. Authorization Pipeline

```mermaid
flowchart TD
    A["Request"] --> B{"Valid session at BFF?"}
    B -- "No" --> B1["401 AUTH_REQUIRED"]
    B -- "Yes" --> C["BFF obtains JWT and calls Express"]
    C --> D{"JWT valid + user active?"}
    D -- "No" --> D1["401 or 403"]
    D -- "Yes" --> E["Set req.auth from current DB user"]
    E --> F{"Role allowed for route?"}
    F -- "No" --> F1["403 FORBIDDEN"]
    F -- "Yes" --> G["Validate input"]
    G --> H{"Service ownership / state policy?"}
    H -- "No" --> H1["403 or 404 (no data leak)"]
    H -- "Yes" --> I["Execute service + repository"]
```

Middleware order per protected route:

1. `authenticate` — JWT verification and current user lookup.
2. `requireRole(...roles)` — coarse route access.
3. `validate(...)` — schema validation for params/query/body.
4. Controller → service — resource ownership and state rules.

Controllers and services never accept `userId`, `role`, `ownerId` or similar
authorization fields from the request body as authority. They use `req.auth`
and verify the target resource against it.

## 7. Role and Permission Matrix

`owner` means the record's server-stored user reference matches `req.auth.userId`.
`admin` is a privileged role and is never self-selectable.

| Capability | Public | Donor | Recipient | Admin |
| --- | --- | --- | --- | --- |
| View public pages and health | Yes | Yes | Yes | Yes |
| Sign up / sign in | Yes | n/a | n/a | n/a |
| View/edit own safe profile | No | Own only | Own only | Own only |
| Create/update own donor profile and availability | No | Own only | No | Read/manage with audit |
| Create a blood request | No | No | Own only | No (unless explicitly acting through admin policy) |
| Update/cancel a blood request | No | No | Own request only | Moderation actions only |
| Browse active blood requests | No | Yes, privacy-limited | Own requests only | All |
| Pledge to a request | No | Own pledge only | No | No |
| View pledges on a request | No | Own pledge only | Owner of request | All |
| Accept/decline/complete/cancel a donation status | No | Cancel own pledge; complete own contribution | Accept/decline/complete requests they own | Moderation only |
| Upload images | No | Own uploads | Own uploads | Own uploads |
| Create payment checkout for a payable intent | No | No | Own payable intent | Read-only payments |
| Confirm payment paid | No | No | No | Only Stripe webhook, never a user action |
| Use AI chat | No | Yes | Yes | Yes |
| Manage users, roles, account status | No | No | No | Yes, with audit log |
| Verify donors / moderate requests | No | No | No | Yes |

The `donor` and `recipient` roles are single primary roles in the first
implementation. If a user must be able to both donate and request blood, the
role model should be extended to capabilities or multiple roles before UI work
depends on a single role.

## 8. Admin, Account Status and Revocation

- Public sign-up allows only `donor` and `recipient`.
- Profile update rejects changes to `role` and `email` (the existing BetterAuth
  hook already follows this pattern; it must be updated for the new role names).
- The first admin is provisioned by a trusted operator/seeding procedure, not
  by a public API or client-side flag.
- Admin role/status changes are written by the admin service and create an
  audit event.
- Logout clears the BetterAuth session; the BFF can no longer mint tokens.
- JWTs are short-lived. Even if a token is still unexpired, Express rejects the
  request when the current user is disabled, deleted or has a different role
  than the route requires, because authorization uses the current database user.

## 9. Legacy Role Migration

During the BloodMama migration, map existing identities once in a controlled
migration:

- legacy `customer` → `recipient`
- legacy `technician` → `donor`
- legacy `admin` → `admin`

Do not keep accepting legacy role names indefinitely. Update BetterAuth's
signup transform, `normalizeRole`, UI guards and route guards together, then
verify with auth tests. Passwords and sessions do not need to change, but JWTs
issued before the role/plugin migration must expire or be reissued.

## 10. Failure and Edge Cases

| Situation | Expected behavior |
| --- | --- |
| Missing/invalid session cookie at BFF | `401 AUTH_REQUIRED`; redirect to sign-in in UI |
| Session exists, JWT endpoint fails | `503 TOKEN_ISSUANCE_FAILED`; never call Express anonymously |
| Expired JWT at Express | `401 TOKEN_EXPIRED`; BFF may retry once with a fresh token |
| Invalid signature/issuer/audience/algorithm | `401 TOKEN_INVALID`; log safe metadata |
| Unknown `kid` | Refresh JWKS once; if still unknown, `401 TOKEN_INVALID` |
| JWKS unavailable | `503 AUTH_VERIFICATION_UNAVAILABLE`; fail closed |
| Valid token but deleted/disabled user | `401` or `403 ACCOUNT_DISABLED`; do not populate `req.auth` |
| Valid token but wrong role | `403 FORBIDDEN` |
| Valid token, wrong resource owner | `404` or `403` without leaking whether the resource exists |
| Role changed after token issuance | DB role wins immediately; audit/log mismatch |
| Logout | Session cleared; in-flight tokens become unusable after BFF session check/short expiry |
| Google OAuth callback | Handled by BetterAuth; allowed redirect URL must include the production client origin |

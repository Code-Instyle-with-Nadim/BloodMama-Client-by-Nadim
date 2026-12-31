# Frontend Architecture

Status: proposed target architecture for the Next.js App Router client. The
current client still contains legacy HandiGo routes and direct MongoDB business
queries; those are migration targets, not the target design.

## 1. Goals

- Use Next.js App Router for fast public pages and role-specific dashboards.
- Keep business data on the Express API; browser code must not query MongoDB.
- Keep JWTs and provider secrets out of browser JavaScript.
- Provide clear loading, empty, error and success states for every workflow.
- Keep the UI responsive on mobile, tablet and desktop.
- Preserve reusable UI primitives and replace legacy domain components rather
  than duplicating them.

## 2. Rendering and Data-Access Model

| Concern | Approach |
| --- | --- |
| Public pages | Server Components by default; static generation where no user data is needed |
| Dashboard pages | Server Components load session and initial data; role guard runs in the server layout/page |
| Interactive forms | Client Components call same-origin BFF endpoints through a typed API client |
| Authentication | BetterAuth React client for sign-in/up and session display; never used as the only authorization check |
| Business reads | Server-side API client calls Express with a JWT obtained from BetterAuth |
| Business mutations | Browser calls `/api/backend/*`; BFF adds JWT and forwards to Express |
| Direct browser-to-Express | Not used for authenticated business flows |
| Direct Next.js business DB access | Not allowed; only BetterAuth and auth-related infrastructure use MongoDB directly |

```mermaid
flowchart LR
    B["Browser: Server-rendered page + Client Components"]
    RSC["Next.js Server Component"]
    BFF["Next.js Route Handler /api/backend/*"]
    BA["BetterAuth session + JWT"]
    API["Express /api/v1"]

    B -->|"page navigation"| RSC
    RSC -->|"getServerSession + server API client"| BA
    RSC -->|"Bearer JWT"| API
    B -->|"fetch /api/backend/*"| BFF
    BFF --> BA
    BFF -->|"Bearer JWT"| API
```

### Two server-side paths, one authority

- **Server reads:** layouts/pages call a server-only `serverApi` helper that
  reads the BetterAuth session, obtains a short-lived JWT and calls Express.
- **Browser mutations and refreshes:** Client Components call
  `browserApi` → `/api/backend/<resource>` → Express.

Both paths reach the same Express `/api/v1` endpoints and policies. Neither path
performs business logic in Next.js.

## 3. Target Route Map

```text
app/
|-- layout.tsx
|-- page.tsx                              # Public landing page
|-- about/page.tsx
|-- privacy/page.tsx
|-- terms/page.tsx
|-- (auth)/
|   |-- sign-in/page.tsx
|   `-- sign-up/page.tsx
|-- (dashboard)/
|   `-- dashboard/
|       |-- layout.tsx                    # Session + shell + role-aware navigation
|       |-- page.tsx                      # Redirect to role dashboard
|       |-- profile/page.tsx              # Shared safe profile form
|       |-- donor/
|       |   |-- page.tsx                  # Donor overview
|       |   |-- profile/page.tsx          # Donor-specific profile/availability
|       |   |-- requests/page.tsx         # Browse active blood requests
|       |   `-- donations/page.tsx        # Pledges + donation history
|       |-- recipient/
|       |   |-- page.tsx                  # Recipient overview
|       |   |-- requests/page.tsx         # Own requests
|       |   |-- requests/new/page.tsx     # Create request
|       |   `-- requests/[id]/page.tsx    # Detail, pledges, status actions
|       `-- admin/
|           |-- page.tsx                  # Admin overview/stats
|           |-- users/page.tsx
|           |-- donors/page.tsx
|           |-- blood-requests/page.tsx
|           `-- payments/page.tsx
|-- api/
|   |-- auth/[...all]/route.ts            # BetterAuth handler
|   `-- backend/[...path]/route.ts        # Thin authenticated BFF proxy
|-- loading.tsx
|-- error.tsx
|-- not-found.tsx
|-- globals.css
`-- ...
```

Route groups keep public/auth/dashboard layouts separate without adding URL
segments. `/dashboard` is a role dispatcher; the client must not hard-code a
single dashboard for every role.

### Route access matrix

| Route area | Required role | Notes |
| --- | --- | --- |
| `/`, `/about`, `/privacy`, `/terms`, auth pages | Public | No private domain data in public responses |
| `/dashboard/profile` | Any authenticated user | Only safe self-service fields; role/email immutable |
| `/dashboard/donor/**` | `donor` | Server layout redirects or returns `403` for other roles |
| `/dashboard/recipient/**` | `recipient` | Own requests and pledges only |
| `/dashboard/admin/**` | `admin` | Server role guard plus API RBAC |
| `/api/backend/**` | Authenticated where required | BFF does not make domain authorization decisions |
| `/api/auth/**` | Public/auth flows | BetterAuth owns endpoints |

A redirect in a layout improves UX only. Express must reject the same request
with `403` if a user bypasses the UI.

## 4. Component and Folder Architecture

```text
components/
|-- ui/                    # shadcn/Base UI primitives; no domain logic
|-- shared/                # Layout, headers, empty/error/loading states, uploaders
`-- features/
    |-- auth/
    |-- donors/
    |-- blood-requests/
    |-- donations/
    |-- payments/
    `-- chat/

lib/
|-- auth.ts                # BetterAuth server config
|-- auth-client.ts         # Browser auth client
|-- session.ts             # getServerSession helper
|-- api/
|   |-- bff.ts             # /api/backend proxy helper (server-only)
|   |-- server-client.ts   # server-side JWT + fetch to Express
|   |-- browser-client.ts  # typed client for /api/backend
|   `-- contracts.ts       # API request/response types shared in client
|-- validation/            # UI-side constraints mirroring server schemas
|-- format.ts
`-- utils.ts
```

Rules:

- `components/ui` stays generic; domain behavior belongs in `components/features`.
- A feature component never fetches directly from Express or MongoDB.
- Route files compose feature components and layouts; avoid placing business
  logic in page files.
- Shared UI states (`EmptyState`, skeletons, error boundary content, buttons)
  are reused across dashboards.
- Types mirror the API contract; runtime validation remains authoritative on the
  server.

## 5. BFF Proxy Design

`app/api/backend/[...path]/route.ts` is a thin transport boundary:

1. Accept only allowed HTTP methods (`GET`, `POST`, `PATCH`, `PUT`, `DELETE`).
2. Reject cross-origin state-changing requests by checking `Origin`/`Host` and
   forwarding only same-origin requests.
3. Read the BetterAuth session. Return `401` if no valid session is present.
4. Obtain a short-lived JWT from BetterAuth's JWT endpoint on the server.
5. Build the target URL from a fixed allowlisted API base URL and the path
   segments. Reject path traversal and do not allow an arbitrary host.
6. Forward query string, content type, body and selected request metadata. Strip
   client-supplied `Authorization`, cookies, host headers and hop-by-hop
   headers.
7. Add `Authorization: Bearer <jwt>`, `X-Request-Id` and an explicit
   `Accept: application/json`.
8. Forward status and JSON body unchanged where possible; normalize network
   failures to a safe `502`/`503` envelope.
9. For multipart uploads, stream or buffer the body within configured limits and
   preserve `Content-Type` boundaries.

The BFF must not implement fallback business logic, merge responses or write to
MongoDB. If Express is down, the BFF reports an upstream failure.

## 6. Forms, State and UX

- Use Server Components for page data and Client Components only for
  interactivity (forms, dialogs, filters, upload previews, chat).
- Keep server state close to the route; avoid a global client store unless a
  feature proves it necessary.
- Every mutation has an explicit state machine: idle → submitting → success or
  field/general error. Disable duplicate submissions while pending.
- Show field-level validation errors from the API envelope; show a safe general
  message for 5xx failures with a request id.
- Use optimistic UI only for low-risk interactions and roll back on error. Do
  not optimistically mark payments paid or donations completed.
- Provide `loading.tsx`/skeletons, empty states with a relevant action, retry
  affordances for transient errors, and confirmation dialogs for destructive or
  irreversible actions.
- All interactive controls have labels, keyboard focus states and accessible
  error messaging. Layouts must work at mobile, tablet and desktop widths.

## 7. Authentication and Route Protection in the UI

- `authClient` handles sign-in, sign-up, Google OAuth redirect and reading the
  display session.
- Sign-up exposes only `donor` and `recipient`; `admin` is never selectable.
- A server dashboard layout calls `getServerSession()`, resolves the current
  role and redirects unauthenticated users to `/sign-in`.
- Role-specific layouts call a shared `requireRole()` helper before rendering.
  This is a UX guard; Express still enforces every API request.
- Client-side session data is treated as display state. Changing the role value
  in browser state must not unlock API data.

## 8. Upload UX

- The avatar and request-attachment components submit `multipart/form-data` to
  `/api/backend/uploads/images` through the BFF.
- Validate type/size on the client for fast feedback; the server validates
  again.
- Show upload progress/disabled state, preview the selected file, and handle
  provider errors without losing the form.
- Attach only the returned hosted URL to the domain form submission. The API
  verifies that the URL belongs to the current user and intended purpose.

## 9. Payment UX

- The payment button calls the BFF to create a Checkout Session for a specific
  server-visible intent; the client does not send an amount or mark payment
  paid.
- Redirect to the returned hosted Checkout URL. On return, show a pending state
  and poll/refresh the payment or request record until the backend confirms the
  webhook result.
- If payment is deferred in the current phase, the UI exposes no fake paid state
  and no client-only fulfillment.

## 10. AI Chat UI

- A compact chat panel/page calls `/api/backend/chat/messages`.
- Send a bounded message plus the last N messages; keep the history in browser
  state for v1 unless persistence is added later.
- Show loading, retry, rate-limit and provider-unavailable states.
- Clearly label the assistant as informational, not medical advice. Do not
  render model output as trusted HTML; render as text/markdown with safe
  sanitization.
- No chat message can directly perform a database write or payment action.

## 11. Legacy Migration Plan

1. Keep reusable `components/ui`, layout primitives and auth helpers.
2. Remove direct business MongoDB reads/writes from `lib/actions` and route
   handlers; route them through `/api/backend`.
3. Move role names from `customer`/`technician` to `recipient`/`donor`; define a
   one-time legacy role mapping during data migration if old data is retained.
4. Replace HandiGo pages (`/services`, technician/customer dashboards) with
   BloodMama routes and delete unused legacy actions/components after cutover.
5. Remove ImageBB and Stripe secrets from client environment; only the server
   API holds them.
6. Keep BetterAuth config, `lib/mongodb.ts` auth usage, and generic UI kit; do
   not keep legacy service/booking business logic.

## 12. Performance and Accessibility

- Use Server Components for data-heavy reads and avoid shipping database-shaped
  documents to the client.
- Paginate lists and use URL query parameters for filters so pages are
  shareable and reload-safe.
- Use `next/image` with an allowlist for hosted ImageBB assets; use plain image
  previews only for local object URLs with an explicit reason.
- Split heavy feature components and the chat panel behind route/lazy
  boundaries where practical.
- Keep contrast, focus order, labels and keyboard navigation in the definition
  of done for each screen.

# Campus Clinic Booking

CSC337 Advanced Web Technologies, Lab Final Term. **Izza Eiman, FA23-BCS-147.**
Variant: last digit 7, 7 mod 4 = **3**. Resource A is a clinic slot, booking B is an appointment, and the 409 rule is "Slot already taken".

| | |
|---|---|
| Live site | https://campus-clinic-fa23-bcs-147.vercel.app |
| Health check | https://campus-clinic-fa23-bcs-147.vercel.app/api/health |
| Booking API (extended midterm) | https://campus-clinic-api-fa23-bcs-147.vercel.app/api/v1/resources |

Test users: `student1` / `pass1234` and `staff1` / `pass1234`.

## Where each requirement is

| Exam item | Where |
|---|---|
| **Q1** Four routes | `src/app/page.tsx`, `src/app/resources/(list)/page.tsx`, `src/app/resources/[id]/page.tsx`, `src/app/dashboard/page.tsx` |
| Custom 404 for an unknown id | `src/app/resources/[id]/not-found.tsx` |
| Shared layout, navigation, footer | `src/app/layout.tsx`, `src/components/nav-bar.tsx`, `src/components/footer.tsx` |
| Rendering strategies and reasons | [`DECISIONS.md`](DECISIONS.md) |
| **Q2a** Query, loading and error states | `src/lib/bookings-client.ts`, `src/components/booking-list.tsx` |
| Optimistic update and rollback | `useCreateBooking` in `src/lib/bookings-client.ts` |
| 409 message next to the form | `src/components/booking-form.tsx` |
| **Q2b** NextAuth Credentials, role in session | `src/lib/auth.ts` |
| Middleware for `/dashboard` and `/staff` | `src/proxy.ts` (the Next.js 16 name for `middleware.ts`), `src/middleware/access.ts` |
| Role checked again on the server | `src/app/staff/page.tsx`, `src/app/api/staff/bookings/route.ts` |
| **Q3** Component tests | `tests/unit/booking-form.test.tsx`, `tests/unit/resource-card.test.tsx` |
| End-to-end test (Playwright) | `tests/e2e/booking.spec.ts` |
| Test output | [`evidence/tests.png`](evidence/tests.png) |
| **Q4** Health check | `src/app/api/health/route.ts` |
| Logging with correlation id | `src/lib/logger.ts`, `src/lib/correlation.ts`, `src/proxy.ts`, `src/lib/route-handler.ts` |
| Log output | [`evidence/logs.txt`](evidence/logs.txt) |
| Build output with each page's strategy | [`evidence/build.txt`](evidence/build.txt) |
| Screenshots (01 to 09 and 12 from the live site, 10 and 11 from a local run) | [`evidence/screenshots`](evidence/screenshots) |

Extra tests: rollback, loading and error states (`tests/unit/dashboard.test.tsx`), and 401, 403, 200 and 503 answers of the Route Handlers (`tests/unit/route-handlers.test.ts`).

## Run it

Node.js 22.13 or newer.

```bash
npm install
cp .env.example .env.local    # then set NEXTAUTH_SECRET: openssl rand -base64 32
npm run api                   # terminal 1: the booking API on port 4000
npm run dev                   # terminal 2: http://localhost:3000
```

## Test it

```bash
npx playwright install chromium   # once
npm test                          # Jest, then Playwright
npm run test:api                  # the API's own tests
```

`npm test` starts its own API with an in-memory database and its own copy of the site, so nothing else has to be running. To use a browser that is already installed, set `CHROMIUM_PATH`.

## Environment variables

| Name | Meaning |
|---|---|
| `API_BASE_URL` | Base URL of the booking API, including `/api/v1`. Server-only. On Vercel it is set in the project settings, not in the code. |
| `NEXTAUTH_SECRET` | Encrypts the session cookie |
| `NEXTAUTH_URL` | Needed locally only |
| `LOG_LEVEL` | Optional, `info` by default |

## How a request flows

```
browser -> proxy.ts (correlation id, access) -> page or Route Handler (role check) -> booking API
```

The same `x-correlation-id` is on every log line of that request, in this app and in the API, and on the response.

## Deployment

Two Vercel projects are built from this repository: this app from the root, and the API from `backend/`. Vercel has no permanent disk, so the API keeps its SQLite file in a private Blob store. See [`backend/README.md`](backend/README.md).

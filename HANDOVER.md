# Eagle Gymnastics Web App Handover

Last reviewed: 2026-06-16

## Overview

This is a Next.js app for Eagle Gymnastics Academy. It covers the public marketing website, customer account/booking flows, admin operations, Sanity CMS content, Supabase-backed data, Stripe checkout/subscriptions, and email confirmations.

The codebase uses:

- Next.js App Router, React, TypeScript, Tailwind CSS
- Supabase Auth and Postgres
- Stripe Checkout, subscriptions, webhooks, and live/test recreational/competition accounts
- Sanity Studio embedded at `/studio`
- Resend API email sending from server code
- Vercel-style deployment assumptions

## First Hour For A New Developer

1. Install dependencies with `npm install`.
2. Create `.env.local` with the required environment variables listed below. Do not commit real keys.
3. Start local development with `npm run dev`.
4. Build-check with `npm run build`.
5. Open:
   - Public site: `/`
   - Admin dashboard: `/admin`
   - Account area: `/account`
   - Booking entry: `/book`
   - Sanity Studio: `/studio`

The app currently has a site gate controlled by `SITE_GATE_ENABLED`; when enabled, most routes redirect through `/site-access`.

## Repository Structure

- `app/` - Next.js routes, layouts, route handlers, and page/client components.
- `app/(marketing)/` - public website pages: home, about, team, timetable, news, gallery, events calendars, birthday party information, contact.
- `app/(portal)/` - customer-facing auth, account, booking, birthday party booking, and summer camp flows.
- `app/(admin)/` - admin dashboard, register pages, student profile/admin tooling.
- `app/api/` - API route handlers for auth, account updates, admin actions, checkout, Stripe webhooks, contact, waitlist, revalidation.
- `components/` - shared/admin/legal/ui components.
- `content/` - static legal copy.
- `lib/` - Supabase clients, server data access, pricing, Sanity helpers, validation, booking/email logic.
- `sanity/` - Sanity schema definitions.
- `sql/` - project SQL snippets/migrations for selected features. This is not a complete schema history.
- `public/` - static assets.

## Main Commands

```bash
npm run dev
npm run build
npm run start
npm run lint
npm run sanity
```

Use `npm run build` as the main verification command before deployment.

## Environment Variables

Required or commonly used variable names:

### Supabase

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`

### Stripe

Recreational test/live:

- `TEST_REC_STRIPE_SECRET_KEY`
- `NEXT_PUBLIC_TEST_REC_STRIPE_PUBLISHABLE_KEY`
- `TEST_REC_STRIPE_WEBHOOK_SECRET`
- `TEST_REC_STRIPE_PRICE_ID`
- `LIVE_REC_STRIPE_SECRET_KEY`
- `LIVE_REC_STRIPE_WEBHOOK_SECRET`
- `LIVE_REC_STRIPE_STANDARD_PRICE_ID`
- `LIVE_REC_STRIPE_PRESCHOOL_PRICE_ID`

Competition test/live:

- `COMP_PUB_KEY`
- `TEST_COMP_STRIPE_SECRET_KEY`
- `TEST_COMP_STRIPE_PRICE_ID`
- `TEST_COMP_STRIPE_WEBHOOK_SECRET`
- `LIVE_COMP_STRIPE_SECRET_KEY`
- `LIVE_COMP_STRIPE_WEBHOOK_SECRET`

Shared:

- `APP_URL`

### Email / Contact

- `RESEND_API_KEY`
- `CONTACT_FROM_EMAIL`
- `CONTACT_TO_EMAIL`
- `CONTACT_CC_EMAIL`

### Sanity

- `NEXT_PUBLIC_SANITY_PROJECT_ID`
- `NEXT_PUBLIC_SANITY_DATASET`
- `NEXT_PUBLIC_SANITY_STUDIO_TITLE`

### Site Gate

- `SITE_GATE_ENABLED`
- `SITE_GATE_PASSWORD`
- `SITE_GATE_SECRET`

### Development Only

- `DEV_IMPERSONATE_EMAIL`

Never commit `.env.local` or paste live secrets into tickets/docs. If secrets have been shared outside a secure channel, rotate them.

## Routing And Access Control

The middleware-style file is `proxy.ts`.

It handles:

- Adding an `x-request-id`
- Optional site gate redirect to `/site-access`
- Supabase auth cookie refresh/validation for authenticated areas
- Public route bypasses
- Webhook/revalidation bypasses

Important behavior:

- Static assets are bypassed.
- `/api/stripe/webhook` bypasses the site gate.
- `/api/sanity/revalidate` bypasses the site gate.
- `/studio` is public from the app proxy perspective; Sanity controls its own auth.
- Some authenticated flows perform their own auth/account checks instead of relying only on proxy behavior.

## Supabase

Supabase is used for auth and most application data. There are two main client patterns:

- Browser/client usage via `lib/supabaseClient.ts`.
- Server admin usage via `lib/admin.ts`, which wraps the service-role client.

Server data access is generally in `lib/server/*`.

Important tables referenced by the code include:

- `Accounts`
- `Children`
- `MedicalInformation`
- `Classes`
- `CompetitionPricing`
- `Bookings`
- `ClassBookingGroups`
- `ClassBookingGroupItems`
- `CompetitionBookingDrafts`
- `WaitlistEntries`
- `ClassRegisters`
- `ClassRegisterEntries`
- `SummerCampSessions`
- `SummerCampBookings`
- `SummerCampBookingGroups`
- `SummerCampRegisters`
- `SummerCampRegisterEntries`
- `BirthdayPartyBookings`
- `BirthdayPartyScheduleRules`
- `BirthdayPartyBlockedDates`
- `web_accounts`
- `calendar_events`
- `calendar_events_competition`
- badge tables such as `badge_definitions`, `badge_skills`, `child_badge_assignments`, `child_badge_skill_progress`

Selected SQL files exist in `sql/`, but the folder should not be treated as a complete source of truth for production schema.

## Auth And Accounts

Supabase Auth is used for web login/register/password flows.

Key files:

- `app/components/auth/AuthProvider.tsx`
- `app/(portal)/login/LoginClient.tsx`
- `app/(portal)/register/RegisterClient.tsx`
- `app/auth/callback/route.ts`
- `app/api/auth/*`
- `lib/server/bookingContext.ts`
- `lib/server/bootstrapAccount.ts`
- `lib/server/webAccountRole.ts`

The app bridges Supabase users to legacy/customer records through `web_accounts.account_id` pointing to `Accounts.id`.

Admin access is role-based through `web_accounts.role === "admin"`.

## Public Website

Key public pages:

- `/` home
- `/about`
- `/team`
- `/timetable`
- `/news`
- `/gallery`
- `/contact`
- `/birthday-party`
- `/members`
- `/recreational-events-calendar`
- `/competition-events-calendar`

Sanity-backed content:

- News posts
- Gallery images
- Members page content

Static/local content:

- Team data currently lives in `app/(marketing)/team/teamData.ts`.
- Legal copy lives in `content/legal/*`.

## Calendar Events

Public calendar pages:

- `/recreational-events-calendar`
- `/competition-events-calendar`
- `/events` redirects to recreational events

Server fetcher:

- `lib/server/calendarEvents.ts`

Tables:

- Recreational: `calendar_events`
- Competition: `calendar_events_competition`

Admin management:

- Admin tab: `/admin?tab=calendar-events`
- Component: `components/admin/CalendarEventsManager.tsx`
- Admin fetcher: `lib/server/adminCalendarEvents.ts`
- API route: `app/api/admin/calendar-events/route.ts`

The admin tool can:

- View both calendar tables
- Filter by calendar, year, and month
- Add future/today events
- Edit existing rows, including historical rows
- Delete rows

The add-date picker restricts new entries to today/future dates. Existing historical records remain editable.

When rows are added or edited through the admin tool, `source_file` is set to `admin`. Cache tags/paths are revalidated after writes.

## Class Booking Flows

Entry route:

- `/book`

Recreational booking:

- `app/(portal)/book/recreational/*`
- `app/api/checkout/recreational/route.ts`
- Pricing helper: `lib/recreationalClassPricing.ts`
- Catalog helper: `lib/server/classes.ts`

Competition booking:

- `app/(portal)/book/competition/*`
- `app/api/checkout/competition/route.ts`
- Drafts: `lib/server/competitionBookingDrafts.ts`
- Selection model: `lib/competitionBookingSelection.ts`
- Pricing: `CompetitionPricing` table

Shared checkout/hold concepts:

- `ClassBookingGroups`
- `ClassBookingGroupItems`
- `Bookings`
- `lib/server/resumableClassCheckout.ts`
- SQL helper: `sql/class_booking_holds.sql`

Stripe Checkout is used for payment/subscription start. The webhook finalizes bookings.

## Summer Camps

Routes:

- `/summer-camps`
- `/summer-camps/2026`
- `/summer-camps/2026/book`
- `/summer-camps/2026/summary`
- `/summer-camps/2026/success`

Key files:

- `lib/summerCamps.ts`
- `lib/server/summerCampBookings.ts`
- `lib/server/resumableSummerCampCheckout.ts`
- `app/api/checkout/summer-camp/route.ts`
- `sql/summer_camp_bookings.sql`
- `sql/save_summer_camp_register_atomic.sql`

Admin register:

- `/admin?tab=summer-camp-register`
- `app/(admin)/admin/summer-camp-register/*`
- `app/api/admin/summer-camp-register/save/route.ts`

## Birthday Parties

Public info:

- `/birthday-party`

Booking flow:

- `/birthday-party/book`
- `/birthday-party/book/details`
- `/birthday-party/book/review`
- `/birthday-party/book/success`

Key files:

- `app/(portal)/birthday-party/book/*`
- `lib/birthdayPartyBookingValidation.ts`
- `lib/server/birthdayPartyBookings.ts`
- `lib/server/adminBirthdayPartyBookings.ts`
- `app/api/checkout/birthday-party/route.ts`
- `app/api/admin/birthday-party-availability/route.ts`
- `app/api/admin/birthday-party-bookings/[bookingId]/route.ts`

Admin:

- `/admin?tab=birthday-parties`
- View upcoming parties
- Manage availability/block dates
- View, reschedule, or delete party bookings through detail pages

## Admin Dashboard

Primary route:

- `/admin`

Main files:

- `app/(admin)/admin/page.tsx`
- `app/(admin)/admin/AdminShell.tsx`
- `components/admin/*`
- `lib/server/adminDashboard.ts`
- `lib/server/adminMissedPayments.ts`

Tabs currently include:

- Student Management
- Class Register
- Summer Camp Register
- Waiting List
- Missed Payments
- Birthday Parties
- Calendar Events

Common admin API routes:

- `app/api/admin/children-directory/route.ts`
- `app/api/admin/register-classes/route.ts`
- `app/api/admin/register/save/route.ts`
- `app/api/admin/register-history/route.ts`
- `app/api/admin/waitlist/route.ts`
- `app/api/admin/class-bookings/route.ts`
- `app/api/admin/move-recreational-booking/route.ts`
- `app/api/admin/archive-student/route.ts`
- `app/api/admin/student-competition-eligibility/route.ts`
- `app/api/admin/student-pickup-requirement/route.ts`
- `app/api/admin/child-badges/route.ts`

Admin API routes generally use Supabase Auth cookies to identify the current user, then verify admin role through `getWebAccountRoleForUser` and `isAdminRole`.

## Stripe

Stripe is used for:

- Recreational class checkout/subscriptions
- Competition class checkout/subscriptions
- Summer camp checkout
- Birthday party checkout
- Missed payments admin view

Important files:

- `app/api/checkout/recreational/route.ts`
- `app/api/checkout/competition/route.ts`
- `app/api/checkout/summer-camp/route.ts`
- `app/api/checkout/birthday-party/route.ts`
- `app/api/stripe/webhook/route.ts`
- `lib/server/stripeCheckoutCustomer.ts`
- `lib/server/bookings.ts`
- `lib/server/adminMissedPayments.ts`

Webhook route:

- `/api/stripe/webhook`

The webhook uses available live/test secrets and finalizes data after `checkout.session.completed`, subscription deletion, and related events.

Operational note: keep recreational and competition Stripe account/key separation clear. The code has separate env vars for each programme.

## Email

Email helpers live in:

- `lib/server/bookingEmails.ts`
- `app/api/contact/route.ts`

Booking confirmations include:

- Recreational class booking
- Competition class booking
- Summer camp booking
- Birthday party booking

Contact form variables are listed in the environment section.

## Sanity CMS

Studio route:

- `/studio`

Config:

- `sanity.config.ts`
- `sanity.cli.ts`
- `lib/sanity/*`
- `sanity/schemaTypes/*`

Schemas:

- `newsPostType`
- `galleryImageType`
- `membersPageType`

Images from `cdn.sanity.io` are allowed in `next.config.ts`.

Sanity revalidation route:

- `app/api/sanity/revalidate/route.ts`

## Caching And Revalidation

Examples:

- Classes are cached in `lib/server/classes.ts` for 60 seconds.
- Calendar events are cached in `lib/server/calendarEvents.ts` for 300 seconds with tags.
- News/gallery/Sanity pages use Next/Sanity caching patterns.

Admin calendar event writes revalidate:

- `calendar-events-catalog`
- `calendar-events-competition-catalog`
- `/recreational-events-calendar`
- `/competition-events-calendar`
- `/events`

If admin changes do not appear immediately on public pages, check revalidation tags/path calls first.

## Deployment Notes

The app is designed for a Node-capable Next.js deployment. Vercel is the likely target based on project structure.

Before deploying:

1. Ensure all env vars are set in the deployment environment.
2. Confirm Stripe webhook endpoints point to the deployed `/api/stripe/webhook`.
3. Confirm Sanity dataset/project and revalidation webhook settings.
4. Run `npm run build`.
5. Confirm site gate settings for production.

## Known Caveats / Maintenance Notes

- `.env.local` contains sensitive live credentials locally. Do not commit it and rotate secrets if exposed.
- The `sql/` folder is partial, not a complete database migration history.
- Some data appears to come from legacy tables with capitalized names, for example `Accounts`, `Children`, `Classes`, and `Bookings`.
- Calendar event tables were likely originally imported from CSV/source files, but runtime reads from Supabase tables.
- `DEV_IMPERSONATE_EMAIL` must never be set in production; `lib/server/bookingContext.ts` explicitly guards this.
- Admin dashboard is fairly large in `AdminShell.tsx`; future admin features may benefit from further component extraction.
- There is an unrelated modified file currently visible in git status: `sql/save_class_register_atomic.sql`. Treat it as pre-existing unless you intentionally edit it.

## Useful Files To Open First

- `app/layout.tsx`
- `proxy.ts`
- `app/(admin)/admin/page.tsx`
- `app/(admin)/admin/AdminShell.tsx`
- `lib/admin.ts`
- `lib/server/bookingContext.ts`
- `lib/server/classes.ts`
- `app/api/stripe/webhook/route.ts`
- `lib/server/bookingEmails.ts`
- `components/admin/CalendarEventsManager.tsx`

## Suggested Future Improvements

### Manage classes implemented locally on 24 November 2026

- Admin panel **Manage classes** tab; coaches have a restricted `/manage-classes` screen through their account menu, without broader admin access.
- Capacity only (scope revised 26 November). Class names are displayed read-only; weekday, start/end times, duration, prices, programmes and age limits cannot be edited. The strict API rejects editable class names and passes the unchanged name from the database-verified concurrency snapshot to the existing RPC.
- Review before saving, active bookings and checkout holds counted against capacity, concurrent-edit protection and staff-only API/database functions.
- `sql/manage_classes.sql` then `sql/manage_class_details.sql` applied: the latter removes the schedule update RPC and adds a name/capacity-only RPC. Changes use the protected `ClassChangeLog` audit table. No existing class records changed during implementation.
- Saved names and capacity immediately invalidate timetable and account class caches. Display Group pricing follows its stable class UUID rather than its editable name or schedule.
- TypeScript, targeted lint and production build checked. No automated test suite run, no deployment, no live Stripe changes.

### Individual class cancellations implemented locally on 24 November 2026

- Billing's expanded class list offers **Cancel this class**. The final class uses the existing whole-subscription cancellation review.
- `/api/account/class-cancellations` previews, schedules and undoes individual cancellations. Signed previews bind ownership, booked hours, class IDs, current/target prices and the notice boundary; the existing durable billing lock serializes changes.
- A Stripe subscription schedule holds the current price/quantity through the paid monthly boundary covering at least 30 days, then reduces competition pricing to the remaining hours or recreational quantity to the remaining class count. Billing anchor is retained and both phases disable proration.
- Schedule metadata is the durable change record; no new database schema was required. Bookings stay active, occupying capacity and appearing on registers during notice.
- The existing signed webhook handles `customer.subscription.updated` and subscription schedule events, re-reads Stripe state, verifies the reduced price/quantity and the exact booking/account/child/class/subscription, then cancels only that booking. It invalidates class caches and releases the completed schedule so future changes remain possible. Replays are idempotent; an early release is an undo and never removes a booking.
- Account cards show the class ending and future price while the subscription stays Active. Next-class calculations respect that class's cutoff. Admin Upcoming Cancellations distinguishes one class ending from the entire subscription ending.
- Only one pending class change per subscription is supported. Customers must undo it before scheduling another change or cancelling all classes. Card updates remain available and synchronize the schedule's default payment method too.
- Before deployment, ensure both programme endpoints deliver `customer.subscription.updated`, `subscription_schedule.updated`, `subscription_schedule.released`, and `subscription_schedule.completed` in addition to the existing events. Updated local TEST relays deliver those events; production is unchanged.
- Verification: `scripts/verify-class-cancellation-test.cjs --exercise` used only the authorized StripeTest child to preview 5h to 2h (Â£120.20 to Â£70.35), schedule, read pending details through both account endpoints, and undo. Both bookings, current price, invoice and billing anchor remained unchanged. `--prepare-prices` added only missing TEST 2h/3h prices; `--phase-check` verified a real Stripe test-clock phase transition and lower renewal invoice on a separate tagged, subsequently cancelled Stripe-only fixture. An equivalent recreational test-clock check verified Â£40 to Â£20 by reducing quantity 2 to 1. No live Stripe systems were mutated; nothing deployed.

### Card-update return confirmation fixed on 26 November 2026

- The recreational test Checkout setup completed successfully but the local test event relays were no longer running after the development session restarted. The subscription therefore kept its previous payment method and GET verification reported `processing` indefinitely.
- Extracted shared `lib/server/subscriptionCardUpdate.ts` finalization for webhook and authenticated return confirmation. `POST /api/account/subscriptions` action `confirm-card` verifies booking/account/programme/customer/subscription/mode against the retrieved Checkout Session, then verifies the succeeded SetupIntent and applies the card using the original operation token and idempotency key. Newer completed card updates cannot be overwritten by older sessions.
- The client confirms a returned card update before fetching Billing, invalidates its page cache after success, and consumes the card/session/booking URL parameters. Webhooks remain available if customers do not return. Duplicate return requests are coalesced; later webhook deliveries safely reuse the same finalizer.
- Recovered only the authorized recreational TEST subscription's already completed session: saved card ends 0005. Confirmed repeated authenticated confirmation and a real signed delayed webhook replay leave the card/invoice unchanged and release the operation lock. Price, quantity, billing anchor, current period end and cancellation settings were unchanged. Both TEST-only event relays restarted; no live Stripe mutations or deployment.

### Other improvements

- Add proper database migrations for all production tables.
- Split `AdminShell.tsx` into tab-specific components.
- Add automated tests for checkout/webhook finalization paths.
- Add audit logging for admin destructive actions, especially booking/calendar deletes.
- Add a search box to Calendar Events if row counts continue to grow.
- Centralize admin auth guard logic for API routes to reduce repeated code.

## Booking landing portal â€” 26 November 2026
- Reworked /book locally with a clear heading, integrated child selector, three-step booking guide and matching recreational/competition cards.
- Teal/purple programme accents, concise customer copy, consistent full-width actions, mobile stacking and keyboard-accessible child disclosure.
- Server eligibility rules retained; competition action stays disabled without eligibility. Child changes still reload server context before booking actions become available.
- No database, Stripe or deployed-site changes. TypeScript and scoped ESLint passed; production build checked for this UI change.

## Booking portal refinement and shared progress â€” 26 November 2026
- Removed the programme advice/contact section at the user's request.
- Shared BookingProgress now covers programme selection (step 1), both programme class-selection pages via ClassBookingHeader (step 2), and both booking-review pages (step 3). Current step and completed steps are visible, with compact mobile labels.
- Refined portal typography, spacing and card surfaces; deep plum competition card preserves invitation gating. Stripe-hosted checkout remains unchanged.
- TypeScript and scoped ESLint passed. Local UI work only; no billing/data mutations or deployment.

## Booking portal brand correction â€” 26 November 2026
- Replaced the plum competition surface with the actual homepage hero purple (#6c35c3, from BannerSlideshow).
- Programme titles now sit in distinct header panels; card details remain on white with matched padding and aligned action footers. Recreational teal differentiation retained.
- Shared flow progress and competition eligibility checks retained. Scoped lint and TypeScript pass; no browser visual verification or deployment.

## New booking review redesign â€” 26 November 2026
- Shared BookingReview and bookingReview.module.css now render new recreational and competition bookings only. Existing subscription additions retain their prior review/payment handlers and layout.
- Updated review heading, programme label, child identity, shared step 3 progress, weekly class cards, availability labels, durations in hours and responsive stacked layout.
- Summary displays GBP monthly total using existing recreational breakdown / matching competition hours tier. Server checkout pricing validation unchanged.
- Terms acceptance appears before Continue to payment; existing terms modal and acceptance state retained. Removal, validation errors and submission busy state wired to existing handlers. No new queries, billing writes or deployment.
- Scoped ESLint, TypeScript and production build passed. No browser visual verification.

## Existing-subscription review styling â€” 26 November 2026
- Both competition and recreational add-class reviews now use shared BookingReview, matching new booking headers, progress, cards and responsive summary.
- Current classes separated from additions; competition current schedule uses booked duration, customer-readable days and times. Recreational current class labels use existing preview data.
- Addition summary uses existing signed preview amounts (converted from pence), highlights new monthly total and due-now proration, and shows unchanged renewal date. Error/loading/explicit refresh retained.
- Existing terms requirements preserved (recreational additions require acceptance; competition additions retain prior agreement behavior). Existing submission, removal and preview handlers preserved; obsolete duplicated JSX removed.
- Screenshot pricing mismatch is not bypassed or altered. No Stripe writes/data changes/deployment. TypeScript, scoped lint and production build passed; browser visual verification outstanding.

## Missing competition add-class preview price â€” 26 November 2026
- Diagnosed screenshot Unavailable state: authorized test subscription correctly uses 5-hour GBP120.20 price, but TEST catalogue lacked 7-hour price; combined error incorrectly suggested existing subscription mismatch.
- Created only missing TEST 7-hour 26/27 recurring GBP143.69 price from CompetitionPricing, on existing TEST product, tagged with authorized account/child and idempotency key. No live Stripe access, no subscription/booking/invoice changes.
- competitionAddition now distinguishes unverified current price, mismatched subscription price, missing target-hours price and unchanged-price mapping.
- Authenticated local preview of existing test student's actual 2-hour draft succeeds: 5 to 7 hours, GBP120.20 to GBP143.69/month, GBP21.15 due at verification, renewal unchanged 23 December 2026. Signed token returned. Stripe subscription state and active booking rows asserted unchanged before/after preview. Temporary verification auth session signed out.
- Scoped ESLint and TypeScript passed. User can click Refresh price preview on the existing review page; proration varies with time. No deployment.

## Booking child picker hydration warning â€” 26 November 2026
- User console trace showed only aria-controls differing between server/client generated useId values on BookingChildPicker.
- Replaced tree-path-generated dropdown ID with booking-child-options-<childId>; there is exactly one picker on the booking page and childId is the same serialized prop on server/client.
- Preserves dropdown accessibility relationship without suppressHydrationWarning or delaying initial rendering. Scoped lint and TypeScript passed. Browser refresh verification pending user; no billing/data changes.

## Add-class before/after comparison and proration explanation â€” 26 November 2026
- Shared review summary now explicitly compares Current vs After adding monthly prices; competition also shows previous vs new weekly hours from existing booking snapshot and current selection.
- Existing signed Stripe preview and billing calculation unchanged. Added customer-facing explanation that due-now amount is monthly price increase prorated by time remaining in billing period, not sessions remaining.
- Confirmed code uses Stripe invoice preview and same signed proration_date on update; aligns with official docs https://docs.stripe.com/billing/subscriptions/prorations (second-level default granularity).
- Example 5h GBP120.20 to 7h GBP143.69: monthly increase GBP23.49; screenshot due-now GBP21.14 is roughly 90% of increase before 23 December renewal. No payment or subscription mutations.
- Scoped lint and TypeScript passed. No deployment.

## Four-occurrence addition charges and automatic quote checks â€” 26 November 2026
- User authorized implementation of fixed four-class joining charges, next occurrence starts, no arbitrary future date picker. Applies to additions only; new subscriptions still start full monthly billing at Checkout payment, same calendar date monthly, not recurring weekday billing.
- New lib/classAdditionProration.ts counts weekly UK timetable occurrences strictly after quote instant and strictly before existing period end, ignoring closures/holidays, caps each class at 4; rounds once in pence. Same-day class starts at or before instant are excluded and next week becomes first class.
- Recreational: fixed unit monthly price times capped occurrences /4 per added class (equal weights). Competition: new-tier minus current-tier monthly amount distributed across additions by booked minutes, then each share adjusted by capped occurrences /4. Selection-order independent. Zero and identical-price increases supported by calculator.
- Both addition preview services return session counts and firstClassAt; fingerprints bind those and custom amount. Comparing signed quote schedule with current schedule rejects quote crossing a start or renewal boundary. Front-end obtains fresh quote on confirmation; changed amount/start dates/monthly amounts/renewal date requires another customer confirmation. Routine Refresh price preview removed; Try again appears only after preview errors.
- New classAdditionInvoice keeps existing atomic Stripe always_invoice/error_if_incomplete subscription update. Offsets native second-based proration with inline one-off invoice adjustment so immediate invoice equals custom four-class quote. Preview verifies exact amount; signed original proration timestamp reused for update. Explicit unchanged billing anchor on both update routes; existing group capacity holds and paid-invoice reconciliation preserved.
- pendingBookingAmount metadata now binds paid subscription-update invoice amount to approved quote before group finalization. Cleanup clears that metadata. Paid zero invoices are supported by Stripe and existing webhook path. Declines preserve recurring price and allow existing hold/failure cleanup; ambiguous outcomes still keep lock for reconciliation.
- Review displays each addition's first weekly class date, explains four-class calculation/holiday counting and competition duration weighting, retains current/new hours/monthly cost. GBP0 action says Confirm and add classes.
- scripts/verify-class-addition-proration.cjs: deterministic same-day boundary, 5/4/3/2/1/0 cap, weighted/equal multiple classes, rounding/zero, selection order, billing-end exclusivity, UK DST, ignored holidays passed.
- scripts/verify-class-addition-invoice-test.cjs: isolated TEST competition subscription fixtures verified actual paid GBP0, GBP5.87, GBP23.49 invoices (subscription_update), unchanged anchor, declined-payment rollback/no pending adjustment. All fixture subscriptions cancelled. First run's decline fixture name pm_card_chargeDeclined failed during attachment; corrected to attachable pm_card_chargeCustomerFail and reran successfully.
- scripts/verify-recreational-addition-invoice-test.cjs: isolated TEST recreational quantity 1-to-2, paid GBP15 joining amount and verified GBP40 next invoice, unchanged anchor; fixture cancelled.
- Authenticated local preview of authorized test student's existing 2-hour Tuesday draft: 5-to-7 hours, GBP120.20-to-GBP143.69 monthly, custom GBP23.49 due (four Tuesdays left), first class 1 December 2026 18:00 UK. Existing subscription price, invoice, anchor/status asserted unchanged. No real booking additions exercised; full capacity-hold-to-webhook DB path not newly exercised here.
- Scoped lint, TypeScript and production build checked. No live Stripe access/mutations, deployment or unrelated customer data changes.

## Prominent next-class date on addition review â€” 26 November 2026
- Both competition/recreational added-class cards now show a highlighted Next class block with full UK date and selected session time range.
- Next date uses pricing preview's firstClassAt when available, with timetable fallback calculated from one request-scoped server clock snapshot while pricing loads/errors or older preview state lacks sessions. No new DB/Stripe queries.
- Server timestamp is cached per request via getBookingReviewTime and serialized to both clients, avoiding Date.now during client rendering / hydration mismatch. Fallback uses existing nextBookedClass UK time/same-day cutoff logic.
- Local UI only; lint and TypeScript passed, production build checked. Billing calculation unchanged.

## Always-visible add-class actions on account cards â€” 26 November 2026
- AccountClassBookingCard now uses outer article/card with nested class-list details and a persistent action footer. Add competition/recreational class links are visible with the class list collapsed; footer is full-width on mobile.
- Existing ending/pending-change/checking/unavailable notices and Billing/reactivation navigation moved to the same persistent footer; restrictions unchanged.
- No interactive link nested within summary; existing details keyboard behavior retained and open chevron selector adjusted. Scoped lint and TypeScript passed. Local UI change only, no data/billing mutations or deployment.

## Complete competition TEST price catalogue â€” 26 November 2026
- User authorized copying all configured CompetitionPricing figures into TEST Stripe products/prices; no live Stripe access needed.
- Added scripts/sync-competition-test-prices.cjs: read-only default; --apply creates missing prices only on authorized test subscription's TEST product, with TEST key/livemode/ownership/season checks and deterministic idempotency keys. No DB writes or subscription changes. Matches application resolver for season, hours, exact GBP amount, licensed monthly recurrence. Rejects duplicate matching prices before writes.
- Applied: 29 missing TEST prices created; all 35 positive hours/price tiers now have exactly one matching test price. Nonbillable zero row skipped. Repeat dry-run confirms no missing tiers. Existing subscription price, quantity, period, invoice, cancellation and anchor unchanged.
- Authenticated read-only preview of student's actual 14-hour draft now succeeds: 4 additions, new monthly GBP178.47, joining payment GBP58.27 at verification. No payment/update endpoint invoked; temporary auth signed out.
- No live Stripe access or changes, deployment, database price-ID updates or real bookings changed.

## Second authorized child competition booking fixture â€” 26 November 2026
- User explicitly authorized adding a competition booking to another child on the same test account, identified as Benjamin. Actual profile Benjymne Carberryee, child UUID f353c7be-b5c8-4b13-9c67-cec106031939. Enabled competitionEligible=true on that account-scoped child only for testing.
- Added scripts/setup-second-child-test.cjs (dry run by default, --apply). TEST key/livemode/account/child/name assertions; idempotent fixture customer/subscription; atomic capacity RPC hold then paid invoice check and finalize_competition_addition. No email sent, no deletion of records.
- Created one Wednesday 16:00-18:00 competition booking, 120 minutes, GBP70.35/month TEST subscription sub_1Ug3plEvo8UJ5AbJlqjYEZDI. Booking dda2fb1c-c7fa-4783-b676-cf97a6e3e9aa; fixture eagle-second-child-booking-test-v1. Separate TEST customer for this child. Initial TEST invoice paid GBP70.35.
- Asserted StripeTest Stripe's original booking rows and competition subscription price/quantity/anchor/invoice/status/cancelAt unchanged. Existing recreational booking row also unchanged.
- Authenticated account GET billing verified 3 subscription groups, Benjymne active 2h/1 class GBP70.35 and StripeTest competition 5h still present. Initial check incorrectly searched full billing response for subscriptionId (present only in booking-status response); corrected assertion uses bookingId. Verification auth sessions signed out.
- Local relay supports --child=<id> restricted to the two explicitly authorized child IDs, still checking account/subscription/customer/mode ownership. One-shot relay successfully delivered genuine Benjymne invoice.paid event.
- Automatic approval review REJECTED the combined read verification + Start-Process background Benjymne webhook relay command, reason only 'blocked by policy'. No background relay was started; did not retry/bypass background launch. Read-only billing verification completed separately. Future Benjymne billing mutations may require local event delivery; existing StripeTest relays unchanged.
- Syntax checks pass for both fixture/relay scripts. No live Stripe access/mutations, deployment or unrelated customer changes. Refresh account page to see second child.

## Per-child expandable account booking/billing groups â€” 26 November 2026
- User approved child-first sections on Class bookings and Billing for multi-child accounts. Added shared ChildBookingSections with independently expandable native details, initials avatar, name, class/subscription count, programme summary and mobile spacing. Closed by default; single-child accounts render cards directly.
- AccountShell groups existing competition/recreational class cards by stable childId. Add-class action remains visible inside the expanded child section without needing View classes. Billing groups shared existing card markup; dialogs and billing operations remain outside groups/unmodified.
- GET /api/account/subscriptions includes deduplicated children [{id,name}] using columns already fetched, enabling stable-ID grouping even for identical names; shared legacy subscriptions are rendered once under combined identities. Existing in-memory billing cache and fetch behavior retained. Expanding details does not query.
- Authenticated read-only account check confirmed 2 child groups / 3 subscription cards: Benjymne competition, StripeTest competition+recreational. Temporary verification auth signed out. Lint, TypeScript and production build passed.
- No Stripe/data mutations or deployment for this UI change. Refresh page once to populate new child IDs in the page-scoped cache. Browser visual verification not performed.
## QA sweep of uncommitted customer booking work - 26 November 2026

Scope: changes since a211ed9, including full cancellations/reactivation, individual class removals, additions and joining charges, new checkout, account presentation, capacity management and upcoming cancellations. No commit, deployment or live Stripe access/change.

Verified issues fixed during QA:
- Enforced accepted terms on initial checkout APIs and recreational additions; saved initial acceptance timestamp and 30-day notice metadata. Added missing competition origin validation.
- Serialized initial checkout creation per child/programme and reconciled existing pending sessions across different selections. Identical recreational selections now resume correctly. Unknown payment outcomes retain protection against duplicate subscriptions.
- Persisted initial checkout capacity through delayed payment callbacks. Added signed checkout.session.expired handling to release unpaid holds, with account/child/customer/session matching and replay safety. Persisted the Stripe customer ID needed for that matching.
- Applied billing-state/addition restrictions consistently to both programmes. Consumed the upgrade-processing return notice so refresh does not preserve it.
- Corrected customer schedule end times for shorter booked competition sessions, preschool eligibility at fractional minimum ages, and availability cache invalidation after payment/cancellation callbacks.
- Prevented Stripe customer reuse from overwriting a different account's ownership. Moved terms into the accessible shared dialog and supplied a missing CSS module class.
- Corrected new QA helpers to sign out only their own Supabase session. Earlier runs used default global sign-out for the authorized test account; its browser session may require one fresh login.

Validation completed:
- TypeScript, full ESLint (zero warnings/errors), production build (96 routes) and all 140 automated tests passed. New customer-booking regression suite covers cancellation boundaries, quote tampering/expiry, payment/card ownership, concurrency, resumption/expiry, cache reuse, stable child grouping and capacity-only permissions.
- Deterministic joining-charge checks passed: four/five occurrence cap, zero through four occurrences, multiple-class weighting, rounding, same-day cutoff, renewal boundaries, UK DST and holiday inclusion.
- Authenticated local API tests exercised full cancellation then reactivation for BOTH original test programmes; bookings remained active during notice and original subscriptions were restored. Capacity rejects values below occupied places and rejects class-name editing.
- Individual competition cancellation schedule/undo passed. A separate TEST Stripe clock verified the lower-price phase at the effective boundary while preserving the billing anchor.
- Actual paid TEST competition joining invoices passed at GBP0, GBP5.87 and GBP23.49; decline rollback and equal-price 12-to-14-hour tier additions passed. Actual recreational quantity increase produced GBP15 joining payment and GBP40 next monthly invoice, with billing anchor retained.
- All 35 positive configured competition tiers match TEST Stripe catalogue prices. Catalogue verification was read-only.
- Both initial programme checkout APIs were exercised with a temporary child: reject unaccepted terms, create/resume the same unpaid session, hold capacity, then release it using genuine signed TEST expiry events. Temporary child archived; no paid initial checkout was created.
- Final future-boundary integration passed using a temporary child, real database bookings and TEST Stripe clock: both bookings stayed active during notice; only the selected two-hour booking ended at the scheduled phase; remaining three-hour booking continued with a paid GBP89.14 renewal. Replaying the genuine signed event was safe. A subsequent full cancellation ended the remaining booking at its boundary and removed the fixture from Upcoming Cancellations. Fixture subscription cancelled and child archived; original booking rows asserted unchanged.

Limits / release checks:
- Browser visual/mobile/keyboard verification and hosted Stripe card-entry interaction remain unverified in this pass. Browser launch was automatically rejected; no bypass attempted.
- Live webhook configuration was not inspected or changed. Before release, ensure delivery of checkout.session.completed AND checkout.session.expired, invoice.paid/payment_failed, customer.subscription.updated/deleted and required subscription_schedule updated/released/completed events. Apply/review repository SQL migrations in the intended environment before release.
- Paid addition invoice behavior was verified with isolated Stripe fixtures; the complete paid addition checkout-to-database webhook path was not newly exercised end to end in this pass. No scale/load test performed.
- Temporary QA children are archived and test booking history is retained as cancelled/expired; original customer fixtures are retained. No booking records deleted.

## Cancellation removal recovery safeguards - 26 November 2026

User authorized addressing missed cancellation cleanup before moving to live Stripe. Implementation is local and uncommitted; no live Stripe reads/writes, production configuration changes or deployment.

- Added shared ENROLLED_BOOKING_STATUSES (`active`, `confirmed`, `current`) used by registers and both full/individual cancellation cleanup. Full cleanup now uses a shared service, verifies that Stripe status is actually `canceled`, matches subscription AND customer, preserves booking history, records Stripe ended_at, and invalidates availability caches. A final payment or scheduled future cancellation does not remove enrollment.
- Added secret-protected GET /api/cron/cancellations with a 15-minute schedule in vercel.json. The recovery service paginates enrolled bookings using stable IDs, retrieves each linked subscription once per programme/run, checks mode/account/customer, repairs missed full cancellation events, and reconciles existing individual class-change schedules using the same verified phase logic as webhooks. Subscription metadata supplies the schedule ID after release. Early schedule withdrawal does not remove bookings; remaining classes are retained.
- The job never starts a cancellation or changes a recurring price. Individual-class recovery may complete the existing schedule's applied/released bookkeeping. It cannot infer cancellation from failed payment, elapsed local date, missing Stripe resources or network failures. Those failures preserve enrollment and produce structured errors plus HTTP 503 for monitoring, rather than a misleading successful run. Conflicting enrolled booking ownership is reported for manual review.
- Cron is exempt from the private-site access cookie gate and handles its own constant-time bearer-secret authentication; ordinary customer routes remain gated. No user login is needed for the scheduler. No CRON_SECRET values were written or printed during implementation.
- Production uses the existing LIVE competition/recreational clients. Non-production requires CANCELLATION_RECONCILIATION_TEST_ACCOUNT_ID, keeping test execution scoped to the explicitly authorized account. This is not configurable through URL parameters.
- Verified 154 automated tests, including all register statuses, ownership/mode protection, both programmes, repeat runs, 403-row pagination while cancelling rows, incomplete/error responses, secret authentication and private-site-gate bypass. TypeScript, ESLint and production build checked.
- Real missed-event integration: `node scripts/verify-cancellation-lifecycle-test.cjs --recover-missed-events` deliberately withheld both boundary webhooks for temporary TEST clock/database fixtures. Recovery removed only the selected two-hour booking at its scheduled phase; the remaining three-hour booking renewed at GBP89.14. Repeated recovery was safe. Subsequent full cancellation was repaired and disappeared from Upcoming Cancellations. Fixture cancelled/archived; original booking rows asserted unchanged.

Deployment requirements (not activated here):
1. Set a strong CRON_SECRET and the correct LIVE COMP/REC keys; retain signed Stripe webhook delivery as the prompt primary path.
2. Confirm the hosting plan supports the configured 15-minute cron and 300-second function duration, or configure an external scheduler to call the same endpoint with Authorization: Bearer <CRON_SECRET>. Never include the secret in URLs.
3. Monitor non-2xx responses AND missed scheduled executions; configure hosting/scheduler alerts at deployment. No external alerts were sent or connected here.
4. Run and review reconciliation in the intended live environment before release. Resolve legacy missing customer IDs, wrong Stripe-account links, and TEST fixtures retained in a shared database; resource/mode/ownership errors are not automatically treated as cancelled bookings.
5. The backup repairs missed events on the next successful scheduled run, rather than guaranteeing zero delay. A failed Stripe API/DB or incomplete 240-second scan returns 503 and needs investigation; large datasets may require a queue/cursor worker. A register already open in a browser needs a reload to show server-side enrollment changes.

## Supabase booking archive replacement - 26 November 2026

User explicitly authorized replacing the existing Supabase archive cron with four months' retention after actual booking end. Applied migration `archive_ended_bookings_after_four_months` to the connected Supabase project; source saved in sql/archive_ended_bookings_four_months.sql. No Stripe access or changes.

- Inspection found four enabled Supabase cron jobs. The previous archive job failed on all 60 recorded runs in the inspected 60-day window because `INSERT ... SELECT b.*` no longer matched the archive columns. Other jobs had no recorded failures in that window. These Supabase cleanup jobs are separate from the app cancellation recovery cron.
- Removed `archive_cancelled_bookings_daily` and enabled `archive_ended_bookings_after_four_months_daily` at `35 2 * * *` (02:35 GMT/UTC daily). Pending-payment, waiting-list and email-expiry jobs unchanged. The old function is retained as a safe wrapper using the new retention rule.
- Only cancelled/canceled rows qualify. Retention begins at the later of cancelledAt (actual cancellation/end timestamp in the new flows) and the end of the inclusive endDate in Europe/London. Four calendar months are added in UK local time, including month-end/leap-year handling. No reliable end date means no automatic archival. Active/confirmed/current, pending, future-ended and recently cancelled bookings remain in the main table.
- Added bookedDurationMinutes to BookingsArchive and a unique non-null booking-ID index. Explicit column mapping preserves every source field, booking ID and Stripe references. Schema drift fails safely. Source deletion and archive insertion occur in one atomic SQL statement; insertion/logging errors roll back the move. Advisory/row locks, repeat-safe archive-ID checks and a maximum 1,000-row batch protect concurrent runs. Waitlist-referenced bookings are skipped rather than deleting linked records.
- New archive function defaults to dry-run. Anonymous/authenticated application users cannot execute it; service_role and the scheduler owner can. Actual runs log moved-row counts in maintenance.job_logs.
- Isolated PGlite/PostgreSQL tests (`node scripts/verify-booking-archive.cjs`) passed 14 date/status cases, dry-run protection, full-field preservation, active/recent/unknown/reference protection, repeat runs, cron replacement/reapplication, a deliberate archive failure with source rollback, and schema-drift rejection. Test dependency is installed only in %TEMP%/EagleGym-archive-qa; it does not read app credentials or connect to remote systems.
- Applied the migration without running archival manually. Connected-project dry run found 78 eligible bookings, zero moved. Before/after counts identical: 673 main bookings, 120 archive rows, 442 enrolled bookings. Verified only the intended cron was replaced, archive/source column compatibility, and restricted execution privileges. First scheduled run will process eligible old rows; its actual cron-run result remains to be checked after 02:35 UTC on 27 November 2026.

## Preserve the active waiting list - 26 November 2026

User authorized changing waiting-list cleanup and requested recommendations for additional jobs. Applied `preserve_active_waitlist_cleanup_resolved_only` to the connected Supabase project; source in sql/waitlist_cleanup_resolved_only.sql. Monthly `purge_waitlist_entries_monthly` schedule remains `25 2 1 * *` (02:25 UTC, first of each month). Pending-payment, email-expiry and booking-archive jobs unchanged.

- Cleanup previously deleted any entry six months after joining, regardless of status. It now only deletes explicitly resolved statuses (completed, fulfilled, cancelled/canceled, declined, removed) six calendar months after resolvedAt. Waiting, offered, processing, unknown and null statuses are preserved; missing resolution dates are preserved.
- Added resolvedAt and a trigger that records actual transition to a resolved status, preserves that timestamp on ordinary edits, clears it on reopening and starts a fresh window after re-resolution. Inserted resolved entries cannot be backdated by supplied resolvedAt. Existing resolved entries without a date receive a fresh six-month window; none existed at application time.
- Trigger executes with its owner's restricted search path so application inserts do not require access to the maintenance schema. Purge is unavailable to anon/authenticated callers; service_role and scheduler owner retain access.
- Isolated PostgreSQL verification `node scripts/verify-waitlist-cleanup.cjs` passed 10 date/status cases plus full cleanup behavior, old unresolved preservation, recent resolution protection, reopening/re-resolution, month-end/leap/DST boundaries, metadata edits/backdating protection, service-role inserts and repeat migration/runs. Scoped ESLint passed.
- Remote post-application read-only checks confirmed all 13 waiting entries remain, zero eligible cleanup rows, zero waiting entries carrying resolvedAt, and all four job schedules intact. No waiting-list cleanup was run manually; no entries deleted. No Stripe changes or additional recommended jobs enabled.
- Recommended future operations: activate the existing cancellation reconciliation at release; reconcile stuck/expired checkout sessions against Stripe before releasing capacity; alert on failed/missed maintenance runs; optionally audit pending paid-booking/billing-lock mismatches and set log retention. Avoid additional blind time-based deletion of payment/checkout records.

## Read-only live cancellation recovery impact inspection - 26 November 2026

User explicitly requested checking what activation would affect right now. Read-only LIVE COMP/REC Stripe subscription/schedule GETs were authorized for this inspection; no Stripe mutations, booking updates, job activation or deployment were performed.

- Added scripts/inspect-cancellation-recovery.cjs (`--live-read-only` required). It loads the actual recovery services behind database/Stripe facades: proposed database updates are replaced with SELECTs recording matching booking IDs; schedule metadata/release operations are recorded without remote requests. Only Stripe retrieval methods are exposed to the services. The full report is ignored by Git at .local-test-logs/cancellation-recovery-impact.json and contains internal identifiers, not card details or secrets. Scoped lint passed.
- Inspection completed 26 November 2026 at 15:50 UTC: 442 enrolled records, 388 linked subscription IDs across programmes (66 competition, 322 recreational). Of those, 385 were verified LIVE: 364 active, 3 paused and 18 past_due. No linked live subscription was canceled and no pending class-cancellation repair was proposed. Result: zero booking changes and zero Stripe metadata/release changes would occur at inspection time.
- Three lookup exceptions were the explicitly authorized account's TEST subscriptions, independently verified through TEST GETs, covering its four original test bookings. Because TEST/live links share the database, the current production runner would return 503 for those TEST IDs; isolate/exclude verified TEST links before activation rather than treating them as canceled or suppressing unknown resource failures.
- Six enrolled records have no Stripe subscription ID; the current recovery scan skips them. They cannot be verified against Stripe and need a separate linkage review; none would be automatically removed. Other linked records had customer IDs present.
- Post-inspection enrolled count remains 442. The check was a point-in-time preview, not an ongoing guarantee. It neither activated the recovery schedule nor modified live or test subscriptions/bookings. Partial-cancellation metadata completion/release can be a Stripe mutation in a future real run, though no such actions were proposed now.

## Admin Unlinked Bookings tab - 26 November 2026

User authorized implementing a separate admin tab to review and link manually added class bookings. Added `/admin?tab=unlinked-bookings` to sidebar, mobile navigation and Admin Home cards. Local app changes only; no website deployment or commit/push.

- New admin-only GET `/api/admin/unlinked-bookings` lists enrolled bookings with null subscription IDs, with student/profile link, parent/email, programme, actual booked schedule and other linked classes. Keyset pagination handles larger lists; related classes fetched in batches. No Stripe calls on list load, no focus polling; explicit Refresh and local removal of a successfully linked row.
- New responsive CSS module provides a desktop data table and labelled mobile cards. Shared accessible AccountDialog presents Stripe candidates, already-linked classes, monthly amount/status, verified student versus manual verification/conflict, a manual subscription-ID fallback, review warnings, Stripe dashboard link and explicit billing-review acknowledgement. Choosing/reviewing a candidate never saves. Confirm link updates booking linkage only, not prices, billing dates, quantities or payments.
- Reused/hardened the existing linking API: live-key and live-subscription checks; reject explicit metadata mismatch for account, student or programme; all register enrollment statuses supported; ending/overdue/shared-family/unknown-student warnings. Existing legacy shared-family links without conflicting student metadata remain possible after admin review. New list defaults to include already-linked subscriptions so a student's existing subscription is discoverable. Customer/account checks and fresh validation run again on confirmation.
- Applied Supabase migration `admin_subscription_link_audit`, stored in sql/admin_subscription_link_audit.sql. Adds RLS-protected BookingSubscriptionLinkAudit and service-only `link_booking_stripe_subscription` RPC. SQL independently verifies admin role, explicit review and current booking ownership/status/link, locks the booking, then writes the link and audit atomically. An audit failure rolls back the booking change; duplicate/stale confirmation is rejected. Audit has no booking FK so historical records survive later booking archival. Prior student-profile link control also supplies the required billing acknowledgement.
- No existing booking was linked by implementation/tests. Remote checks: all six unlinked bookings remain, audit table contains zero rows; anon/authenticated cannot call link RPC, service_role can. Actual local authenticated GET/list/preview checks returned six rows, five eligible subscription previews and one no-candidate case; before/after booking linkage and audit counts identical. All actual Stripe requests were reads.
- Verification: 165 automated tests passed, including list authorization/no-Stripe list behavior, customer/student/programme/mode protection, review requirement, warnings and refreshed ownership validation. Isolated PostgreSQL tests verified atomic link/audit, failed-audit rollback, enrolled statuses, non-admin rejection, stale/duplicate protection and audit retention. TypeScript, full lint and production build passed. Browser visual/mobile interaction has not been verified by the agent; user can inspect the new tab locally. Browser launch had previously been rejected and was not retried.
- Important admin wording: linking does not establish that all enrolled hours/classes are fully paid. Administrators must check/add the correct billing arrangement separately before confirming. No automatic bulk linking, additional charges or live subscription changes were introduced. Cancellation recovery remains unactivated.

## Fix existing-subscription add-class reservation failure - 26 November 2026

User reported adding Tuesday 18:00-20:00 to StripeTest Stripe's existing five-hour competition subscription failed with "Unable to reserve the subscription change" and the review prices became Unavailable.

- Verified the failure happened before either Stripe subscription update: a new hold was created, but assigning the existing subscription to it violated legacy global unique indexes on ClassBookingGroups.stripeSubscriptionId. Both quoted/camel-case and unquoted/lower-case versions existed on the connected database. The original paid group already held that subscription ID. Failed hold/items were cleaned up and the operation lock released; original subscription remained active GBP120.20, with its original latest paid invoice and no pending addition metadata. Original child still had Monday/Wednesday competition plus Saturday recreational bookings; no Tuesday booking or charge occurred.
- Applied migration `allow_class_addition_groups_per_subscription`, source sql/class_booking_groups_subscription_additions.sql. Replaced both global unique indexes with a normal subscription lookup index and a scoped unique initial-checkout subscription index (only groups with a Checkout session). Existing Checkout-session uniqueness and group primary keys remain. One subscription can now retain its initial group and multiple separately paid addition groups. No existing booking/group rows or live Stripe records were modified by the migration.
- Updated bootstrap sql/class_booking_holds.sql so reapplying it cannot recreate the obsolete global rule; added the follow-up migration prerequisite to account_subscription_management.sql. Checked webhook/finalizer lookups use group IDs, so they don't assume one group per subscription.
- Both addition APIs now log the underlying reservation error and return customer-facing pre-payment wording. Error responses distinguish not-started, declined and processing states. Both review clients preserve known price figures after a confirmed pre-payment failure; confirmation still obtains a fresh price/start-date preview. Unknown payment outcomes continue invalidating the quote and retain reservation/lock for reconciliation.
- Regression `node scripts/verify-addition-group-schema.cjs` reproduced the original duplicate-key error in isolated PostgreSQL, then verified first and repeated additions for BOTH programmes, original rows preserved, repeated migration safe, duplicate initial checkout/subscription and duplicate Checkout sessions still blocked.
- Actual end-to-end `node scripts/verify-addition-booking-lifecycle-test.cjs` used temporary children under the authorized test account, TEST keys only, actual local preview/update-add APIs, paid TEST invoices and genuine signed invoice.paid webhooks. Competition 5-to-7-to-9 hours and recreation quantity 1-to-2-to-3 each retained one subscription and produced three paid groups. Amounts matched signed quotes, billing anchors stayed unchanged, replayed events did not duplicate bookings, pending metadata cleared and locks released. This closes the earlier QA limit where invoice behavior had been exercised separately from paid addition database finalization.
- Temporary subscriptions cancelled and children archived in finally; temporary booking history retained cancelled. Original account booking rows asserted unchanged. Remote post-test checks: four intended original active bookings, no active account billing locks, expected replacement indexes present. Original StripeTest Stripe still has five competition hours; user can refresh and retry their own Tuesday addition.
- Added six route regression tests covering reservation failure before payment, unpaid hold/lock cleanup, successful original-subscription attachment and uncertain-payment retention for both programmes. All 171 automated tests, TypeScript, lint and production build checked. No website deployment, Git commit/push or live Stripe calls/changes in this fix.

## Faster additions, progress feedback and verified booking receipts - 26 November 2026

User requested a shorter/clearer wait after adding a class and a meaningful confirmation on return to the account page. Applies to BOTH competition and recreational additions; new-subscription checkout remains separate.

- Removed duplicate full addition validations. The signed price preview now includes subscriptionId; update-add claims the account-owned subscription lock from that signed identity, fully validates once under the lock, then checks identity and fingerprint before reserving/charging. Removed the redundant client-side preview request on every confirmation. Expired/changed quotes return refreshPreview before payment, trigger a fresh displayed quote and require another explicit confirmation. This replaces the earlier three full confirmation-time validations with one without skipping the final billing/availability/first-class-date checks.
- Parallelized independent read-only customer/open-invoice/pending-item/draft-invoice checks inside cancellationPreview; validation rules and month-boundary calculations unchanged. Payment submission still necessarily takes several seconds; no artificial waiting timer or instant-completion promise.
- Review button now displays an immediate spinner/confirming label plus accessible progress text, saved-card explanation and keep-page-open guidance. Zero-joining-payment text does not claim a charge.
- Extracted verified paid-invoice addition finalizers into lib/server/classAdditionCompletion.ts, shared by the action APIs and signed Stripe webhook. Update calls expand latest_invoice; if paid, the API attempts the same atomic booking finalization before returning. A delayed database/metadata operation returns a processing receipt path, preserving locks/holds and webhook retries, rather than encouraging another charge attempt. Webhook replay remains idempotent. Added recreational availability cache invalidation to shared finalization.
- Applied Supabase migration `class_addition_receipts` (sql/class_addition_receipts.sql): nullable approved joining amount, new monthly amount, currency and renewal date on ClassBookingGroups. Existing rows/Stripe subscriptions unchanged. Values are saved before payment but only exposed as paid amounts once the verified finalizer marks the group paid.
- Added account-owned, no-store, DB-only GET /api/account/class-additions/receipt?group=<uuid>. Rejects foreign groups/invalid requests and initial checkouts without addition fields. Returns complete/processing/failed, customer-readable booked class times/child, actual approved amounts and unchanged renewal date. Pending/failed states never expose money as successfully paid.
- Return now goes to account Class bookings with an addition receipt ID and a fresh booking read. New AccountAdditionConfirmation above booking views shows added classes, payment today (or no payment due), new monthly payment, next date and View billing. It consumes the one-time URL marker, so refresh/later visits don't replay the notice. Only processing receipts perform bounded checks (maximum five automatic reads over roughly 14 seconds); no normal-visit/tab-focus polling. Dismissal stops checks; Check status is manual thereafter. Late completion refreshes booking/billing data once. Account bootstrap now depends on the actual tab rather than every temporary URL marker, avoiding a second page-data load/unmount when consuming a receipt.
- Actual TEST end-to-end script re-ran both programmes with two consecutive additions each. Receipts were complete before delivering invoice webhooks, payments matched quotes, anchors unchanged and webhook replay safe. Submission plus receipt read measured about 5.9-6.2 seconds in the local test run. Fixtures cancelled/archived in finally; original account booking rows asserted unchanged. Post-test account contains five original/current active bookings (including the user's own successful Tuesday addition), zero active billing locks and zero unarchived Quality profiles. No live Stripe calls or changes.
- All 184 automated tests, TypeScript, lint and production build passed. New tests cover actual receipt states/ownership/zero charge, one-time URL consumption, refresh/no-replay, bounded pending checks, dismissal, delayed completion refreshing exactly once, changed-quote refusal before charge and post-payment completion failure recovery. Browser visual inspection remains unperformed; no website deployment or Git commit/push.

## Requested test-account class reset - 26 November 2026

- User explicitly requested removing StripeTest Stripe's Wednesday and Tuesday competition bookings after the addition UX fix. This was immediate test-fixture maintenance, not a customer 30-day cancellation request.
- Scoped to violetspawn@gmail.com / child 15bcc53a-dd63-48fa-bde5-8873816516a2: marked Tuesday booking bf5f9c2a-b581-4476-bcb7-cf00afbec0eb and Wednesday booking 7ea02eb3-2ce7-4092-9428-c79dc6010300 cancelled, preserving history. Monday 18:00-21:00 remains active.
- Under the billing operation lock, verified TEST subscription/customer/account/child identity and absence of pending changes; changed TEST competition subscription sub_1UexAXEvo8UJ5AbJ9sd2LUfN from seven-hour GBP143.69 to the configured three-hour GBP89.14 monthly price, quantity one, metadata totalHours=3. proration_behavior=none and billing anchor unchanged: no new invoice, charge or refund. Lock released successfully.
- Asserted all other booking rows in the test account unchanged, including the child's recreational booking and Benjymne's booking. No live Stripe access or changes. Retained old paid invoices and group history.

## Joining-preview fix after the requested test reset - 26 November 2026

- User's exact three-to-five-hour Tuesday addition preview failed with "The class joining payment could not be verified." The prior seven-to-three-hour test reset used no proration, intentionally retaining the original paid invoice. Stripe's next update preview credits unused time based on the earlier paid higher price: native invoice total was negative (about GBP-21.03 at inspection), while Stripe floors amount_due at zero. Customer balance remained zero; this was a proposed proration credit, not an existing account credit or refund.
- Root cause in previewClassAdditionInvoice: adjustment used approvedAmount minus native.amount_due, losing the negative invoice total. Changed it to approvedAmount minus native.total. Both preview and actual Stripe add_invoice_items use that identical adjustment. The corrected invoice must still match BOTH approved amount_due and total exactly. Added safe integer/nonnegative target validation, rejection of existing customer balances, and rejection of unintended residual credit. The four-week customer pricing rule and recurring monthly price are unchanged.
- Authenticated read-only local preview of the user's actual draft ea185104-175b-482b-9803-d5675c1afce1 now succeeds: 3-to-5 hours, GBP89.14-to-GBP120.20 monthly, GBP31.06 joining charge, first added Tuesday 1 December 2026. Primary TEST subscription price/latest invoice/billing anchor asserted unchanged; no class was added or payment taken from it during verification. Temporary auth session signed out locally.
- Extended real isolated TEST invoice verification: initial seven-hour paid subscription, unprorated reduction to three hours, then addition back to five. Verified native total negative/amount_due zero; corrected GBP31.06 and GBP0 actual invoices both paid exactly as quoted, unchanged anchor and zero residual customer balance. Existing positive/partial/zero joining amounts, decline rollback and equal-price-tier cases remain covered. All fixture subscriptions cancelled; no DB bookings created by this invoice verification.
- Added two automated regression tests for negative totals/zero joining charges and customer-balance/residual-credit protection. All 186 tests, TypeScript, lint and production build checked. No live Stripe access/changes, database migrations or website deployment in this fix. User can click Try again or refresh their existing review page.

## Smooth per-child booking/billing expansion - 27 November 2026

- Updated shared ChildBookingSections so multi-child Class bookings and Billing sections animate their measured height (320ms opening / 260ms closing), with eased chevron rotation and subtle content opacity/position transitions. Native details/summary semantics and keyboard interaction retained; closing keeps content rendered until animation completes, then restores natural sizing. Rapid toggles cancel/restart from the current visible height; native toggle events stay synchronized.
- Reduced-motion preference and browsers without element.animate use immediate native state changes. Animation cleans up on unmount. Single-child presentation, booking/payment behavior and data fetching unchanged; no database/Stripe actions or deployment.
- Scoped ESLint, TypeScript and the existing 48-test customer-booking suite (including multi-child grouping/rendering) passed. Browser visual verification remains for the user.

## Animated addition-price placeholders - 27 November 2026

- Replaced repeated Calculating text in the shared addition-review summary with subtle purple shimmer placeholders for the new monthly total, current monthly price, joining amount and next payment date. Known figures stay visible. Shared implementation covers competition and recreational additions; error/unavailable states remain distinct from loading.
- Added one screen-reader loading announcement and summary aria-busy; decorative placeholders are hidden from assistive technology. Reduced-motion preference uses static placeholders. No billing logic, API queries, Stripe or database changes.
- Scoped ESLint, TypeScript and whitespace checks passed. Browser visual verification remains for the user.

## Customer account-change confirmation emails - 27 November 2026

- Existing first-time competition/recreational booking confirmation emails remain in the paid Checkout webhook. Added customer confirmations for paid class additions, scheduled individual-class removals, full subscription cancellations, undoing individual removals and reactivating subscriptions, for both programmes. Messages identify the child/programme and affected classes, joining payment/new monthly payment where applicable, remaining payments and date-only UK end dates. Full and partial cancellations have distinct wording so customers know which classes continue.
- Durable AccountChangeEmails outbox intent is saved before the billing mutation. A post-response worker verifies actual Stripe customer/mode/operation metadata and, for additions, the paid database booking group before sending. Declines, previews, rejected/unapplied changes and duplicate already-scheduled cancellations cannot generate success confirmations. Existing billing locks/payment validation are preserved. A queue write failure stops a new action before payment/cancellation; a later delivery failure does not undo the successful action.
- Added protected /api/cron/account-emails (five-minute Vercel schedule) for delayed completion/retries. Workers atomically lease rows with a token, persist an immutable provider request, and use stable Resend idempotency keys. The safe automatic retry window ends 23 hours after the first provider attempt (provider keys last 24 hours); ambiguous deliveries then enter review rather than risking a duplicate. Unconfirmed intents older than seven days also enter review. Review rows and delivery failures return HTTP503 for hosting/scheduler monitoring. Review requires checking the provider activity and underlying Stripe/group outcome; do not blindly reset a delivery after its idempotency window.
- Applied sql/account_change_emails.sql through Supabase migration account_change_confirmation_email_outbox after isolated PostgreSQL checks. RLS is enabled, anon/authenticated have no table/claim access, only service_role can operate the queue. Remote verification: zero queued rows, no historical backfill. No bookings were changed by this work; no Stripe mutations or real email sends were performed during verification.
- RELEASE CONFIGURATION: new change emails are intentionally OFF until ACCOUNT_CHANGE_EMAILS_ENABLED=true. Set this on release alongside existing RESEND_API_KEY, verified BOOKING_FROM_EMAIL (or CONTACT_FROM_EMAIL), APP_URL, and CRON_SECRET; deploy the new cron route/schedule and monitor failures/review rows. Development refuses LIVE notifications. TEST notifications additionally require ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT set to the exact approved test email; no other TEST recipient is eligible. These flags were not enabled in the local/live environment during implementation. This switch applies to the new change emails; existing initial-booking confirmations retain their existing behavior.
- Verification uses mocked email transport/Stripe and an isolated PGlite database, including concurrent claims, repeated preparation, paid-but-unfinalized additions, failure/retry, provider acceptance followed by database failure, cross-account/customer/mode protections, cancellation/undo/reactivation, date-only/escaped content, route ordering, preview suppression and cron authentication. Real inbox delivery/verified sender and production scheduler activation remain release checks. No website deployment or Git commit.

- Subsequent user-authorized local testing setup: enabled ACCOUNT_CHANGE_EMAILS_ENABLED=true and ACCOUNT_CHANGE_EMAIL_TEST_RECIPIENT=violetspawn@gmail.com in the ignored .env.local only. Confirmed sender/Resend/return URL and both TEST Stripe keys are configured without printing secrets. New TEST change confirmations can now deliver to that exact address when the user performs successful local actions; no manual email was sent and production settings were not changed. Restart the dev server if its environment has not reloaded. Vercel retry cron is not automatically run by next dev; immediate post-response delivery runs locally, but failed/deferred deliveries need the protected retry endpoint invoked locally or the deployed scheduler.

## Payment-card update confirmation emails - 27 November 2026

- New subscription card-update Checkout setup sessions opt into a card-updated confirmation for both recreational and competition subscriptions. The existing shared subscriptionCardUpdate path (authenticated return and signed webhook) prepares a durable notification before changing the subscription/schedule default card. Delivery requires the saved subscription's cardUpdateSession and default_payment_method to match that exact setup session and payment method; unsuccessful/incomplete/cancelled setup and superseded updates cannot send a success email. Historical session replays do not backfill notifications.
- Reuses existing account-change outbox, immutable email payload, atomic worker claim, provider idempotency and retry/review handling. Card summary is read from an owned, mode-matched Stripe payment method. Only brand and last four digits enter the email snapshot; no full card number, CVC or expiry details. Copy confirms future payments for this subscription will use that card, bookings/price/billing date are unchanged, and asks the customer to contact the club if they did not make the change.
- Applied account_change_card_confirmation_emails migration (sql/account_change_card_emails.sql) to extend the existing allowed event kinds only; fresh-install base schema updated too. No historical messages queued, customer bookings changed or live Stripe mutations performed. Local existing opt-in allows future user-initiated TEST updates to email violetspawn@gmail.com only. No manual/outbound email was sent during automated verification; inbox delivery can be checked by starting a fresh Update payment card flow.
- Added both-programme email tests for waiting until the default card is actually saved, deduplication, stale/legacy sessions, payment-method ownership/type/mode checks, safe card summary content, and migration acceptance. Existing webhook/return concurrency tests now also assert a single notification preparation. Full test suite, TypeScript, scoped ESLint and production build checked; no website deployment or Git commit.

- Card-confirmation presentation follow-up: separated the success message and unchanged-booking details into short paragraphs. Moved the unrecognised-change note into a distinct purple callout below the masked card, with a direct absolute link to /contact. Plain-text emails include the contact URL in a separate paragraph too. Applies to newly prepared messages; previously sent/queued immutable messages are not rewritten. Template lint, TypeScript and existing email checks passed; no email sent for this copy change.

## Approved recreational test-fixture class switch - 27 November 2026

- User requested replacing StripeTest Stripe's recreational class with Tuesday 5pm, TEST only. Verified account violetspawn@gmail.com, child 15bcc53a-dd63-48fa-bde5-8873816516a2 and recreational sub_1UeyLnJWV6yLYkEk3ERV0dAK via TEST_REC key; active, no pending schedule/cancellation/addition. Claimed the billing operation lock and saved the pre-change fixture snapshot to the local temporary EagleGym-recreational-class-switch.json file.
- Atomically moved booking 71d3f573-0316-4d10-8e42-712a51f8ee0e and its finalized group selection 89da6ab6-96c0-4066-866d-ef2224990fbb from Saturday class dc94a86e-3848-4666-8d37-8ca25c95ef63 to Tuesday 5-6pm class 23cad93b-aac4-424b-93e7-2fa2cf971f17. Target capacity checked under class-row lock: 21 enrolled, no pending reservations, capacity 28. Existing group/subscription/payment history retained; no old current-booking or saved-selection associations remain. Updated TEST subscription classIds/classCount metadata only, with no proration. GBP20/month, billing anchor, quantity, price and latest invoice verified unchanged; no charge/new invoice. Other account bookings compared exactly against snapshot and unchanged. Operation lock released.
- No waitlist, register, pending payment, checkout attempt, email outbox or subscription-link audit rows referred to the current old booking. A separate archived 2025 booking 33464d18-caa6-4acb-b97a-89cd26bc4f41 for the old class remains: its historical subscription sub_1SNAzLJWV6yLYkEkV93LrCAk was not found in TEST recreational Stripe, so it was not deleted or modified under this TEST-only authorization. No LIVE Stripe access/mutation and no confirmation email triggered for the manual fixture switch. Refresh account page to clear its in-memory booking/billing cache.

## Local recreational addition price alignment - 27 November 2026

- Diagnosed the user's different-prices addition failure: .env.local legacy TEST_REC_STRIPE_PRICE_ID resolved to active GBP35/month price_1T4LFQJWV6yLYkEkH1VYNT0O, while the approved child's existing subscription uses active GBP20/month price_1S164hJWV6yLYkEkaGygW1pH. Moving the test booking from preschool to the standard Tuesday class exposed this mismatch. The strict price-ID check was correct and remains unchanged.
- Set TEST_REC_STRIPE_PRICE_ID, TEST_REC_STRIPE_STANDARD_PRICE_ID and TEST_REC_STRIPE_PRESCHOOL_PRICE_ID in ignored .env.local to that existing GBP20 TEST price. Standard and preschool TEST classes now resolve consistently for new bookings/additions. Display group configuration remains separate. No class database prices, live environment variables, Stripe products/subscription items or billing rules were changed.
- Ran the real server recreationalAddition preview in an isolated development-mode process for the approved account/child, selecting Monday 5pm alongside the existing Tuesday 5pm class. Successful actual Stripe TEST preview: GBP20 current monthly, GBP40 new monthly, GBP20 joining amount at verification time. No booking/hold created, payment taken or email sent. Restart local dev server if env changes have not reloaded, then refresh/retry review.

## Superseded addition confirmation - 27 November 2026

- Addition receipt now dismisses when another successful account billing/class change completes, including individual/full cancellation, undo/reactivation and confirmed card updates. Added a separate changeVersion/recordChange signal to the account billing cache; ordinary refresh/preview invalidation does not count as a successful change. Preserves existing query caching and avoids new fetches for dismissal.
- Receipt also aborts its request/clears bounded processing timers when superseded, so an old pending addition cannot reappear after a newer action. Its own delayed completion still refreshes bookings without hiding the confirmation. Failed/cancelled dialogs do not emit the successful-change signal.
- Added regression checks for dismissing a completed addition and stopping a processing receipt after subsequent success. All 55 focused receipt/customer-booking tests, scoped lint and TypeScript passed. No database, Stripe or email actions in this UI fix.

## Terms acceptance parity for competition additions - 27 November 2026

- Competition addition reviews now display the same shared terms-and-conditions acceptance control/modal as recreational additions. Payment/confirmation stays disabled until the customer accepts, and the competition client submit handler now requires acceptance for existing-subscription additions as well as initial bookings.
- Competition update-add API rejects any acceptedTerms value other than boolean true before validating a quote, claiming locks, reserving spaces or contacting Stripe, matching the recreational API. Existing acceptance payload is reused. Updated isolated TEST lifecycle verification script to include explicit competition acceptance; script was not run for this change and no test bookings/payments/emails were created.
- Added both-programme route regression checks for missing/false/string/numeric acceptance; existing accepted-success and failure-recovery checks remain. Scoped lint and TypeScript passed.

## Manual admin edits versus scheduled cancellations audit - 27 November 2026

- Audited actual admin add/remove/move handlers and customer addition/cancellation guards. Admin add/remove/move remain database-only; add/remove require their existing Stripe-handled acknowledgement. Removal is immediate, manual additions are unlinked until explicitly connected, and recreational moves retain the subscription link. No automatic Stripe administration or new edit restrictions introduced.
- Reproduced a concrete conflict in isolated tests: moving the exact booking/class named in a pending individual cancellation changes its classId while Stripe's schedule still names the old classId. At the scheduled phase, reconciliation deliberately reports a mismatch instead of cancelling an unrelated replacement class; the scheduled Stripe price can still take effect. Resolve the old schedule in Stripe before moving that booking. An early-released schedule correctly leaves the replacement booked.
- Verified immediate manual removal of the selected class does not undo the Stripe schedule and removes access before its future effective date. Removing then adding competition classes produces a new unlinked booking; full cancellation cleanup cannot identify an unlinked addition. Existing linking tool/manual Stripe responsibilities still apply. These are operational consequences of the deliberate database/billing separation, not new automated workflows.
- Added specific reminders to existing add/remove/move dialogs: scheduled changes need separate review in Stripe; removals are immediate; additions need subscription linking. Existing confirmation checkboxes and edit permissions are unchanged. Reminders do not automatically detect or resolve Stripe conflicts.
- Server-level tests confirm both recreational and competition additions, additional individual cancellations and full-cancellation previews reject an attached pending class-change schedule. Ordinary customer UI restrictions are therefore enforced beyond the browser. Existing one-pending-change policy retained.
- Read-only check of the approved account's two test children through TEST keys: three active subscriptions; one competition subscription has two linked bookings and a pending individual cancellation whose booking/class/child IDs all match, another competition subscription has three linked bookings and a pending full cancellation, recreational subscription has two linked bookings with no pending cancellation. No inconsistency found in these current fixture links. No LIVE Stripe accessed, no booking/subscription mutations, no email sent.
- Added 14 isolated interaction regressions; focused tests, full suite, scoped ESLint and TypeScript checked. Production activation of cancellation recovery remains a separate release prerequisite documented above. No website deployment or Git commit.

## Agreed admin move restriction and retained immediate removal - 27 November 2026

- Following the user's policy decision, recreational moves are now server-blocked when the linked subscription has a full scheduled cancellation or an unresolved individual-class cancellation. Checks use current Stripe state in the environment's billing mode; customer/account/child and schedule ownership are verified. If Stripe cannot be checked, the move fails without changing the booking. Resolved/applied/early-released historical class schedules do not permanently block moves. Unlinked manual bookings retain their existing move ability. Competition still has no move control.
- The move endpoint holds the existing per-subscription billing-operation lock around the read-only Stripe check and database move to avoid racing a customer cancellation request. Stripe reads are bounded to ten seconds each with no automatic network retry; the lock is released after success or rejection. Database move uses the original class/status/subscription as conditions so a concurrent removal or relink cannot be overwritten, and refreshes the class-schedule cache. No Stripe mutation is added.
- Admin removals remain available even when cancellations are pending or Stripe is unreachable. Dialog now explicitly says removal is immediate, does not cancel/change Stripe payments, issue a refund or settle outstanding balances, and preserves the required acknowledgement of separately handled Stripe changes. This ends class access rather than deleting the student's profile. No automatic billing integration or restriction was added to removal/addition.
- Updated the earlier isolated audit to verify blocking the problematic move preserves the original booking so scheduled cancellation can complete. Added regressions for full-cancellation flags, another booking on the same subscription, normal/unlinked moves, resolved schedules, Stripe outages/mode/customer mismatches, removal availability and concurrent removal. No actual bookings or subscriptions modified and no emails sent in verification. No website deployment/Git commit.

## GitHub backup branch - 27 November 2026

- User authorized backing up the current development code on a separate GitHub branch, without releasing it. Created customer-account-testing from a211ed9. Added a branch-specific Vercel git.deploymentEnabled=false rule for customer-account-testing before pushing, so this backup branch does not automatically deploy a preview. Other branches retain their existing deployment behavior. Remove/change this branch rule only when the hosted TEST billing/environment configuration has been prepared and a preview release is authorized.
- Backup includes application changes, tests, verification scripts, SQL migrations and this handover. Ignored .env.local, Vercel local settings, dependencies, generated builds and temporary verification snapshots are excluded. This is a source-code backup, not a database or Stripe-data backup. Local environment secrets require a separate secure backup; do not commit them.
- Prior verification: 260 tests, scoped ESLint, TypeScript and production build passed. Main branch must remain at a211ed9; no production merge/release is part of this backup.

## Production readiness inspection - 27 November 2026

- User now prioritises preparing for live release rather than a client testing deployment. Inspection only: no environment, webhook, scheduler, Stripe billing or customer booking changes made. Source remains on customer-account-testing; main/live deployment unchanged.
- Confirmed LIVE webhook endpoints in BOTH Stripe accounts currently enable only checkout.session.completed and customer.subscription.deleted, pointing to https://eagle-gym-to7j.vercel.app/api/stripe/webhook. This is a launch blocker for the new flows. Coordinate required invoice.paid, invoice.payment_failed, customer.subscription.updated, checkout.session.expired and subscription_schedule.updated/released/completed delivery with release (and check any other schedule events actually consumed). Retain signature verification and confirm the two live signing secrets in Vercel.
- Read-only LIVE catalogue audit: all 35 positive competition pricing rows have active monthly GBP Stripe prices matching the database amounts. Local LIVE recreational mappings resolve to active monthly GBP33.89 standard, GBP20 preschool, GBP51.65 display. These are LIVE mappings; the local GBP20 standard test override must not be copied into production. Actual Vercel configuration still needs verification rather than inferring it from .env.local.
- Database service API schema confirms required account-change outbox, billing locks, subscription-link audit, class groups/items, claim functions, both paid-addition finalizers and atomic linking function are present. This is a prerequisite presence check, not a substitute for full schema/security review.
- Refreshed scripts/inspect-cancellation-recovery.cjs --live-read-only: 443 enrolled bookings, 387 linked subscriptions checked, 384 verified LIVE (367 active, 15 past_due, 2 paused); zero proposed database or Stripe changes. All three lookup exceptions are approved TEST subscriptions, covering seven enrolled TEST bookings. Six existing bookings have no subscription link; no linked bookings lack a customer ID; zero unexplained lookup failures. Full ignored report remains .local-test-logs/cancellation-recovery-impact.json.
- Before enabling production recovery, explicitly isolate/remove verified TEST fixture enrolments or provide a verified mode separation; do not ignore unknown Stripe-resource errors or infer cancellation from a missing subscription. Review six unlinked legacy bookings operationally using the existing tool; no automated linking/removal was performed. Job activation should follow a clean read-only impact review.
- Vercel CLI whoami failed because its saved token is invalid. Production branch, live environment variables, scheduled-job support and failure monitoring cannot be verified until Vercel access is restored. Verify APP_URL uses the live site, correct LIVE keys/price IDs/signing secrets, no DEV_IMPERSONATE_EMAIL, approved sender/Resend settings, ACCOUNT_CHANGE_EMAILS_ENABLED and strong CRON_SECRET. Local CRON_SECRET is absent, which does not prove Vercel's setting is absent. Confirm both cron schedules are supported and alerted, including missed runs and email review rows.
- Remaining release sequence: resolve test/live fixture separation; verify actual Vercel settings and webhook delivery; run final configuration/security/end-to-end checks without charging unrelated customers; prepare rollback to a211ed9 and post-release checks; deploy only with explicit approval. Existing one-pending-customer-change limit and manual admin billing workflow remain the agreed scope. No new feature build is needed merely to cover every admin exception.

## Authenticated Vercel inspection - 27 November 2026

- User completed Vercel CLI device authorisation. Read-only project/team/environment metadata inspection succeeded for eagle-gym-to7j (prj_88KKKITQOnz1YMjdLT4jVki0niMf), hazel-watts-projects team. Production branch is main. Current READY production deployment dpl_5DeiMNC6pNiXGEEhkkfDdnXeZjQD remains commit a211ed9; customer-account-testing backup was not promoted. Domains include www.eaglegymnastics.co.uk, eaglegymnastics.co.uk and eagle-gym-to7j.vercel.app. Next.js, Node24.x, Fluid Compute enabled. No deployment or setting changes performed.
- Team billing plan is Hobby (active). Current project cron definitions are empty. Repository schedules (cancellation recovery every15min; email recovery every5min) are incompatible with Vercel Hobby's once-per-day cron limit and would fail deployment. Before merging to main, choose a compatible scheduler (e.g. existing Supabase Cron invoking the protected HTTP routes with a securely stored bearer secret) or an appropriate Vercel plan, and adjust vercel.json accordingly. No plan/billing/scheduler change was made. Sources: https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing and https://supabase.com/docs/guides/cron .
- Production variable metadata includes both LIVE COMP/REC API keys and webhook-secret names, standard/preschool LIVE recreational price IDs, APP_URL, Supabase credentials, RESEND_API_KEY and CONTACT_FROM_EMAIL (valid configured sender-name fallback). ACCOUNT_CHANGE_EMAILS_ENABLED and CRON_SECRET are absent and need deliberate release configuration. DEV_IMPERSONATE_EMAIL is absent. Several TEST Stripe variables are currently also scoped to production/preview and should be reviewed for removal from production when live configuration is finalised.
- All returned environment entries are marked sensitive; only names/targets/types were inspected, never printed values or requested decryption. Presence is not verification of actual live key/price/signing-secret values or APP_URL correctness. Branch-specific overrides were absent in the returned variable list. Configuring a production-only value must not inadvertently overwrite preview/local values.
- Deployment protection uses all_except_custom_domains, but unauthenticated GETs to /api/stripe/webhook on both the configured Stripe Vercel hostname and www.eaglegymnastics.co.uk returned expected HTTP405 (no GET handler), not an authentication redirect. This verifies public reachability, not signed POST delivery. Live Stripe endpoints still require the additional event types identified above.

## Agreed daily cancellation recovery - 27 November 2026

- User accepts a once-daily backup cancellation check on the current Vercel plan, with more frequent checks deferred unless needed. Changed only the cancellation recovery schedule in vercel.json to 0 3 * * * (03:00 UTC; Vercel Hobby invocation is within the selected hour, not an exact-minute guarantee). Stripe webhooks remain the prompt primary processing path. This configuration is local/on the backup branch; no deployment, remote scheduler activation or billing change was performed. Shared TEST fixture separation and CRON_SECRET remain prerequisites.
- Separate email recovery schedule is still every5min and remains a release blocker on Hobby. Do not silently change it to daily: the outbox deliberately stops automatic retries 23 hours after the first provider attempt to respect Resend's 24-hour idempotency window. Daily invocation could therefore move failed attempts to review without retrying them. Its scheduling/retry approach needs a separate compatible resolution before merging/deploying; daily cancellation approval does not change email behavior.

## LIVE Stripe webhook notification configuration completed - 27 November 2026

- User explicitly authorized fixing the missing live Stripe notifications. Updated only enabled_events on existing LIVE endpoints: competition we_1TibSBEvo8UJ5AbJXRkDt0YH and recreational we_1TibQEJWV6yLYkEk0GFMJxc7. Both now contain nine events: checkout.session.completed, checkout.session.expired, customer.subscription.deleted, customer.subscription.updated, invoice.paid, invoice.payment_failed, subscription_schedule.completed, subscription_schedule.released and subscription_schedule.updated.
- Re-retrieved both endpoints after updating and verified LIVE mode, enabled status, original URL https://eagle-gym-to7j.vercel.app/api/stripe/webhook, original endpoint IDs, original 2025-06-30.basil event API version and preservation of the original two events. Only event selection was changed; no new endpoint or signing-secret rotation. Existing Vercel webhook-secret configuration remains applicable.
- Before mutation, exercised the actual currently deployed a211ed9 webhook source in isolation for all seven additional event types: all return HTTP200 without database/email/network actions. Existing live code safely ignores these newly subscribed events until the new handlers are deployed; updating Stripe event configuration alone does not activate the new customer features. Signed end-to-end processing of the new events is still a post-deployment release check.
- A non-secret before/after audit is saved in ignored .local-test-logs/live-webhook-notification-update.json. No subscriptions, customers, invoices, payments, booking records, production environment settings or website deployment were changed. Notification-configuration prerequisite is complete; remaining production release prerequisites above still apply.

## Approved removal of active TEST booking fixtures - 27 November 2026

- User authorized entirely removing all seven verified active TEST bookings for violetspawn@gmail.com. Rechecked ownership/customer/child and livemode=false through TEST keys for primary competition sub_1UexAXEvo8UJ5AbJ9sd2LUfN, Benjymne competition sub_1Ug3plEvo8UJ5AbJlqjYEZDI and primary recreational sub_1UeyLnJWV6yLYkEk3ERV0dAK. Claimed each billing-operation lock; released the pending Benjymne TEST schedule before cancelling all three TEST subscriptions with proration=false/invoice_now=false. All three were re-retrieved and confirmed canceled. Stripe TEST history remains in Stripe; no LIVE billing mutations were performed.
- Deleted the seven active plus two earlier cancelled booking rows associated with those exact verified TEST subscriptions, 11 booking-group items, 10 booking groups (eight linked paid groups plus the explicitly identified obsolete expired TEST checkout/failed TEST reservation), two approved children's competition drafts, 11 TEST email outbox records and three obsolete billing-lock rows. No matching archive/waitlist/checkout-attempt/subscription-state/audit rows existed to remove. No broad account/child deletes or schema changes. The database MCP OAuth connection was unavailable; cleanup used the existing service-role client with exact IDs, account/child filters, ownership checks and before/after verification.
- Account retained and its identity rechecked; all children profiles and all 25 other account booking rows compared exactly unchanged against the snapshot. No active bookings remain on the approved account. The unrelated archived 2025 booking 33464d18-caa6-4acb-b97a-89cd26bc4f41 (unverified TEST/live historical subscription) was explicitly rechecked and preserved.
- Scoped removal script, full pre-removal snapshot and results are retained locally in ignored .local-test-logs/remove-approved-test-fixtures.cjs, approved-test-fixture-removal-backup.json and approved-test-fixture-removal-result.json. No raw credentials in snapshots; no cleanup emails sent. Fixture-dependent end-to-end scripts now require fresh explicitly authorised test setup before reuse. Local TEST pricing/email preferences were not changed.
- Final production cancellation-recovery impact inspection completed in read-only mode: 436 enrolled bookings, 384 LIVE subscriptions (63 competition, 321 recreational; 367 active, 15 past_due, 2 paused), zero lookup/ownership exceptions, zero remaining TEST subscription links in the enrolled scan, and zero proposed booking or Stripe changes. This clears the verified active TEST-fixture blocker. No recovery job activated. No website deployment or Git commit/push performed for this cleanup.

## Release preparation checkpoint - 27 November 2026

- No deployment or merge to main is authorised. Six legacy unlinked bookings remain for staff. Production rollback reference: commit a211ed9a9fef0d563e2653b2b01cfcc1e51a705a, Vercel deployment dpl_5DeiMNC6pNiXGEEhkkfDdnXeZjQD. Automatic deployments remain disabled for customer-account-testing.
- Prepared production-only sensitive Vercel settings CRON_SECRET and ACCOUNT_CHANGE_EMAILS_ENABLED=true without deployment. The generated secret is also stored in ignored .env.local; no values printed. Existing Stripe signing secrets unchanged.
- vercel.json now contains only the approved daily cancellation recovery at 03:00 UTC. Five-minute email recovery is prepared in sql/stage_account_email_recovery.sql for Supabase Cron, explicitly INACTIVE. This preserves the outbox's 23-hour retry window on Vercel Hobby. Isolated PostgreSQL tests verify inactive staging, secret protections, no HTTP during staging and preservation of unrelated jobs.
- Outstanding: Supabase MCP still fails OAuth refresh and CLI login awaits browser verification. Email scheduler SQL has NOT been applied remotely; its Vault secret has NOT been configured. No recovery scheduler activated. Release readiness remains conditional on completing these steps.
- Production logs confirmed HTTP200 receipt of genuine LIVE recreational invoice.paid and customer.subscription.updated events, independently retrieved from Stripe. Competition delivery evidence remains outstanding. Unsupported diagnostic events signed with local LIVE signing-secret copies returned HTTP400; local copies cannot verify the deployed secrets. This does not prove production failure: actual recreational deliveries succeed. Do not overwrite working Vercel secrets using local copies.
- Local verification: 262 tests passed, no skips; TypeScript and production build passed. ESLint excludes ignored .local-test-logs scratch scripts while retaining coverage of tracked source/tests. Hosted fixture-dependent lifecycle scripts were not rerun after cleanup. No real customer emails or payments generated by these checks.

### Release and rollback procedure

1. Restore Supabase access; inspect pg_cron, pg_net, Vault and existing jobs. Apply sql/stage_account_email_recovery.sql and configure its secret through the service-only configure_account_email_recovery_secret RPC using production CRON_SECRET. Verify active=false and no HTTP invocation. Do not activate yet.
2. Verify production APP_URL/return links and email sender settings without exporting secrets, and confirm competition webhook delivery. Recheck cancellation recovery impact if customer data has changed. Staff handle the six unlinked bookings.
3. Only after explicit deployment approval: merge reviewed changes to main and deploy. Verify production mode, protected endpoint authentication, booking pages and both Stripe webhook deliveries. Enable the staged Supabase email job only once the new endpoint is live and checked. Daily Vercel recovery registers with deployment.
4. Monitor recovery results, email outbox failures/review rows, and net._http_response joined to maintenance.account_email_recovery_requests. Cron SQL success does not prove HTTP success; provider acceptance does not prove inbox delivery.
5. Before a rollback, pause the exact Supabase email job using cron.alter_job(jobid,active:=false), filtered by jobname retry_account_change_emails_every_five_minutes. Restore the above Vercel deployment only after assessing pending billing operations; verify resulting Vercel cron settings. Preserve additive tables, outbox records and audit data; no destructive down-migrations.
6. Code rollback does not undo Stripe payments or schedules. If customers have used new additions or partial cancellations, reconcile those operations and arrange continued processing first: the legacy webhook cannot process the new schedules. Prefer a forward fix where rollback would strand pending billing changes. No rollback executed.

## Supabase staging completed - 27 November 2026

- Fresh CLI browser authorization restored administrative access to project nldpocldlrlydbytryoi. The earlier OAuth/CLI blocker is resolved through CLI access.
- Inspected existing extensions and four maintenance jobs, then applied sql/stage_account_email_recovery.sql. Installed pg_net and created the protected email retry function/log table. Configured the encrypted Vault secret through the service-only RPC; no secret values printed.
- Verified job 8, retry_account_change_emails_every_five_minutes, schedule */5 * * * *, active=false. The four existing jobs retain their schedules and active states. No email recovery HTTP calls made; no website deployment, job activation, booking changes or Stripe changes.
- Read-only management queries cannot decrypt Vault values (permission denied for the internal decrypt function); verified encrypted secret presence instead. The privileged configuration RPC completed successfully. Endpoint execution remains a post-deployment check.
- This supersedes the earlier Supabase authentication/staging blocker. Remaining release checks and the explicit deployment-approval requirement remain in force.

## Final pre-release checks and preparation - 27 November 2026

Verified:
- Read-only recovery audit: 436 enrolled bookings, 384 live subscriptions (63 competition, 321 recreational), complete for both programmes, zero lookup/ownership exceptions, zero proposed booking/Stripe changes, zero remaining enrolled TEST links. Statuses now 368 active, 14 past_due, 2 paused; ordinary live activity explains the status change since the earlier scan. Six unlinked bookings remain staff's responsibility.
- Read-only database audit added at sql/inspect_release_readiness.sql. Required tables/functions present; four addition receipt columns, booked duration, child archive field, card-update email constraint and both subscription-group indexes verified. No pending account-change email backlog. Email retry job remains inactive and has issued zero HTTP requests.
- Security fix: reservation SECURITY DEFINER functions previously inherited public EXECUTE. Verified both currently deployed checkout handlers and the new handlers use supabaseAdmin/service_role, then applied sql/booking_hold_server_permissions.sql. Anonymous/authenticated direct execution is now denied and server execution retained, with no reservation/booking/payment changes. Idempotent isolated PostgreSQL permission regression added. This is a database access restriction, not a website deployment.
- Table-level grants on reservation/draft tables are broad, but RLS is enabled and no client policies exist, so ordinary clients have no row access. Outbox, lock and audit tables also have explicit client grants revoked. All audited privileged server functions now deny anonymous/authenticated execution.
- LIVE Stripe endpoints remain enabled with all nine expected events. Stripe's delivery_success=true event filter confirms a genuine successfully delivered checkout.session.completed for each account: COMP evt_1UcRMDEvo8UJ5AbJzNanN0oi and REC evt_1UcNhXJWV6yLYkEkLKL1W18b. Each account has exactly one enabled endpoint subscribed to completed checkout, pointing to the existing website webhook. This supplies competition delivery evidence without replaying events or touching customer payments. New handler effects still require post-deployment verification. Filter meaning: https://docs.stripe.com/api/events/list .
- Recent live checkout sessions for both programmes use https://www.eaglegymnastics.co.uk/booking/success and the correct programme review return path. All 35 positive CompetitionPricing tiers match active GBP monthly live prices. Verified live recreational catalogue prices: standard GBP33.89, preschool GBP20.00, display GBP51.65. These API checks use independently authenticated local LIVE keys, not exported Vercel secrets.
- Resend domain eaglegymnastics.co.uk reports verified through its read-only API. No emails sent. Vercel production variable names include required billing/email settings; NODE_ENV production code explicitly selects live keys and validates key prefixes/live price mode. Development test prices cannot be selected by those production branches.

Backup:
- Supabase backup inventory returned no listed physical backups and PITR disabled. Initial normal Supabase export was blocked by missing Docker/Podman. Downloaded portable PostgreSQL17.12 client binaries into the Windows temp directory instead; verified official EDB SHA256 before execution. No system installation or local database server started. Source: https://www.enterprisedb.com/download-postgresql-binaries .
- Created a native pg_dump custom archive for public, maintenance and auth schemas using temporary CLI-issued database credentials. Archive is 3,044,061 bytes, SHA256 b96c3e09e0d3a8e25029e910cb96e3726bffd64bbd32d798a79bab34696bc864, 703 inventory entries. pg_restore successfully read its inventory and extracted the entire archive to SQL. This is an archive integrity check, NOT a restore rehearsal into a database.
- Snapshot encrypted with Windows DPAPI CurrentUser at ignored .local-test-logs/pre-release-database-2026-11-27.dump.dpapi. Encryption/decryption roundtrip verified against the original hash. Plaintext dump, extracted SQL and temporary connection-credential file removed. Manifest remains ignored at .local-test-logs/pre-release-backup-manifest.json. Contains private customer/authentication data: never commit or upload publicly.
- Recovery requires this Windows user/profile. Using PowerShell System.Security.Cryptography.ProtectedData.Unprotect with CurrentUser decrypts the file into the original pg_dump archive; verify the above original SHA256 before any restore. Use an isolated compatible Supabase/PostgreSQL environment for the first restore, not the running production database. Retain the Windows profile/recovery access. This snapshot does NOT contain Storage object bytes, Stripe state, full cluster roles or every platform-managed schema; it is not a substitute for ongoing managed backups. Refresh it immediately before the eventual release if time/data has changed.

Remaining checks requiring visibility or deployment:
- Vercel marks existing settings sensitive and its API will not reveal APP_URL, CONTACT_FROM_EMAIL or LIVE recreational standard/preschool price values. Existing live checkout return links and successful webhook deliveries are evidence that the running configuration works; they do not prove every opaque next-deployment setting byte-for-byte. Before release, check those four non-secret settings in Vercel's production environment against the verified canonical website/sender domain/live catalogue. Do not replace working signing secrets with stale local copies. No credentials or signing secrets need to be pasted into chat.
- No merge, deployment, payment mutation, customer email or scheduler activation performed. Current production/main remains a211ed9. Code checks: 263 tests passed, no skips; lint passed. TypeScript/build passed at the immediately preceding checkpoint; current changes only affect SQL, tests, ignore rules and this handover.

### Launch checklist ready for the approved release

- [ ] Confirm the four opaque production settings above in Vercel; retain live secrets and production email flag/cron secret. Confirm no development impersonation setting.
- [ ] Refresh the backup and read-only recovery impact audit if the release happens later; keep staff's six unlinked records unchanged.
- [ ] Explicit user approval to merge/deploy is REQUIRED; none has been given. Merge the reviewed customer-account-testing branch to main only then. Preserve the documented old deployment reference.
- [ ] After deployment, check customer pages, correct live price display, protected cron requests rejecting missing/wrong tokens, and signed notifications in BOTH Stripe accounts. Read-only checks first; any live purchase/cancellation/card-update test needs a specifically authorised customer/test transaction.
- [ ] Verify daily Vercel cancellation job registration. Only after the email endpoint is live and checked, enable exactly retry_account_change_emails_every_five_minutes using cron.alter_job(jobid,active:=true), filtered by jobname. Keep it off until that point.
- [ ] Inspect HTTP results, outbox errors/review rows, both webhook delivery logs and register removal at actual cancellation expiry. Do not treat an HTTP200 alone as proof of all database effects.
- [ ] Follow the rollback procedure above if needed, accounting for any new Stripe schedules/payments; preserve billing evidence and additive data. Pause retry jobs before rollback. Do not assume old code can process new partial-cancellation schedules.

## Customer payment-attention notices - 30 November 2026

- Added a shared customer notice on Class bookings and Billing: Your payment needs attention; outstanding payment for these classes; Contact us links to /contact. Display is conditional strictly on the linked subscription status past_due or unpaid, using the existing account billing response. Active, trialing, paused, missing and unavailable states do not produce a payment claim. This is a subscription-status notice, not an invoice ledger or balance calculation.
- Class-booking statuses are already scoped by the card's linked subscription IDs; billing checks each subscription individually. The notice is outside collapsed class details and independent of cancellation badges, so an ending subscription can still show its payment notice. No extra network queries, database migration, collection action or payment-method changes.
- Verified conditional rendering, contact destination, both programmes with scheduled cancellation, and separation between affected and healthy booking cards. Full suite: 266 tests passed, zero failures/skips. TypeScript and scoped ESLint passed. No visual browser verification performed for this small notice change.
- No deployment, recovery activation, hosted booking change, Stripe mutation or customer email. Back up this change on customer-account-testing only; main remains outside this release until explicit approval.

## Register save permissions restricted - 1 December 2026

- User explicitly authorised the narrow permission fix after the read-only register investigation. Historical roster display changes are NOT authorised by this action and remain unimplemented.
- Rechecked both function signatures and existing grants. Confirmed both current and deployed a211ed9 regular/camp register API routes call the RPC through supabaseAdmin (service_role).
- Applied sql/register_save_server_permissions.sql to Supabase project nldpocldlrlydbytryoi. Revoked EXECUTE from PUBLIC, anon and authenticated for save_class_register_atomic(uuid,date,uuid,integer,integer,jsonb) and save_summer_camp_register_atomic(text,date,uuid,integer,integer,jsonb). Explicit service_role EXECUTE retained. No function body, attendance data, table structure, staff roles, edit windows or website code changed.
- Post-change live catalogue inspection confirms anon_execute=false, customer_execute=false, server_execute=true for both functions. Updated original function-definition SQL files with matching grants for future setup. New dedicated migration is safe to reapply.
- Isolated PostgreSQL regression exercises actual calls under anonymous/customer/server roles, verifies client calls are denied and server execution succeeds, and applies the migration twice. All four focused release-preparation tests passed; scoped ESLint and diff checks passed. No live attendance write was performed as a test, and no website deployment or recovery activation occurred.

## Historical register roster display - 1 December 2026

- User authorised implementing accurate historical display going forward, without reconstructing affected old attendance or rewriting database records. Changed regular recreational/competition and camp register pages only; no database migration, API save changes or deployed changes.
- Determine the existing 12-hour lock state before roster loading. Locked registers now use saved ClassRegisterEntries/SummerCampRegisterEntries child IDs, marks, collection state and requiresPickup values. They do not query active bookings for their roster. A partial saved register displays its recorded children only; absent/missing saved data does not invent a roster from present-day enrolment. Database read failures surface as errors instead of silently substituting today's roster.
- Upcoming and saved-but-editable registers retain the current active-booking roster and current pickup preference; save controls, partial saves, save endpoint and edit deadlines are unchanged. Names and current profile/medical information still come from child profiles, not historical name/medical snapshots. Booked competition duration was not stored in attendance entries, so locked history shows no invented current duration.
- Existing historical pages will also read their already-saved entries through this same corrected logic, but no old records are modified, backfilled or reconstructed. No separate archive tables added.
- Eleven isolated real-page regressions cover both regular/camp locked rosters, departed children, exclusion of new joiners, saved pickup/attendance, editable saved registers, upcoming unsaved registers, missing history, read failures and competition history. Full suite passed 278 tests with no skips/failures; TypeScript, scoped ESLint and production build passed. Browser visual verification not performed. All billing/network services mocked in page tests; no hosted attendance writes, payments or customer emails.
- Back up on customer-account-testing only. No website deployment or recovery-job activation authorised/performed.

## Desktop navigation polish - 1 December 2026

- Full homepage redesign was rejected and local checkout restored to customer-account-testing at 290c101. Subsequent request explicitly scopes work to the horizontal navigation only, retaining the gymnastics rings.
- Added desktopNav.module.css and desktop-only Nav classes: refined typography/highlights, purple panel accent, softer border/shadow, subtle fade/slide/scale opening and closing, staggered link entrance, rotating chevrons and one short rings-settle animation. Reduced-motion mode removes animations. No homepage/footer/logo/account-position/mobile-menu design changes.
- Closed desktop dropdowns are inert to prevent tabbing into invisible links. Escape closes a desktop dropdown and restores trigger focus. Existing routes, hover/focus handling, mobile drawer and its focus management preserved.
- Firefox browser verified desktop open/link visibility, Escape/focus restoration, inert closed panels, mobile open/close, reduced-motion mode, and no page-level overflow at 390/1152/1280/1920/2560 widths. Inspected .local-test-logs/nav-polished-desktop.png. TypeScript/scoped lint, production build and all 278 tests passed. Screenshot/browser tooling remains ignored; no new runtime dependencies.
- Isolated navigation commit on customer-account-testing can be reverted independently if rejected. No website deployment, data changes or scheduler activation.

- Desktop rings follow-up: increased swing to -10/+7/-4/+2/-0.8/0 degrees over 1.15 seconds with ease-in-out settling. Still CSS transform only, opening-triggered, and disabled for reduced motion. Existing browser navigation/overflow checks passed; no other layout or behaviour changes.

## Account/login badge polish - 1 December 2026

- User requested incremental polish of logged-out login and logged-in account badge/menu to match desktop navigation. Changes limited to LoginBadge.tsx and loginBadge.module.css; shared header/logo positions and homepage layout unchanged.
- Added consistent login pill/icon, refined signed-in badge typography/spacing, rotating chevron, ring-decorated dropdown with fade/slide/scale and staged links, clear identity header and separate logout row. Same short settling rings motion as desktop nav. Reduced-motion disables animation. Mobile panel alignment keeps the full menu inside the viewport even though badge sits left of the hamburger.
- Retained customer Account link, coach Manage classes link, admin Admin Portal/Studio links and existing signOut/login redirect. Added inert closed menus, unique React menu IDs (SiteShell renders separate responsive badge instances), pointer-outside dismissal, Escape focus restoration, ArrowDown access and unmount timer cleanup. No auth/backend/permission changes.
- Five isolated real-component checks cover logged-out state, customer/coach/admin role visibility, inert closed menu and mocked logout/redirect. Full suite: 283 passed with no failures/skips. TypeScript, scoped lint and production build passed. Local Firefox checked logged-out live-page rendering and injected renderings of the real badge with mocked signed-in admin state for visual bounds at 1440/1024/390/320. No real customer sign-in/sign-out performed. Screenshots: ignored .local-test-logs/login-badge-logged-out.png, login-badge-signed-in-1440.png and login-badge-signed-in-390.png. Signed-in screenshots contain synthetic fixture identity, not a real session.
- No deployment, database mutation, payment or email. Back up to customer-account-testing; keep this badge commit separate for easy rollback.

- Logged-out login follow-up: replaced the nested circular icon/pill treatment with a simple 44px rounded-rectangle outline, plain small icon, balanced padding and restrained hover. Signed-in badge/menu unchanged. Five focused badge checks pass. CSS-only; no deployment.

## Mobile navigation visual polish - 1 December 2026

- User requested hamburger trigger/drawer/submenu polish. Added mobileNav.module.css and mobile-only Nav styling; desktop navigation, logo/header layout, account badge and homepage content retained.
- Trigger has a restrained outline and three CSS strokes that morph into a close icon. Drawer uses a small branded header, refined purple/neutral section styling, independently scrollable content, safe-area-aware footer, softened/blurred backdrop and eased 340ms slide. Submenus animate their height/opacity through nested AnimatePresence rather than appearing abruptly. Reduced-motion disables stroke transitions and accordion/slide movement.
- Existing route/auth-aware booking destinations, close-on-navigation, outside dismissal, focus trap, Escape and restored trigger focus retained. No new actions or account permissions added. Admin disableMobileMenu path preserved.
- Local Firefox verified all three submenu expansions, drawer bounds at 320/390/768/1024, short-screen layout, Escape and restored focus, and visible links under reduced motion. Screenshots saved ignored at .local-test-logs/mobile-nav-polished.png and mobile-nav-trigger-polished.png. All 283 tests, TypeScript, scoped lint and production build pass.
- Independent mobile-navigation commit on customer-account-testing; no deployment, backend change or recovery activation.

## Original hero refinement - 1 December 2026

- After rejecting/reverting the replacement hero, user approved refining the original composition. BannerSlideshow now applies homepage-only bannerPolish.module.css: condensed white title stays on two lines, readable Academy line, balanced copy spacing, stronger brand-purple diagonal overlay, solid white rounded-rectangle booking button with proper purple arrow and restrained hover, and improved badge edge spacing. No yellow/gold treatment, centred content container, extra captions or new slideshow controls.
- Homepage height 420px desktop/445px mobile; text inset clamp(24px,3vw,80px), verified 76.8px at 2560 rather than drifting toward centre. Existing four photos retain their crossfade with individual focal settings; homepage fixed-background behaviour removed. Reduced motion stops homepage autoplay and transitions. Other routes keep original legacy banner styling/height; /team verified 352px.
- Screenshot review: .local-test-logs/hero-refined-2560.png, hero-refined-1440.png, hero-refined-390.png plus all four individual wide slide crops. Local Firefox checked title/button bounds and logged-out booking destination at 320/390/768/1440/2560. Names/brand copy, authenticated booking routing and affiliation logos preserved. No changes to other homepage sections, navigation, badge, footer or billing.
- All 283 tests, TypeScript, scoped ESLint and production build passed. No deployment or hosted-data changes. Keep as an independent reversible commit on customer-account-testing.

- Hero booking hover follow-up: white button now fills with a purple sweep, reverses text/arrow to white and adds a restrained outline glow; arrow moves forward 5px. No button movement/resizing. Keyboard focus receives the same emphasis, reduced-motion removes transitions. Firefox verified unchanged button geometry, complete fill/white text and zero transition duration under reduced motion. Screenshot: ignored .local-test-logs/book-now-hover.png. CSS-only, no deployment.

- Hero CTA redesign after screenshot feedback: replaced full-button purple sweep/glow with a larger white 248x68 minimum button, 20px label (19px on mobile), dedicated lavender arrow tile that turns purple/white on hover, label underline reveal and forward arrow response. No outside hover outline or scaling. Keyboard-only focus outline retained. Firefox screenshots of both states inspected (.local-test-logs/book-button-default.png and book-button-hover.png); computed font 20px, hover outline none, stable bounds, fits 320px. TypeScript/scoped lint/diff checks passed. No deployment.

- User-specified CTA colour inversion: default white button with purple tile/white arrow; hover and keyboard focus fill the button with hero purple, turn the label white and invert the tile to white/purple arrow. Existing sizing/reduced-motion retained. Both browser screenshots inspected; mobile fit and no hover outline verified. CSS-only, no deployment.

- Hero CTA playful hover follow-up: retain white button and purple/white arrow tile in both states for contrast. A one-shot 700ms arrow tumble with a small tile tilt settles back to its starting orientation; no looping or whole-button movement. Label underline retained. Reduced-motion disables both animations. Browser checks confirm stable button geometry, no hover outline and mobile fit. CSS-only, no deployment.

- CTA motion refinement: replaced tumble and square tilt with a single clockwise 360-degree rotation over 760ms using a fast-start/decelerating easing curve, followed by a 300ms expand/settle pulse (1 -> 1.18 -> .97 -> 1). Tile and button stay still. One shot per hover/focus, reduced-motion remains disabled. Browser geometry/mobile checks passed; CSS-only, no deployment.

- CTA hover follow-up: arrow now spins clockwise three times over 1.25s with fast-start/decelerating easing, then retains the 300ms settling pulse. Button lifts 3px, softens corners from 14px to 20px and gains a deeper shadow; dimensions stay unchanged. Pressed state moves back toward resting height. Firefox verified final rotation settles to identity, radius/lift values and disabled lift/spin for reduced motion. CSS-only, no deployment.

## Testimonials section polish - 1 December 2026

- User requested changes to testimonials only. ReviewsSlider and scoped reviewsSlider.module.css replace six static grid cards with a native scroll-snap carousel: three desktop/two tablet/one-plus-peek mobile cards, larger quotes, decorative quotation marks, initials avatars, refined author line, first-card tint, previous/next controls and position indicator. Existing six quotes/names/five-star displays and Google reviews destination preserved; no aggregate rating or invented testimonials added.
- Intro hierarchy revised to From our families / Little moments. Lasting confidence. Manual controls, native swipe/scroll and arrow-key track navigation; no autoplay or duplicate slides. Disabled boundary controls, focus indicators, accessible review labels and external-link notice. Reduced-motion selects immediate scrolling and disables decorative transitions. ResizeObserver keeps boundaries/current position accurate; state updates skipped when unchanged.
- Firefox checks at 320/390/768/1440/2560 verified next/previous movement, disabled end controls, all six review entries, page overflow and reduced-motion scrolling. Section screenshots inspected: ignored .local-test-logs/reviews-polished-2560.png and reviews-polished-390.png. TypeScript, scoped lint, production build and all 283 existing tests passed. No new runtime dependencies.
- Homepage hero, navigation, booking, footer and backend untouched. Independently reversible testimonial commit on customer-account-testing. No deployment, billing action or hosted-data changes.

## 2026-12-01 — Maintenance preparation (local only)
- Reused SITE_GATE_ENABLED, SITE_GATE_PASSWORD and SITE_GATE_SECRET. No production settings changed and no deployment performed.
- With SITE_GATE_ENABLED=true, visitors receive a branded maintenance response (HTTP 503, Retry-After, private/no-store, noindex); API actions return JSON 503. Private access is at /site-access and still requires normal account login afterwards.
- Private access cookies are HttpOnly, Secure in production, SameSite=Lax, signed and expire after eight hours. Password/secret rotation revokes access. Use long random production password and secret, supplied through Vercel Sensitive environment settings before deployment. No credentials committed.
- Stripe webhook, existing authenticated cron routes and signed Sanity revalidation remain reachable; their endpoint authentication is unchanged. Auth callbacks and all customer/admin actions require private access. Static assets remain public; this is website maintenance, not a shutdown of direct Supabase services or existing payment links.
- Narrowed broad dotted-URL proxy bypass. Reject cross-origin unlock submissions and backslash/external return destinations.
- Validation: scoped ESLint, TypeScript, and three focused automated gate tests passed. Deployment/production verification and visual browser verification remain later steps. Test routes covered public/account/booking/auth callbacks, dotted API path, API writes, private access and essential processing exceptions.

### Maintenance access update
Removed the eight-hour token and cookie expiry at the user's request. Signed access tokens have no timed expiry; the browser cookie is persistent (subject to browser retention/clearing). Password or secret rotation still invalidates existing access. Nothing deployed. Focused gate tests and scoped lint pass.

### Maintenance page visual refinement
Replaced the basic notice with a responsive branded layout: academy logo, purple maintenance badge, clearer heading, gymnastics rings illustration on desktop and dedicated email/phone buttons. Standalone HTML remains a 503 response. Reviewed Firefox screenshots at 1440px and 390px; no horizontal overflow. Scoped lint and three gate tests pass. Local only.

### Vercel maintenance configuration prepared
Updated existing Production SITE_GATE_ENABLED=true, SITE_GATE_PASSWORD (agreed local access password), and a fresh cryptographically random SITE_GATE_SECRET through authenticated Vercel CLI. All three saved as Sensitive; CLI confirmed success. Preview settings untouched. No deployment triggered: these settings apply to the next Production deployment, not the running one. Do not redeploy an old build unintentionally with maintenance enabled. Password and signing secret are not stored in this handover or committed.

## Final protected-release checks — 1 December 2026
- All 286 automated tests pass, no skips; optimized Next.js production build passes (includes TypeScript). Scoped ESLint passes. Updated two legacy proxy tests for maintenance HTTP 503 rather than redirects and the tightened matcher; no product behavior weakened.
- Refreshed read-only recovery impact audit: 436 enrolled bookings; 384 LIVE subscriptions (63 competition, 321 recreational); zero exceptions, zero proposed booking removals, zero proposed Stripe writes, zero TEST subscriptions. Statuses 368 active, 14 past_due, 2 paused. No writes performed.
- Fresh SQL readiness audit: no missing required tables/functions or publicly executable privileged functions; expected receipt columns, duration/archive fields, card-email constraint and group indexes present. Email outbox empty; email retry job remains inactive with zero HTTP requests.
- Refreshed encrypted backup at ignored .local-test-logs/pre-release-database-2026-12-01.dump.dpapi (3,096,758 bytes before encryption; 703 archive entries). SHA256 385cc1fd79a4937684fa4e083044ca5e9fc28de75d57b2dfec6b91dae0f283ad. Archive extraction and DPAPI CurrentUser roundtrip verified; plaintext and temporary DB credentials removed. Not a full restore rehearsal; excludes Storage bytes/Stripe state. Existing profile required to decrypt.
- Reconfirmed current production Ready deployment dpl_5DeiMNC6pNiXGEEhkkfDdnXeZjQD, aliased to www.eaglegymnastics.co.uk and apex; origin/main remains a211ed9a9fef0d563e2653b2b01cfcc1e51a705a. Existing rollback cautions above still apply: reverting code cannot undo Stripe changes or process new schedules.
- Production maintenance settings prepared earlier apply only to a future deployment. No deployment, main merge, job activation, customer email or billing mutation performed. Post-deployment protected checks still needed for actual Production credentials/return links/webhook deliveries and client access; do not describe those as completed by local tests. Activate email recovery only after verifying its live endpoint.

## Protected production deployment — 1 December 2026
- User explicitly authorised deployment after pre-release checks. Deployed reviewed customer-account-testing checkout 5df116c directly with Vercel CLI --prod; did not merge main. Ready deployment dpl_3aXJ5i7atLnc5pFpVUsdbByU4P2U, URL https://eagle-gym-to7j-mb2279jx4-hazel-watts-projects.vercel.app, confirmed www/apex aliases point to it. Main remains the old release: do not push/redeploy main casually, as it could replace this protected release.
- Production smoke checks passed: www and apex return branded maintenance HTTP503, private/no-store; /site-access HTTP200; correct password sets Secure/HttpOnly cookie and redirects303; cookie opens homepage, login and account HTTP200. Ungated account/book/API requests (including dotted API path) return503. Desktop1440/mobile390 screenshots inspected for layout/no overflow.
- Both cron endpoints reject unauthorised requests401; unsigned Stripe webhook rejects400, confirming endpoints are reachable outside maintenance and their security checks run. No authenticated recovery invocation, genuine signed Stripe event replay, account login or live payment/cancellation mutation performed by this smoke test. These checks do not prove complete signed payment lifecycles.
- Maintenance remains ON. Client uses https://www.eaglegymnastics.co.uk/site-access then normal account sign-in. Live database and LIVE Stripe effects apply to client testing. Supabase email retry job remains inactive; daily Vercel cancellation cron is part of the deployed config. Verify full processing and activate the staged email retry job before public reopening. Previous deployment remains rollback reference; preserve new billing operations when assessing rollback.

### Upcoming cancellations performance fix
Removed status=all (which scanned cancelled history) from Stripe subscription listings; default retains non-cancelled subscriptions, with existing expired-status filtering. Scan competition/recreational concurrently. Load expanded latest invoice only for a verified full cancellation candidate, not every subscription. No caching/mirroring, stale results or billing behavior changes introduced. Three focused tests cover empty scans, full/partial rows and access checks; TypeScript/scoped lint pass. Read-only live listing benchmark: competition66/815ms, recreational322/2354ms, combined2368ms; not a full authenticated-route timing.

### Register medical alert false positives — local batch fix
User requests collecting bugs locally and deploying in a batch; do not automatically deploy each fix. Regular and summer-camp register checks previously treated literal None as meaningful health information. Shared medicalAlert helper now excludes exact blank/none/no/n-a/nil/not-provided responses (case/whitespace and terminal period insensitive) while preserving descriptive notes including No penicillin. GP/surgery details remain excluded from alert inputs. No medical records changed. Three focused tests and TypeScript pass; no deployment.

## Card-free post-deployment QA — 2 December 2026
- Scope: user requested broad checks without live payment details. No deployment, customer booking/payment/card changes, customer emails, cron activation or genuine Stripe event replay performed. Local bug fixes stay queued for batch deployment.
- All292 automated tests pass, zero skipped; optimized production build, TypeScript and scoped lint pass. Fixed isolated historical-register test loader to resolve the new real medicalAlert module; no weakening of roster assertions.
- Production private-access/maintenance smoke test repeated: www/apex503 without access; private password flow works; protected site opens with access. Twelve customer/admin read/write endpoint probes with no Supabase login return401, including additions, class cancellation, capacity list, register save/history, booking moves and medical update. Dummy identifiers only; no records mutated. Invalid signed webhook requests return400 on both canonical domains AND the actual Stripe destination eagle-gym-to7j.vercel.app.
- LIVE COMP/REC endpoints both enabled at https://eagle-gym-to7j.vercel.app/api/stripe/webhook with all9 required events. Recent genuine Stripe events show successful delivery history with zero pending_webhooks in inspected samples (COMP30 events across7days; REC100 most recent, more available). Samples predate protected deployment; Vercel logs inspected show only diagnostic invalid-signature requests on the new deployment. Therefore valid signed delivery on the newly deployed code is NOT yet verified. No event replay or fabricated mutation performed.
- Vercel project metadata confirms crons enabled for current production deployment dpl_AoddXWaLQVg7W79tvikX4qqR7qDy, /api/cron/cancellations schedule0 3 * * *. First scheduled execution after deployment not yet observed. Both cron endpoints return401 to unauthorised requests. Supabase's four existing maintenance jobs show last executions succeeded; account-change email recovery job remains inactive, no request history. Must verify authorised endpoint execution and enable its retry job before public reopening; untouched during this read-only QA.
- Live database readiness: expected tables/functions/receipt fields/indexes present; audited privileged functions not callable by anon/authenticated. Outbox empty. Consistency: zero active billing locks, pending groups, duplicate child/class enrolments, enrolled archived children or orphaned group items.436 enrolled bookings;6 unlinked remain staff responsibility.
- Read-only reconciliation:384 live linked subscriptions (63COMP/321REC), complete with zero exceptions, zero proposed booking removals or Stripe writes, zero TEST subscriptions;368active/14past_due/2paused.
- Catalogue read check: all35 positive-hour competition tiers have retrievable active LIVE GBP monthly prices matching database amounts and26/27 season. Zero-hour placeholder has no price and is excluded by checkout's positive-hour validation. Local known recreational standard/preschool/display IDs retrieve active LIVE GBP monthly prices (33.89/20.00/51.65); opaque production Sensitive price env values cannot be compared byte-for-byte. Resend API confirms eaglegymnastics.co.uk verified; no send performed.
- Remaining evidence gaps: genuine signed webhook processing on this deployment; first authorised daily recovery completion; email retry activation/authorised run and actual email delivery; authenticated staff/customer browser actions and actual payment/card flows. Automated simulations cover these behaviors but are not equivalent to live financial lifecycle proof. Full restore rehearsal not performed. Keep maintenance on and batch the medical flag fix before reopening.

### Medical flag fix deployed — 2 December 2026
User authorised pushing the pending medical flag changes to the live site. Deployed cd388b3 via Vercel CLI; Ready deployment dpl_7rXo2vjmVoPkMQQn59hkq9R8mmM4. Fourteen focused medical/register-history tests and cloud production build pass. Repeated production maintenance/private-access/security smoke checks pass. Actual signed-in student register visual verification remains for the user. No database records or payment settings changed.
User explicitly declined automatic email recovery: keep the Supabase retry job inactive. Normal immediate confirmations remain enabled; failed sends retained for investigation. This supersedes earlier checklist wording requiring automatic email retry activation before reopening. Maintenance remains enabled; no public reopening authorised.

### Competition register duration tag — pending batch
User requested treating3hours as the default and displaying only the2hour exception. Register client now shows a tag only when competition duration display is enabled and bookedDurationMinutes===120. Label reads2-hour slot, with a small clock icon, restrained lavender background, rounded corners and consistent spacing. Three-hour and missing-duration bookings have no tag. Booking durations/data untouched. Scoped ESLint and TypeScript pass. Local only, not deployed.

### Competition register tag deployed — 2 December 2026
User explicitly authorised deployment. f8dcca1 deployed successfully as dpl_2LX9KE4eDA2MCW7VepRbKQRUbnEk. Cloud build/TypeScript pass; production maintenance/private-access smoke checks pass. Only explicit120-minute competition bookings show polished2-hour slot tag;180-minute/default labels hidden. No booking data changed. Maintenance stays enabled and email retry scheduler remains inactive. Signed-in visual review left to user.

## Revised membership cancellation policy — 3 December 2026 (pending review, NOT deployed)
- User supplied new cancellation wording and explicitly confirmed updating both wording and calculations. Shared lib/membershipPolicy.ts contains exact supplied heading/paragraphs, including the first-month tell-us exception. Replaced public30-day wording in new/add-class terms (both programmes), standalone cancellation-policy page, full/class cancellation review notices, and customer cancellation emails. Other payment/annual-review/holiday terms unchanged. Party and summer-camp custom terms unaffected.
- New requests: paid billing date or following UK calendar day ends at current period end with no further payment; later requests end at following monthly boundary after one more full-price payment. Applies to full subscription and individual class drops. Original billing anchor preserved for31st/leap/short-month boundaries; uses Europe/London calendar days rather than24-hour intervals. Existing scheduled cancellations retain exact agreed dates.
- First-month exception is contact-the-club handling as supplied (Tell us), not unconditional automatic immediate cancellation online; no live subscriptions or staff tools changed for it.
- Versioned new previews and schedule metadata payment-date-v1. Old full previews are rejected if policy version changes; individual fingerprints include version. New individual schedules can end less than30days after request, while legacy schedule validation is retained. Booking/register removal still occurs only at scheduled end. Older code cannot process these new short-notice individual schedules: account for that before any future rollback after deployment/use.
- Holiday investigation: new and add-class flows already share TermsAcceptance and its2026/2027 holiday table. Both programmes require acceptance on additions. Rendered regression checks retain Spring5Apr–18Apr, Summer27Jun–8Aug, Winter21Dec–4Jan. Intro now explicitly mentions holiday dates to make them easier to find. No holiday dates invented/changed.
- Brand investigation: no Eaglegymnastics display literal found in website booking terms. Acceptance sentence now explicitly reads By booking with Eagle Gymnastics Academy, you agree to our terms and conditions. Read-only Stripe account inspection: COMP public name Eagle Gymnastics; REC public name Eagle Gymnanstics and dashboard display Multisports Acadamy. Likely hosted-checkout source, not conclusively matched to client screenshot. Stripe public business names/settings untouched pending identification/review; do not claim hosted Stripe consent wording changed.
- Validation:304 automated tests pass, zero skipped; scoped ESLint/TypeScript and production build pass. Browser screenshots reviewed at1440/390px for standalone policy; no horizontal overflow. Tests cover payment day/day after/later, UK-midnight cutoff, February/leap/month-end, short-notice individual reconciliation, preservation of legacy schedules, email/public copy parity, unchanged other terms and holiday presence across new/add-class terms. No live billing writes, emails or deployment.

### Revised cancellation policy deployed — 3 December 2026
User explicitly authorised protected Production deployment for client review. Deployed962698e as Ready dpl_8o8sLrcc5fLRiLVf7jnAxk2uNGoW (https://eagle-gym-to7j-oe17mt9wd-hazel-watts-projects.vercel.app). Cloud build/TypeScript pass. Live private policy page returns200 with new payment-date wording, first-month tell-us exception, holiday dates and no30-day notice text. Maintenance/private-access/security smoke checks pass on canonical domains; visitors remain blocked. No live billing mutation or financial lifecycle test performed. Existing scheduled cancellation dates untouched. Email retry job remains disabled per user decision; Stripe public business names unchanged. New financial calculations are deployed for new requests; take the documented version/rollback precautions if new schedules are created.

## Public reopening — 3 December 2026
- User explicitly authorised removing maintenance and restoring public access after checks. Read-only consistency check:437 enrolled bookings,6 existing unlinked, zero active locks/pending groups/duplicates/enrolled archived children/orphaned items; existing Supabase maintenance jobs last runs succeeded. Email retry job remains inactive by user choice.
- Genuine LIVE recreational customer.subscription.updated and invoice.paid events returned200 on protected deployment dpl_2LX9KE4eDA2MCW7VepRbKQRUbnEk. Recent400/401 entries correspond to intentional unsigned/unauthorised diagnostics. Older overnight Vercel logs unavailable in attempted query; do not claim a scheduled run was observed.
- Direct authenticated production cancellation recovery check returned HTTP200, ok=true:63competition/322recreational subscriptions checked, complete=true, zero failures, zero cancelled bookings and zero class changes. No payment/subscription cancellation performed by this check.
- Set Production SITE_GATE_ENABLED=false (Sensitive) then deployed reviewed0cb8bec as Ready dpl_8DzQxtRiyqkp3nPwQbTbqNHsxhH8, https://eagle-gym-to7j-ghsquts1z-hazel-watts-projects.vercel.app. No source code changes, main merge, email scheduler activation or Stripe settings changes.
- Public post-deployment checks pass: www/apex homepage200 without password; login, cancellation policy with new wording, timetable, contact, book pages200 without maintenance. Signed-out account/admin/cancellations endpoints401, unauthorised crons401, unsigned webhook400. Website is PUBLIC again. Client/private access gate no longer required.
- Deployment still comes from customer-account-testing via CLI. origin/main is the older pre-release code; do not trigger a main auto-deploy without first aligning it with the reviewed release. Previous protected deployment dpl_8o8sLrcc5fLRiLVf7jnAxk2uNGoW is the closest rollback reference; note it was built with maintenance ON. Preserve billing state/new policy schedules when considering rollback. Real card-dependent end-to-end testing remains outside this no-card check scope.

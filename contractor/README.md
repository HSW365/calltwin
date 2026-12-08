# HSW365 Contractor Operations staging
Separate service. Existing CallTwin production and its MongoDB are untouched. Supabase CallTwin project now has contractor_work_items and contractor_bundle_billing tables with RLS. Owner account is provisioned in Supabase Auth; no public signup. Work queue is manual, not automated. Never put service_role credentials in frontend or GitHub.
## Deploy
Use contractor/render.yaml as custom Blueprint path in Render, on contractor-operations-staging. Set server-side environment variables, provision a test Auth user. Keep ENABLE_TEST_CHECKOUT=false until all configuration is verified. With Stripe sandbox credentials and the explicit test user ID, enable for sandbox only. Configure a signed webhook at /stripe/webhook for customer.subscription.created/updated/deleted. Test setup plus monthly prices, payment failure, cancellation and duplicate sessions; then disable sandbox checkout. Never switch to live keys: this build deliberately refuses them. Production requires a reviewed billing flow, unique checkout reservation, customer portal, service contract and acceptance gates.
## Acceptance gates still open
- Bid sources with licensed access, filters, amendments, deadlines and deduplication.
- PDF/CAD extraction, drawing scale calibration, human-verified takeoffs, cost books and union/prevailing wage rules.
- CallTwin inbound phone/email to authenticated queue adapter and verified call/SMS/email provider credentials.
- Dispatch rules, tech skills, availability, acknowledgment, notification, escalation and safety checks.
- Separate contractor customer payments using connected accounts, invoices and reconciliation; not HSW365 subscription checkout.
- Secure365 endpoint and communications protection, operational monitoring, incident response and recovery.
- Tenant isolation tests with two accounts, signed webhook tests, end-to-end sandbox tests and production readiness review.
## Test
npm --prefix backend install
node --test contractor/smoke.test.js
This smoke test verifies only unconfigured staging behavior; it does not prove provider connectivity.

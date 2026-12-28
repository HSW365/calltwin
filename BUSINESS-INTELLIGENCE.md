# HSW365 Prospect Intelligence — CALLTWIN

Independent first release of the business discovery, audit, demo and proposal workflow. No third-party interface or code copied.

## Run
- Set a strong **HSW365_INTELLIGENCE_TOKEN** using the hosting provider's secret environment settings. Do not commit it. QUEENEE also accepts the existing QUEENEE_ADMIN_TOKEN as a fallback.
- Install the repository's dependencies. Start the existing Express server or run `node intelligence-server.js` as a separate service (Node 20+, Express).
- Open `/business-intelligence` on that Express deployment, enter the configured token, and connect. The static GitHub Pages host alone cannot run these APIs.
- Run `node --test business-intelligence.test.js` to exercise the pure audit/scoring/modeling functions and authorization middleware.

## Capabilities
- Discover up to 30 named local businesses with OpenStreetMap by US city/state and industry or exact business name. Coverage is incomplete; a missing listing field is not proof of a missing website or service. Respect OpenStreetMap attribution and the public Overpass service's usage limits.
- Scan the public HTML of a business website; score ten observable gaps out of 75. This is not a Lighthouse, JavaScript rendering, full SEO or call performance audit.
- Save prospects in the current dashboard session, export/import a JSON file between QUEENEE and CALLTWIN, rank saved leads by observed audit score, audit up to five listed websites sequentially, and open the selected listing in OpenStreetMap.
- Calculate a hypothetical gross revenue opportunity from user-entered inquiry volume, missed proportion, recovery rate, close rate and average sale. No assumed or measured revenue is provided automatically.
- Produce a clearly labeled scripted receptionist conversation, play it with browser text-to-speech, and prepare a private proposal for review, export, print, or creation of a local email draft. Nothing is sent automatically.
- Existing production checkout, phone routes and scheduling behavior are not modified.

## Deployment and next integrations
- The standalone server is an alternative if the existing backend is not available. Configure host HTTPS, a strong owner token, rate limits and access controls before exposing it.
- Directory and website network tests require a deployed network-enabled environment; public network availability was not verified here.
- Live voice agent configuration/number provisioning, live calendar booking, authenticated demo sharing, actual transcripts/reviews, embedded multi-pin map visualization, client provisioning, persistent shared CRM and a scheduled lead pipeline are future integrations; this release does not simulate completed actions or purchase numbers.
- Existing QUEENEE GitHub Pages frontend uses a separate Supabase API; the module requires an Express deployment, or a subsequent migration to the active Supabase backend. CALLTWIN's current server imports routes/services that were not found by repository file lookup, so the independent server avoids touching that phone stack.

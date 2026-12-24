# Public hosting guide

## Choose the scope

The supplied Render settings start a small public directory. Students can search, compare, look up a college, read source information and follow an application link without creating a SkillBridge account. They complete the application on AICTE or the employer's site. An external site can require its own login, location, eligibility checks or documents. A click does not prove receipt.

In this mode there are no SkillBridge profiles, portfolios, sessions, server-side tracking, assessments, campus applications or staff endpoints. The server does not connect to MongoDB. Searches of the institution directory reach the service. Consider hosting access logs and retention before inviting visitors. Do not invite students to submit personal details to this pilot.

## Free public pilot on Render

[Render Free](https://render.com/docs/free) is intended for trials. It can sleep after 15 idle minutes and lose local files. A cold visit can take about a minute to wake the service, followed by source checks. Free hours, traffic and build limits apply. High outbound traffic can lead to suspension. Choose paid always-on hosting with monitoring and appropriate support for ongoing student use.

1. Review the local changes and the source terms for the intended use. Check the diff for secrets and student records. Keep local databases, private keys and .env files out of Git. Have the owner commit and push the reviewed code to the deployment branch.
2. In [Render Web Services](https://render.com/docs/web-services) choose **New → Web Service → Public Git Repository**. For a public repo enter [the repository URL](https://github.com/ritesh691/SkillBridge). Use the repo root containing package.json and the updated main branch. A public repository URL supports manual deployments without granting access to a GitHub account. If private, arrange owner-approved access first.
3. Choose an available service name, **Node**, **Free**, build command `npm ci --omit=dev`, start command `npm start` and health check path `/healthz`. Disable automatic deployments. Enter the environment below. Render provides PORT. Use [render.yaml](render.yaml) as a configuration reference or as an alternative Blueprint if the owner chooses to authorize that integration. Manual setup does not import the file.
4. After the owner initiates deployment, copy the exact HTTPS URL Render assigns. No subdomain is reserved by the project. Check it in a signed-out browser before sharing. A static GitHub Pages deployment cannot run this Express API.

| Variable | Pilot value |
| --- | --- |
| NODE_VERSION | 24.18.1 (tested locally, review Node 24 patches before release) |
| NODE_ENV | production |
| HOST | 0.0.0.0 |
| TRUST_PROXY | 1 |
| PUBLIC_LISTINGS_ONLY | true |
| AUTO_SYNC | true |
| SYNC_PROFILE | pilot |

No Mongo URI, session key or other secret is required for this route. Never run setup, db, seed, demo or staff in a build or start command. Use a host with one trusted TLS termination proxy that overwrites forwarded headers and blocks direct access to the backend. Verify forwarded protocol and client IP handling in the actual hosting environment. [Express proxy guidance](https://expressjs.com/en/guide/behind-proxies.html)

## What to verify before sharing

- Check `/healthz` for HTTP 200. This only confirms the process is serving, including while it checks sources. Use `/readyz` over HTTPS for a recent internship page check. A 503 during startup or a source outage is expected. Do not configure it as a host restart probe.
- Check `/api/dashboard` for publicOnly true, demo false, no user, and current internships with original links. Try both layouts on mobile. Verify at least one exact role, employer and deadline on the original site without submitting an application. If a site blocks access from the hosting region, check host logs and provider terms. Do not substitute fictional listings or bypass access restrictions.
- Confirm that registration, login, logs and local application writes are unavailable in the public pilot. Never share a student account for testing.
- The service starts with an empty in-memory feed and ignores the Git snapshot. On cold starts the first checked groups appear while other sources are still loading. The pilot runs two source groups at a time. Per refresh it checks up to 40 role pages from the first six employer boards, 180 from the other boards, 320 AICTE records after screening the catalogue, 80 Amazon roles and 75 Marriott roles (up to four search pages per keyword). These are request limits. Counts vary with eligibility, source access, duplicate removal and successful checks. The full profile keeps the wider searches for larger hosts.
- While awake the server checks every 15 minutes whether it needs to refresh. It discards evidence after 12 hours or earlier at a known deadline. A completed failed refresh clears unconfirmed records. An empty feed retries on the next interval. There is no background refresh while asleep. Each instance maintains its own feed. Browser refresh reads the current feed. The public service never trusts the checked-in JSON as a fallback.
- A page check or an Apply button cannot establish a remaining seat count. AICTE's advertised openings and last checked status can change between checks. If all sources fail, the page provides a direct AICTE catalogue link.

### Browser preferences

In public-only mode, visitors can select skills, see estimated overlap and learning suggestions, save listings and record external applications in the browser. These records are self-reported and visible to anyone using that browser profile. Clearing site data removes them. They are never uploaded into an account. The desktop feed reads only the anonymous `/api/public-feed` endpoint, including when hosted accounts are enabled.

## Full service with accounts

Keep the public pilot until the owner is ready to handle student records. For a full deployment use a single always-on Node service behind HTTPS, PUBLIC_LISTINGS_ONLY=false, AUTO_SYNC=true and the desired SYNC_PROFILE. Set PUBLIC_ORIGIN to the exact HTTPS origin without a path or trailing slash. The Render service URL is a fallback. For a custom domain, direct all users to the configured origin. There is no production demo mode.

- Supply a unique high-entropy SESSION_SECRET of at least 32 characters and MONGODB_URI only through the host's private environment settings. The full deployment configuration expects an authenticated TLS Atlas SRV URI with an explicit, dedicated production database such as skillbridge_production. Use a database user limited to that database. Never reuse a demo, local or test database. [Atlas Free limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/) include storage and transfer caps. Plan backups, restoration and upgrades before storing student data.
- Restrict the [Atlas IP access list](https://www.mongodb.com/docs/atlas/security/ip-access-list/) to the actual [hosting egress ranges](https://render.com/docs/outbound-ip-addresses). Shared ranges include other services. Avoid worldwide database access. Confirm TLS, session cookie flags, origin checks, login, logout and recovery procedures using authorized test data on staging.
- Verify employer authorization and officer identity before provisioning staff. Run staff provisioning only in a private interactive operator terminal with the full deployment settings and approved database access. Do not run it on Render or send its output to logs. Recruiter setup checks that the named employer has a recently verified listing. Direct applications are private MongoDB records visible to the assigned SkillBridge recruiter. They do not reach an external applicant tracking system. A student recording an external application creates a private self-report. Recruiter decisions and officer statistics cover direct applications only.
- Email ownership and college enrollment are currently self-reported. The app has no automatic employer verification, email verification, self-service password recovery or retention workflow. Arrange verification, privacy notices and consent, support, deletion, backup, abuse monitoring and audit processes before enabling real accounts. Rate limits are per process. Revisit session and abuse controls before scaling.
- Roll back by switching to the reviewed public-only configuration, removing private environment values from that service and redeploying. Preserve the protected database for the owner's retention and recovery process. Never reseed it.

## Local checks

Use an existing Node 24 installation and project dependencies. With the local test MongoDB running on loopback port 27018, `npm test` runs the suite against isolated temporary databases. `node --test test/production.test.js` checks production guards, the public API, health and source failure without network access to external providers or a database. Run tests only in a local test environment. These checks cannot verify hosting quotas, real proxy behavior or acceptance by an employer.

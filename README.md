# SkillBridge

SkillBridge is a local academia–industry portal inspired by SIH26044. The normal app starts signed out with a clean database. Select **Register** to create a student account, find your institution by name, abbreviation, district, available PIN or AISHE code, select a search result, then complete your skills profile. Guest browsing shows no sample identity or fabricated scores.

## Hosting a public pilot

See [the deployment guide](DEPLOYMENT.md) and [Render configuration](render.yaml). The public-only pilot fetches fresh internship links at startup. Students apply on the original employer or AICTE site. It disables SkillBridge accounts, database writes and local application tracking. The following local instructions run the full app. The fictional demo is separate.

## Run locally

Use Node.js 24 LTS with npm. Open two terminals **in the SkillBridge folder** containing package.json. These commands work in PowerShell. On macOS or Linux use `npm` instead of `npm.cmd`.

**Terminal 1** installs the exact dependencies, creates a local .env with a random session secret if absent and starts MongoDB.

```powershell
npm.cmd ci
npm.cmd run setup
npm.cmd run db
```

Wait for `Local MongoDB listening`. Leave this terminal running. The database helper launches a real MongoDB 8.0.12 process on 127.0.0.1 port 27018 and keeps WiredTiger data under .data/db between runs. A fresh copy downloads the MongoDB archive from MongoDB on first use. The Windows download can be about 749 MB. Set `MONGOMS_SYSTEM_BINARY` in .env to an existing mongod executable to skip the download. The prepared workspace already has a local binary configured. The source ZIP excludes binaries, dependencies, secrets and database contents.

**Terminal 2** starts the normal portal. With the default settings, Explore reads the same external roles as the [public SkillBridge dashboard](https://skillbridge-ritesh691.onrender.com/?view=dashboard).

```powershell
npm.cmd start
```

Open [SkillBridge](http://127.0.0.1:3000). On later starts, just run `npm.cmd run db` and `npm.cmd start` in separate terminals. Stop each with Ctrl+C. If already running, use the open app and skip startup. If a port is occupied, check for an existing instance first.

**Existing database option** — Run `npm.cmd ci` and `npm.cmd run setup`, then set `MONGODB_URI` in .env to a dedicated development database. Skip the database helper for the app. Run the sync and start commands. Use a database without demo accounts. The earlier local database named skillbridge is preserved separately. The new default is skillbridge_live. Integration tests always use the default local database helper.

### Environment

| Variable | Purpose |
| --- | --- |
| HOST, PORT | Defaults to 127.0.0.1 and 3000 |
| MONGODB_URI | Database for the full app. Seeding targets the separate local demo database only. |
| SESSION_SECRET | At least 32 characters. The setup script generates a random value. |
| PUBLIC_LISTINGS_ONLY | Set true for an external-only directory without sessions or MongoDB. Requires AUTO_SYNC=true. |
| SYNC_PROFILE | Hosted feed selection of pilot or full. See DEPLOYMENT.md. |
| AUTO_SYNC | Keep true for the shared feed. The desktop server checks the public revision before returning listings. |
| DESKTOP_FEED | Default shared. Set to local to run independent source checks and use data/openings.json. This setting has no effect on production or demo servers. |
| NODE_ENV | Set to production only behind HTTPS. Production uses Secure cookies and disables demo mode. |
| TRUST_PROXY | Set to 1 only behind one trusted reverse proxy that controls forwarded headers |

Keep .env private. Local MongoDB uses loopback without database authentication. Anyone with local access to the database could read records. Before deploying publicly, configure authenticated storage, HTTPS, verified email and enrollment checks, access auditing and data retention. An institution selection is self-reported.

## Find a college when applying

Select **Employer site**, **AICTE portal** or **View details** to see **College or university**. Signed-in students see their saved campus. In the education section of an employer form, **School location** may refer to the college campus. Check what the field asks for, then copy the institution name and college location separately. The location uses the directory district, state and country. A district can differ from a city. The PIN is shown separately when known. The employer controls its dropdown and may not include every college.

Use **Find your institution** or **Look up a different college** to search by name, abbreviation, district, PIN or AISHE code. **Browse all** opens the directory in pages of 20. Select a category to narrow the results. External lookup does not change the saved profile or send it to an employer. For direct SkillBridge applications, review the saved institution before applying and use **Edit profile** to make corrections.

Registration and profile editing use the same directory. Private colleges include private aided and unaided records. Government colleges include central, state and local-body records. Other colleges include university-managed colleges and records without a management classification. Universities and standalone institutes have separate filters. The [AISHE data mirror](https://github.com/arpitagarwala/indian-institutions-data) is a snapshot and may have omissions. To rebuild category metadata, run `node scripts/build-institution-types.js path/to/all_institutions.json` with the corresponding source snapshot. See `data/INSTITUTIONS-LICENSE.txt`.

## Find a job by location

For external applications, select **Employer site** or **AICTE portal** on a listing or open **View details**. Under **Your current location**, type at least two letters, choose your own city and country, then select **Copy**. Open the employer page, paste the text and select a matching suggestion if prompted. The job location can differ from your home city. The helper is optional. Employer sites control their own fields, validation and submission.

Suggestions use a static file loaded on first search. SkillBridge does not transmit or store the typed location. Only clicking Copy writes it to your device clipboard. If copying is blocked, the text is selected for manual copying. Searches accept free text for missing places.

The place directory adapts the [GeoNames gazetteer](https://download.geonames.org/export/dump/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It combines and deduplicates ASCII city, administrative region and country names. This is a snapshot and does not include every town. To rebuild, place `cities15000.txt` (extracted from `cities15000.zip`), `admin1CodesASCII.txt` and `countryInfo.txt` together and run `node scripts/build-places.js path/to/folder`.

In Explore, type a city or country in the main search, or use **Filters → Location** to combine it with a company, job title, minimum match or work mode. Try `India`, `Noida` or `Bengaluru, India`. Bangalore and Bengaluru return the same city. Suggestions come from open listings. Clear the field to include every location.

Choose **Add another location** by the active filters to keep your first city while entering another. An opening can match any chosen location, any selected opportunity type and any selected mode. Counts respect the other filters, including minimum match. Leave work modes unchecked to see all modes. **Not specified** includes only roles with no confirmed mode.

Select **Remote** or search for **remote jobs**, **WFH** or **work from home**. Indian city searches include remote roles listed nationwide and roles listed for the whole state when the city can be mapped unambiguously. A remote job tied to a specific city keeps that location. The city directory helps with search and does not guarantee eligibility. Check the employer's location requirements before applying. If a combination returns no results, the Remote-only option clears the location, keyword, skill, match and source filters while keeping the selected opportunity type.

Recruiters can search by job location in **Postings**, **Applicants** and the **New posting** selector for their approved employer. The applicant filter uses the job location, not the student's residential address. Live imports currently cover India. Each importer selects Indian openings, so SkillBridge can display India even when the listing only includes a city. Employer application forms are operated separately.

## Public listing checks

The desktop server makes anonymous HTTPS reads of the public dashboard and its revision. It sends no local account data. It keeps the original check times and removes expired records. If the site cannot be reached it clears the shared list until a successful retry. Compare Explore with the same filters on both screens after the refresh finishes. Local match scores, campus actions, history and private accounts stay local.

The file-based refresh and 24-hour fallback below apply only to independent desktop mode (`DESKTOP_FEED=local`). Hosted and shared feeds keep a 12-hour cutoff. See [hosting behavior](DEPLOYMENT.md).

### Seats and source status

Open a listing in Explore or compare opportunities. **Advertised openings** comes from the AICTE catalogue and its matching detail record. Both must report a verified, open listing. The importer requires matching IDs, organisation, company ID, title, dates that pass the existing filters and a confirmed role page. It displays a count only for equal positive integers within the existing 100-opening limit. The detail check time is shown in IST. These are published positions. None of the integrated sources supplies a reliable remaining-seat counter. Application logs, saved roles and search result totals never enter this calculation.

**Open at last check** requires AICTE's explicit isOpen flag. Other boards, Amazon and Marriott have page checks only. A matching title, published flag or Apply button leaves application status unknown. The source link opens the original role. Campus application controls describe the local posting and require a recent matching source check. Demo roles have no external seat data.

- The evidence expires after 12 hours or sooner at a known deadline. Old snapshots without matching evidence show an unknown status. With AUTO_SYNC enabled the server checks at startup and hourly, triggering a sync when the feed is empty or evidence has expired. Run **npm.cmd run sync** to request a new public snapshot manually. Refreshing the browser reads the last snapshot.
- A completed sync removes closed or rejected pages. A partial sync keeps only confirmed results. If all checks fail, previously checked links can remain for up to 24 hours, with no open claim or seat count. A failed attempt never advances the successful check time. Locally saved history is preserved.
- While visible, a tab checks the snapshot revision every minute and on return. A changed or unreachable snapshot invalidates displayed evidence. An idle Explore view reloads a changed snapshot automatically. With a dialog open, close it to update the list. The browser also expires evidence by time. A role can close between checks or during a sync. Confirm availability on the original site before applying.

### Sources and scheduling

On the normal portal, openings come from employer career pages and the [AICTE National Internship Portal](https://internship.aicte-india.org/internships). Use **Apply through** to filter by destination. For direct employer links the sync checks an approved HTTPS host, a title match and an application marker or published flag on the page. These checks do not establish that the employer will accept a particular application. Always check the original page before applying. Auto-sync attempts a refresh after 12 hours while the server runs. If no board returns data, the last snapshot can remain visible for up to 24 hours from its checks.

Direct recruiting is available to staff accounts provisioned for the matching employer. The recruiter attaches an opening from that employer’s current feed and adds the campus deadline, description and requirements. The original title, company, type, location and source link come from the feed. New direct applications require an active source. An attached posting appears once. Historical records are retained. Fictional roles can be created in the separate local demo for the viva.

## Data and privacy

- The searchable directory has 71,473 distinct AISHE codes. The original 71,464 entries and nine additional entries in the local index use the [Indian institutions data mirror](https://github.com/arpitagarwala/indian-institutions-data). See `data/INSTITUTIONS-LICENSE.txt`. This local snapshot may omit new institutions. Directory inclusion does not establish affiliation, accreditation or endorsement. Searches stay on the local server. Select **Show more colleges** to see further results.
- The AISHE code identifies the institution. A separate six-digit PIN is available for 4,926 entries. The [RKGIT main campus](https://rkgit.edu.in/contactus/) is C-46385 with PIN 201017. The [College of Pharmacy](https://www.pharmacy.rkgit.edu.in/contact) and [RKGITM](https://www.rkgitm.ac.in/contact/) have separate entries. The app preserves stored institution labels for existing student and officer accounts.
- Campus-specific sources in `data/campuses.json` take priority. Other PINs come from institution names or addresses and matching [I-STEM records](https://www.istem.gov.in/rd-infrastructure-map/data/get_all_institute/), checked against a [postal directory snapshot](https://github.com/userAman16/IndiaStateCityPincodeDict). A district match is a consistency check and cannot verify every campus. Unavailable or ambiguous records get no inferred PIN. The profile identifies the source when available.
- The packaged index requires no network calls. To rebuild it, run `node scripts/index-campuses.js <all_institutions.json> <postal-data.json> <istem.json>` with local copies of the mirror's unified dataset, the postal snapshot's data.json and the public I-STEM JSON. Only aliases, selected PINs, source labels and additional institution labels are included in the generated index. The generator excludes individual contacts.
- `scripts/sync.js` reads public listings from selected employer boards using [Lever](https://github.com/lever/postings-api), [SmartRecruiters](https://developers.smartrecruiters.com/docs/posting-api), [Greenhouse](https://developers.greenhouse.io/job-board.html) and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api). Counts change with employer activity and feed availability. Feed requests contain no user information. Each external card links to the original posting. SkillBridge does not represent the employers.
- `scripts/partners.js` checks Indian openings from [Amazon Jobs](https://www.amazon.jobs/en/search?country=IND) and [Marriott Careers](https://careers.marriott.com/jobs?filter%5Bcountry%5D%5B0%5D=India). Amazon checks the job ID, title, application control and basic qualifications. Marriott checks Indian location metadata, exact posting URL, title and application control. Non-intern Marriott roles must explicitly mention no experience or less than a year of related experience.
- For AICTE, including TULIP, the catalogue and detail record must both report an open, verified posting. The importer matches the ID, organisation and title, checks the public page identity, and screens dates, bulk posts, course titles and fee or deposit language. It counts each listing once regardless of seats. A date-only deadline is treated as the end of that day in India. The portal verification flag is supplied by the source. SkillBridge cannot independently certify an employer, the final terms or ongoing availability. Check eligibility, stipend conditions and closing time at the source. Never pay to apply.
- SmartRecruiters imports cover up to ten pages of 100 Indian roles per board and use the workplace tag on the listing where present. The Ashby importer uses the city from the employer’s job address if provided. For listings without a known deadline, the importer skips posts older than 365 days.
- The feed includes internships, graduate jobs, apprenticeships and trainee roles. Early-career filters use job titles, experience tags and text checks. Read the source for actual eligibility, qualifications, work mode, deadline and current availability. Duplicate employer/title/location combinations are collapsed. Listings with an expired known deadline or a page check at least 24 hours old are hidden. Use `npm.cmd run sync` to refresh manually. A network error can leave a recent snapshot visible until it expires.
- **Employer site** and **AICTE portal** lead to external application pages. Keywords extracted from the description estimate overlap with saved skills. They may include optional skills. Recording an external application creates a private, self-reported entry in My applications. It sends nothing to employers and does not affect placement counts. If an employer removes a listing, its bookmark drops out of the active results. Recorded history stays available.
- **SkillBridge** applications go to the posting recruiter, who can review the applicant's contact information, education, portfolio, skills and assessment. College staff receive aggregate statistics for direct applications only. Public registration always creates a student.

## Provision staff locally

Only a trusted operator with database access should run these commands, after verifying each staff member. Verify the recruiter’s authority to accept applications and supply their exact company name as shown on the board. Use the correct AISHE code for the placement officer. The CLI prints a randomly generated password once. Keep it private.

```powershell
npm.cmd run staff -- recruiter "Full name" "work-email@example.org" "Approved employer name"
npm.cmd run staff -- officer "Full name" "office@example.org" "U-0306"
```

## Separate viva demo

With the local database running, start the optional fictional demo in a separate terminal. The seed command targets only `skillbridge_demo` on local port 27018. It never seeds the normal app. The demo uses its own cookie, database and port. It has a visible demo notice and no employer feed. All demo people and postings are fictional. Institute names are directory references only.

```powershell
npm.cmd run seed
npm.cmd run demo
```

Visit [the isolated demo](http://127.0.0.1:3001) and use **Sign in** with the credentials below. The shared demo password is `BridgeDemo!42`. These logins are unavailable on port 3000. Select the avatar to sign out.

| Account | Email | Scope |
| --- | --- | --- |
| Student | student@skillbridge.test | Aarav Shah at IIT Bombay, with JavaScript, Node.js and MongoDB |
| Recruiter | recruiter@skillbridge.test | Nisha Roy, owner of Backend Developer Intern |
| Placement officer | officer@skillbridge.test | IIT Bombay |
| Second placement officer | officer2@skillbridge.test | IIT Madras |
| Second recruiter | recruiter2@skillbridge.test | Rohan Jain, owner of the AYUSH internship |
| Other students | meera@skillbridge.test, dev@skillbridge.test, tanya@skillbridge.test, kabir@skillbridge.test | The first two are at IIT Bombay and the others at IIT Madras |

Public registration is limited to students. The seed command uses stable IDs and upserts the same demo records. It refreshes seeded fields, passwords, posting deadlines and open flags, and inserts missing sample applications. It preserves existing applications, their decisions and newly created postings. For a fresh walkthrough use a new role title or a new development database name.

## Student profile and assessment

Registration opens **My profile** with the signed-in student's saved name, email and institution. **Edit profile** adds graduation year, degree, portfolio links and self-reported skills. Saving returns to the private summary. Passwords are never displayed.

From **My profile** or **Build Skills**, open the assessment instructions. Each student gets **one attempt lasting 30 minutes** from the moment you start. The countdown turns red during the final five minutes. The timer continues after **Save & exit**, a refresh or sign-out. Previously untimed drafts get their 30 minutes on first resume.

All three sections are available from the start. Use **Easy**, **Medium** and **Hard** beside the timer to switch in any order, even with unanswered questions. Each button shows the number answered out of ten. Finishing a section opens the next unfinished one automatically. Returning to a section keeps its answers and the original deadline. On resume, the first unanswered question opens. You can review and change any answer before submitting.

The server requires all 30 answers for manual submission. The confirmation dialog opens after the last answer. **Keep reviewing** keeps the current attempt active. **Confirm submission** stops the countdown and saves a fixed **Time taken** in minutes and seconds. The server calculates this from the original deadline, counting time spent away from the page. Results and earlier attempts show the recorded duration. Older manual submissions without timing data show “Not recorded”. At zero, the server automatically submits the saved answers even if the browser is closed. Incorrect and unanswered questions earn zero marks. There is no negative marking. Both manual submission and timeout use one attempt. The deadline is stored in MongoDB. The server rejects late changes, checks expired attempts every five seconds and catches up after restarts.

| Section | Questions | Marks each | Maximum |
| --- | ---: | ---: | ---: |
| Easy | 10 | 1 | 10 |
| Medium | 10 | 1.5 | 15 |
| Hard | 10 | 2.5 | 25 |
| Total | 30 | | 50 |

A score of **20/50 or higher** passes. Each student can start the test once. The latest score appears on the profile and in Build Skills. The student can review previous attempts, including marks by section and skill. Earlier six-question quiz results are separate and consume no attempts. Neither the result nor the pass threshold affects eligibility to apply.

Submitting manually or reaching the deadline permanently closes the attempt. The server blocks a new start after submission. Existing scores remain available, and a test already in progress keeps its original deadline. There is no reset action or reset endpoint.

`assessment.js` reads the server-only `questions.txt` bank. Each block of 30 covers one difficulty and includes three distinct questions for each of ten skills. The test draws one random question per skill per section and shuffles options. Keep the bank stable during active tests. MongoDB stores a single in-progress paper per student. A conditional update consumes the attempt token and saves the graded result together. Closing a tab, signing out or resuming cannot draw a fresh set or reset the limit.

## Viva walkthrough

1. Sign in as the **recruiter** and select **New posting**. Create “API Integration Intern” at Cedar Labs. Choose Internship and Remote, enter a description and a future deadline, select JavaScript, Node.js, MongoDB and Git, then publish. Show the Edit button. Leave the role open.
2. Sign out and sign in as the **student**. Search for Cedar Labs, open **View details** and explain the 75% score. Git is missing and the Git essentials lesson is available. Select **Apply now**. The application history starts at Applied and includes a timestamp. Reopening the role shows history in place of an application button.
3. Sign in as the **placement officer** and note the current shortlist count. On fresh data it is 1. The new application counts towards internships and the Git gap.
4. Sign in as the first **recruiter**, find the posting and open **Applicants**. Select **Shortlist** for Aarav. The remaining decisions are Select and Reject.
5. Return to the **student** account and open **My applications**. Both Applied and Shortlisted appear in the timeline. Return to the **placement officer** account. Shortlisted has increased by one and Applied has decreased by one. Overall applications are unchanged. Sign in as the second officer to see the other college's totals.
6. For additional features, open the student's avatar and **My profile & assessment**. Edit the degree, year, skills or portfolio links. Open the instructions, start a test, answer a question, then save and resume. Submit all 30 answers to inspect marks by section and skill. Search for AYUSH to see the public health internship. Use **Learning** as a recruiter to publish a resource for a catalog skill.

## Architecture and rules

- `server.js` serves both the public directory and the JSON API. `GET /api/dashboard` returns role-specific data. The frontend uses hash URLs, native forms, dialogs and fetch. Search, filters and ordering operate on the returned postings. No frontend build or external CDN is required.
- `models.js` holds the Mongoose models, shared skill catalog, match function and transition table. `scripts/seed.js` supplies two institutions, five students, two recruiters, two officers, ten postings including an expired example, seven resources and eight applications.
- Passwords use bcrypt with cost 12. Express regenerates the session ID at login. MongoDB stores sessions. HttpOnly, SameSite=Lax cookies expire after eight hours. JSON writes require a custom same-origin request header. Login and registration attempts are rate-limited. The client never chooses staff roles or posting owners.
- The match is `Math.round(100 * matchedRequiredSkills / requiredSkills)`. Skill names must come from the catalog and repeated choices are removed. Only current self-reported skills count. Questionnaire answers are graded on the server and stored separately. Guests see no match percentage. Profiles without skills can apply directly. A match score never blocks an application.
- The API checks the owner for posting changes and applicant decisions. It checks open state and the deadline through 23:59:59.999 UTC on the selected date. A unique MongoDB index on student and post prevents duplicate applications. Status changes use a conditional update that appends a timestamp in the same operation. Applied can become Shortlisted or Rejected. Shortlisted can become Selected or Rejected. Selected and Rejected are final.
- Officer reports use the signed-in officer's institution. Counts reflect current student membership, current application stages and the types of postings applied to. Each missing skill counts unique students across their applications. The calculation uses current profile skills and posting requirements. Selected counts offers by application. An enrollment verification process and historical snapshots would be needed for audited reporting.

## Verify

With the local database helper running, run this in a separate terminal.

```powershell
npm.cmd test
```

The Node test runner starts Express on free loopback ports and uses separate randomly named local test databases for demo and normal mode. It drops only these temporary databases. Normal-mode tests cover sign-up, directory lookup, account isolation, profile matching and external bookmarks and logs when fresh listings exist. The suite checks the 75% match, Git learning resource, duplicate rejection through HTTP and MongoDB, timestamped decisions, direct rejection, expired and closed roles, recruiter ownership, institution boundaries, student-only registration, profiles, assessment isolation and logout. Assessment tests cover 30 unique questions per paper from the 90-question bank, concurrent starts, saving and resuming, invalid answers, scoring at 19, 20 and 50 marks, out-of-order section access, replay prevention, deadlines, automatic scoring of partial attempts and the limit after signing in again. It does not modify the demo database.

## Future scope

Faculty internships, mentorship and collaborative research are future extensions. The present workflow covers student internships and entry-level placements.


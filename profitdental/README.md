# ProfitDental

One place for a dental practice to market itself, follow up with the right patients, watch the
competition, and hire. Written for a dentist, not a marketer: every screen says what to do and why.

| Screen | What it does |
|---|---|
| **Today** | The three most valuable things to do this week, a local marketing tip, what is coming up |
| **Create** | Social posts, short videos, newsletters and print pieces (postcard, flyer, door hanger, poster). Checks each piece against dental advertising rules, then publishes or hands you the text to paste |
| **Patients** | Who to contact and why, worked out from bookings and treatment history: overdue cleanings, unscheduled treatment, unused insurance benefits, missing-tooth follow-ups and more, each with a ready message. Production by month |
| **Competitors** | How you compare with nearby practices, and the angles only you can claim |
| **What patients want** | Which services local patients look for, and which you should offer or promote |
| **Grow** | Mass-marketing playbooks with costs, local events, and introductions to other dentists and specialists |
| **Team & pay** | What to pay each role in your area, how to hire, and a job post written for you |
| **Settings** | Your practice, patient import, and what is connected |

It runs out of the box on a made-up sample practice so you can look around before adding your own.

## Run it

Needs Node 20 or later.

```bash
cd profitdental
npm run setup      # installs api/ and web/
npm run build      # builds the screens
npm start          # http://localhost:3002
```

For development, run `npm --prefix api run dev` and `npm --prefix web run dev` (http://localhost:5175).

```bash
npm test           # type check + 46 tests (2 need an emulator and are skipped without one)
```

## Your own data

**Settings → Your practice** takes about five minutes. **Settings → Your patients** takes CSV exports
from your practice software (Dentrix, Eaglesoft, Open Dental and others):

| File | Columns |
|---|---|
| Patient list (required) | `patient_id, first_name, last_name, date_of_birth, phone, email, insurance, benefit_max, benefit_remaining, member_plan, do_not_contact` |
| Completed treatment | `patient_id, date, code, fee` (one row per procedure, CDT codes) |
| Treatment plans | `patient_id, code, fee, proposed_on, status` |
| Future appointments | `patient_id, date, type` |

Competitors, patient demand and events start as **fictional sample data**, marked "Sample" on screen.
Replace them by hand, or switch on AI research (below).

## Where data is kept

### Google Cloud Spanner: the system of record

Without any settings the practice is kept in a JSON file (`api/.data/store.json`, or
`PROFITDENTAL_DATA_DIR`). To keep it in Spanner instead:

```bash
export GOOGLE_CLOUD_PROJECT=my-project
export SPANNER_INSTANCE=my-instance
export PROFITDENTAL_SPANNER_DATABASE=profitdental     # or SPANNER_DATABASE
npm run spanner:apply -- --create-database             # creates the 12 Pd* tables; safe to re-run
npm start
```

- Sign-in is Application Default Credentials (`gcloud auth application-default login`, or the
  service account of the machine). The account needs `roles/spanner.databaseUser`, and
  `roles/spanner.databaseAdmin` to run `spanner:apply`.
- The instance is never created for you: it is what costs money.
- Every table is keyed by `OrgId` first (`PROFITDENTAL_ORG_ID`, default `default`), so several
  practices can share one database without seeing each other.
- **If Spanner is configured but cannot be reached, the server refuses to start** rather than quietly
  writing somewhere else. If it can be reached but the tables are not applied yet, the app runs on the
  local file and moves to Spanner by itself once they are.
- A save that Spanner refuses is answered with an error (HTTP 503) and retried with the next save.
- Several servers can share one practice: each notices the others' changes within about 10 seconds.
- Patient tables hold protected health information. Use them on Google Cloud only under a Business
  Associate Agreement with Google.

### Google BigQuery: the reporting copy

```bash
export PROFITDENTAL_BQ_DATASET=profitdental
export PROFITDENTAL_BQ_LOCATION=US                     # optional, default US
```

The account needs `roles/bigquery.dataEditor` and `roles/bigquery.jobUser`. The dataset is created if
missing. Six tables (`pd_<org>_visits`, `_patients`, `_plans`, `_appointments`, `_content`,
`_outreach`) are reloaded whole shortly after anything changes, and on demand from Settings.

**No names, phone numbers, emails or dates of birth go to BigQuery.** Patients appear as a one-way key
and a birth year. The "Production by month" chart is then counted in BigQuery and checked against the
app's own count; if BigQuery is down the app carries on and counts it itself.

### Emulators

`SPANNER_EMULATOR_HOST` and `BIGQUERY_EMULATOR_HOST` are honoured. With the Spanner emulator running
(`gcloud emulators spanner start`), `npm run spanner:apply` creates the instance and database too, and
`npm test` runs the two emulator tests instead of skipping them.

## Optional connections

| Setting | What it switches on |
|---|---|
| `ANTHROPIC_API_KEY` (or `ant auth login`) | AI writing in your practice's voice, and live research of competitors, patient demand, events and pay. `PROFITDENTAL_MODEL` picks the model (default `claude-opus-5-5`); `PROFITDENTAL_AI=off` forces it off |
| `META_PAGE_ID`, `META_PAGE_TOKEN` | Post pictures straight to your Facebook Page |
| `META_IG_USER_ID`, `META_PAGE_TOKEN`, `PUBLIC_BASE_URL` | Post pictures straight to Instagram (Instagram fetches the picture from `PUBLIC_BASE_URL`) |
| `PORT`, `HOST` | Where the server listens (default `3002`, all interfaces) |

Without them everything still works: drafts come from the built-in topic library, and publishing is
"copy the text, open the app, paste".

**Patient records are never put into an AI prompt.** The AI sees only counts and totals (for example
"112 patients overdue for a cleaning"), never a name or a chart.

When AI is on, requests enable the server-side refusal fallback, so a request the main model declines
may be answered by another Claude model.

## What it does not do (yet)

- Direct publishing is Facebook and Instagram pictures only. Google Business Profile, TikTok, Nextdoor,
  LinkedIn, X and YouTube Shorts are copy-and-paste, each with text cut to that channel's length.
- Videos are silent slide-style clips recorded in the browser (MP4 or WebM); you upload them yourself.
- Newsletters are downloaded or copied as HTML for your email tool; the app does not send email.
- Messages to patients are written for you to copy; the app does not send texts or emails to patients.
- There is no sign-in. Run it on a private network or put your own login in front of it.
- Pay figures are U.S. Bureau of Labor Statistics national medians (May 2024) for dentists, hygienists
  and dental assistants, adjusted for your area's cost of living. Front desk and office manager have no
  built-in figure; AI research fills them in.
  Sources: [dentists](https://bls.gov/ooh/healthcare/dentists.htm),
  [hygienists](https://www.bls.gov/OOH/healthcare/dental-hygienists.htm),
  [dental assistants](https://www.bls.gov/ooh/healthcare/dental-assistants.htm).

## How it is put together

```
api/   Fastify + TypeScript
  src/lib/        revenue, market, grow, team, content, publish: plain functions, no AI needed
  src/lib/ai.ts   optional Claude calls (structured output, web search)
  src/lib/spanner-store.ts, spanner-json.ts   Spanner storage
  src/lib/warehouse.ts                        BigQuery reporting copy
  src/store.ts    in-memory state, written through to Spanner or the file
  spanner-schema.sql, scripts/spanner-apply.ts
web/   React + Vite + Tailwind
```

The Spanner and BigQuery layers follow the p360intel platform's patterns
(`functions/invoice-matching/spanner-store.js`, `functions/spanner-json.js`,
`functions/price-validation/bigquery.js`): the same environment variables, tenant key first in every
primary key, a JSON column carrying the whole record beside typed columns, number-safe JSON writes,
and a BigQuery adapter that loads whole tables. The content pipeline (draft → compliance check →
approve → publish) follows its marketing module.

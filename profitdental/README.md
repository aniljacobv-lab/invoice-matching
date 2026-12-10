# ProfitDental

One place for a dental practice to market itself, follow up with the right patients, watch the
competition, and hire. Written for a dentist, not a marketer: every screen says what to do and why.

| Screen | What it does |
|---|---|
| **Today** | The three most valuable things to do this week, a local marketing tip, what is coming up |
| **Your agents** | Nine agents watch the practice and prepare. One ranked list of decisions, each with its reason; you approve, change or say not now, and each agent learns from the answer. See below |
| **Profit plan** | Where the next open chair-hour and the next dollar should go: what to fill, what to promote, what to hold, and whether to add staff time. See below |
| **Practice map** | Your rooms as a map: front desk, dentist's rooms, hygiene rooms, spare room, imaging, lab, sterilization. Each shows how full its chairs are, its machines and what is kept there. A twelve-week forecast of chair hours and of each kind of work; when each supply runs out, when to order and how much; what each supplier will cost; machines that are down or due a service. See below |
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
npm test           # type check + 94 tests (2 need an emulator and are skipped without one)
```

## The Profit plan: what the other tools do not do

The established tools each own one slice. Dental Intelligence reports on the practice (scorecards,
morning huddle, follow-ups, an AI assistant that answers questions about your data). RevenueWell sends
campaigns and reminders. Birdeye manages reviews, listings and social. Each now also sells an AI
receptionist. None of them, in what they publish, sets those slices against each other to answer the
question a dentist has on a Monday morning: *I have this much open time, these patients waiting, this
market and this team. What do I do first, what do I stop paying to promote, and do I hire?*

The Profit plan answers it from four things the app already holds:

1. **Open chair time.** Your appointment book for the next four weeks against the days each chair is
   staffed, separately for the dentist, hygiene, and a spare room an assistant can use.
2. **What an hour in the chair leaves.** For each kind of work: your own average fee, less lab and
   supplies, less the pay of the team member in the room, per hour the chair is held. Ranked, because the
   biggest fee is often not the best hour.
3. **Who is waiting.** The lists on the Patients page, turned into hours of work at the share who say yes.
4. **The market and local pay.** What local patients want, how many nearby practices offer it, and what
   a hygienist or an associate costs where you are.

From those it gives:

- **A fill order.** Open time goes to the waiting work that leaves the most per hour, until the time runs out.
- **Promote / keep steady / hold.** Outside promotion is recommended only for time your own waiting
  patients would not fill, and held for any chair that cannot seat the patients it already has.
- **Add time or fill first.** When a chair is full with patients waiting, what one more day a week costs
  in local pay, what it brings in, and how many weeks the waiting patients alone would fill it.

Team & pay takes its hiring verdict from the same appointment book, and when AI writing is on it is told
which services have room, so it does not write promotions for a chair that is full.

How long each kind of work holds a chair, and its lab-and-supply cost, **start as planning figures, not
from your records**. "Use my own figures" on the plan replaces them. The result is what is left after
lab, supplies and team pay. It is not net profit: rent, the front desk and the dentist's own pay are not
taken off.

**What "not in the market" rests on.** A search of vendor pages, directories and trade press in December
2026, not a hands-on trial of each product. It found analytics with production per hour (Dental
Intelligence, NexHealth), reactivation lists ranked by production (Dental Intelligence, Weave), one
older product that matched open chair time to the most productive appointments (MMG Fusion ChairFill,
launched 2017), and agencies that throttle ads when a schedule fills. It found no product that ranks
work by profit per chair-hour, ties promotion to the open time left after waiting patients are seated,
and costs a hiring decision from the same appointment book with local pay. A product may exist that the
search missed.

Sources: [Dental Intelligence analytics](https://www.dentalintel.com/analytics),
[Dental Intelligence Explorer and AI Receptionist](https://dentalintel.com/blog-posts/theyre-finally-here-meet-explorer-and-ai-receptionist),
[RevenueWell](https://revenuewell.com/),
[Birdeye for dental](https://birdeye.com/blog/dental-practice-marketing/),
[NexHealth Insights](https://www.nexhealth.com/features/insights),
[Weave analytics](https://www.getweave.com/dental-practice-analytics/),
[MMG Fusion ChairFill](https://www.dentaltown.com/news/details/10313/mmg-fusion-launches-chairfill-module-at-ada).

## Your own data

**Settings → Your practice** takes about five minutes. **Settings → Your practice software** connects
the system the office already runs:

| System | How it connects | What you need |
|---|---|---|
| **Open Dental** | Its own REST API: patients, two years of completed work, planned treatment, the schedule ahead. Read in the background, then again every 24 hours (`OPENDENTAL_SYNC_HOURS`) | `OPENDENTAL_DEVELOPER_KEY` and `OPENDENTAL_CUSTOMER_KEY` on the server. If Open Dental only answers inside the office (the Local API on port 30222), run the office bridge instead |
| **Dentrix** (installed in the office) | It has no web API. ProfitDental reads its report exports, chosen by hand in Settings or sent on a schedule by the office bridge | Four CSV exports: patient list, completed procedures, unscheduled treatment plans, appointment list. Direct database access exists only under Henry Schein One's Dentrix Developer Program agreement |
| **Dentrix Ascend** | Its Power Reporting CSV exports, chosen by hand in Settings | The same four lists. A live connection needs the Dentrix Ascend API, which is given only to approved partners and is not published; nothing in ProfitDental calls it |
| Any other | The same four CSV exports | |

Exports are read whatever the columns are called ("Chart #", "Patient Name" as "Last, First", "Birth
Date", "ADA Code", US dates, title lines above the header, commas, tabs or semicolons). After each read
the screen lists which column it took for what, and what it could not use, so you can check it.

**The office bridge** is a small program for one office computer (`api/src/bridge.ts`, run with
`npm run bridge`). It reads Open Dental's Local API, or picks up the newest exports saved in one folder,
and sends them to your ProfitDental address. It is refused unless `PROFITDENTAL_BRIDGE_TOKEN` is set on
the server and it sends the same value; it sends only over https and prints counts, never a patient.
Setup is in [DEPLOY.md](DEPLOY.md).

None of these connections has been run against a real Open Dental, Dentrix or Dentrix Ascend system:
they are built from the vendors' published field names and tested against stand-ins. Check the first
counts against your own software. None of the three gives supply or equipment lists through an API, so
the shelf and machines on the Practice map are entered in the app.

The four lists, in ProfitDental's own column names:

| File | Columns |
|---|---|
| Patient list (required) | `patient_id, first_name, last_name, date_of_birth, phone, email, insurance, benefit_max, benefit_remaining, member_plan, do_not_contact` |
| Completed treatment | `patient_id, date, code, fee` (one row per procedure, CDT codes) |
| Treatment plans | `patient_id, code, fee, proposed_on, status` |
| Future appointments | `patient_id, date, type`. The Profit plan's open chair time comes from this file: a type containing "hygiene", "cleaning", "recall" or "prophy" is hygiene time, anything else the dentist's |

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
npm run spanner:apply -- --create-database             # creates the 13 Pd* tables; safe to re-run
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

## The Practice map and the forecast

- **Rooms.** Tiles for the front desk, dentist's rooms, hygiene rooms, spare room, imaging, lab and
  sterilization, counted from your own numbers of dentists, hygienists and treatment rooms. Each shows
  how booked its chairs are for four weeks, its machines, what is kept there, and whether anything in it
  needs a hand.
- **Demand, twelve weeks ahead.** For each chair: hours already booked, and hours expected by the time
  the week arrives, against the hours it is staffed for. Expected work is the pace of your own completed
  procedures (60% the last 13 weeks, 40% the last 52), nudged by your own seasons once there are two
  years of history, and never below what is already booked. The same method is run on the last eight
  weeks, where the answer is known, and the page says how far off it was. It is a pace forecast, not a
  prediction of any one patient.
- **Supplies.** Each supply has a count on the shelf, a minimum, a pack size and cost, a supplier, a
  delivery time, and how many are used per visit or per kind of work. From the forecast the page works
  out when the shelf runs out, the last day to order so the delivery lands in time, how many packs
  cover six weeks, and the fees at risk if it is already late.
- **Suppliers.** One order per supplier for today, the next date to order by, and expected spend for
  the next three months, lab fees included.
- **Machines.** Not working, service overdue, service due, or in service, with the visits and fees in
  the next four weeks that depend on each.
- **The Supply agent** turns these into decisions on Your agents: one order per supplier, a repair, a
  service to book. On "exceptions only" an order is checked against your dollar limit by its cost.
- The machines, counts and suppliers start as a made-up sample. "Ordered" records that you ordered;
  ProfitDental does not send orders to a supplier.

## Your agents

The capabilities of the Centauri agent on the P360 platform, brought to a dental practice.

- **Nine seats.** Schedule, Patients, Marketing, Competitors, Demand, Community, Team and Supply each watch one
  part of the practice; the Practice Chief sets their suggestions against each other.
- **One list.** Every suggestion is ranked by what it is worth, how soon it is due, how sure the agent
  is, whether it serves a priority you set, and how often you have taken that agent's suggestions. Each
  says why it sits where it does.
- **Disagreements are shown, not hidden.** When one agent wants more of something on a chair another
  agent says is full, both suggestions say so and you decide them together.
- **You decide.** Approve, approve with a change, or not now with a reason. Mark work done and whether
  it worked. An undo is kept as an undo; nothing is erased.
- **It learns.** After three answers an agent's suggestions move up or down with how often you take
  them, and a step that did not work comes back to you instead of being repeated.
- **You set how much each agent does alone**, in five stages from "Shadow" to "Exceptions only", with a
  dollar limit and a confidence floor. Hiring, and anything two agents disagree about, always comes to
  you.
- **Ask your agents** a question in plain words, answered from the practice's totals by the first
  connected AI model, or by every connected model side by side.
- **The record is kept twice** when `CENTAURI_URL` is set: in the practice's own database, and as facts
  in your Centauri database (when it was decided, when it was recorded).
- **Claude can ask too.** With `PROFITDENTAL_MCP_TOKEN` set, `/mcp` is a read-only connector: the
  decisions waiting, the plan, the record, the local market. Totals only, never a patient.

## Optional connections

| Setting | What it switches on |
|---|---|
| `ANTHROPIC_API_KEY` (or `ant auth login`) | AI writing in your practice's voice, and live research of competitors, patient demand, events and pay, with Claude. `PROFITDENTAL_MODEL` picks the model (default `claude-opus-5-5`); `PROFITDENTAL_AI=off` forces all AI off |
| `OPENAI_KEY`, `GEMINI_KEY`, `GROK_KEY`, `META_KEY`, `KIMI_KEY`, `GLM_KEY` | The other frontier models: GPT, Gemini, Grok, Meta Muse, Kimi, GLM. Any, all or none. The first connected model answers; if it fails or is out of credit the next one does, and the app says who answered. Each provider's newest model is found from its own listing and tested before use. `PROFITDENTAL_AI_ORDER=gemini,anthropic` sets the order. Research uses only the ones that can search the web (Claude, GPT, Gemini, Grok) |
| `CENTAURI_URL`, `CENTAURI_TOKEN` | Also write each answer you give an agent to your Centauri database |
| `PROFITDENTAL_MCP_TOKEN` | Open the read-only connector for Claude and other assistants at `/mcp` |
| `OPENDENTAL_DEVELOPER_KEY`, `OPENDENTAL_CUSTOMER_KEY` | Read the patient book from Open Dental's API. `OPENDENTAL_API_URL` for an address other than api.opendental.com, `OPENDENTAL_SYNC_HOURS` (default 24, 0 for by hand only), `OPENDENTAL_PACE_MS` (default 1100 between requests; 5100 on Open Dental's free tier), `OPENDENTAL_HISTORY_MONTHS` (default 24) |
| `PROFITDENTAL_BRIDGE_TOKEN` | Accept the office bridge (16 characters or more) |
| `PROFITDENTAL_AUTH=firebase`, `FIREBASE_PROJECT_ID`, `FIREBASE_WEB_API_KEY`, `PROFITDENTAL_ALLOWED_EMAILS` | Google sign-in: only the listed Google addresses (or `@domain`) get in, checked on the server for every request |
| `META_PAGE_ID`, `META_PAGE_TOKEN` | Post pictures straight to your Facebook Page |
| `META_IG_USER_ID`, `META_PAGE_TOKEN`, `PUBLIC_BASE_URL` | Post pictures straight to Instagram (Instagram fetches the picture from `PUBLIC_BASE_URL`) |
| `PORT`, `HOST` | Where the server listens (default `3002`, all interfaces) |

Without them everything still works: drafts come from the built-in topic library, and publishing is
"copy the text, open the app, paste".

**Patient records are never put into an AI prompt, whichever model answers.** A model sees only counts
and totals (for example "112 patients overdue for a cleaning"), never a name or a chart. The same holds
for the Centauri ledger and the connector.

With Claude, requests enable the server-side refusal fallback, so a request the main model declines may
be answered by another Claude model.

To put it on the internet, see [DEPLOY.md](DEPLOY.md): one button in GitHub Actions hosts it on Google
Cloud the way the Centauri agent is hosted.

## What it does not do (yet)

- Direct publishing is Facebook and Instagram pictures only. Google Business Profile, TikTok, Nextdoor,
  LinkedIn, X and YouTube Shorts are copy-and-paste, each with text cut to that channel's length.
- Videos are silent slide-style clips recorded in the browser (MP4 or WebM); you upload them yourself.
- Newsletters are downloaded or copied as HTML for your email tool; the app does not send email.
- Messages to patients are written for you to copy; the app does not send texts or emails to patients.
- Sign-in is off unless it is set up (see Optional connections). On your own computer that is fine; on
  Cloud Run the app refuses every request until sign-in is chosen.
- The agents prepare and keep the to-do list. They do not send a message, publish a post or book a
  patient by themselves, at any stage.
- No model key, Centauri database, Google project or dental practice system was available where this
  was built, so those connections are covered by tests with stand-ins and have not been run live.
- Dentrix Ascend's API and Dentrix's database are open only to signed partners, so those two connect
  through report exports. Supplies and machines are entered by hand: no practice system offers them.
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
  src/lib/plan.ts the Profit plan: chair time, profit per chair-hour, fill order, promote/hold, staffing
  src/lib/floor.ts    the Practice map: rooms, 12-week demand forecast, supplies, suppliers, machines
  src/lib/pms.ts      Open Dental's API, and Dentrix / Dentrix Ascend report exports
  src/bridge.ts       the office bridge: sends Open Dental's Local API or a folder of exports
  src/lib/agents.ts   the nine seats: one ranked list, disagreements, learning, how much each does alone
  src/lib/ai.ts       optional AI calls: Claude through the Anthropic SDK, the others through models.ts
  src/lib/models.ts   GPT, Gemini, Grok, Meta, Kimi, GLM: newest model picked and tested, fallback
  src/lib/centauri.ts the agents' record as facts in Centauri
  src/lib/auth.ts     Google sign-in (Firebase ID tokens checked on the server)
  src/lib/mcp.ts      the read-only connector for assistants
  src/lib/spanner-store.ts, spanner-json.ts   Spanner storage
  src/lib/warehouse.ts                        BigQuery reporting copy
  src/store.ts    in-memory state, written through to Spanner or the file
  spanner-schema.sql, scripts/spanner-apply.ts
web/   React + Vite + Tailwind
firebase.json, .firebaserc, Dockerfile, DEPLOY.md        hosting on Google Cloud
../.github/workflows/profitdental-gcp.yml               the one-button deploy
```

The Spanner and BigQuery layers follow the p360intel platform's patterns
(`functions/invoice-matching/spanner-store.js`, `functions/spanner-json.js`,
`functions/price-validation/bigquery.js`): the same environment variables, tenant key first in every
primary key, a JSON column carrying the whole record beside typed columns, number-safe JSON writes,
and a BigQuery adapter that loads whole tables. The content pipeline (draft → compliance check →
approve → publish) follows its marketing module. The agents follow `functions/agent-core.js` and
`agent-learning.js`; the model ladder follows `agent-tier.js`, `model-picker.js` and
`agentEnsemble.js`; the ledger client follows `centauri-client.js`; the connector follows
`roxi-mcp.js`; sign-in follows `sign-in-policy.js`.

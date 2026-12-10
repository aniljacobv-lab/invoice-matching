# Hosting ProfitDental on Google Cloud

There are two ways. **Way A** is how the Centauri agent is hosted: one button in GitHub Actions, the
screens on Firebase Hosting, Google sign-in in front. **Way B** is the same server set up by hand with
`gcloud`, for when you want to see every step or keep it off Firebase.

```
                       ┌─ Firebase Hosting  <site>.web.app   (the screens)
browser ─ Google ──────┤
          sign-in      └─ /api  /mcp  /media ─▶ Cloud Run "profitdental" ─▶ Spanner   (the records, incl. patients)
                                                        │                ─▶ BigQuery  (reporting copy, no patient names)
                                                        ├─▶ Claude, GPT, Gemini, Grok, Meta, Kimi, GLM  (totals only)
                                                        └─▶ Centauri  (the agents' record: totals only)
```

**What has and has not been tried.** The server, the sign-in check, the model ladder, the ledger client
and the connector are covered by tests that run on every deploy, with stand-ins for Google, the model
providers and Centauri. The container's build and start steps were run by hand. **Nothing here has been
run against a real Google Cloud or Firebase project, a real model key, a live Centauri, or a real Open
Dental, Dentrix or Dentrix Ascend system**, and the
workflow in Way A has never been run: its scripts were syntax-checked and its settings files generated
with stand-in values. Command and flag names were checked against `gcloud` 570's own help text. Treat
the first run as a first run.

## Way A: one button, like the Centauri agent

The workflow is `.github/workflows/profitdental-gcp.yml`. GitHub only shows a "Run workflow" button for
workflows on the default branch, so **merge the pull request first**.

1. **The deploy account.** The workflow signs in with the repository secret
   `FIREBASE_SERVICE_ACCOUNT_P360`, the same JSON key the Centauri agent's workflows use. This repository
   does not have it yet: copy the secret over (Settings → Secrets and variables → Actions → New
   repository secret). That account needs, in the project: Cloud Run Admin, Cloud Build Editor, Artifact
   Registry Admin, Service Account User, Service Account Admin, Project IAM Admin, Spanner Database
   Admin, Secret Manager Admin, Firebase Hosting Admin and Service Usage Admin. Where it lacks one, the
   run says which step failed; the roles for the app's own account can also be granted by hand (step 4
   of Way B).
2. **Optional secrets**, any or none: `ANTHROPIC_API_KEY`, `OPENAI_KEY`, `GEMINI_KEY`, `GROK_KEY`,
   `META_KEY`, `KIMI_KEY`, `GLM_KEY` (one per AI model), `CENTAURI_URL` and `CENTAURI_TOKEN` (the agents'
   ledger), `PROFITDENTAL_MCP_TOKEN` (the connector; left out, the run makes one), `OPENDENTAL_DEVELOPER_KEY` and
   `OPENDENTAL_CUSTOMER_KEY` (Open Dental), `PROFITDENTAL_BRIDGE_TOKEN` (the office bridge), `FIREBASE_WEB_API_KEY`
   (left out, the run reads it from the project's first Firebase web app), and `META_PAGE_ID`,
   `META_PAGE_TOKEN`, `META_IG_USER_ID` for posting. The run copies keys into Secret Manager; none is
   printed.
3. **Run it.** Actions → "ProfitDental on Google Cloud" → Run workflow. Fill in who may sign in
   (`you@gmail.com, @yourpractice.com`). The defaults put it in project `p360-landed-cost` at
   `https://profitdental-agentic.web.app`, in the project's only Spanner instance. If the project has
   none, create one first (step 3 of Way B) or name it in the form.
4. **Once, by hand.** Firebase console → Authentication → Settings → Authorized domains → add
   `profitdental-agentic.web.app` (and the Cloud Run address, if you will use that too). Google sign-in
   refuses an address that is not on that list. The run's summary repeats this with your site name.
5. **Open the address** in the run summary and sign in.

Things to know about this way:

- Firebase Hosting can only pass requests to a Cloud Run service that is open to the internet, so the
  service is deployed open and **the app's own sign-in is the lock**: every `/api` request is checked on
  the server (a Google account, a verified email, on your list). With sign-in not configured the server
  refuses every request rather than run open.
- Firebase Hosting cuts any request off at 60 seconds. Live web research by an AI model can take longer.
  If a research button times out, open the app at the Cloud Run address in the run summary instead (add
  it to Authorized domains too); the server allows five minutes there.
- Pictures uploaded in the app are kept on the container's disk, which does not outlive a restart.

## Way B: by hand with gcloud

## Before you start

- A Google Cloud project with billing turned on, and you as its Owner.
- **Real patient data:** accept Google's Business Associate Agreement for the project first (Console →
  IAM & Admin → Compliance / your account's HIPAA BAA page) and check that Cloud Run, Spanner, BigQuery
  and Secret Manager are on Google's covered-products list. Until then, use the built-in sample practice.
- A terminal with `gcloud`, `git` and Node 20+. **Cloud Shell** (the `>_` button in the Google Cloud
  console) has all three and is already signed in as you.
- The code. Until the pull request is merged it lives on the branch `claude/wizardly-feynman-7ro9ok`.

The numbered steps below are Way B.

## 1. Get the code and set your names

```bash
git clone https://github.com/aniljacobv-lab/invoice-matching.git
```

```bash
cd invoice-matching && git checkout claude/wizardly-feynman-7ro9ok && cd profitdental
```

Set these once per terminal; every later command uses them. Change the first line to your project id.

```bash
export PROJECT_ID=my-project-id
export REGION=us-central1
export SPANNER_INSTANCE=profitdental
export PROFITDENTAL_SPANNER_DATABASE=profitdental
export GOOGLE_CLOUD_PROJECT=$PROJECT_ID
export SA=profitdental-run@$PROJECT_ID.iam.gserviceaccount.com
gcloud config set project $PROJECT_ID
```

## 2. Turn on the services

```bash
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com spanner.googleapis.com bigquery.googleapis.com secretmanager.googleapis.com iap.googleapis.com
```

## 3. Create the Spanner instance and the tables

The instance is the part that costs money, so the app never creates it for you. Pick one:

**Free trial** (90 days, one per project, then it must be upgraded or it is removed):

```bash
gcloud spanner instances create $SPANNER_INSTANCE --config=regional-$REGION --description="ProfitDental" --instance-type=free-instance
```

**Paid, smallest size** (billed every hour whether used or not; see the Spanner pricing page):

```bash
gcloud spanner instances create $SPANNER_INSTANCE --config=regional-$REGION --description="ProfitDental" --edition=STANDARD --processing-units=100
```

Then create the database and its 13 `Pd*` tables. This runs as you, from the `profitdental` folder,
and is safe to run again:

```bash
npm --prefix api ci
```

```bash
npm run spanner:apply -- --create-database
```

It should end with `applied 13 of 13 tables to profitdental/profitdental: …`.

## 4. Create the account the app runs as

```bash
gcloud iam service-accounts create profitdental-run --display-name="ProfitDental (Cloud Run)"
```

```bash
for ROLE in roles/spanner.databaseUser roles/bigquery.dataEditor roles/bigquery.jobUser; do gcloud projects add-iam-policy-binding $PROJECT_ID --member=serviceAccount:$SA --role=$ROLE --condition=None; done
```

That is all it gets: read and write the database, and load and query the reporting copy.

## 5. Deploy

Run from the `profitdental` folder. Cloud Build builds the `Dockerfile` here; the first time, say yes
when it offers to create an Artifact Registry repository.

```bash
gcloud run deploy profitdental --source . --region $REGION --service-account $SA --no-allow-unauthenticated --no-cpu-throttling --min-instances=1 --max-instances=1 --memory=1Gi --set-env-vars=GOOGLE_CLOUD_PROJECT=$PROJECT_ID,SPANNER_INSTANCE=$SPANNER_INSTANCE,PROFITDENTAL_SPANNER_DATABASE=$PROFITDENTAL_SPANNER_DATABASE,PROFITDENTAL_BQ_DATASET=profitdental,PROFITDENTAL_BQ_LOCATION=US
```

Why each flag is there:

| Flag | Reason |
|---|---|
| `--no-allow-unauthenticated` | Google refuses anyone you have not let in before the request reaches the app (step 6, options A and B). To use the app's own Google sign-in instead, see step 6, option C. On Cloud Run the app refuses every request until one of the two is chosen: add `PROFITDENTAL_AUTH=off` to the variables here when Google guards it as in options A and B. |
| `--no-cpu-throttling` | The reporting copy is sent to BigQuery about 20 seconds *after* a change. Without this, Cloud Run pauses the app between requests and that never runs. |
| `--min-instances=1` | Keeps it awake so the first click of the day is not slow. Costs a small always-on charge; drop it to save money. |
| `--max-instances=1` | The app keeps a working copy in memory. A second copy would lag the first by up to 10 seconds. One practice does not need two. |
| `--set-env-vars` | Tells the app where Spanner and BigQuery are. The BigQuery dataset is created on first start. |

Leave Spanner out and the app still starts, but on a file inside the container, which is thrown away at
every restart. **If you see your changes vanish, this is why.**

## 6. Let people in (and nobody else)

### Option A: Google sign-in in front of the app (Identity-Aware Proxy)

People open the normal web address, sign in with Google, and only the accounts you list get through.

```bash
gcloud run services update profitdental --region $REGION --iap
```

```bash
gcloud run services add-iam-policy-binding profitdental --region $REGION --member=serviceAccount:service-$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')@gcp-sa-iap.iam.gserviceaccount.com --role=roles/run.invoker
```

Then once per person (their Google account email):

```bash
gcloud iap web add-iam-policy-binding --resource-type=cloud-run --service=profitdental --region=$REGION --member=user:dentist@example.com --role=roles/iap.httpsResourceAccessor
```

The address to open:

```bash
gcloud run services describe profitdental --region $REGION --format='value(status.url)'
```

Two things I could not confirm from here: Google's page says turning IAP on directly for Cloud Run may
need the project to belong to a Google Workspace / Cloud **organization**, and that the second command
may first need `gcloud beta services identity create --service=iap.googleapis.com`. If `--iap` is
refused on a personal (no-organization) project, use option B.

### Option B: a private tunnel from your own computer

Nothing is exposed; the app is reachable only through `gcloud` signed in as you. Good for trying it
out, or for one person.

```bash
gcloud run services proxy profitdental --region $REGION --port=8080
```

Then open `http://localhost:8080`. To let a colleague do the same, give their account
`roles/run.invoker` on the service with `gcloud run services add-iam-policy-binding`.

### Option C: the app's own Google sign-in (what Way A uses)

The app checks a Firebase sign-in itself, so it can sit behind Firebase Hosting or be opened directly.
It needs a Firebase project (the same Google Cloud project is fine) with Google enabled under
Authentication → Sign-in method, and the app's address under Authentication → Settings → Authorized
domains. The web key is in Firebase console → Project settings → Your apps.

```bash
gcloud run services update profitdental --region $REGION --allow-unauthenticated --update-env-vars="^|^PROFITDENTAL_AUTH=firebase|FIREBASE_PROJECT_ID=$PROJECT_ID|FIREBASE_WEB_API_KEY=your-web-key|PROFITDENTAL_ALLOWED_EMAILS=dentist@example.com,@yourpractice.com"
```

Only Google accounts with a verified email on `PROFITDENTAL_ALLOWED_EMAILS` get in; `@yourpractice.com`
admits everyone at that domain; an empty list admits nobody.

## 7. Check it worked

1. Open the app → **Settings**. "Database (Spanner)" should say **Connected** and "Reporting
   (BigQuery)" should say **Connected** with a "Last loaded" time.
2. Change something small (the practice name), then deploy a new revision or restart. It should still
   be there.
3. In the console, BigQuery → dataset `profitdental` should hold six `pd_default_*` tables.

## 8. Optional keys

Keys go in Secret Manager, never in `--set-env-vars` (those are shown in plain text in the console).
The command waits for you to paste the key, then press Enter and Ctrl-D:

```bash
gcloud secrets create anthropic-api-key --replication-policy=automatic --data-file=-
```

```bash
gcloud secrets add-iam-policy-binding anthropic-api-key --member=serviceAccount:$SA --role=roles/secretmanager.secretAccessor
```

```bash
gcloud run services update profitdental --region $REGION --update-secrets=ANTHROPIC_API_KEY=anthropic-api-key:latest
```

| What | Settings | Notes |
|---|---|---|
| AI writing and research | secret `ANTHROPIC_API_KEY` for Claude, and any of `OPENAI_KEY`, `GEMINI_KEY`, `GROK_KEY`, `META_KEY`, `KIMI_KEY`, `GLM_KEY` | Without any, the app writes from its built-in templates. The first connected model answers and the next takes over if it cannot; `PROFITDENTAL_AI_ORDER=gemini,anthropic` changes the order. Each provider's newest model is found and tested by itself. Patient records are never sent to any of them; only totals are. |
| The agents' ledger | env `CENTAURI_URL`, secret `CENTAURI_TOKEN` | Each answer you give an agent is also written to your Centauri database. Totals only. The record is kept in Spanner either way. |
| Connector for Claude | secret `PROFITDENTAL_MCP_TOKEN` | Opens `/mcp` to assistants that send the token: in Claude, add a custom connector with the address `https://your-address/mcp/<token>`. Read-only, totals only. Not reachable while Google guards the service (options A and B). |
| Open Dental | secrets `OPENDENTAL_DEVELOPER_KEY`, `OPENDENTAL_CUSTOMER_KEY`; env `OPENDENTAL_API_URL` only for an address other than api.opendental.com | Settings → Your practice software → "Read from Open Dental now". The first read can take several minutes; it then repeats every 24 hours (`OPENDENTAL_SYNC_HOURS`). Way A keeps one instance always on, which the repeat needs. |
| The office bridge | secret `PROFITDENTAL_BRIDGE_TOKEN` (any long random value, 16 characters or more) | Lets one office computer send Dentrix exports, or Open Dental's Local API, to `/api/pms/push`. See "The office bridge" below. |
| Facebook posting | env `META_PAGE_ID`, secret `META_PAGE_TOKEN` | |
| Instagram posting | also env `META_IG_USER_ID` and `PUBLIC_BASE_URL` | Instagram fetches the picture from a public web address. An app kept private as above cannot serve it, so direct Instagram posting will fail; use "download and post by hand" until there is a separate public place for pictures. |

## The office bridge (Dentrix, or Open Dental's Local API)

Use it when the practice software only answers inside the office. On one office computer that stays on:

1. Install Node.js 20 or newer, and copy the `profitdental/api` folder onto it.
2. In that folder:

```bash
npm ci
```

3. Set a long random value as `PROFITDENTAL_BRIDGE_TOKEN` on the server (Way A: the repository secret of
   that name, then run the workflow again), and give the bridge the same value.
4. For **Dentrix** or **Dentrix Ascend**: save the four exports as `.csv` in one folder, with these words
   in the file names: "patient", "procedure" (or "production"), "plan" (or "unscheduled"), "appointment"
   (or "schedule"). Then, on Windows PowerShell:

```powershell
$env:PROFITDENTAL_URL="https://your-site.web.app"; $env:PROFITDENTAL_BRIDGE_TOKEN="the-same-value"; $env:BRIDGE_SOURCE="folder"; $env:BRIDGE_SYSTEM="dentrix"; $env:BRIDGE_FOLDER="C:\ProfitDental\exports"; $env:BRIDGE_EVERY_MINUTES="720"; npm run bridge
```

5. For **Open Dental's Local API** (Open Dental's API Service must be running on that computer):

```powershell
$env:PROFITDENTAL_URL="https://your-site.web.app"; $env:PROFITDENTAL_BRIDGE_TOKEN="the-same-value"; $env:BRIDGE_SOURCE="opendental"; $env:OPENDENTAL_DEVELOPER_KEY="your-developer-key"; $env:OPENDENTAL_CUSTOMER_KEY="your-customer-key"; $env:BRIDGE_EVERY_MINUTES="720"; npm run bridge
```

It prints one line each time, with counts only. Leave `BRIDGE_EVERY_MINUTES` out to send once and stop.
What it sends is patient records: it refuses any address that is not https. Through Firebase Hosting a
request may take at most 60 seconds, which is enough for a few tens of thousands of rows.

## Updating

Pull the new code, run step 3's `npm run spanner:apply` again (it adds only tables that are missing),
then run the deploy command from step 5 again.

## If something goes wrong

| What you see | What it means |
|---|---|
| The revision fails to start, log says Spanner cannot be reached | Deliberate: the app will not start on a throwaway file when Spanner is configured. Check the three Spanner variables and the service account's `roles/spanner.databaseUser`. |
| Settings shows Database "Not ready" | The tables are missing. Run step 3's `npm run spanner:apply -- --create-database`; the app moves over by itself. |
| Settings shows BigQuery "Not reachable" | The service account lacks `roles/bigquery.dataEditor` or `roles/bigquery.jobUser`, or the dataset exists in a different location from `PROFITDENTAL_BQ_LOCATION`. The app keeps working without it. |
| `gcloud run deploy --source` fails on permissions | On newer projects the build runs as the Compute Engine default service account; give it `roles/run.builder` as the error message suggests. |
| "Forbidden" in the browser | Working as intended for anyone not added in step 6. |

Logs:

```bash
gcloud run services logs read profitdental --region $REGION --limit=50
```

## What it costs, roughly

Spanner is the main charge once the free trial ends (the instance bills hourly even when idle). Cloud
Run with one always-on small instance, BigQuery at this size, Secret Manager and Cloud Build are small
next to it. Check current prices before choosing the paid instance.

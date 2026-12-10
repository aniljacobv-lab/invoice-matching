# Hosting ProfitDental on Google Cloud

One Cloud Run service runs the whole app (screens and API on one port). It keeps its records in
Spanner and a reporting copy in BigQuery, and signs in to both as its own service account, so there
are no key files to manage.

```
browser ── Google sign-in ──▶ Cloud Run "profitdental" ──▶ Spanner   (the records, incl. patients)
                                       │
                                       └──────────────▶ BigQuery  (reporting copy, no patient names)
```

**What has and has not been tried.** The container's build and start steps were run by hand and the
result served the app on port 8080; the image itself was not built with Docker, and nothing here has
been run against a real Google Cloud project. Command and flag names were checked against
`gcloud` 570's own help text. Treat the first run as a first run.

## Before you start

- A Google Cloud project with billing turned on, and you as its Owner.
- **Real patient data:** accept Google's Business Associate Agreement for the project first (Console →
  IAM & Admin → Compliance / your account's HIPAA BAA page) and check that Cloud Run, Spanner, BigQuery
  and Secret Manager are on Google's covered-products list. Until then, use the built-in sample practice.
- A terminal with `gcloud`, `git` and Node 20+. **Cloud Shell** (the `>_` button in the Google Cloud
  console) has all three and is already signed in as you.
- The code. Until the pull request is merged it lives on the branch `claude/wizardly-feynman-7ro9ok`.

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

Then create the database and its 12 `Pd*` tables. This runs as you, from the `profitdental` folder,
and is safe to run again:

```bash
npm --prefix api ci
```

```bash
npm run spanner:apply -- --create-database
```

It should end with `applied 12 of 12 tables to profitdental/profitdental: …`.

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
| `--no-allow-unauthenticated` | **The app has no sign-in of its own.** Anyone who can reach it can read the patient lists. Never deploy it open. |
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
| AI writing | secret `ANTHROPIC_API_KEY` | Without it the app writes from its built-in templates. Patient records are never sent; only totals are. |
| Facebook posting | env `META_PAGE_ID`, secret `META_PAGE_TOKEN` | |
| Instagram posting | also env `META_IG_USER_ID` and `PUBLIC_BASE_URL` | Instagram fetches the picture from a public web address. An app kept private as above cannot serve it, so direct Instagram posting will fail; use "download and post by hand" until there is a separate public place for pictures. |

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

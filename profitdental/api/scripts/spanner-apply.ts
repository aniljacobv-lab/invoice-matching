// Applies spanner-schema.sql to the configured database: only the tables it does not have yet,
// so it is safe to run again after every upgrade.
//
//   npm run spanner:apply                        the database must exist
//   npm run spanner:apply -- --create-database   creates the database first when it is missing
//
// On the emulator (SPANNER_EMULATOR_HOST) the instance and the database are created as needed.
// On Google Cloud the instance is never created here: it is what costs money, and is yours to size.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Spanner } from '@google-cloud/spanner';
import { ddlStatements } from '../src/lib/spanner-store.js';

const env = process.env; const instanceId = env.SPANNER_INSTANCE, databaseId = env.PROFITDENTAL_SPANNER_DATABASE || env.SPANNER_DATABASE;
if (!instanceId || !databaseId) { console.error('Set SPANNER_INSTANCE and PROFITDENTAL_SPANNER_DATABASE (or SPANNER_DATABASE) first.'); process.exit(2); }
const projectId = env.GOOGLE_CLOUD_PROJECT || env.GCLOUD_PROJECT; const emulator = !!env.SPANNER_EMULATOR_HOST; const create = emulator || process.argv.includes('--create-database');
const spanner = new Spanner(projectId ? { projectId } : {}); const instance = spanner.instance(instanceId); const database = instance.database(databaseId);
const all = ddlStatements(readFileSync(fileURLToPath(new URL('../spanner-schema.sql', import.meta.url)), 'utf8'));
const tableOf = (ddl: string) => /^CREATE TABLE\s+(\w+)/i.exec(ddl)?.[1] ?? '';

try {
  if (emulator && !(await instance.exists())[0]) { const [, op] = await spanner.createInstance(instanceId, { config: 'emulator-config', nodes: 1, displayName: instanceId }); await op.promise(); console.log(`instance ${instanceId} created on the emulator`); }
  if (!(await database.exists())[0]) {
    if (!create) { console.error(`Database ${databaseId} does not exist on instance ${instanceId}. Create it, or run again with --create-database.`); process.exit(1); }
    const [, op] = await instance.createDatabase(databaseId); await op.promise(); console.log(`database ${databaseId} created`);
  }
  const [have] = await database.getSchema(); const there = new Set(have.map(tableOf).filter(Boolean));
  const missing = all.filter((s) => !there.has(tableOf(s)));
  if (!missing.length) console.log(`nothing to apply: all ${all.length} ProfitDental tables are on ${instanceId}/${databaseId}`);
  else { const [op] = await database.updateSchema(missing); await op.promise(); console.log(`applied ${missing.length} of ${all.length} tables to ${instanceId}/${databaseId}: ${missing.map(tableOf).join(', ')}`); }
} finally { await database.close().catch(() => {}); spanner.close(); }

import { loadConfig } from '../src/config';
import { openDb, runMigrations } from '../src/db/db';

function run(): void {
  const config = loadConfig();
  const db = openDb(config.dbPath);
  runMigrations(db);
  console.log(`Migrations applied against ${config.dbPath}`);
}

run();

import fs from 'node:fs';
import path from 'node:path';
import { MongoClient } from 'mongodb';
import { loadConfig } from '../server/config.js';
import { ensureMongoIndexes } from '../server/db/mongoStore.js';
import { importLocalDataToMongo } from '../server/db/localMigration.js';
import { SheetsStore } from '../server/db/sheetsStore.js';
import { loadDotEnv } from './_env.js';

loadDotEnv();
const config = loadConfig();
if (!config.mongo.uri) throw new Error('Set MONGODB_URI in your private .env file before migrating.');
if (!['local', 'sheets'].includes(config.dataSource)) {
  throw new Error('Before migration, set DATA_SOURCE to the current source (local or sheets). Switch it to mongodb only after the import completes.');
}

const localFile = path.join(config.dataDir, 'store.json');
if (!fs.existsSync(localFile)) {
  throw new Error(`Local data file not found: ${localFile}. No MongoDB data was changed.`);
}
const localData = JSON.parse(fs.readFileSync(localFile, 'utf8'));
if (config.dataSource === 'sheets') {
  const sheets = new SheetsStore(config.sheets);
  localData.applications = await sheets.list('applications');
  localData.resumes = await sheets.list('resumes');
}
const client = new MongoClient(config.mongo.uri, {
  serverSelectionTimeoutMS: config.mongo.serverSelectionTimeoutMS,
});

try {
  await client.connect();
  const db = client.db(config.mongo.dbName);
  await ensureMongoIndexes(db);
  const report = await importLocalDataToMongo(db, localData);
  for (const [table, counts] of Object.entries(report)) {
    console.log(`${table}: imported ${counts.imported}; already present or duplicate local ID ${counts.skipped}`);
  }
  console.log('Import completed. Existing MongoDB records were left unchanged; local files were not modified.');
} finally {
  await client.close();
}

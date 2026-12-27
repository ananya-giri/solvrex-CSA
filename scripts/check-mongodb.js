import { MongoClient } from 'mongodb';
import { loadConfig } from '../server/config.js';
import { TABLES, ensureMongoIndexes } from '../server/db/mongoStore.js';
import { loadDotEnv } from './_env.js';

loadDotEnv();
const config = loadConfig();
if (!config.mongo.uri) throw new Error('Set MONGODB_URI in your private .env file.');
const client = new MongoClient(config.mongo.uri, {
  serverSelectionTimeoutMS: config.mongo.serverSelectionTimeoutMS,
});

try {
  await client.connect();
  const db = client.db(config.mongo.dbName);
  await ensureMongoIndexes(db);
  console.log(`MongoDB connection OK (${config.mongo.dbName})`);
  for (const table of TABLES) console.log(`${table}: ${await db.collection(table).countDocuments()}`);
} finally {
  await client.close();
}

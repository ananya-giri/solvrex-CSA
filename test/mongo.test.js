import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';
import { createStore } from '../server/db/index.js';
import { MongoStore, TABLES } from '../server/db/mongoStore.js';
import { importLocalDataToMongo } from '../server/db/localMigration.js';

function matches(doc, query) {
  return Object.entries(query).every(([key, value]) => {
    if (value && typeof value === 'object' && '$in' in value) return value.$in.includes(doc[key]);
    return doc[key] === value;
  });
}

class MemoryCollection {
  constructor() { this.docs = new Map(); this.indexes = []; }
  async createIndex(keys, options) { this.indexes.push({ keys, options }); return options.name; }
  find(query) { return { toArray: async () => [...this.docs.values()].filter((d) => matches(d, query)) }; }
  async findOne(query) { return [...this.docs.values()].find((d) => matches(d, query)) || null; }
  async insertOne(doc) {
    if (this.docs.has(doc._id)) throw new Error('duplicate _id');
    this.docs.set(doc._id, structuredClone(doc));
    return { insertedId: doc._id };
  }
  async updateOne(query, update) {
    const doc = await this.findOne(query);
    if (!doc) return { matchedCount: 0 };
    this.docs.set(doc._id, { ...doc, ...structuredClone(update.$set) });
    return { matchedCount: 1 };
  }
  async deleteOne(query) {
    const doc = await this.findOne(query);
    if (!doc) return { deletedCount: 0 };
    this.docs.delete(doc._id);
    return { deletedCount: 1 };
  }
  async deleteMany(query) {
    const docs = [...this.docs.values()].filter((d) => matches(d, query));
    for (const doc of docs) this.docs.delete(doc._id);
    return { deletedCount: docs.length };
  }
  async bulkWrite(operations) {
    let upsertedCount = 0;
    for (const { updateOne } of operations) {
      if (!this.docs.has(updateOne.filter._id)) {
        this.docs.set(updateOne.filter._id, structuredClone(updateOne.update.$setOnInsert));
        upsertedCount++;
      }
    }
    return { upsertedCount };
  }
}

class MemoryClient {
  constructor() {
    this.collections = new Map();
    this.connected = false;
    this.closed = false;
  }
  async connect() { this.connected = true; }
  db(name) {
    return {
      databaseName: name,
      collection: (table) => {
        if (!this.collections.has(table)) this.collections.set(table, new MemoryCollection());
        return this.collections.get(table);
      },
    };
  }
  async close() { this.closed = true; }
}

test('MongoDB config accepts mongodb and requires a URI only in mongodb mode', () => {
  assert.equal(loadConfig({ dataSource: 'local' }).dataSource, 'local');
  assert.equal(loadConfig({ dataSource: 'sheets' }).dataSource, 'sheets');
  // Missing MONGODB_URI must not crash-loop the deployment into a 502:
  // it falls back to the local store with a loud warning instead.
  const fallback = loadConfig({ dataSource: 'mongodb', mongo: { uri: '', dbName: 'csa_dashboard', serverSelectionTimeoutMS: 10000 } });
  assert.equal(fallback.dataSource, 'local');
  assert.equal(fallback.dataSourceFallback, 'mongodb-uri-missing');
  const mongoCfg = { uri: 'mongodb://example.invalid', dbName: 'csa_dashboard', serverSelectionTimeoutMS: 10000 };
  assert.equal(loadConfig({ dataSource: 'mongodb', mongo: mongoCfg }).workDataSource, 'mongodb');
  assert.equal(loadConfig({ dataSource: 'mongodb', workDataSource: 'sheets', mongo: mongoCfg }).workDataSource, 'sheets');
  assert.throws(() => loadConfig({ dataSource: 'mongodb', workDataSource: 'local', mongo: mongoCfg }), /WORK_DATA_SOURCE must be/);
  assert.equal(loadConfig({ dataSource: 'mongodb', mongo: { uri: 'mongodb://example.invalid', dbName: 'csa_dashboard', serverSelectionTimeoutMS: 10000 } }).dataSource, 'mongodb');
  assert.equal(createStore({ dataSource: 'mongodb', mongo: { uri: 'mongodb://127.0.0.1:27017', dbName: 'csa_dashboard' } }).kind, 'mongodb');
});

test('production config warns (never crash-loops) on missing reset mail / base URL', () => {
  const keys = ['NODE_ENV', 'DATA_SOURCE', 'APP_BASE_URL', 'APP_TIMEZONE', 'MAIL_MODE', 'MAIL_FROM', 'RESEND_API_KEY', 'MAIL_WEBHOOK_URL'];
  const before = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    process.env.NODE_ENV = 'production';
    process.env.DATA_SOURCE = 'local';
    process.env.APP_TIMEZONE = 'Asia/Kolkata';
    process.env.MAIL_MODE = 'resend';
    process.env.MAIL_FROM = 'CSA Team <team@example.org>';
    process.env.RESEND_API_KEY = 'test-key';
    process.env.APP_BASE_URL = '';
    assert.ok(loadConfig().configWarnings.some((w) => /APP_BASE_URL/.test(w)));
    process.env.APP_BASE_URL = 'https://csa.example.org';
    process.env.MAIL_MODE = 'file';
    assert.ok(loadConfig().configWarnings.some((w) => /MAIL_MODE=file/.test(w)));
    process.env.MAIL_MODE = 'resend';
    delete process.env.RESEND_API_KEY;
    assert.ok(loadConfig().configWarnings.some((w) => /RESEND_API_KEY/.test(w)));
    process.env.RESEND_API_KEY = 'test-key';
    assert.equal(loadConfig().baseUrl, 'https://csa.example.org');
    assert.deepEqual(loadConfig().configWarnings, []);
  } finally {
    for (const k of keys) {
      if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k];
    }
  }
});

test('MongoStore supports CRUD for all six tables and creates non-destructive indexes', async () => {
  const client = new MemoryClient();
  const store = new MongoStore({ dbName: 'csa_dashboard' }, { client });
  for (const table of TABLES) assert.deepEqual(await store.list(table), []);
  assert.deepEqual([...client.collections.keys()].sort(), [...TABLES].sort());
  for (const collection of client.collections.values()) {
    assert.ok(collection.indexes.length > 0);
    assert.ok(collection.indexes.every(({ options }) => options.unique !== true && options.expireAfterSeconds === undefined));
  }

  for (const table of TABLES) {
    await store.insert(table, { id: `${table}-1`, value: 'before' });
    assert.deepEqual(await store.get(table, `${table}-1`), { id: `${table}-1`, value: 'before' });
    assert.deepEqual(await store.update(table, `${table}-1`, { value: 'after', id: 'cannot-change-id' }), { id: `${table}-1`, value: 'after' });
  }
  assert.equal(await store.removeWhere('sessions', (row) => row.value === 'after'), 1);
  assert.equal(await store.remove('users', 'users-1'), true);
  assert.equal(await store.remove('users', 'users-1'), false);
  assert.equal(await store.get('resets', 'resets-1').then((row) => row.value), 'after');
  await store.close();
  assert.equal(client.closed, true);
});

test('local-to-Mongo import is additive, repeatable, and never overwrites an existing Mongo row', async () => {
  const client = new MemoryClient();
  const db = client.db('csa_dashboard');
  const existing = db.collection('applications');
  await existing.insertOne({ _id: 'app-1', id: 'app-1', company: 'Mongo version' });
  const source = {
    users: [{ id: 'user-1', name: 'A' }],
    applications: [{ id: 'app-1', company: 'Local version' }, { id: 'app-2', company: 'New record' }, { id: 'app-2', company: 'duplicate source id' }],
    assignments: [], sessions: [{ id: 'session-1', userId: 'user-1' }], resets: [{ id: 'reset-1', tokenHash: 'hash' }], resumes: [{ id: 'resume-1', version: 'v1' }],
  };
  const first = await importLocalDataToMongo(db, source);
  assert.deepEqual(first.applications, { imported: 1, skipped: 1 });
  assert.deepEqual(first.users, { imported: 1, skipped: 0 });
  assert.equal((await existing.findOne({ _id: 'app-1' })).company, 'Mongo version');
  assert.equal((await existing.findOne({ _id: 'app-2' })).company, 'New record');
  const second = await importLocalDataToMongo(db, source);
  assert.deepEqual(second.applications, { imported: 0, skipped: 2 });
  assert.deepEqual(second.sessions, { imported: 0, skipped: 1 });
});

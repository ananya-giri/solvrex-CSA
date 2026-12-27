import { MongoClient } from 'mongodb';

export const TABLES = ['users', 'assignments', 'sessions', 'resets', 'applications', 'resumes', 'resumeFiles'];

export const INDEXES = {
  users: [[{ email: 1 }, { name: 'users_email' }], [{ role: 1, active: 1 }, { name: 'users_role_active' }]],
  assignments: [[{ clientId: 1 }, { name: 'assignments_client' }], [{ internId: 1 }, { name: 'assignments_intern' }]],
  sessions: [[{ userId: 1 }, { name: 'sessions_user' }], [{ expiresAt: 1 }, { name: 'sessions_expiry' }]],
  resets: [[{ tokenHash: 1 }, { name: 'resets_token_hash' }], [{ userId: 1, expiresAt: 1 }, { name: 'resets_user_expiry' }]],
  applications: [
    [{ clientId: 1, date: -1 }, { name: 'applications_client_date' }],
    [{ internId: 1, date: -1 }, { name: 'applications_intern_date' }],
    [{ jobLink: 1 }, { name: 'applications_job_link' }],
  ],
  resumes: [[{ clientId: 1, date: -1 }, { name: 'resumes_client_date' }]],
  resumeFiles: [[{ id: 1 }, { name: 'resume_files_id' }]],
};

export async function ensureMongoIndexes(db) {
  for (const [table, indexes] of Object.entries(INDEXES)) {
    const collection = db.collection(table);
    for (const [keys, options] of indexes) await collection.createIndex(keys, options);
  }
}

const fromDocument = (doc) => {
  if (!doc) return null;
  const { _id, ...row } = doc;
  return { ...row, id: row.id ?? String(_id) };
};

export class MongoStore {
  constructor(config, { client } = {}) {
    this.client = client || new MongoClient(config.uri, {
      serverSelectionTimeoutMS: config.serverSelectionTimeoutMS || 10000,
    });
    this.dbName = config.dbName;
    this.readyPromise = null;
    this.kind = 'mongodb';
  }

  async ready() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        await this.client.connect();
        const db = this.client.db(this.dbName);
        await ensureMongoIndexes(db);
        return db;
      })().catch((error) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  async collection(table) {
    if (!TABLES.includes(table)) throw new Error(`Unknown table ${table}`);
    return (await this.ready()).collection(table);
  }

  async list(table) {
    return (await (await this.collection(table)).find({}).toArray()).map(fromDocument);
  }

  async get(table, id) {
    return fromDocument(await (await this.collection(table)).findOne({ _id: String(id) }));
  }

  async insert(table, row) {
    if (!row || typeof row.id !== 'string' || !row.id) throw new Error(`${table} rows require a non-empty string id`);
    const { _id: ignoredId, ...data } = row;
    await (await this.collection(table)).insertOne({ ...data, _id: row.id });
    return { ...data };
  }

  async update(table, id, patch) {
    const { _id: ignoredId, id: ignoredRowId, ...safePatch } = patch || {};
    const collection = await this.collection(table);
    const result = await collection.updateOne({ _id: String(id) }, { $set: safePatch });
    return result.matchedCount ? this.get(table, id) : null;
  }

  async remove(table, id) {
    const result = await (await this.collection(table)).deleteOne({ _id: String(id) });
    return result.deletedCount > 0;
  }

  // The shared storage contract accepts predicates, so evaluate them in memory and delete by _id.
  // These tables are small operational datasets; keeping this API preserves local/Sheets semantics.
  async removeWhere(table, predicate) {
    const collection = await this.collection(table);
    const docs = await collection.find({}).toArray();
    const ids = docs.filter((doc) => predicate(fromDocument(doc))).map((doc) => doc._id);
    if (!ids.length) return 0;
    const result = await collection.deleteMany({ _id: { $in: ids } });
    return result.deletedCount;
  }

  async close() {
    await this.client.close();
  }
}

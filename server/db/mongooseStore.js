import mongoose from 'mongoose';
import { TABLES, INDEXES } from './mongoStore.js';

/**
 * Mongoose-backed store implementing the exact same contract as MongoStore /
 * LocalStore / SheetsStore: list/get/insert/update/remove/removeWhere/close.
 *
 * Documents keep the app's string `id` as both `_id` and `id` (identical to
 * the previous raw-driver MongoStore), so no ObjectId ever leaks into the API
 * and existing MongoDB data created by MongoStore is read unchanged.
 * Schemas are deliberately permissive (strict: false): rows are plain records
 * whose shape is owned by the domain layer, exactly as with the other stores.
 * Collection names match the table names used everywhere else
 * (users, assignments, sessions, resets, applications, resumes).
 */

const fromDocument = (doc) => {
  if (!doc) return null;
  const { _id, __v, ...row } = doc;
  return { ...row, id: row.id ?? String(_id) };
};

function buildModels(connection) {
  const models = {};
  for (const table of TABLES) {
    const schema = new mongoose.Schema(
      { _id: { type: String }, id: { type: String } },
      { strict: false, versionKey: false, timestamps: false, collection: table },
    );
    for (const [keys, options] of INDEXES[table] || []) schema.index(keys, options);
    models[table] = connection.model(table, schema, table);
  }
  return models;
}

export class MongooseStore {
  constructor(config, { connection } = {}) {
    this.config = config;
    // A dedicated connection (not the global mongoose instance) so multiple
    // stores/tests never share state. Not connected until first use, matching
    // MongoStore's lazy connect: constructing a store never touches the network.
    this.connection = connection || mongoose.createConnection();
    // Connection errors after startup must be logged, not crash the process.
    this.connection.on('error', (err) => console.error('[mongodb]', err?.message || err));
    this.models = buildModels(this.connection);
    this.readyPromise = null;
    this.kind = 'mongodb';
  }

  async ready() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        if (this.connection.readyState === 0) {
          await this.connection.openUri(this.config.uri, {
            dbName: this.config.dbName,
            serverSelectionTimeoutMS: this.config.serverSelectionTimeoutMS || 10000,
          });
        }
        // Equivalent to ensureMongoIndexes(): create the same named,
        // non-unique, non-TTL indexes; never drops or alters existing data.
        await Promise.all(Object.values(this.models).map((m) => m.createIndexes()));
        return this.connection;
      })().catch((error) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  async model(table) {
    if (!TABLES.includes(table)) throw new Error(`Unknown table ${table}`);
    await this.ready();
    return this.models[table];
  }

  async list(table) {
    const model = await this.model(table);
    if (table !== 'applications') return (await model.find({}).lean()).map(fromDocument);
    // Never pull base64 resume PDFs into list/overview queries.
    const docs = await model.aggregate([
      { $addFields: { hasResumePdf: { $gt: [{ $strLenCP: { $ifNull: ['$resumePdfBase64', ''] } }, 0] } } },
      { $project: { resumePdfBase64: 0 } },
    ]);
    return docs.map(fromDocument);
  }

  async get(table, id) {
    return fromDocument(await (await this.model(table)).findOne({ _id: String(id) }).lean());
  }

  async insert(table, row) {
    if (!row || typeof row.id !== 'string' || !row.id) throw new Error(`${table} rows require a non-empty string id`);
    const { _id: ignoredId, ...data } = row;
    await (await this.model(table)).create({ ...data, _id: row.id });
    return { ...data };
  }

  async update(table, id, patch) {
    const { _id: ignoredId, id: ignoredRowId, ...safePatch } = patch || {};
    const model = await this.model(table);
    if (!Object.keys(safePatch).length) return this.get(table, id);
    const doc = await model
      .findOneAndUpdate({ _id: String(id) }, { $set: safePatch }, { returnDocument: 'after' })
      .lean();
    return fromDocument(doc);
  }

  async remove(table, id) {
    const result = await (await this.model(table)).deleteOne({ _id: String(id) });
    return result.deletedCount > 0;
  }

  // The shared storage contract accepts predicates, so evaluate them in memory
  // and delete by _id, preserving local/Sheets semantics (same as MongoStore).
  async removeWhere(table, predicate) {
    const model = await this.model(table);
    const docs = await model.find({}).lean();
    const ids = docs.filter((doc) => predicate(fromDocument(doc))).map((doc) => doc._id);
    if (!ids.length) return 0;
    const result = await model.deleteMany({ _id: { $in: ids } });
    return result.deletedCount;
  }

  async close() {
    await this.connection.close();
  }
}

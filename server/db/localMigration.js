import { TABLES } from './mongoStore.js';

/** Add local rows that are missing in MongoDB. Existing MongoDB documents are never changed. */
export async function importLocalDataToMongo(db, localData) {
  const report = {};
  for (const table of TABLES) {
    const rows = Array.isArray(localData?.[table]) ? localData[table] : [];
    const unique = new Map();
    for (const row of rows) {
      if (row && typeof row.id === 'string' && row.id && !unique.has(row.id)) unique.set(row.id, row);
    }
    const collection = db.collection(table);
    const operations = [...unique.values()].map((row) => {
      const { _id: ignoredId, ...data } = row;
      return {
        updateOne: {
          filter: { _id: row.id },
          update: { $setOnInsert: { ...data, _id: row.id } },
          upsert: true,
        },
      };
    });
    const result = operations.length ? await collection.bulkWrite(operations, { ordered: false }) : { upsertedCount: 0 };
    report[table] = { imported: result.upsertedCount, skipped: unique.size - result.upsertedCount };
  }
  return report;
}

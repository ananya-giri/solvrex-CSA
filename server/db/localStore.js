import fs from 'node:fs';
import path from 'node:path';

const TABLES = ['users', 'assignments', 'sessions', 'resets', 'applications', 'resumes'];
const clone = (o) => JSON.parse(JSON.stringify(o));

/**
 * Private local data store: one JSON file, written atomically (temp file + rename),
 * mode 0600 inside a 0700 directory. Starts empty - no sample records are ever created.
 * Suitable for a small team; use one server process only.
 */
export class LocalStore {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'store.json');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.data = Object.fromEntries(TABLES.map((t) => [t, []]));
    if (fs.existsSync(this.file)) {
      const loaded = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const t of TABLES) if (Array.isArray(loaded[t])) this.data[t] = loaded[t];
    } else {
      this.flush();
    }
  }

  flush() {
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  table(t) {
    if (!this.data[t]) throw new Error(`Unknown table ${t}`);
    return this.data[t];
  }

  async list(t) {
    return clone(this.table(t));
  }
  async get(t, id) {
    const r = this.table(t).find((x) => x.id === id);
    return r ? clone(r) : null;
  }
  async insert(t, row) {
    this.table(t).push(clone(row));
    this.flush();
    return clone(row);
  }
  async update(t, id, patch) {
    const rows = this.table(t);
    const i = rows.findIndex((x) => x.id === id);
    if (i < 0) return null;
    rows[i] = { ...rows[i], ...clone(patch) };
    this.flush();
    return clone(rows[i]);
  }
  async remove(t, id) {
    const rows = this.table(t);
    const i = rows.findIndex((x) => x.id === id);
    if (i < 0) return false;
    rows.splice(i, 1);
    this.flush();
    return true;
  }
  /** Remove every row of a table matching the predicate; returns the number removed. */
  async removeWhere(t, pred) {
    const rows = this.table(t);
    const keep = rows.filter((r) => !pred(r));
    const n = rows.length - keep.length;
    if (n) {
      this.data[t] = keep;
      this.flush();
    }
    return n;
  }
}

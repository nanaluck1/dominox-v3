// D1 tiruan di atas node:sqlite — hanya untuk pengujian lokal
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

class Stmt {
  constructor(db, sql) { this.db = db; this.sql = sql; this.args = []; }
  bind(...a) { this.args = a.map((v) => (v === undefined ? null : v)); return this; }
  _s() { return this.db.prepare(this.sql); }
  async first(col) { const r = this._s().get(...this.args); return r === undefined ? null : col ? r[col] : { ...r }; }
  async all() { return { results: this._s().all(...this.args).map((r) => ({ ...r })), success: true }; }
  async run() { const r = this._s().run(...this.args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
}
export function makeD1(schemaPath) {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  const files = statSync(schemaPath).isDirectory() ? readdirSync(schemaPath).filter((f) => f.endsWith('.sql')).sort().map((f) => join(schemaPath, f)) : [schemaPath];
  for (const f of files) db.exec(readFileSync(f, 'utf8'));
  return {
    raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}

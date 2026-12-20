import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  hasFts5,
  openDatabase,
  runMigrations,
  schemaVersion,
  type Db,
} from '../src/db/database.js';
import { migrations } from '../src/db/migrations.js';

const open: Db[] = [];
const tempDirs: string[] = [];
afterEach(() => {
  open.splice(0).forEach((db) => db.close());
  tempDirs.splice(0).forEach((dir) => fs.rmSync(dir, { recursive: true, force: true }));
});

function track(db: Db): Db {
  open.push(db);
  return db;
}

describe('database', () => {
  it('applies all migrations to a new database', () => {
    const db = track(openDatabase(':memory:'));
    expect(schemaVersion(db)).toBe(migrations.length);
    const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as {
      name: string;
    }[];
    expect(tables.map((t) => t.name)).toContain('app_meta');
  });

  it('is idempotent when migrations run again', () => {
    const db = track(openDatabase(':memory:'));
    expect(runMigrations(db)).toBe(migrations.length);
  });

  it('applies only pending migrations', () => {
    const db = track(openDatabase(':memory:'));
    const next = [
      ...migrations,
      { version: migrations.length + 1, name: 'extra', sql: 'CREATE TABLE extra (id INTEGER);' },
    ];
    expect(runMigrations(db, next)).toBe(migrations.length + 1);
  });

  it('rejects gaps in migration numbering', () => {
    const db = track(openDatabase(':memory:'));
    expect(() => runMigrations(db, [{ version: 2, name: 'gap', sql: '' }])).toThrow(/without gaps/);
  });

  it('rolls back a failing migration', () => {
    const db = track(openDatabase(':memory:'));
    const broken = [
      ...migrations,
      {
        version: migrations.length + 1,
        name: 'broken',
        sql: 'CREATE TABLE ok (id INTEGER); NOT SQL;',
      },
    ];
    expect(() => runMigrations(db, broken)).toThrow();
    expect(schemaVersion(db)).toBe(migrations.length);
    expect(db.prepare(`SELECT name FROM sqlite_master WHERE name = 'ok'`).get()).toBeUndefined();
  });

  it('supports FTS5', () => {
    expect(hasFts5(track(openDatabase(':memory:')))).toBe(true);
  });

  it('creates the parent folder for a file database (path with spaces)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onboarder db '));
    tempDirs.push(dir);
    const file = path.join(dir, 'nested folder', 'test.sqlite');
    track(openDatabase(file));
    expect(fs.existsSync(file)).toBe(true);
  });
});

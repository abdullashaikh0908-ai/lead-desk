
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, migrate } from '../server/db.js';

test('migration 004 restores existing notes into the content column', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-migration-'));
  const db = openDb(':memory:');

  try {
    for (const file of ['001_init.sql', '002_notes.sql']) {
      writeFileSync(
        join(dir, file),
        readFileSync(new URL(`../server/migrations/${file}`, import.meta.url), 'utf8'),
      );
    }

    migrate(db, dir);

    db.prepare(
      'INSERT INTO users (id, name, email, role, team) VALUES (?, ?, ?, ?, ?)',
    ).run(1, 'Test Admin', 'admin@test.example', 'admin', 'sales');

    const lead = db.prepare(
      'INSERT INTO leads (name, email, message) VALUES (?, ?, ?)',
    ).run('Test Customer', 'customer@test.example', 'Test enquiry');

    db.prepare(
      'INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)',
    ).run(Number(lead.lastInsertRowid), 1, 'Original note');

    writeFileSync(
      join(dir, '003_notes_content.sql'),
      readFileSync(new URL('../server/migrations/003_notes_content.sql', import.meta.url), 'utf8'),
    );

    migrate(db, dir);

    const beforeFix = db.prepare(
      'SELECT content FROM notes WHERE lead_id = ?',
    ).get(Number(lead.lastInsertRowid));

    assert.equal(beforeFix.content, null);

    writeFileSync(
      join(dir, '004_fix_notes_content.sql'),
      readFileSync(new URL('../server/migrations/004_fix_notes_content.sql', import.meta.url), 'utf8'),
    );

    migrate(db, dir);

    const afterFix = db.prepare(
      'SELECT content FROM notes WHERE lead_id = ?',
    ).get(Number(lead.lastInsertRowid));

    assert.equal(afterFix.content, 'Original note');
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

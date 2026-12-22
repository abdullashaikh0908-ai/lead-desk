import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});


test('manager can only see leads belonging to their team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Sales Customer',
      email: 'sales@mail.example',
      message: 'Sales enquiry',
      team: 'sales',
    },
  });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Accounts Customer',
      email: 'accounts@mail.example',
      message: 'Accounts enquiry',
      team: 'accounts',
    },
  });

  const res = await t.request('/api/leads', { userId: 2 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].team, 'accounts');

  await t.close();
});


test('manager cannot access another team lead directly', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });

  const created = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Sales Customer',
      email: 'sales@mail.example',
      message: 'Sales enquiry',
      team: 'sales',
    },
  });

  const res = await t.request(`/api/leads/${created.body.id}`, {
    userId: 2,
  });

  assert.equal(res.status, 404);

  await t.close();
});


test('manager cannot add notes to another team lead', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });

  const created = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Sales Customer',
      email: 'sales@mail.example',
      message: 'Sales enquiry',
      team: 'sales',
    },
  });

  const res = await t.request(`/api/leads/${created.body.id}/notes`, {
    method: 'POST',
    userId: 2,
    body: { text: 'Unauthorized note' },
  });

  assert.equal(res.status, 404);
  assert.equal(
    t.db.prepare('SELECT COUNT(*) AS n FROM notes').get().n,
    0
  );

  await t.close();
});


test('leads today count is consistent across application instances', async () => {
  const t = await startTestServer();

  const app = createApp({
    db: t.db,
    mailer: createMailer(t.db, { delayMs: 5 }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  const base = `http://127.0.0.1:${server.address().port}`;

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Counter Test',
      email: 'counter@mail.example',
      message: 'Testing the counter',
    },
  });

  const res = await fetch(`${base}/api/stats`);
  const stats = await res.json();

  assert.equal(stats.leadsToday, 1);

  await new Promise((resolve) => server.close(resolve));
  await t.close();
});


test('lead list includes owner names and note counts', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });

  const firstLead = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Assigned Customer',
      email: 'assigned@mail.example',
      message: 'Assigned enquiry',
    },
  });

  const secondLead = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Unassigned Customer',
      email: 'unassigned@mail.example',
      message: 'Unassigned enquiry',
    },
  });

  t.db.prepare('UPDATE leads SET owner_id = ? WHERE id = ?')
    .run(2, firstLead.body.id);

  t.db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)'
  ).run(firstLead.body.id, 1, 'First note', 'First note');

  t.db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)'
  ).run(firstLead.body.id, 1, 'Second note', 'Second note');

  const res = await t.request('/api/leads', { userId: 1 });

  assert.equal(res.status, 200);

  const assigned = res.body.find((lead) => lead.id === firstLead.body.id);
  const unassigned = res.body.find((lead) => lead.id === secondLead.body.id);

  assert.equal(assigned.owner_name, 'User 2');
  assert.equal(assigned.notes_count, 2);

  assert.equal(unassigned.owner_name, null);
  assert.equal(unassigned.notes_count, 0);

  await t.close();
});


test('duplicate enquiry submissions create only one lead and one email', async () => {
  const t = await startTestServer();

  const body = {
    name: 'Duplicate Customer',
    email: 'duplicate@mail.example',
    message: 'I want to know more.',
    team: 'sales',
    submission_id: 'test-submission-001',
  };

  const first = await t.request('/api/leads', {
    method: 'POST',
    body,
  });

  const second = await t.request('/api/leads', {
    method: 'POST',
    body,
  });

  assert.equal(first.status, 201);
  assert.equal(second.status, 200);
  assert.equal(first.body.id, second.body.id);

  const leads = t.db
    .prepare('SELECT COUNT(*) AS count FROM leads WHERE submission_id = ?')
    .get(body.submission_id);

  const emails = t.db
    .prepare('SELECT COUNT(*) AS count FROM outbox')
    .get();

  assert.equal(leads.count, 1);
  assert.equal(emails.count, 1);

  await t.close();
});

test('simultaneous duplicate submissions create only one lead and one email', async () => {
  const t = await startTestServer();

  const body = {
    name: 'Concurrent Customer',
    email: 'concurrent@mail.example',
    message: 'Please contact me.',
    team: 'sales',
    submission_id: 'test-submission-002',
  };

  const results = await Promise.all([
    t.request('/api/leads', { method: 'POST', body }),
    t.request('/api/leads', { method: 'POST', body }),
  ]);

  assert.equal(results.filter((result) => result.status === 201).length, 1);
  assert.equal(results.filter((result) => result.status === 200).length, 1);
  assert.equal(results[0].body.id, results[1].body.id);

  const leads = t.db
    .prepare('SELECT COUNT(*) AS count FROM leads WHERE submission_id = ?')
    .get(body.submission_id);

  const emails = t.db
    .prepare('SELECT COUNT(*) AS count FROM outbox')
    .get();

  assert.equal(leads.count, 1);
  assert.equal(emails.count, 1);

  await t.close();
});



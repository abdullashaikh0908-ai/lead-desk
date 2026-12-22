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


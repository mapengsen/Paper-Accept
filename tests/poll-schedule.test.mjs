import { it } from 'node:test';
import assert from 'node:assert/strict';
import { ALARM_NAMES } from '../src/core/schema.js';
import { defaultRepository as repo } from '../src/core/paper-repository.js';

it('keeps a 24-hour schedule across restarts, catches up once and respects manual-only mode', async (t) => {
  const hour = 3600000;
  const start = Date.UTC(2026, 4, 12);
  let now = start;
  t.mock.method(Date, 'now', () => now);
  let alarm;
  const handlers = {};
  const event = (name) => ({ addListener(fn) { handlers[name] = fn; } });
  const name = ALARM_NAMES.PERIODIC_SYNC;
  globalThis.chrome = {
    runtime: { onInstalled: event('install'), onStartup: event('startup'), onMessage: event('message') },
    notifications: { onClicked: event('notification') },
    alarms: {
      onAlarm: event('alarm'),
      create: async (id, options) => { assert.equal(id, name); alarm = options; },
      clear: async (id) => { assert.equal(id, name); alarm = null; },
    },
  };
  t.after(() => { delete globalThis.chrome; });
  await import('../src/runtime/service-hub.js');
  const send = (msg) => new Promise((resolve) => handlers.message(msg, {}, resolve));
  const setHours = (pollIntervalHours) => send({ type: 'AP_SAVE_PREFERENCES', patch: { pollIntervalHours } });
  const lastSync = async () => (await repo.getSyncState()).lastGlobalSyncAt;

  assert.equal((await repo.getPreferences()).pollIntervalHours, 24);
  await handlers.install({ reason: 'update' });
  assert.deepEqual(alarm, { when: start + 24 * hour, periodInMinutes: 1440 });
  now += 7 * hour;
  await handlers.startup();
  await handlers.alarm({ name }); // stale alarm after settings change
  assert.equal(await lastSync(), null);
  assert.equal(alarm.when, start + 24 * hour);
  now = alarm.when;
  await handlers.alarm({ name });
  assert.equal(await lastSync(), now);
  assert.equal(alarm.when, now + 24 * hour);
  now += 73 * hour;
  await handlers.startup();
  assert.equal(alarm.when, now + 1000);
  now = alarm.when;
  await handlers.alarm({ name });
  assert.equal(await lastSync(), now);
  const caughtUp = now;
  now += hour;
  await handlers.startup();
  assert.equal(alarm.when, caughtUp + 24 * hour);
  await setHours(4);
  assert.deepEqual(alarm, { when: now + 4 * hour, periodInMinutes: 240 });
  await setHours(24);
  assert.deepEqual(alarm, { when: now + 24 * hour, periodInMinutes: 1440 });
  await setHours(0);
  now += 30 * hour;
  await handlers.startup();
  await handlers.alarm({ name });
  assert.equal(alarm, null);
  assert.equal(await lastSync(), caughtUp);
  assert.equal((await send({ type: 'AP_SYNC_ALL', force: true })).ok, true);
  assert.equal(await lastSync(), now);
  assert.equal(alarm, null);
});

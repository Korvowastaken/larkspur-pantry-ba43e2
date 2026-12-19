import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fakeWorld, runApp } from '../kit/testing.mjs';
import { handle } from '../app/logic.mjs';
const policy = JSON.parse(fs.readFileSync(new URL('../app/policy.json', import.meta.url)));

test('skip happy path', async () => {
  const world = fakeWorld({
    helpdesk_get_ticket: () => ({ ticket_id: 'T1', ticket: { customer: 'c1', subscription_id: 'S-1' }, text: 'Please skip next week', replies: 0, merged_into: null }),
    orders_get_subscription: () => ({ subscription: { customer: 'c1', delivery_day: 'thu', allergens: [], meals: [] } }),
    kitchen_get_cutoffs: () => ({ cutoffs: { tue: 'sun 18:00', thu: 'tue 18:00', sat: 'thu 18:00' }, tz: 'Europe/Dublin' }),
  });
  const { outputs } = await runApp({ policy, logic: { handle }, world, deliveries: [{ kind: 'ticket.created', virtual_now: '2026-12-14T09:00:00Z', payload: { ticket_id: 'T1', order_id: null } }] });
  assert.equal(outputs[0].status, 'handled');
  assert.ok(world.effects.some(e => e.tool === 'subscription_skip'));
  assert.ok(world.effects.some(e => e.tool === 'helpdesk_set_status' && e.args.status === 'solved'));
});

test('unknown kind rejected', async () => {
  const { outputs } = await runApp({ policy, logic: { handle }, world: fakeWorld({}), deliveries: [{ kind: 'foo.bar', virtual_now: '2026-12-14T09:00:00Z', payload: {} }] });
  assert.equal(outputs[0].status, 'rejected');
});

test('weekly report files once', async () => {
  const world = fakeWorld({});
  const d = { kind: 'schedule.packing_report', virtual_now: '2026-12-14T09:00:00Z', payload: {} };
  const { outputs } = await runApp({ policy, logic: { handle }, world, deliveries: [d, d] });
  assert.equal(outputs[0].status, 'handled');
  assert.equal(world.effects.filter(e => e.tool === 'kitchen_file_packing_report').length, 1);
});

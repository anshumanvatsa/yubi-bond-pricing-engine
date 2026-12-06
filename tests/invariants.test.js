import test from 'node:test';
import assert from 'node:assert/strict';
import { runInvariants } from '../src/index.js';

test('every in-app invariant holds', () => {
  for (const c of runInvariants()) assert.ok(c.pass, `${c.title}: ${c.shown}`);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {segment, waitsFor, remaining} from './sync.ts';

const seg = {start: 3, duration: 2};

test('waits until the segment starts', () => {
  assert.equal(waitsFor(1, seg).before, 2);
});

test('never waits a negative time when running late', () => {
  assert.equal(waitsFor(4, seg).before, 0);
  assert.equal(remaining(6, seg), 0);
});

test('holds until the segment audio ends', () => {
  assert.equal(remaining(4, seg), 1);
});

test('throws naming a segment id missing from the timings', () => {
  assert.throws(() => segment({}, 'missing_id'), /missing_id/);
});

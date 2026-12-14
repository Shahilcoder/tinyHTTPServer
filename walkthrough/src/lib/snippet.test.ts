import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {snippet} from './snippet.ts';

const SRC = `#include "x.h"

static int hex_value(char c)
{
    if (c >= '0') {
        return 1;
    }
    return -1;
}

int other(void)
{
    return 0;
}
`;

test('extracts a function from its signature to the closing brace', () => {
  const s = snippet(SRC, 'static int hex_value');
  assert.ok(s.startsWith('static int hex_value(char c)\n{'));
  assert.ok(s.endsWith('    return -1;\n}'));
  assert.ok(!s.includes('other'));
});

test('stops at an explicit end anchor (inclusive)', () => {
  assert.equal(snippet(SRC, 'static int hex_value', "if (c >= '0')"), "static int hex_value(char c)\n{\n    if (c >= '0') {");
});

test('throws naming the anchor when it is not in the source', () => {
  assert.throws(() => snippet(SRC, 'nope_fn'), /nope_fn/);
  assert.throws(() => snippet(SRC, 'static int hex_value', 'missing_end'), /missing_end/);
});

test('works on the real tinyhttp source', () => {
  const real = readFileSync(new URL('../../../src/http_request.c', import.meta.url), 'utf8');
  const s = snippet(real, 'size_t http_request_head_length');
  assert.ok(s.startsWith('size_t http_request_head_length(const char *buf, size_t len)'));
  assert.ok(s.endsWith('return 0;\n}'));
});

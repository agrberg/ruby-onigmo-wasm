// Checks the JS API behavior that has no Ruby counterpart: heap use, free(), and argument errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RegexpError, load } from '../js/index.mjs';

// load() returns the module object that it was given, so wrapping _malloc and _free here counts heap buffers.
async function loadCounting() {
  const module = {};
  const oni = await load(module);
  const live = new Set();
  const { _malloc, _free } = module;
  module._malloc = (size) => {
    const pointer = _malloc(size);
    live.add(pointer);
    return pointer;
  };
  module._free = (pointer) => {
    live.delete(pointer);
    return _free(pointer);
  };
  return { oni, module, live, realMalloc: _malloc };
}

test('match frees its heap buffer after a hit and after a miss', async () => {
  const { oni, live } = await loadCounting();
  const regex = oni.compile('b');
  for (let i = 0; i < 100; i++) regex.match('abc');
  assert.equal(live.size, 0);
  for (let i = 0; i < 100; i++) regex.match('xyz');
  assert.equal(live.size, 0);
  regex.free();
});

test('matchAll frees its heap buffer when the loop stops early', async () => {
  const { oni, live } = await loadCounting();
  const regex = oni.compile('b');
  for (const _ of regex.matchAll('abcb')) break;
  assert.equal(live.size, 0);
  regex.free();
});

// Garbage collection needs several rounds before a finalization callback runs.
async function collectUntil(done) {
  assert.ok(globalThis.gc, 'run with node --expose-gc');
  for (let round = 0; round < 50 && !done(); round++) {
    globalThis.gc();
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

function stepOnceAndDrop(regex) {
  regex.matchAll('abcb').next();
}

test('a matchAll iterator that is stepped once and dropped frees its buffer', async () => {
  const { oni, live } = await loadCounting();
  const regex = oni.compile('b');
  stepOnceAndDrop(regex);
  await collectUntil(() => live.size === 0);
  assert.equal(live.size, 0);
  regex.free();
});

test('a dropped regex is freed once by the garbage collector, and a freed one is not freed again', async () => {
  const { oni, module } = await loadCounting();
  const freed = [];
  const { _rx_free } = module;
  module._rx_free = (handle) => {
    freed.push(handle);
    return _rx_free(handle);
  };
  (() => oni.compile('a'))();
  await collectUntil(() => freed.length === 1);
  assert.equal(freed.length, 1);
  (() => oni.compile('b').free())();
  assert.equal(freed.length, 2);
  await collectUntil(() => false);
  assert.equal(freed.length, 2);
});

test('failure codes from C become RangeError', async () => {
  const { oni, module } = await loadCounting();
  const regex = oni.compile('(?<n>a)');
  const { _rx_search, _rx_names, _rx_compile } = module;
  module._rx_search = () => -3;
  assert.throws(() => regex.match('a'), RangeError);
  module._rx_search = _rx_search;
  module._rx_names = () => -1;
  assert.throws(() => regex.names, RangeError);
  module._rx_names = _rx_names;
  module._rx_compile = () => 0;
  module._rx_out_of_memory = () => 1;
  assert.throws(() => oni.compile('a'), RangeError);
  module._rx_compile = _rx_compile;
  regex.free();
});

// Ruby allows 4095 levels, but the build stops at 499 so that a JavaScript stack overflow cannot corrupt the module.
test('a pattern nested past the build limit is a RegexpError, and the module still works', async () => {
  const { oni } = await loadCounting();
  const nested = (depth) => '(?:'.repeat(depth) + 'a' + ')'.repeat(depth);
  for (const depth of [500, 4095, 100000]) {
    assert.throws(
      () => oni.compile(nested(depth)),
      (error) => error instanceof RegexpError && error.message.startsWith('parse depth limit over: /(?:'),
    );
  }
  const regex = oni.compile(nested(499));
  assert.deepEqual(regex.match('a').offsets, [[0, 1]]);
  regex.free();
  assert.deepEqual(oni.compile('b+').match('abbb').offsets, [[1, 4]]);
});

test('a positive start inside a surrogate pair moves past the pair', async () => {
  const { oni } = await loadCounting();
  const regex = oni.compile('.');
  assert.deepEqual(regex.match('😀a', 1).offsets, [[2, 3]]);
  regex.free();
});

test('compile and match throw RangeError when the heap is full', async () => {
  const { oni, module, realMalloc } = await loadCounting();
  const regex = oni.compile('a');
  module._malloc = () => 0;
  assert.throws(() => oni.compile('a'), RangeError);
  assert.throws(() => regex.match('a'), RangeError);
  module._malloc = realMalloc;
  assert.deepEqual(regex.match('a').offsets, [[0, 1]]);
  regex.free();
});

test('free is safe twice, and later calls throw while source and options stay', async () => {
  const { oni } = await loadCounting();
  const regex = oni.compile('a', 'i');
  regex.free();
  regex.free();
  assert.throws(() => regex.match('a'), /freed/);
  assert.throws(() => regex.matchAll('a'), /freed/);
  assert.throws(() => regex.names, /freed/);
  assert.equal(regex.source, 'a');
  assert.equal(regex.options, 1);
});

test('free during a matchAll loop makes the next step throw', async () => {
  const { oni } = await loadCounting();
  const regex = oni.compile('a');
  const matches = regex.matchAll('aaa');
  matches.next();
  regex.free();
  assert.throws(() => matches.next(), /freed/);
});

test('a live regex does not throw from the freed check', async () => {
  const { oni } = await loadCounting();
  const regex = oni.compile('a');
  const matches = regex.matchAll('aa');
  assert.deepEqual([...matches].length, 2);
  regex.free();
});

test('start must be finite, and a negative start counts from the end', async () => {
  const { oni } = await loadCounting();
  const regex = oni.compile('a');
  assert.throws(() => regex.match('xaxa', NaN), RangeError);
  assert.throws(() => regex.match('xaxa', Infinity), RangeError);
  assert.deepEqual(regex.match('xaxa', -1).offsets, [[3, 4]]);
  assert.equal(regex.match('xaxa', -5), null);
  assert.deepEqual([...regex.matchAll('xaxa', -1)].map((m) => m.offsets[0]), [[3, 4]]);
  assert.deepEqual(regex.match('xaxa', 1.9).offsets, [[1, 2]]);
  assert.throws(() => regex.matchAll('xaxa', NaN), RangeError);
  regex.free();
});

test('flags: letters, option bits, and unsupported input', async () => {
  const { oni } = await loadCounting();
  assert.equal(oni.compile('a', 'ix').options, 3);
  assert.equal(oni.compile('a', 16).options, 0);
  assert.deepEqual(oni.compile('a|ab', 16).match('ab').offsets, [[0, 1]]);
  assert.throws(() => oni.compile('a', 32), TypeError);
  assert.throws(() => oni.compile('a', 'z'), TypeError);
});

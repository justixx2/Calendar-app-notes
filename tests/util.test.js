import test from 'node:test';
import assert from 'node:assert/strict';
import { esc, safeColor, safeUrl, uid } from '../js/util.js';

test('esc escapes markup and quotes', () => {
  assert.equal(esc('<img src=x onerror="a">\''), '&lt;img src=x onerror=&quot;a&quot;&gt;&#39;');
  assert.equal(esc(null), '');
});

test('safeColor only allows hex', () => {
  assert.equal(safeColor('#FF6B6B'), '#FF6B6B');
  assert.equal(safeColor('red;background:url(x)'), null);
  assert.equal(safeColor('nope', '#000'), '#000');
});

test('safeUrl', () => {
  assert.equal(safeUrl('youtube.com/x'), 'https://youtube.com/x');
  assert.equal(safeUrl('http://a.b'), 'http://a.b');
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl(''), null);
});

test('uid never repeats', () => {
  const s = new Set();
  for (let i = 0; i < 1000; i++) s.add(uid());
  assert.equal(s.size, 1000);
});

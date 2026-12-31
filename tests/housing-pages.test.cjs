// Run with node --test tests/housing-pages.test.cjs. JSONP is served entirely in memory.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const geo = fs.readFileSync(path.join(__dirname, '../docs/geo.js'), 'utf8');
const box = [128, 36, 128.1, 36.1];
const rows = (start, count) => Array.from({length: count}, (_, i) => ({id: start + i}));
const ok = (features, total) => ({
  status: 'OK',
  record: total == null ? {} : {total: String(total), current: String(features.length)},
  result: {featureCollection: {features}}
});

function mock(...replies) {
  const calls = [];
  const window = {};
  const document = {
    createElement: () => ({remove() {}}),
    head: {appendChild(script) {
      const params = new URL(script.src).searchParams;
      calls.push(Object.fromEntries(params));
      const response = replies.shift();
      if (!response) return script.onerror();
      window[params.get('callback')]({response});
    }}
  };
  const ctx = {window, document, location: {hostname: 'test.invalid'}, URLSearchParams, setTimeout, clearTimeout};
  vm.runInNewContext(geo, ctx);
  return {api: ctx.BFGeo, calls};
}

test('buildingPnu converts only valid ordinary or mountain building numbers and ignores the serial suffix', () => {
  const {api} = mock();
  const area = '4715042027', lot = '03480001';
  assert.equal(api.buildingPnu(' ' + area + '0' + lot + '00001 '), area + '1' + lot);
  assert.equal(api.buildingPnu(area + '1' + lot), area + '2' + lot);
  for (const sn of [null, '', area, area + '2' + lot, area + '000000001', area + '10348000X']) {
    assert.equal(api.buildingPnu(sn), '');
  }
});

test('shiftAt pairs ordinary and mountain buildings with their respective parcels before aligning', async () => {
  const b = [], parcels = [];
  function square(x, y, r) {
    return {type: 'Polygon', coordinates: [[[x-r,y-r], [x+r,y-r], [x+r,y+r], [x-r,y+r], [x-r,y-r]]]};
  }
  for (let i = 0; i < 6; i++) {
    const flag = i % 2, lot = '0' + (348 + Math.floor(i / 2)) + '0001';
    const x = 128 + flag * 0.0009, y = 36 + Math.floor(i / 2) * 0.0004;
    const sn = '4715042027' + flag + lot + '00001', pnu = '4715042027' + (flag + 1) + lot;
    b.push({properties: {bd_mgt_sn: sn}, geometry: square(x + 0.00045, y, 0.00001)});
    parcels.push({properties: {pnu}, geometry: square(x, y, 0.00004)});
  }
  const {api} = mock(ok(b), ok(parcels));
  const shift = await api.shiftAt(128, 36);
  assert.equal(shift.n, 6);
  assert.equal(shift.fit, 6);
  assert.ok(shift.dx > 0 && shift.m >= 35 && shift.m <= 45);
});

test('vwData exposes total and preserves a missing count as null', async () => {
  const {api} = mock({...ok(rows(0, 2), 7), page: {current: '1', total: '4'}}, ok(rows(0, 1)), ok([], 0),
    {...ok(rows(0, 2), 2), page: {current: '1', total: '2'}});
  const q = await api.vwData('TEST', {size: '2'});
  assert.equal(q.total, 7);
  assert.equal(q.incomplete, false);
  assert.equal((await api.vwData('TEST')).total, null);
  assert.equal((await api.vwData('TEST')).total, 0);
  assert.equal((await api.vwData('TEST', {size: '2'})).incomplete, true);
});

test('building lookup uses the requested bounds and keeps every unique feature in order', async () => {
  const {api, calls} = mock(ok(rows(0, 1000), 1002), ok(rows(1000, 2), 1002));
  const result = await api.buildings(box);
  assert.deepEqual(calls.map(c => c.page), ['1', '2']);
  assert.ok(calls.every(c => c.data === 'LT_C_SPBD' && c.geomFilter === 'BOX(128,36,128.1,36.1)' && c.size === '1000'));
  assert.equal(result.partial, false);
  assert.equal(result.features.length, 1002);
  assert.equal(result.features[1001].id, 1001);
});

test('normal no-result responses are complete, missing or malformed responses are not', async () => {
  for (const reply of [{status: 'NOT_FOUND'}, ok([], 0), ok([])]) {
    const result = await mock(reply).api.buildings(box);
    assert.equal(result.features.length, 0);
    assert.equal(result.partial, false);
  }
  for (const reply of [null, {}, {status: 'ERROR'}, {status: 'OK'}, ok(null), ok('bad'), ok({}), ok([], 1),
    {status: 'NOT_FOUND', record: {total: '1'}}, {status:'NOT_FOUND',record:{total:'bad'}}]) {
    assert.equal((await mock(reply).api.buildings(box)).partial, true);
  }
});

test('invalid rows, count mismatches and incorrect page numbers keep usable features', async () => {
  const one = rows(0, 1);
  for (const reply of [ok([...one, null]), ok(one, 2), ok(one, 0), ok(one, 'bad'),
    {...ok(one), record: {current: '2'}}, {...ok(one), page: {current: '2'}}, {...ok(one), page: {total: '3'}}]) {
    const result = await mock(reply).api.buildings(box);
    assert.equal(result.partial, true);
    assert.equal(result.features.length, 1);
  }
});

test('a failed or empty second page cannot erase earlier buildings or hide missing records', async () => {
  for (const reply of [null, {status: 'ERROR'}, {status: 'NOT_FOUND'}, ok([]), ok(rows(1000, 1), 1001)]) {
    const result = await mock(ok(rows(0, 1000), 1002), reply).api.buildings(box);
    assert.ok(result.features.length >= 1000);
    assert.equal(result.partial, true);
  }
});

test('repeated pages and overlaps do not double-count buildings, including features without IDs', async () => {
  const {api, calls} = mock(ok(rows(0, 1000)), ok(rows(0, 1000)));
  const result = await api.buildings(box);
  assert.equal(result.features.length, 1000);
  assert.equal(result.partial, true);
  assert.equal(calls.length, 2);
  const anonymous = {properties: {name: 'same'}};
  const first = ok([...rows(0, 999), anonymous]);
  const second = ok([{...anonymous}, {id: 0}, {id: 999}]);
  const overlap = await mock(first, second).api.buildings(box);
  assert.equal(overlap.features.length, 1001);
  assert.equal(overlap.partial, true);
});

test('at the three-page limit completion requires a matching known total', async () => {
  for (const total of [3000, 3001, null]) {
    const {api, calls} = mock(...[0, 1000, 2000].map(start => ok(rows(start, 1000), total)));
    const result = await api.buildings(box);
    assert.equal(result.features.length, 3000);
    assert.equal(result.partial, total !== 3000);
    assert.equal(calls.length, 3);
  }
});

test('a complete full page stops at an exact total or checks the next page when unknown', async () => {
  for (const total of [1000, null]) {
    const {api, calls} = mock(ok(rows(0, 1000), total), {status: 'NOT_FOUND'});
    const result = await api.buildings(box);
    assert.equal(result.partial, false);
    assert.equal(calls.length, total === null ? 2 : 1);
  }
});

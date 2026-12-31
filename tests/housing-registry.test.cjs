// Run with node --test tests/housing-registry.test.cjs. No Apps Script credentials or network needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../scripts/apps_script.gs'), 'utf8');
const lookup = source.match(/^function bld_\(list\) \{[\s\S]*?^\}/m)[0];
const pnu = (bun, ji = 0, mountain = false) =>
  '4715042027' + (mountain ? '2' : '1') + String(bun).padStart(4, '0') + String(ji).padStart(4, '0');

function response(body, code = '00', status = 200) {
  return {
    getResponseCode: () => status,
    getContentText: () => JSON.stringify({response: {header: {resultCode: code}, body}})
  };
}
function title(p, attributes = {}) {
  return {
    sigunguCd: '47150', bjdongCd: '42027', platGbCd: p.platGbCd, bun: p.bun, ji: p.ji,
    mainPurpsCdNm: '단독주택', ...attributes
  };
}
function results(...rows) {
  return response({items: {item: rows.length === 1 ? rows[0] : rows}, totalCount: String(rows.length)});
}

function mock(reply) {
  const requests = [], cache = new Map();
  const getScriptCache = () => ({
    get: k => cache.get(k) ?? null,
    put: (k, v, ttl) => {
      assert.equal(ttl, 21600);
      cache.set(k, v);
    }
  });
  const fetchAll = batch => {
    const params = Array.from(batch, req => Object.fromEntries(new URL(req.url).searchParams));
    requests.push(params);
    return params.map(p => reply(p, requests.length));
  };
  const run = vm.runInNewContext(lookup + '\nbld_', {
    UrlFetchApp: {fetchAll}, CacheService: {getScriptCache}, Utilities: {sleep() {}}, DATA_KEY: 'test'
  });
  return {requests, cache, get: ps => JSON.parse(JSON.stringify(run(ps.join(','))))};
}

test('ordinary and mountain parcels with identical lot numbers stay distinct regardless of batch index', () => {
  const a = pnu(327, 2), b = pnu(322, 1), c = pnu(322, 1, true);
  for (const batch of [[a, b, c], [c, b, a]]) {
    const h = mock(p => results(title(p, {mainPurpsCdNm: p.platGbCd === '1' ? '창고시설' : '단독주택'})));
    h.cache.set('bld2' + b, '["창고시설"]');
    const out = h.get(batch.concat(b));
    assert.deepEqual(out, {v: 3, b: {[a]: ['단독주택'], [b]: ['단독주택'], [c]: ['창고시설']}, e: {}, error: ''});
    assert.deepEqual(h.requests[0].map(p => p.platGbCd), batch.map(id => id === c ? '1' : '0'));
    assert.deepEqual(h.get(batch.reverse()), out);
    assert.equal(h.requests.length, 1);
  }
});

test('a valid empty reply never switches to the other lot type, and is not cached', () => {
  const a = pnu(319), b = pnu(319, 0, true);
  const h = mock(p => p.platGbCd === '1' ? results(title(p)) : response({totalCount: 0, items: ''}));
  assert.deepEqual(h.get([a, b]), {v: 3, b: {[a]: [], [b]: ['단독주택']}, e: {}, error: ''});
  assert.equal(h.requests.length, 1);
  assert.deepEqual(h.get([a]).b, {[a]: []});
  assert.deepEqual(h.requests[1].map(p => p.platGbCd), ['0']);
});

test('retry only failed parcels and never lose a successful neighbour', () => {
  const a = pnu(327, 2), b = pnu(322, 1);
  const h = mock((p, n) => n === 1 && p.bun === '0322' ? response(null, '99') : results(
    title(p, {bun: Number(p.bun), ji: Number(p.ji)}), title(p, {mainPurpsCdNm: '창고시설'})
  ));
  const out = h.get([a, b]);
  assert.deepEqual(out.b[a], ['단독주택', '창고시설']);
  assert.deepEqual(out.b[b], out.b[a]);
  assert.deepEqual(out.e, {});
  assert.deepEqual(h.requests.map(batch => batch.map(p => p.bun)), [['0327', '0322'], ['0322']]);
});

test('incomplete, wrongly matched or failed responses never become confirmed zeroes or cached uses', () => {
  const id = pnu(322, 3);
  const errors = [
    p => results(title(p, {sigunguCd: '47151'})), p => results(title(p, {bjdongCd: '49999'})),
    p => results(title(p, {platGbCd: '1'})), p => results(title(p, {bun: '0321'})),
    p => results(title(p, {ji: ''})), p => results(title(p, {mainPurpsCdNm: ' '})),
    p => results(title(p, {mainPurpsCdNm: ['단독주택']})),
    p => response({totalCount: 31, items: {item: Array(30).fill(title(p))}}),
    () => response({totalCount: 1, items: ''}), () => response({}), () => response(null, '03'),
    () => response({totalCount: 0}, '00', 503), () => ({getResponseCode: () => 200, getContentText: () => ''}),
    () => { throw Error('temporary interruption'); }
  ];
  for (const fail of errors) {
    const h = mock(fail), out = h.get([id]);
    assert.ok(out.e[id] && out.error);
    assert.deepEqual(out.b, {});
    assert.equal(h.cache.size, 0);
    assert.equal(h.requests.length, 2);
  }
});

test('invalid PNU flag is not silently treated as ordinary land', () => {
  const a = '4715042027003220001';
  const h = mock(p => results(title(p)));
  assert.ok(h.get([a]).e[a]);
  assert.equal(h.requests.length, 0);
});

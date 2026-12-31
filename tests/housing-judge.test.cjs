'use strict';

// Offline integration tests. The VM has no browser network/storage or project settings.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {test} = require('node:test');
const vm = require('node:vm');

const lot = '4715099999';
const address = '경상북도 김천시 가상면 가상리 1';
const rect = (x, y, w, h) => [[x,y], [x+w,y], [x+w,y+h], [x,y+h], [x,y]];
const site = rect(128, 36, .0006, .0006);
const polygon = r => ({type:'Polygon', coordinates:[r]});

function building(n, x, y, mountain = false) {
  const id = lot + (mountain ? '1' : '0') + String(n).padStart(4, '0') + '0000';
  return {
    properties:{bd_mgt_sn:id + '000001', rd_nm:'길', buld_no:'1'},
    geometry:polygon(rect(x, y, .00004, .00004))
  };
}

async function screen({features = [], partial = false, fail = false, version = 3} = {}) {
  const requested = [];
  const ctx = vm.createContext({
    AbortController, URLSearchParams,
    createImageBitmap:async () => { throw Error('Offline tile'); },
    setTimeout(){}, clearTimeout(){}, setInterval(){}, clearInterval(){},
    KT_CFG:{endpoint:'mock://registry'},
    BFGeo:{
      findParcel:async () => ({pnu:lot + '100010000', addr:address, jibun:'1 대'}),
      jibunInfo:() => ({name:'대', code:'대'}),
      vwData:async (layer, args) => layer === 'LP_PA_CBND_BUBUN' && args.attrFilter
        ? {status:'OK', features:[{geometry:polygon(site)}]}
        : {status:'NOT_FOUND', features:[]},
      shiftAt:async () => null,
      nedQuery:async () => [['계획관리지역','1']],
      landChar:async () => ({use:'대지'}),
      buildings:async () => ({features, partial})
    },
    fetch:async url => {
      const params = new URL(url, 'mock://test').searchParams;
      let body = {};
      if (params.get('action') === 'eco') body = {f:[]};
      if (params.get('action') === 'bld') {
        const ids = params.get('pnu').split(',');
        requested.push(...ids);
        body = {v:version, b:{}, e:{}};
        for (const id of ids) {
          if (fail) body.e[id] = '조회 실패';
          else body.b[id] = ['단독주택'];
        }
      }
      return {ok:params.has('action'), json:async () => body, text:async () => JSON.stringify(body)};
    }
  });
  ctx.window = ctx;
  for (const file of ['screen-rules.js', 'screen.js']) {
    vm.runInContext(readFileSync(join(__dirname, '..', 'docs', file), 'utf8'), ctx, {filename:file});
  }
  const D = await ctx.Screen.run(address);
  const judge = (biz = 'normal', data = D) => ctx.Screen.judge(data, '', [], {biz});
  return {D, judge, requested, ctx};
}

function summary(result, state) {
  const row = result.rows.find(r => r.id === 's4');
  const hs = result.sum.housing;
  assert.equal(row.housing, hs);
  assert.equal(hs.state, state);
  if (state === 'review') {
    assert.match(row.v, /확인 필요/);
    assert.equal(result.sum.verdict, '확인 필요');
  }
  if (state === 'exempt') assert.match(row.v, /특례/);
  return hs;
}

test('건물 조회의 정상 0건과 조회 누락을 구분한다', async () => {
  const complete = await screen();
  const incomplete = await screen({partial:true});
  const result = complete.judge();
  assert.equal(summary(result, 'clear').count, 0);
  assert.equal(result.sum.verdict, '가능');
  assert.equal(summary(incomplete.judge(), 'review').partial, true);
});

for (const [name, options] of [['대장 조회 실패', {fail:true}], ['구버전 대장 응답', {version:2}]]) {
  test(name + ' 시 확인 필요로 표시하고 주택 수나 배치 제외에 넣지 않는다', async () => {
    const {judge, D} = await screen({...options, features:[building(2,128.001,36.0001)]});
    const hs = summary(judge(), 'review');
    assert.equal(hs.count, 0);
    assert.equal(hs.failed, 1);
    assert.equal(hs.unknown, 1);
    assert.ok(!D.cells.some(c => /^주택/.test(c.no)));
    const exempt = summary(judge('village'), 'exempt');
    assert.equal(exempt.failed, 1);
    assert.equal(exempt.distance, 0);
    summary(judge(), 'review');
  });
}

test('주소가 같아도 산·일반 지번은 따로 조회하고 같은 지번의 여러 동은 도형을 보존한다', async () => {
  const first = building(2,128.001,36.0001);
  const {D, judge, requested} = await screen({features:[
    first, first, building(2,128.001,36.0002), building(2,128.001,36.0003,true)
  ]});
  assert.deepEqual(requested.sort(), [lot+'100020000', lot+'200020000']);
  assert.equal(D.houses.length, 3);
  assert.equal(summary(judge(), 'review').count, 2);
});

test('부지 경계를 좁히면 외벽까지 거리를 다시 계산하고 원본은 유지한다', async () => {
  const {D, judge, ctx} = await screen({features:[building(2,128.0026,36.0001)]});
  assert.equal(summary(judge(), 'clear').count, 1);
  assert.ok(D.houses[0].d > 175 && D.houses[0].d < 185);
  // 대상 직사각형이 원래 부지 안에 전부 들어가는 경우의 교집합만 모의한다.
  ctx.polygonClipping = {intersection:(_parcel, selected) => selected};
  const clipped = ctx.Screen.siteView(D, [rect(128,36,.0002,.0006)]);
  assert.equal(summary(judge('normal',clipped), 'clear').count, 0);
  assert.equal(summary(judge(), 'clear').count, 1);
});

test('일반형은 200m 미만 주택 5곳이면 전체 부지를 제외하고 특례 선택·해제 시 다시 산출한다', async () => {
  const features = Array.from({length:5}, (_, i) => building(i+2,128.001,36.0001+i*.00008));
  const {D, judge} = await screen({features});
  const result = judge(), hs = summary(result,'block');
  assert.equal(hs.count, 5);
  assert.equal(hs.nearCount, 5);
  assert.equal(hs.distance, 200);
  assert.match(hs.reason,/사내/);
  assert.equal(result.sum.verdict, '불가');
  assert.equal(result.sum.ok, 0);
  assert.ok(D.cells.length && D.cells.every(c => /^주택/.test(c.no)));
  const special = summary(judge('village'),'exempt');
  assert.equal(special.count,5);
  assert.match(special.reason,/요건.*확인/);
  assert.ok(!D.cells.some(c => /^주택/.test(c.no)));
  summary(judge(),'block');
});

test('미등재·조회 실패 건물은 다섯 번째 주택으로 셀 수 없다', async () => {
  const features = Array.from({length:5}, (_, i) => building(i+2,128.001,36.0001+i*.00008));
  const {D, judge} = await screen({features});
  D.houses[4].use = [];
  const hs = summary(judge(),'review');
  assert.equal(hs.count,4);
  assert.equal(hs.unknown,1);
  assert.equal(hs.failed,0);
  D.houses[4].use = ['단독주택'];
  D.houses[4].fail = true;
  assert.equal(summary(judge(),'review').count,4);
  assert.ok(!D.cells.some(c => /^주택/.test(c.no)));
});

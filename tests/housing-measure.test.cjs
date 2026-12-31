'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function harness() {
  const cache = new Map();
  const ctx = vm.createContext({setTimeout(){}, localStorage:{
    getItem: k => cache.get(k) || null, setItem: (k,v) => cache.set(k,v)
  }});
  ctx.window = ctx;
  for (const name of ['screen-rules.js','screen.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname,'..','docs',name),'utf8'),ctx);
  }
  return {H:ctx.Screen.housing, cache};
}
const sn = '47150999990000300000001';
const p = '4715099999100030000';
const q = '4715099999200030000';
function rect(x, y, w, h) { return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]]; }
const parcel = [{rings:[{r:rect(0,0,10,10)}]}];
function building(...rings) {
  return {geometry:{type:'MultiPolygon', coordinates:rings.map(r=>[r])}, properties:{bd_mgt_sn:sn}};
}
const tier = {tiers:[{d:200,n:5}]};

test('관리번호 11자리 변환, 불명확한 번호는 각각 미확인', async () => {
  const {H} = harness();
  assert.equal(H.toPnu(sn), p);
  assert.equal(H.toPnu(sn.slice(0,10)+'1'+sn.slice(11)), q);
  for (const bad of ['','1234',sn.slice(0,10)+'2'+sn.slice(11),'not-a-number']) assert.equal(H.toPnu(bad),'');
  const a = building(rect(60,1,1,1)), b = building(rect(63,1,1,1));
  delete a.properties; delete b.properties;
  const result = H.read({features:[a,b,{geometry:null}]});
  assert.ok(result.partial);
  const houses = H.measure(result.pool,parcel,null,1,1,200);
  await H.lookup(houses,null);
  const s = H.assess({houses},tier,false);
  assert.equal(s.unknown,2); assert.equal(s.count,0); assert.equal(s.state,'review');
});

test('외벽 역방향 최단거리, 교차, 내부, 여러 외곽선, 지적 보정', () => {
  const {H} = harness();
  const measure = (f, shift) => H.measure(H.read({features:[f]}).pool,parcel,shift,1,1,200)[0];
  assert.equal(measure(building(rect(-5,18,20,1))).d,8);
  assert.equal(measure(building(rect(2,-1,1,20))).d,0);
  assert.equal(measure(building(rect(7,7,1,1))).d,0);
  const m = measure(building(rect(400,1,2,1),rect(25,1,2,1)), {dx:5,dy:0});
  assert.equal(m.d,10); assert.equal(m.c[1],26);
});

test('표시 반올림과 별개로 거리 기준 적용, 같은 지번은 가장 가까운 동으로 한 번만 센다', () => {
  const {H} = harness();
  const data = H.read({features:[210.01,210,209.99,110,110.01].map(x=>building(rect(x,0,1,1)))});
  const houses = H.measure(data.pool,parcel,null,1,1,200);
  assert.equal(houses.length,3);
  houses.forEach((h,i)=>{h.pnu=String(i);h.use=['주택'];});
  const s=H.assess({houses},tier,false);
  assert.equal(s.nearCount,0);assert.equal(s.count,3);
  houses.push({...houses[0],d:140});
  assert.equal(H.group(houses.reverse()).home[0].d,100);
  assert.equal(H.assess({houses},tier,false).state,'review');
});

test('구 캐시는 무시하고, v3 캐시만으로도 판정 가능하며, 기한이 지나면 다시 조회한다', async () => {
  const {H,cache}=harness();
  cache.set('bld:'+p,'["공장"]');
  let calls=0;
  const lookup = async () => {calls++;return {v:3,b:{[p]:['단독주택']},e:{}};};
  const a=[{pnu:p,d:50}];
  await H.lookup(a,lookup);
  assert.equal(H.assess({houses:a},tier,false).count,1);
  const b=[{pnu:p,d:60}];
  await H.lookup(b,lookup);
  assert.equal(calls,1);assert.equal(H.kind(b[0]),'home');
  cache.set('bld:v3:'+p,JSON.stringify({use:['공장'],until:Date.now()-1}));
  await H.lookup(b,lookup);assert.equal(calls,2);assert.equal(H.kind(b[0]),'home');
});

test('배치 일부 응답, 0건, 실패·누락·정상 비주거 구분, 실패 재시도', async () => {
  const {H}=harness();
  const rows = Array.from({length:22},(_,i)=>({pnu:'47150999991'+String(i+1).padStart(4,'0')+'0000',d:10+i}));
  let requests=0;
  await H.lookup(rows,async keys=>{
    requests++;
    if(requests===1)throw Error('network');
    if(requests===3)return null;
    const b=Object.fromEntries(keys.map(k=>[k,['창고시설']]));
    if(requests===2){b[keys[0]]=[];b[keys[1]]=['단독주택'];delete b[keys[2]];}
    return {v:3,b,e:{}};
  });
  assert.equal(requests,4);
  const s=H.assess({houses:rows},tier,false);
  assert.equal(s.count,1);assert.equal(s.failed,1);assert.equal(s.unknown,2);
  assert.equal(s.partial,true);assert.equal(s.state,'review');
  assert.equal(H.group(rows).non.length,19);
  assert.equal(H.assess({houses:[]},null,false).state,'review');
  assert.equal(H.assess({houses:[]},{tiers:[]},false).state,'clear');
});

test('소수 거리 경계값 및 시군 자료 불확실성 처리', () => {
  const {H} = harness();
  const houses = [40,80,100,154,200].map((d,i)=>({d,pnu:String(i+1),use:['단독주택']}));
  const judge = (rule=tier) => H.assess({houses},rule,false);
  assert.equal(judge().nearCount,2);
  assert.equal(judge().count,4);
  assert.equal(judge().state,'clear');
  assert.equal(judge(null).state,'review');
  assert.equal(judge({...tier,unverified:true}).state,'review');
  assert.equal(judge({tiers:[{d:100,n:2}],unverified:true}).state,'review');
  assert.equal(judge({tiers:[{d:100,n:2}],auto:1}).state,'review');
  houses[4].d = 200.01;
  assert.equal(judge().count,4);
  houses[4].d = 199.99;
  assert.equal(judge().state,'block');
  assert.equal(judge(null).state,'block');
  assert.equal(H.assess({houses,buildingPartial:true},tier,false).state,'review');
  houses[4].d = NaN;
  assert.equal(judge().state,'review');
  houses[4].d = 0;
  assert.equal(judge().state,'review');
});

test('건물 응답 누락 및 필지 누락은 정상 0건으로 처리하지 않는다', () => {
  const {H} = harness();
  for (const response of [null, {}, {features:null}, {features:[{geometry:null}]}]) {
    assert.equal(H.read(response).partial,true);
  }
  assert.equal(H.assess({houses:[],miss:['누락']},tier,false).state,'review');
  assert.equal(H.assess({houses:[]},tier,false).state,'clear');
});

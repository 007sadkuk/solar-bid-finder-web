'use strict';

// Run the production sun calculation with controlled DEM timing. No live data, DOM or network.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'screen.html'), 'utf8');
function block(start, end) {
  const a = html.indexOf(start), b = html.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, start);
  return html.slice(a, b);
}
const production = [
  block('var SUN={', 'function treeOpt()'),
  block('function sunPos(', '/* 💰'),
  block('function sunRun()', '/* ── 토지이음 확인도면으로'),
  block('function modSpec()', '/*'),
  block('function layAll()', '/* 기본안 모듈 수')
].join('\n');
const tick = () => new Promise(resolve => setImmediate(resolve));
function site(lon) {
  return {B:[lon,36], kx:90000, ky:110000, dlon:0.0001, dlat:0.0001,
    cells:[{p:0,ix:0,iy:0,st:0}], P:[{cellA:100}]};
}
function simulation() {
  const requests = [], card = {}, body = {}, updates = [];
  const c = vm.createContext({
    console, D:site(128), J:{sum:{cau:0}}, LAY:null, CINC:new Set(),
    MOD:{key:'a',rows:3,tilt:10,shade:25,mg:0.02,cau:false},
    MODS:{a:{kw:0.590,l:2.462,w:1.134},b:{kw:0.655,l:2.384,w:1.303}},
    num:1000, tree:0, DEM:()=>10, tp:null, requests, updates, body,
    $:id=>id==='sunCard'?card:id==='sunBody'?body:null, esc:String,
    revRun:()=>{},refreshAudit:()=>updates.push(c.SUNSUM),
    treeOpt:()=>({dir:'S',h:c.tree,w:100,s:5}),
    layout:()=>({tables:1,kwp:c.MODS[c.MOD.key].kw*c.num,cau:c.MOD.cau,tp:c.tp}),
    Screen:{
      demPrep:bounds=>new Promise((resolve,reject)=>requests.push({resolve,reject,bounds})),
      elev:(lon,lat)=>c.DEM(lon,lat)
    }
  });
  c.window = c;
  vm.runInContext(production, c);
  return c;
}

test('기존 부지 결과를 즉시 비우고 뒤늦은 응답이 현재 부지를 덮지 않는다', async () => {
  const c = simulation();
  c.layAll(); c.requests[0].resolve(); await tick();
  assert.equal(c.SUNSUM.bad, 0);
  const first = c.__SITE_REV;
  c.D = site(127); c.layAll(); await tick();
  assert.equal(c.SUNSUM, null);
  assert.equal(c.SUN.ann, null);
  assert.notEqual(c.__SITE_REV,first);
  const oldBrief = c.__BRIEF = {siteRev:c.__SITE_REV, sun:null};
  c.D = site(129); c.layAll();
  assert.equal(c.requests.length,3);
  c.requests[2].resolve(); await tick();
  const final = c.SUNSUM;
  assert.equal(final.siteRev,c.__SITE_REV);
  assert.equal(oldBrief.sun,null);
  c.requests[1].resolve(); await tick();
  assert.equal(c.SUNSUM,final);
  assert.equal(c.SUN.site,c.D);
});

test('모듈 변경 중 늦게 실패한 종전 요청은 무시하고 같은 보고서의 연간 발전량만 갱신', async () => {
  const c=simulation();
  c.layAll(); c.MOD.key='b'; c.layAll();
  const key=c.nextAuditKey();
  assert.notEqual(key,c.nextAuditKey());
  c.__BRIEF={siteRev:c.__SITE_REV,auditKey:key,sun:null};
  c.requests[1].resolve(); await tick();
  c.requests[0].reject(Error('이전 요청')); await tick();
  assert.equal(c.SUNSUM.kwp,655);
  assert.equal(c.SUNSUM.annualKwh, Math.round(c.SUN.ann*365*655));
  assert.equal(c.__BRIEF.sun,c.SUNSUM);
  assert.equal(c.__BRIEF.auditKey,key);
  assert.equal(c.updates.at(-1),c.SUNSUM);
  assert.doesNotMatch(c.body.innerHTML,/이전 요청/);
  assert.match(c.body.innerHTML,/655kWp/);
});

test('590 → 655W, 목표량 변경, 음영각 변경 시 발전량과 캐시를 다시 판단',async()=>{
  const c=simulation();
  c.layAll(); c.requests[0].resolve(); await tick();
  const initial=c.SUNSUM;
  c.MOD.key='b'; c.layAll();
  assert.equal(c.SUNSUM,null);
  c.requests[1].resolve(); await tick();
  assert.ok(c.SUNSUM.annualKwh>initial.annualKwh);
  const a=c.SUN.ann;
  c.num=500; c.layAll();
  assert.equal(c.requests.length,2);
  assert.equal(c.SUNSUM.annualKwh,Math.round(327.5*365*a));
  c.MOD.shade=30; c.layAll(); c.requests[2].resolve(); await tick();
  assert.ok(c.SUN.ann<a);
  c.tree=25; c.sunRun(); c.requests[3].resolve(); await tick();
  assert.ok(c.SUNSUM.loss>0);
});

test('폐기된 지형값 및 일부 표고 누락을 무손실로 판정하지 않는다',async()=>{
  const c=simulation();
  c.layAll(); c.requests[0].resolve(); await tick();
  c.D=site(129); c.DEM=lon=>lon>129.01?NaN:5;
  c.layAll(); c.requests[1].resolve(); await tick();
  assert.equal(c.SUNSUM,null);
  assert.equal(c.SUN.ann,null);
  assert.equal(c.SUN.blk,null);
  assert.match(c.body.innerHTML,/표고자료/);
  c.DEM=()=>10; c.sunRun(); c.requests[2].resolve(); await tick();
  assert.equal(c.SUNSUM.bad,0);
});

test('현재 경계 보정과 구역 선택에 맞춰 음영을 산정하고 유효 면적 0이면 결과를 비운다',async()=>{
  const c=simulation();
  c.D.shift={dx:.002,dy:-.003};
  c.D.cells.push({ix:5,iy:0,p:0,st:1});
  c.DEM=lon=>lon>128.0023?-(lon-128.0023)*90000:0;
  c.layAll(); c.requests[0].resolve(); await tick();
  assert.ok(c.requests[0].bounds[0]>128.002-2040/90000);
  assert.equal(c.SUNSUM.bad,0);
  c.MOD.cau=true; c.layAll();
  assert.equal(c.SUNSUM.bad,.5);
  c.CINC.add('5,0');c.layAll();
  assert.equal(c.SUNSUM.bad,1);
  c.D.cells[1].no='제외'; c.layAll();
  assert.equal(c.SUNSUM,null);
  assert.equal(c.SUN.ann,null);
});

test('법면 통판은 실제 경사로 계산하고 평지 앞줄 그림자를 더하지 않는다',async()=>{
  const c=simulation(); c.tp={asp:175,tilt:25};
  c.layAll(); c.requests[0].resolve(); await tick();
  assert.equal(c.SUNSUM.annualKwh,590*1312);
  assert.match(c.body.innerHTML,/25.0°/);
});

test('연속 검색 시 이전 결과와 진행률, 뒤늦은 오류가 남지 않는다',async()=>{
  const c=simulation(), elements={addr:{value:'첫 번째'}}, pending=[], progress=[];
  c.$=id=>elements[id]||={};
  c.EMB=true;
  c.stepsDone=()=>{};
  c.prog=note=>progress.push(note);
  c.Screen.run=(t,onProgress)=>new Promise((resolve,reject)=>pending.push({onProgress,reject}));
  c.__BRIEF={siteRev:'prev'};
  vm.runInContext(block('var requestNo=', '/* 검색 히스토리'),c);
  c.go();
  assert.equal(c.D,null);
  assert.equal(c.__BRIEF,null);
  assert.equal(elements.res.hidden,true);
  elements.addr.value='두 번째';
  c.go();
  pending[1].onProgress('새 검색');
  pending[0].onProgress('느린 검색');
  pending[1].reject(Error('현재 오류')); await tick();
  pending[0].reject(Error('이전 오류')); await tick();
  assert.deepEqual(progress,['새 검색']);
  assert.equal(elements.m.textContent,'현재 오류');
  assert.equal(elements.go.disabled,false);
});

// Run the complete inline report script. The map has no parcels, and logo loading stays local.
const briefHtml=fs.readFileSync(path.join(__dirname,'..','docs','brief.html'),'utf8');
const briefJs=briefHtml.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
function report(housing,{requested='wanted',biz='general',saved=null,noOpener=false,rows=[],audit}={}){
  const nodes={}, events={};
  const O={auditKey:'wanted',siteRev:'r1',addr:'가상 테스트',biz,ok:100,total:100,audit,
    rows:[{id:'s4',v:'해당없음',d:'등록 안 됨',housing},...rows]};
  const c={
    URLSearchParams,location:{search:'?auditKey='+requested,reload:()=>{c.reloaded=true}},events,nodes,
    localStorage:{getItem:()=>JSON.stringify(saved||O)},
    opener:noOpener?null:{__BRIEF:O,__SITE_REV:'r1'},
    addEventListener:(k,f)=>{events[k]=f},
    document:{getElementById:id=>nodes[id]||={},createElement:()=>({getContext:()=>({fillRect(){}})})},
    fetch:()=>new Promise(()=>{}),printed:0,print:()=>{c.printed++}
  };
  c.window=c;
  vm.runInNewContext(briefJs,c);
  return c;
}

test('간단 보고서에 주택 판정 원문과 특례 요건 표시, 불완전 조회를 충족으로 판정하지 않음',()=>{
  const output=(h,options)=>report(h,options).nodes.deck.innerHTML;
  assert.match(output({state:'clear',reason:'주택 후보 3곳'}),/주택 후보 3곳/);
  assert.match(output({state:'block',reason:'사내 기준 · 200m 미만 주택 후보 5곳'}),/원안 이격 미충족/);
  assert.match(output({state:'review',reason:'건물 용도 미확인 2곳'}),/건물 용도 미확인 2곳/);
  const exempt=output({state:'exempt'},{biz:'village'});
  assert.match(exempt,/특례 요건 확인/);
  assert.doesNotMatch(exempt,/적용 제외/);
  for(const hs of [undefined,{state:'clear',partial:true},{state:'clear',unknown:1}]){
    const content=output(hs);
    assert.match(content,/주택 이격 확인 필요/);
    assert.doesNotMatch(content,/해당없음|조례 미등록 → 법 기준 200m|설치 가능/);
  }
});

test('보고서와 저장본의 식별자가 다르거나 원본 배치가 변경되면 인쇄 및 PPT 차단',async()=>{
  const c=report({state:'clear'});
  c.nodes.bPrint.onclick();
  assert.equal(c.printed,1);
  c.opener.__SITE_REV='r2';
  c.nodes.bPrint.onclick();
  c.nodes.bPpt.onclick(); await tick();
  assert.equal(c.printed,1);
  assert.equal(c.nodes.bPpt.disabled,true);
  assert.equal(c.nodes.bPrint.disabled,true);
  assert.doesNotMatch(c.nodes.deck.innerHTML,/<section/);
  const ctrl=report(null);
  ctrl.opener.__BRIEF.auditKey='another';
  ctrl.events.beforeprint();
  assert.doesNotMatch(ctrl.nodes.deck.innerHTML,/<section/);
  const pending=report({state:'clear'},{audit:{level:'check',issues:[{code:'SHADE',title:'음영 계산 중'}]}});
  pending.opener.__BRIEF.audit={level:'pass',issues:[]};
  pending.nodes.bPrint.onclick();
  assert.equal(pending.reloaded,true);
  assert.equal(pending.printed,0);
  for(const options of [{requested:'another'},{requested:''},{noOpener:true,saved:{auditKey:'other',siteRev:'r1'}}]){
    assert.doesNotMatch(report(null,options).nodes.deck.innerHTML,/<section/);
  }
  assert.match(report(null,{noOpener:true}).nodes.deck.innerHTML,/<section/);
});

test('진입로 확인 필요를 접도 확인으로 바꾸거나 주변 도로 폭을 접도 폭으로 쓰지 않는다',()=>{
  const output=row=>report({state:'clear'},{rows:[{id:'s2',d:'도로 폭 12m',...row}]}).nodes.deck.innerHTML;
  for(const row of [
    {v:'확인 필요(진입로 연결 미확인)'},
    {v:'확인 필요(도로 자료 불일치)',road:{contact:false,gap:1.1}},
    {v:'확인됨(현황도로 폭 6m)',road:{contact:null,width:6}},
    {v:'주의(현황도로 폭 3m)',road:{contact:true,width:3}}
  ])assert.doesNotMatch(output(row),/도로에 접함|확인됨/);
  const valid=output({v:'확인됨(현황도로 폭 5m)',road:{contact:true,width:5}});
  assert.match(valid,/5m 도로에 접함/);
  assert.doesNotMatch(valid,/12m 도로에 접함/);
});

test('환경·재해 평가 보류를 대상 아님으로 해석하지 않고 감사 결과를 표지에 우선 반영',()=>{
  const output=(rows,audit)=>report({state:'clear'},{rows,audit}).nodes.deck.innerHTML;
  const unverified=output([{id:'s1',v:'확인 필요'},{id:'s10',v:'수동확인필요'}],
    {level:'check',issues:[{code:'ENV',title:'환경·재해 자료 확인'}]});
  assert.match(unverified,/환경·재해 자료 확인/);
  assert.match(unverified,/협의 대상 여부 확인/);
  assert.doesNotMatch(unverified,/대상 아님|미달|설치 가능/);
  const clear=output([{id:'s1',v:'대상 아님(면적 기준)'},{id:'s10',v:'대상 아님'}]);
  assert.equal(clear.match(/대상 아님/g).length,2);
  const blocked=output([],{level:'block',issues:[{code:'SLOPE',title:'경사 기준 미충족'}]});
  assert.match(blocked,/원안 불가/);
  assert.match(blocked,/경사 기준 미충족/);
  assert.doesNotMatch(blocked,/설치 가능/);
  assert.match(output([],{level:'condition',issues:[]}),/조건 있음/);
  assert.match(output([],{level:'pass',issues:[]}),/특이사항 없음/);
});

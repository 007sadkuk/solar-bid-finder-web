// Run the actual inline report with synthetic reports, no browser credentials or remote resources.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../docs/onepage.html'), 'utf8');
const script = new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1], {filename: 'onepage.html'});

function brief(changes = {}, override = {}) {
  const statuses = {
    b: {v:'해당없음'}, c: {v:'해당없음'}, d: {v:'해당없음'}, h: {v:'해당없음'},
    s1: {v:'대상 아님(면적 기준)'}, s10: {v:'대상 아님'}, s8: {v:'해당없음'},
    s2: {v:'확인됨', road:{width:6, contact:true}},
    s4: {v:'해당없음', housing:{state:'clear',count:0,ruleKnown:true,reason:'주택 기준 충족'}}, ...override
  };
  return {
    auditKey:'first', siteRev:'site-A', total:7200, ok:7200, cau:0,
    addr:'경상북도 가상시 가상면 시험리', biz:'general',
    rows:Object.entries(statuses).map(([id, row]) => ({id, ...row})),
    ordMean:3, ordDeg:15, sun:{bad:.1,loss:.02,siteRev:'site-A'},
    lay:{kw:.6,mods:1000,set:2}, layoutDone:true, baseMods:1000, fullMods:1000, modKw:.6,
    ...changes
  };
}

function render(source, query='?auditKey=first', cache=null) {
  const listeners = {}, passed = {open:false}, bar = {}, opener = {__BRIEF:source,__SITE_REV:source.siteRev};
  const pg = {innerHTML:'',querySelector:s=>s==='.passed'?passed:null,scrollHeight:1123,
    classList:{add(){},remove(){}},style:{removeProperty(){},setProperty(){}}};
  const button={};
  const state = {opener,passed,bar,listeners,pg,reloads:0,button,prints:0};
  const ctx = {
    document:{
      getElementById:id=>id==='pg'?pg:button, querySelector:()=>bar,
      createElement:()=>({getContext:()=>({fillRect(){}})})
    },
    window:{opener,addEventListener:(k,cb)=>{listeners[k]=cb},print(){state.prints++}},
    siteRev:source.siteRev,
    location:{search:query,reload:()=>{state.reloads++}}, URLSearchParams,
    localStorage:{getItem:()=>JSON.stringify(cache)},
    setInterval(cb){state.tick=cb;return 1},clearInterval(){state.tick=null}
  };
  script.runInNewContext(ctx);
  const body=pg.innerHTML;
  return {...state,body,top:body.split('<details')[0],passedRows:body.split('<details')[1]||'',
    verdict:(body.match(/종합 판정.*?<b[^>]*>(.*?)<\/b>/)||[])[1], counter:state};
}

test('all five checks pass, normal items stay below the map and reopen only for print', () => {
  const r = render(brief());
  assert.equal(r.verdict,'A+ · 최우수');
  assert.match(r.passedRows,/충족 항목 5개/);
  assert.doesNotMatch(r.top,/주택 기준 충족/);
  assert.match(r.passedRows,/주택 기준 충족/);
  r.listeners.beforeprint();
  assert.equal(r.passed.open,true);
  r.listeners.afterprint();
  assert.equal(r.passed.open,false);
  r.passed.open=true;
  r.listeners.beforeprint();
  r.listeners.afterprint();
  assert.equal(r.passed.open,true);
});

test('a changed live site blocks print even if a matching cached report exists',async()=>{
  assert.match(render(brief({auditKey:'new'}),'?auditKey=first',brief()).body,/일치하는 자료가 없습니다/);
  for (const event of ['focus','button','beforeprint']) {
    const r=render(brief(),'?auditKey=first',brief());
    assert.equal(r.verdict,'A+ · 최우수');
    r.opener.__SITE_REV='changed-site';
    if(event==='button')r.button.onclick();
    else r.listeners[event]();
    await Promise.resolve();
    assert.equal(r.button.disabled,true);
    assert.equal(r.counter.prints,0);
    assert.doesNotMatch(r.pg.innerHTML,/A\+|최우수/);
    assert.match(r.pg.innerHTML,/일치하는 자료가 없습니다/);
  }
  const r=render(brief());
  r.button.onclick();
  assert.equal(r.counter.prints,1);
  r.opener.__BRIEF.audit={issues:[{level:'block'}]};
  r.listeners.beforeprint();
  assert.equal(r.counter.reloads,1);
  assert.doesNotMatch(r.pg.innerHTML,/최우수/);
});

test('verified exclusions do not reduce the grade a second time',()=>{
  const audit=require('../docs/site-audit.js');
  const cases={b:'보호지역',c:'멸종위기',d:'생태자연도 1등급',h:'경관보전지역',s8:'농업진흥구역'};
  for(const [id,reason] of Object.entries(cases)){
    const source=brief({no:80,ok:7120,why:[[reason,80]]},{[id]:{v:'회피',a:80}});
    source.audit=audit.run(source);
    assert.ok(source.audit.passed.some(x=>x.code==='EXCLUDED'),id);
    const page=render(source);
    assert.equal(page.verdict,'A+ · 최우수',id);
    assert.match(page.passedRows,/제외 반영/);
    source.why=[];
    source.audit=audit.run(source);
    assert.equal(render(source).verdict,'판정 보류');
  }
});

test('no adjacent watercourse is not inverted into a favorable drainage claim', () => {
  const r=render(brief({}, {f5:{v:'수동확인필요',d:'맞닿은 구거·하천 필지 없음 — 빗물을 어디로 뺄지 배수 계획 필요'}}));
  assert.match(r.top,/배수 경로 확인/);
  assert.equal(r.verdict,'A+ · 최우수');
  assert.doesNotMatch(r.body,/배수 유리|없음로|없음으로 방류/);
  const water=render(brief({}, {f5:{v:'주의(점용 확인)',d:'맞닿은 12(구거) — 점용허가 확인'}}));
  assert.match(water.top,/점용 필요 여부 확인/);
  assert.equal(water.verdict,'A+ · 최우수');
  assert.doesNotMatch(water.body,/배수 유리/);
});

test('slope is compared before rounding and D outranks missing layout', () => {
  const near=render(brief({ordMean:14.96}));
  assert.match(near.top,/14.96°/);
  assert.doesNotMatch(near.verdict,/부적합/);
  assert.match(render(brief({ordMean:14.99999})).top,/15° 직전/);
  for(const ordMean of [15,16]) {
    const r=render(brief({ordMean,lay:null,layoutDone:false}));
    assert.equal(r.verdict,'D · 원안 부적합');
    assert.match(r.top,/모듈 배치 미계산/);
  }
  assert.equal(render(brief({ordDeg:null,ordNone:true})).verdict,'A+ · 최우수');
  for (const ordDeg of [null,0,NaN,'15°']) assert.equal(render(brief({ordDeg})).verdict,'판정 보류');
});

test('zero valid modules is different from not run, conditional capacity, and bad data', () => {
  const zero={lay:null,layoutDone:true,baseMods:0,fullMods:0};
  assert.equal(render(brief(zero)).verdict,'D · 원안 부적합');
  const possible=render(brief({...zero,fullMods:112}));
  assert.match(possible.top,/조건부안 112장/);
  assert.doesNotMatch(possible.verdict,/부적합/);
  assert.equal(render(brief({...zero,layoutDone:false})).verdict,'판정 보류');
  assert.equal(render(brief({...zero,fullMods:null})).verdict,'판정 보류');
  assert.equal(render(brief({...zero,modKw:null})).verdict,'판정 보류');
  assert.equal(render(brief({fullMods:20})).verdict,'판정 보류');
  assert.equal(render(brief({lay:{kw:0,mods:1000}})).verdict,'판정 보류');
});

test('incomplete environmental sources cannot be hidden in compliant items', () => {
  for (const id of ['b','d','s1','s10']) {
    const r = render(brief({}, {[id]:{v:id==='s10'?'수동확인필요':'확인 불가'}}));
    assert.equal(r.verdict,'판정 보류');
    assert.match(r.top,/환경규제/);
    assert.doesNotMatch(r.passedRows,/환경규제/);
  }
});

test('missing, invalid and stale shade values never turn into A or NaN%', () => {
  for (const bad of [undefined,null,NaN,Infinity,-.1,1.1,'0.2']) {
    const r=render(brief({sun:{bad,siteRev:'site-A'}}));
    assert.equal(r.verdict,'판정 보류');
    assert.doesNotMatch(r.body,/NaN|Infinity/);
    assert.match(r.top,/음영 계산 결과 확인/);
  }
  assert.equal(render(brief({sun:{bad:0,siteRev:'site-B'}})).verdict,'판정 보류');
  assert.match(render(brief({sun:{bad:.1999999,siteRev:'site-A'}})).passedRows,/19\.99%/);
  for(const [bad,label] of [[0,'A · 충족'],[.2,'B · 조건'],[.5,'C · 신중']]) {
    const r=render(brief({sun:{bad,siteRev:'site-A'}}));
    assert.ok((bad===0?r.passedRows:r.top).includes(label));
  }
});

test('legacy reports respect an explicit area restriction and do not pass unexplained rejections', () => {
  assert.equal(render(brief({agp:{over:true,a:10500}})).verdict,'D · 원안 부적합');
  assert.equal(render(brief({verdict:'불가'})).verdict,'판정 보류');
});

test('road width is independent of road name, proximity never implies direct access', () => {
  const s2={v:'확인됨(현황도로 폭 3.5m)',d:'사업지 10m 안 실제 도로: 중앙로 폭 3.5m'};
  const near=render(brief({}, {s2:{...s2,road:{width:3.5,contact:false}}}));
  assert.match(near.top,/직접 연결되지 않음/);
  assert.doesNotMatch(near.top,/도로 접함/);
  const narrow=render(brief({}, {s2:{...s2,road:{width:3.5,contact:true}}}));
  assert.match(narrow.top,/진입로 폭 약 3.5m/);
  assert.equal(render(brief({}, {s2})).verdict,'판정 보류');
});

test('housing block applies to whole boundary, exemptions and unknowns remain visible', () => {
  const block=render(brief({why:[['주택 200m',3000]]},{s4:{housing:{state:'block',reason:'사내 기준 초과'}}}));
  assert.equal(block.verdict,'D · 원안 부적합');
  assert.match(block.top,/사내 기준 초과/);
  assert.doesNotMatch(block.body,/주택 이격 구간 제외 후/);
  const exempt={s4:{housing:{state:'exempt'}}};
  assert.match(render(brief({biz:'village'},exempt)).top,/특례 요건 확인/);
  assert.equal(render(brief({},exempt)).verdict,'판정 보류');
  for (const housing of [{state:'review'},{state:'clear',count:0,partial:true},{state:'clear',count:2,ruleKnown:false},{state:'clear'},null])
    assert.equal(render(brief({}, {s4:{v:'해당없음',housing}})).verdict,'판정 보류');
});

test('audit blocks win, checks shown before map, no cutoff or KEPCO scoring', () => {
  const checks=Array.from({length:6},(_,i)=>({category:'환경규제',level:'check',title:'확인'+i}));
  const grid={category:'한전 계통',level:'block',code:'KEPCO',title:'한전 용량'};
  assert.equal(render(brief({audit:{issues:[grid]}})).verdict,'A+ · 최우수');
  assert.equal(render(brief({audit:{issues:[{category:'인허가',level:'block',code:'GRID'}]}})).verdict,'A+ · 최우수');
  const r=render(brief({audit:{issues:[grid,...checks]}}));
  assert.equal(r.verdict,'판정 보류');
  assert.match(r.top.split("<div class='top'>")[0],/확인5/);
  assert.match(r.top,/확인0/);
  const block={level:'block',category:'인허가',title:'원안 제한',detail:'<x>'};
  const blocked=render(brief({audit:{issues:[...checks,block]}}));
  assert.equal(blocked.verdict,'D · 원안 부적합');
  assert.match(blocked.top,/원안 제한 · &lt;x&gt;/);
  assert.ok(blocked.top.indexOf('원안 제한')<blocked.top.indexOf('확인5'));
  assert.doesNotMatch(blocked.passedRows,/인허가|환경규제/);
});

test('cross-check and report disagreeing with a zero count stay provisional when source layers failed', () => {
  const audit = require('../docs/site-audit.js');
  const source=brief({lay:null,baseMods:0,fullMods:0,zoneError:true});
  source.audit=audit.run(source);
  assert.ok(source.audit.issues.some(i=>i.code==='ZERO'&&i.level==='check'));
  const r=render(source);
  assert.equal(r.verdict,'판정 보류');
  assert.match(r.top,/용도지역 자료 누락/);
  assert.doesNotMatch(r.top,/설치 불가/);
});

test('the report and site audit show the same housing, slope and shade flags only once', () => {
  const audit = require('../docs/site-audit.js');
  const source=brief({ordMean:15.01,sun:{bad:.25,siteRev:'site-A'}},
    {s4:{housing:{state:'block',reason:'주택 이격 초과'}}});
  source.audit=audit.run(source);
  const r=render(source);
  assert.equal(r.verdict,'D · 원안 부적합');
  for(const text of ['주택 이격 초과','평균 15.01','불리 면적 25%'])
    assert.equal(r.top.split(text).length,2,text);
});

test('report identity and revision are checked for both initial and deferred updates', () => {
  const mismatch=render(brief(),'?auditKey=wrong',brief({auditKey:'another'}));
  assert.match(mismatch.body,/일치하는 자료가 없습니다/);
  for (const changed of ['auditKey','siteRev','__SITE_REV','sunRev','same']) {
    const r=render(brief({sun:null}));
    if(changed==='__SITE_REV')r.opener.__SITE_REV='site-B';
    if(changed==='auditKey'||changed==='siteRev') r.opener.__BRIEF[changed]='changed';
    r.opener.SUNSUM={bad:.2,siteRev:changed==='sunRev'?'site-B':'site-A'};
    r.tick();
    assert.equal(r.counter.reloads,changed==='same'?1:0,changed);
  }
});

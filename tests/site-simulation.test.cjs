'use strict';
// Offline decision matrix. Run with node --test tests/site-simulation.test.cjs.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const SiteAudit = require('../docs/site-audit.js');

// Each table supplies its own expected result, independent of the production thresholds.
const homes = [
  ['일반 충족', 'general', {state:'clear', count:4, ruleKnown:true}, 'pass'],
  ['일부 누락', 'general', {state:'review', count:2, partial:true, failed:1}, 'check'],
  ['잘못된 충족 표시', 'general', {state:'clear', count:0, partial:true}, 'check'],
  ['주택 5곳', 'general', {state:'block', count:5}, 'block'],
  ['특례 전제', 'village', {state:'exempt', count:5}, 'condition']
];
const slopes = [
  [5,'pass'], [12,'pass'], [14.99999,'condition'], [15,'block'], [16,'block'], [null,'check']
];
const shades = [[.19,'pass'], [.20,'condition'], [.50,'condition'], [null,'check']];
const layouts = [
  // name, calculated, base/full module counts at 500 W, audit code, expected level
  ['100kWp',true,200,200,'LAYOUT','pass'],
  ['99.5kWp',true,199,199,'SMALL','condition'],
  ['기본안 0장',true,0,200,'BASE','condition'],
  ['전체 0장',true,0,0,'ZERO','block'],
  ['미계산',false,null,null,'LAYOUT','check'],
  ['협의안 수량 오류',true,200,100,'OUTPUT','check']
];
const labels = {block:'원안 불가', check:'확인 필요', condition:'조건 있음', pass:'특이사항 없음'};
const priorities = Object.keys(labels);

function sample(changes={}, overrides={}) {
  const rows = {
    b:{v:'해당없음'}, c:{v:'해당없음(생태자연도 기준)'}, d:{v:'해당없음'},
    e:{v:'해당없음'}, h:{v:'해당없음'}, g:{v:'해당없음(추정)'}, s8:{v:'해당없음'},
    s1:{v:'대상 아님(면적 기준)'}, s10:{v:'대상 아님'}, s9:{v:'해당없음'},
    s2:{road:{width:4,contact:true}}, s4:{housing:{state:'clear',count:0,ruleKnown:true}},
    ...overrides
  };
  return {biz:'general',total:2400,ok:2400,no:0,cau:0,ordMean:5,ordDeg:15,
    modKw:.5,layoutDone:true,baseMods:200,fullMods:200,siteRev:'A',sun:{siteRev:'A',bad:.19},
    rows:Object.entries(rows).map(([id,row])=>({id,...row})),...changes};
}

// Every issue must be visible, in urgency order, even if another finding already blocks the site.
function check(result, expected, scenario) {
  const {passed,issues,level,status} = result;
  const entries = [...issues,...passed];
  for (const row of entries) {
    assert.ok(SiteAudit.groups.includes(row.category),scenario);
    assert.ok(row.title && row.detail && !/NaN|Infinity|undefined/.test(row.detail),scenario);
  }
  const keys = entries.map(item=>item.code);
  assert.equal(new Set(keys).size,keys.length,scenario);
  assert.ok(passed.every(item=>item.level==='pass'),scenario);
  assert.ok(issues.every(item=>item.level!=='pass'),scenario);
  assert.deepEqual(Object.fromEntries(entries.map(item=>[item.code,item.level])),expected,scenario);
  const ranks = issues.map(item=>priorities.indexOf(item.level));
  assert.deepEqual(ranks,[...ranks].sort((a,b)=>a-b),scenario);
  const highest = priorities.find(p=>Object.values(expected).includes(p));
  assert.equal(level,highest,scenario);
  assert.equal(status,labels[highest],scenario);
}

// 5 housing × 6 slopes × 4 shade values × 6 layouts = 720 combinations.
for (const [name,done,base,full,code,layoutLevel] of layouts) {
  test('입지 조합 120건 · '+name, () => {
    let n=0;
    for (const [home,biz,housing,homeLevel] of homes)
      for (const [ordMean,slopeLevel] of slopes)
        for (const [bad,sunLevel] of shades) {
          const scenario = [name,home,'경사 '+ordMean,'음영 '+bad].join(' / ');
          const input=sample({biz,ordMean,layoutDone:done,baseMods:base,fullMods:full,
            sun:bad===null?null:{siteRev:'A',bad,loss:.02}}, {s4:{housing}});
          const result=SiteAudit.run(input);
          const expected={HOME:homeLevel,SLOPE:slopeLevel,ENV:'pass',ROAD:'pass'};
          // Do not duplicate a hard stop with the consequent zero, or demand shade for zero panels.
          if (code!=='ZERO' || (homeLevel!=='block' && slopeLevel!=='block')) expected[code]=layoutLevel;
          if (bad!==null || full!==0) expected.SHADE=sunLevel;
          check(result,expected,scenario);
          assert.equal(result.basic,done?base*.5:null,scenario);
          assert.equal(result.full,done?full*.5:null,scenario);
          if (bad===.5) assert.match(result.issues.find(x=>x.code==='SHADE').title,/50%/,scenario);
          if (bad===.2) assert.doesNotMatch(result.issues.find(x=>x.code==='SHADE').title,/50%/,scenario);
          n++;
        }
    assert.equal(n,120);
  });
}

test('주택 정보 누락·미분류·특례 불일치 시 통과 금지', () => {
  for (const housing of [null, {state:'exempt'}, {state:'clear',count:1,unknown:1},
    {state:'clear',count:1,failed:1}, {state:'clear',count:1,ruleKnown:false}]) {
    const a=SiteAudit.run(sample({}, {s4:{housing}}));
    assert.equal(a.level,'check');
    assert.deepEqual(a.issues.map(x=>x.code),['HOME']);
  }
});

test('자료 누락과 0장이 겹쳐도 원안 불가로 단정하지 않는다', () => {
  for (const [changes,code] of [[{missed:1},'PARCEL'],[{zoneError:true},'ZONE'],
    [{ecoError:true},'DATA'],[{verdict:'확인 필요'},'SOURCE'],[{ok:2500},'AREA']]) {
    const a=SiteAudit.run(sample({...changes,baseMods:0,fullMods:0,sun:null}));
    assert.equal(a.level,'check');
    assert.deepEqual(a.issues.map(x=>x.code).sort(),[code,'ZERO'].sort());
  }
});

test('회피 구역은 그 사유와 면적까지 대조한 경우에만 제외 반영으로 분류한다', () => {
  for (const [id,reason] of [['b','야생생물보호구역'], ['c','멸종위기종 서식'],
    ['d','생태자연도 1등급'], ['e','생태자연도 2등급 + 식생 양호'], ['s8','농업진흥구역']]) {
    for (const [no,why,level] of [
      [0,[],'check'], [100,[['경사 15° 이상 산림',100]],'check'],
      [99,[[reason,99]],'check'], [100,[[reason,100]],'pass']
    ]) {
      const a=SiteAudit.run(sample({ok:2400-no,no,why},{[id]:{v:'회피',a:100}}));
      assert.equal(a.level,level,id+' '+no);
      const visible=level==='pass' ? a.passed : a.issues;
      assert.ok(visible.some(x=>x.code==='EXCLUDED' && x.level===level));
      assert.ok(!a.passed.some(x=>x.code==='ENV'));
    }
  }
});

test('용량·경계가 다른 음영과 범위 밖 손실률은 확인 대상으로 남긴다', () => {
  for (const sun of [{bad:.1,siteRev:'B'}, {bad:.1,siteRev:'A',kwp:95}, {bad:.1,siteRev:'A',loss:1.1}]) {
    const a=SiteAudit.run(sample({sun,selectedMods:200,selectedKwp:100}));
    assert.equal(a.level,'check');
    assert.deepEqual(a.issues.map(x=>x.code),['SHADE']);
  }
});

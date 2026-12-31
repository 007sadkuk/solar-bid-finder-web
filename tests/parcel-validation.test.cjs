'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const source = readFileSync(join(__dirname,'..','docs','screen.js'),'utf8');
const address = '김천시 지례면 신평리 348-1';
const lot = '4715042027103480001';
const mountain = '4715042027203480001';
function harness(pnu=lot) {
  const geocoded=[], polygons=[];
  const ctx=vm.createContext({setTimeout(){},BFGeo:{
    findParcel:async addr=>{geocoded.push(addr);return {addr,pnu,jibun:'348-1 전'};},
    vwData:async (layer,args)=>{
      assert.equal(layer,'LP_PA_CBND_BUBUN');
      polygons.push(args.attrFilter);
      return {features:[{geometry:{type:'Polygon',coordinates:[[[128,36],[128.001,36],[128,36.001],[128,36]]]}}]};
    },
    jibunInfo:()=>({name:'전',code:'전'})
  }});
  ctx.window=ctx;
  vm.runInContext(source,ctx);
  // Stop at the first post-lookup progress event. No map or network is available in this VM.
  const run=text=>ctx.Screen.run(text,(_,percent)=>{if(percent===15) throw Error('validated');});
  return {geocoded,polygons,run,parse:text=>Array.from(ctx.Screen.parseInput(text))};
}

test('외 필지 표기 또는 첫 지번 주소 누락은 일부만 조회하지 않고 중단한다', async () => {
  const h=harness();
  for(const text of ['광명리 856 외 3필지','광명리 856외3개필지','광명리 856 (외 3필지)',
    '348-1, '+address,'산 348-1','신평리 348-1, 0000','신평리 348-1, 349 350']) {
    await assert.rejects(h.run(text),/전체 지번|첫 지번|주소 형식/);
  }
  assert.deepEqual(h.geocoded,[]);
});

test('쉼표로 잇는 같은 리 지번에 산 표기가 전파되지 않는다', () => {
  const h=harness();
  assert.deepEqual(h.parse('경북 김천시 지례면 신평리 산 348-1번지, 349, 산350-2, 349\n광명리856; 857'),
    ['경상북도 김천시 지례면 신평리 산348-1','경상북도 김천시 지례면 신평리 349',
     '경상북도 김천시 지례면 신평리 산350-2','광명리 856','광명리 857']);
});

test('본번·부번·산 구분이 다른 결과와 잘못된 PNU는 경계 요청 전에 차단한다', async () => {
  for (const pnu of [mountain, '4715042027103490001', '4715042027103480000',
    '4715042027103480002','4715042027003480001', 'invalid', null]) {
    const h=harness(pnu);
    await assert.rejects(h.run(address), /지번이 일치하지/);
    assert.deepEqual(h.polygons,[]);
  }
  await assert.rejects(harness().run('신평리 산348-1'), /지번이 일치하지/);
});

test('둘째 지번이 첫 지번으로 잘못 반환돼도 중복 필지로 숨기지 않는다', async () => {
  const h=harness();
  await assert.rejects(h.run(address+', 349'), /지번이 일치하지.*349/);
  assert.equal(h.geocoded.length,2);
  assert.deepEqual(h.polygons,['pnu:=:'+lot]);
});

test('일치하는 지번과 도로명 건물번호는 경계를 조회한다', async () => {
  for (const [input,pnu] of [[address,lot],['신평리 산 348-1',mountain],['김천시 가상로 10-2',lot],
    ['김천시 가상로12길 20',mountain]]) {
    const h=harness(pnu);
    await assert.rejects(h.run(input), /^Error: validated$/);
    assert.deepEqual(h.polygons,['pnu:=:'+pnu]);
  }
});

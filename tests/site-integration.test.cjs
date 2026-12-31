'use strict';
const {test} = require('node:test');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const read=f=>readFileSync(join(__dirname,'..','docs',f),'utf8');
const audit=require('../docs/site-audit.js');
const html=read('screen.html'),src=read('screen.js');
function block(s,a,b){
  const i=s.indexOf(a),j=s.indexOf(b,i+1);
  assert.ok(i>=0&&j>i,a);return s.slice(i,j);
}
function ctx(o={}) {
  const c=vm.createContext({console,setTimeout(){},setInterval(){},...o});c.window=c;
  vm.runInContext(read('screen-rules.js'),c);
  vm.runInContext(src.replace('window.Screen = {','window.privateTest={accessRoad,measureRoads,allFeatures};window.Screen = {'),c);
  return c;
}
test('화면과 보고서에 문법 오류가 없고 보고서에 원시 판정값이 전달된다',()=>{
  for(const page of ['screen.html','brief.html','onepage.html']){
    for(const m of read(page).matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))
      new vm.Script(m[1],{filename:page});
  }
  const b=block(html,'function briefDoc(){','$("repBrief").onclick');
  assert.match(b,/housing:r\.housing,road:r\.road/);
  assert.ok(b.includes('o.audit=SiteAudit.run(snap)')&&b.includes('"ordMean"')&&!b.includes('mean.toFixed('));
  assert.ok(html.includes('src="site-audit.js?'));
});
test('5곳이 집계됐는데 통과로 전달되면 검토 표시, 같은 지번 여러 동도 통과 금지',()=>{
  for (const h of [{count:5,far:200},{count:1,multi:true}]){
    const out=audit.run({biz:'general',rows:[{id:'s4',housing:{state:'clear',ruleKnown:true,...h}}]});
    assert.ok(out.issues.some(x=>x.code==='HOME'&&x.level==='check'));
  }
});
test('접한 3.5m 도로와 8m 떨어진 넓은 도로를 구분하고 소수 거리도 보존',()=>{
  const {accessRoad}=ctx().privateTest;
  assert.equal(accessRoad({ok:true,list:[{e:8,w:15},{e:0,w:3.5}]}).width,3.5);
  assert.equal(accessRoad({ok:true,list:[{e:.001,w:8}]}).contact,false);
  assert.equal(accessRoad({ok:true,partial:true,list:[{e:0,w:8}]}).contact,null);
});
test('도로가 부지를 가로지르는 경우 및 경계를 축소해 접도가 사라지는 경우',()=>{
  const {measureRoads,accessRoad}=ctx().privateTest;
  const f=[{geometry:{type:'LineString',coordinates:[[-7,5],[20,5]]},properties:{rvwd:4}}];
  const calc=(y)=>accessRoad(measureRoads(f,[{rings:[{r:[[0,y],[10,y],[10,16],[0,16],[0,y]]}]}],0,0,1,1));
  assert.equal(calc(0).contact,true);
  assert.equal(calc(7).contact,true);
  assert.equal(calc(8).contact,false);
  assert.equal(calc(8).gap,1);
});
test('공간 데이터 조회 실패·잘린 페이지와 정상적인 빈 응답 구분',async()=>{
  for(const data of [{status:'OK',features:[],total:2},{status:'OK',features:[],incomplete:true},{status:'ERR',features:[]},{status:'NOT_FOUND',features:[]}]){
    const {allFeatures}=ctx({BFGeo:{vwData:async()=>data}}).privateTest;
    assert.equal(!!(await allFeatures('mock',[0,0,1,1])).partial,data.status!=='NOT_FOUND');
  }
});
test('쉼표로 입력한 두 필지 중 지도에서 삭제한 지번이 새 조회에 되살아나지 않는다',()=>{
  const addr='경상북도 김천시 지례면 가상리 ';
  const c=ctx({I:{value:addr+'348-1, 349',dispatchEvent(e){this.type=e.type}},Event,sel:{a:{addr:addr+'348-1'}},msg:assert.fail});
  vm.runInContext(block(html,'function syncText(){','  var CUR={dx:0'),c);
  c.syncText.rm={[addr+'349']:1};c.syncText();
  assert.equal(c.I.value,addr+'348-1');assert.equal(c.I.type,'input');
});
test('주소 편집 시 이전 지도·배치·보고서는 무효',()=>{
  const el={};const c=ctx({$:i=>el[i]||(el[i]={}),D:{},D0:{},J:{},LAY:{},LAY2:{},LAYB:{},__BRIEF:{},requestNo:1,resetSun(){},stepsDone(){}});
  vm.runInContext(block(html,'function addressChanged(){','$("addr").addEventListener("input",addressChanged)'),c);
  c.addressChanged();assert.equal(c.requestNo,2);assert.equal(c.__BRIEF,null);
  assert.equal(c.D,null);assert.equal(c.LAY,null);assert.equal(el.res.hidden,true);
});
test('입력에서 결과로 전달할 때 기본안·협의안과 미계산·배치 0장을 구분한다',()=>{
  const c=ctx({D:{P:[],miss:[]},J:{sum:{ord:{mean:14.96,deg:15},total:8800,ok:8300,no:500,cau:2000},rows:[]},
    LAY:{mods:1200,kwp:786},LAY2:{mods:1500},baseM(){return this.LAY.mods},modSpec:()=>({m:{kw:.655}}),BIZ:'general',SUN:{}});
  vm.runInContext(block(html,'function auditSnapshot(){','function auditConclusion('),c);
  vm.runInContext('baseM=function(){return LAY.mods}',c);
  let a=c.auditSnapshot();assert.equal(a.ordMean,14.96);assert.equal(a.baseMods,1200);assert.equal(a.fullMods,1500);
  c.LAY=null;c.LAY2=null;assert.equal(c.auditSnapshot().layoutDone,false);
  c.LAY={mods:0,kwp:0};assert.equal(c.auditSnapshot().baseMods,0);assert.equal(c.auditSnapshot().layoutDone,true);
});

test('경관보전지역·설치 제한 조회가 비었거나 회피 구간이 남으면 특이사항 없음 금지',()=>{
  const s={biz:'general',total:5000,no:0,ok:5000,cau:0,ordMean:5,ordDeg:15,layoutDone:true,
    modKw:.6,baseMods:600,fullMods:600,sun:{bad:0},rows:[
    {id:'s4',housing:{state:'clear',count:0,ruleKnown:true}},
    {id:'s2',road:{contact:true,width:5}},...['b','c','d'].map(id=>({id,v:'해당없음'})),
    ...['s1','s10'].map(id=>({id,v:'대상 아님'}))]};
  const go=(h,s8)=>audit.run({...s,rows:[...s.rows,{id:'h',v:h,a:80},{id:'s8',v:s8}]}).level;
  assert.equal(go('해당없음','해당없음'),'pass');
  for(const v of ['확인 불가','수동확인필요','회피','']) {
    assert.equal(go(v,'해당없음'),'check');
    assert.equal(go('해당없음',v),'check');
  }
});

/* 입지검토 2차 점검. 입력은 구조화된 계산 결과만 사용한다.
   후보지·연락처·지도·API 키를 저장하거나 외부로 보내지 않는다. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SiteAudit = factory();
})(typeof window === "object" ? window : this, function () {
  "use strict";
  const groups = ["인허가","환경규제","토목여건","발전여건","설치용량"];
  const priority = {block:0, check:1, condition:2, pass:3};
  const labels = {block:"원안 불가",check:"확인 필요",condition:"조건 있음",pass:"특이사항 없음"};
  const num = v => Number.isFinite(v);
  const ratio = v => num(v) && v>=0 && v<=1;
  const count = v => Number.isSafeInteger(v) && v>=0;
  const fmt = (x,d=2) => x.toLocaleString("ko-KR",{maximumFractionDigits:d});
  const pct = b => (Math.floor(b*1000+1e-8)/10).toLocaleString("ko-KR")+"%";
  function run(s) {
    const rows = Object.create(null), issues=[], passed=[];
    (s.rows||[]).forEach(r=>{if(r && r.id) rows[r.id]=r;});
    const state = k=>String((rows[k]||{}).v||"");
    function add(level,idx,code,title,detail) {
      const item={category:groups[idx],level,code,title,detail};
      (level==="pass"?passed:issues).push(item);
    }
    const h=rows.s4 && rows.s4.housing;
    const general=s.biz==="general", village=s.biz==="village";
    if (s.missed>0) add("check",0,"PARCEL","조회 누락 "+s.missed+"필지","누락된 지번을 다시 조회하세요. 면적과 용량은 조회된 필지만 반영합니다.");
    if (s.zoneError) add("check",0,"ZONE","용도지역 자료 누락","토지이용계획을 다시 조회하세요.");
    if (s.agp && s.agp.over) add("block",0,"AGRI","농업보호구역 면적 초과","해당 면적을 확인하고 사업 경계를 줄여 다시 검토하세요.");
    if (!state("s8")||/미확인|수동|확인 필요|확인 불가|조회 실패/.test(state("s8"))) add("check",0,"RESTRICT","설치 제한 자료 미확인","토지이용계획의 제한 구역과 부지 경계를 확인하세요.");
    else if (/^주의/.test(state("s8"))) add("check",0,"RESTRICT","설치 제한 구역 일부 저촉","도면에서 저촉 범위를 확인하고 배치에서 제외하세요.");
    const conflict = Object.keys(rows).filter(k=>/^z_/.test(k) && /^주의/.test(state(k)) && /포함|일부 걸침|저촉/.test(String(rows[k].d||"").split(" — ")[0]));
    if (conflict.length) add("check",0,"OVERLAP","규제 구역 경계 확인",conflict.map(k=>rows[k].t||"미분류 구역").join(" · ")+"의 실제 저촉 면적을 확인하세요.");
    if (!h || !(general||village)) add("check",0,"HOME","주택 이격 자료 없음","사업 유형과 주택 현황을 다시 조회하세요.");
    else if (general && h.state==="block") add("block",0,"HOME","주택 이격 기준 미충족",h.reason||"사업부지 경계를 조정해 다시 검토하세요.");
    else if (village && h.state==="exempt") add("condition",0,"HOME","주민참여형 특례 전제","예외 적용 요건을 확인하세요. 일반 사업으로 변경하면 이격을 다시 판단합니다.");
    else if (general && (h.state==="clear"||h.state==="none") && !h.partial && !h.failed && !h.unknown && !h.multi && count(h.count) && h.ruleKnown===true && !(h.far===200 && h.count>=(h.internalMin||5)))
      add("pass",0,"HOME","주택 이격",h.reason||"조회된 주택 후보가 적용 기준 미만입니다.");
    else add("check",0,"HOME","주택 이격 확인",h.state==="review" && h.reason || "조회 범위·주택 용도·적용 조례를 확인하세요.");
    if (s.farm || s.forest) add("condition",0,"LAND",[s.farm&&"농지",s.forest&&"산지"].filter(Boolean).join("·")+" 전용 검토","전용 범위와 부담금을 확인하세요.");
    const incomplete = (s.missing||[]).slice();
    if (s.ecoError || !state("d") || /불가|미확인|실패/.test(state("d"))) incomplete.push("생태자연도");
    if (incomplete.length) add("check",1,"DATA","기초자료 확인 필요",[...new Set(incomplete)].join(" · ")+" 자료를 다시 조회하세요.");
    if (s.verdict==="확인 필요" && !issues.some(x=>x.level==="check"||x.level==="block"))
      add("check",0,"SOURCE","원자료 확인 필요","자료 누락 또는 경계 오류를 확인하세요.");
    const restrictions={b:"보호지역",c:"보호종",d:"생태자연도 1등급",e:"식생보전",h:"경관보전지역",i:"산사태위험지역",s8:"설치 제한 구역"};
    const avoid=Object.keys(restrictions).filter(k=>/^회피/.test(state(k)));
    if (avoid.length) {
      const names=avoid.map(k=>restrictions[k]).join(" · ");
      const exclude={b:/보호지역|보호구역|별도관리/,c:/멸종위기|보호종/,d:/생태자연도 1등급/,e:/식생 양호|식생보전/,h:/경관보전|문화재보호|국가유산/,i:/산사태위험/,s8:/농업진흥구역|공익용산지|사방지|휴양림|국가유산|설치 제한/};
      const counted=s.no>0 && avoid.every(k=>num(rows[k].a) && rows[k].a>0 &&
        (s.why||[]).filter(x=>exclude[k].test(x[0])&&num(x[1])).reduce((a,x)=>a+x[1],0)>=rows[k].a);
      add(counted?"pass":"check",1,"EXCLUDED",counted?"회피 면적 제외 반영":"회피 구간 확인",names+(counted?" 면적을 배치에서 제외했습니다.":"의 저촉 구간이 배치에서 빠졌는지 도면을 대조하세요."));
    }
    const manual = ["b","c","h","s1","s10"].filter(k=>!state(k)||/확인 불가|수동|미확인|조회 실패|확인 필요/.test(state(k)));
    if (manual.length) {
      const names={b:"보호지역",c:"보호종",h:"경관보전지역",s1:"환경평가",s10:"재해협의"};
      add("check",1,"ENV","환경·재해 자료 확인",manual.map(k=>names[k]).join(" · ")+" 확인 전입니다.");
    }
    if (/회피|주의/.test(state("bird"))) add("condition",1,"BIRD","철새도래지 인접 추정","정확한 범위를 확인하고 관할 기관과 협의하세요.");
    const consult=["s1","s10","s9"].filter(k=>/^대상$|^주의/.test(state(k)));
    if(consult.length) add("condition",1,"CONSULT","환경·재해 협의",consult.map(k=>({s1:"환경영향평가",s10:"재해영향평가",s9:"재해 관련 지구"})[k]).join(" · ")+" 대상 여부를 사업 경계로 확인하세요.");
    if (s.useTot>=30000) add("condition",1,"HERITAGE","매장유산 조사 여부","사업면적 "+fmt(s.useTot,0)+"㎡ 기준입니다. 조사 필요 여부를 확인하세요.");
    if (!(s.useTot>=30000) && !s.zoneError && !s.missed && !avoid.length && !manual.length && !incomplete.length && !consult.length && !/회피|주의/.test(state("bird")) && ["b","c","d","h"].every(k=>/^해당없음/.test(state(k))))
      add("pass",1,"ENV","환경·재해","조회된 보호지역·생태 자료상 저촉 없음, 평가 대상 기준 미만");
    const m=s.ordMean, lim=s.ordDeg;
    if (s.ordWarn || incomplete.includes("경사") || !num(m) || m<0 || m>90 || (!s.ordNone && !(num(lim)&&lim>0&&lim<=90)))
      add("check",2,"SLOPE","경사 확인","평균경사와 시·군의 적용 기준을 확인하세요.");
    else if (s.ordNone) add("pass",2,"SLOPE","평균경사 "+fmt(m,3)+"°","등록된 조례에 수치 기준 없음");
    else {
      const txt="평균 "+(m<lim && +m.toFixed(3)>=lim ? fmt(lim)+"° 직전" : fmt(m,3)+"°")+" · 기준 "+fmt(lim)+"° 미만";
      if(m>=lim) add("block",2,"SLOPE","경사 기준 미충족",txt+"입니다. 사업 경계를 재검토하세요.");
      else if(lim-m<3) add("condition",2,"SLOPE","경사 기준 근접",txt+"입니다. 측량값을 확인하세요.");
      else add("pass",2,"SLOPE","평균경사",txt);
    }
    const r=rows.s2 && rows.s2.road;
    if (!r || r.contact!==true || !num(r.width) || r.width<=0)
      add("check",2,"ROAD","진입로 연결 확인",r && r.gap>0?"도로 가장자리까지 약 "+fmt(Math.ceil(r.gap*10)/10)+"m입니다. 연결 구간을 확인하세요.":"현황도로 접도·폭과 통행 가능 여부를 확인하세요.");
    else if (r.width<4) add("condition",2,"ROAD","진입로 폭 "+fmt(r.width)+"m","사내 검토 기준 4m 미만입니다. 공사차량 진입을 확인하세요.");
    else add("pass",2,"ROAD","진입로","지도상 폭 "+fmt(r.width)+"m 도로 인접");
    if (/물길 [1-9]/.test(state("f6"))) add("condition",2,"WATER","부지 안 물길","물길 구간 제외 또는 배수계획을 검토하세요.");
    if (/^회피/.test(state("g")) || s.terrainHigh) add("condition",2,"CIVIL","지형 기복이 큼","절·성토와 옹벽 비용을 확인하세요.");
    if (s.carve && (s.carve.ord||s.carve.san)) add("condition",2,"CARVE","급경사 구간 제외 전제","제외 경계와 남은 면적의 측량 경사를 확인하세요.");
    const validArea = num(s.total)&&s.total>0&&num(s.ok)&&s.ok>=0&&s.ok<=s.total&&num(s.cau)&&s.cau>=0&&s.cau<=s.ok
      && (s.no==null || (num(s.no)&&s.no>=0&&Math.abs(s.no+s.ok-s.total)<=1));
    if (!validArea) add("check",4,"AREA","면적 합계 오류","전체·제외·신중검토 면적을 다시 계산하세요.");
    if (validArea && s.cau>=1) add("condition",1,"CONDITIONAL","신중검토 구역 "+fmt(s.cau,0)+"㎡","협의 전에는 기본안 기준으로 검토하세요.");
    const validLayout=s.layoutDone && count(s.baseMods)&&count(s.fullMods)&&num(s.modKw)&&s.modKw>0;
    const basic=validLayout ? s.baseMods*s.modKw : null, full=validLayout ? s.fullMods*s.modKw : null;
    const hasBlock=issues.some(x=>x.level==="block");
    if (!validLayout) add("check",4,"LAYOUT","배치 계산 미완료","모듈과 경계를 확인하고 배치를 다시 계산하세요.");
    else if (full<basic || (!s.ok && full>0) || (s.selectedMods!=null && (!count(s.selectedMods)||!num(s.selectedKwp)||Math.abs(s.selectedMods*s.modKw-s.selectedKwp)>.051)))
      add("check",4,"OUTPUT","배치 수량과 용량 불일치","기본안·협의안의 모듈 수와 선택한 모듈 출력을 대조하세요.");
    else if (full===0) {
      if (!hasBlock) {
        const unsure = issues.some(x=>x.level==="check"&&["DATA","ZONE","SOURCE","PARCEL","AREA","ENV","RESTRICT","EXCLUDED"].includes(x.code));
        add(unsure?"check":"block",4,"ZERO","현재 배치 0장",unsure?"누락 자료를 보완하고 다시 배치하세요.":"제외 면적과 모듈 간격을 확인하고 배치를 변경하세요.");
      }
    } else if (basic===0) add("condition",4,"BASE","기본안 0장","신중검토 구역을 포함한 경우에만 배치됩니다.");
    else if (basic<100) add("condition",4,"SMALL","기본안 100kWp 미만","사업 규모와 경제성을 다시 확인하세요.");
    else add("pass",4,"LAYOUT","기본안 용량",fmt(s.baseMods,0)+"장 × "+fmt(s.modKw*1000,1)+"W = "+fmt(basic,3)+"kWp");
    if (s.verdict==="불가" && !issues.some(x=>x.level==="block" || x.code==="ZERO"))
      add("check",4,"CONFLICT","면적 판정과 배치 결과 재확인","제외 면적과 설치 가능 범위를 대조하세요.");
    const sun=s.sun;
    if (!sun || !ratio(sun.bad) || (sun.loss!=null&&!ratio(sun.loss)) || (s.siteRev && sun.siteRev!==s.siteRev)
        || (sun.kwp!=null && (!num(sun.kwp)||!num(s.selectedKwp)||Math.abs(sun.kwp-s.selectedKwp)>.051))) {
      if (!validLayout || full>0) add("check",3,"SHADE",s.sunPending?"음영 계산 중":"음영 결과 미확인","현재 배치의 분석 결과가 있어야 발전여건을 판단할 수 있습니다.");
    } else {
      const txt="불리 면적 "+pct(sun.bad)+(ratio(sun.loss)?" · 산 그림자 손실 약 "+pct(sun.loss):"");
      if (sun.bad>=.2) add("condition",3,"SHADE",sun.bad>=.5?"발전 불리 면적 50% 이상":"음영 구간 재검토",txt+"입니다. 배치 위치를 확인하세요.");
      else add("pass",3,"SHADE","일사·음영",txt);
    }
    issues.sort((a,b)=>priority[a.level]-priority[b.level]);
    const level=issues.length?issues[0].level:"pass";
    return {level,status:labels[level],issues,passed,basic,full,validArea};
  }
  return {run,groups,labels};
});

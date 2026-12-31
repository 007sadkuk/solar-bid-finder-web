// KEYS_FROM_PROPERTIES — 키는 Apps Script 「프로젝트 설정 → 스크립트 속성」에 DATA_KEY·KEPCO_KEY로 넣습니다(코드에는 키를 두지 않음). GitHub 자동 배포는 이 줄이 있어야 동작합니다.
function prop_(k, d) { try { var v = PropertiesService.getScriptProperties().getProperty(k); return v ? String(v).trim() : d; } catch (e) { return d; } }
var NOTIFY_EMAIL = "kukdas700@gmail.com";
var DATA_KEY = prop_("DATA_KEY", "여기에_인증키");
var KEPCO_KEY = prop_("KEPCO_KEY", "여기에_한전키");  // 한전 전력데이터 개방포털(bigdata.kepco.co.kr) API 키 — 계통 여유용량 조회용
var SITE = "https://007sadkuk.github.io/solar-bid-finder-web/";
var HS = ["시각","입력 주소","찾은 주소","PNU","찾음","용도지역","면적㎡","가능 판정","오류"];
var HW = ["등록 시각","이메일","연락처","땅 주소","PNU","리","지목","마지막 확인"];
function book_() {
  var ss = null; try { ss = SpreadsheetApp.getActiveSpreadsheet(); } catch (e) {}
  if (ss) return ss;
  var pr = PropertiesService.getScriptProperties(), id = pr.getProperty("SHEET_ID");
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  ss = SpreadsheetApp.create("땅의 가치 기록"); pr.setProperty("SHEET_ID", ss.getId()); return ss;
}
function sh_(ss, name, head) { var sh = ss.getSheetByName(name) || ss.insertSheet(name); if (sh.getLastRow() === 0) sh.appendRow(head); return sh; }
function add_(ss, name, head, row) { sh_(ss, name, head).appendRow(row); }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function hex_(t) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, t, Utilities.Charset.UTF_8).map(function (b) { return ("0" + (b & 255).toString(16)).slice(-2); }).join(""); }
function eco_(bb) {
  if (!/^[\d.]+,[\d.]+,[\d.]+,[\d.]+$/.test(bb)) return { error: "bbox" };
  var r = UrlFetchApp.fetch("https://apis.data.go.kr/B553084/ecoapi/EcologyzmpService/wfs/getEcologyzmpWFS?ServiceKey=" + encodeURIComponent(decodeURIComponent(DATA_KEY.trim())) + "&typeName=tbl_opn_eczm&srsName=EPSG:5186&outputFormat=application/json&bbox=" + bb, { muteHttpExceptions: true }), j;
  try { j = JSON.parse(r.getContentText()); } catch (x) { return { error: "응답 " + r.getResponseCode() + " " + r.getContentText().slice(0, 300) }; }
  return { f: (j.features || []).map(function (f) { var g = f.geometry || {}, cs = g.type === "Polygon" ? [g.coordinates] : (g.coordinates || []);
    var q = f.properties || {};
    return [String(q.eczm_grad), cs.map(function (pl) { return pl[0].map(function (p) { return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]; }); }), String(q.vtn_evl_grad || ""), q.plnt_cln_ttle || "", q.frph_agcl_code || "",
      { smld: String(q.smld_evl_grad || ""), smldNm: q.precise_smld_ttle || "", tpg: String(q.tpgrph_evl_grad || ""), tpgNm: q.tpgrph_ttle || "", amplt: String(q.amplt_evl_grad || ""), census: q.census_ttle || "" }]; }) };
}
function vtn_(bb) {  // 국립생태원 식생평가(식생보전등급) WFS — 공공데이터포털 '국립생태원_식생평가 서비스' 활용신청 필요
  if (!/^[\d.]+,[\d.]+,[\d.]+,[\d.]+$/.test(bb)) return { error: "bbox" };
  var r = UrlFetchApp.fetch("https://apis.data.go.kr/B553084/ecoapi/ActvnmapService/wfs/getActvnmapWFS?ServiceKey=" + encodeURIComponent(decodeURIComponent(DATA_KEY.trim())) + "&typeName=tbl_opn_vtn_evl&srsName=EPSG:5186&outputFormat=application/json&bbox=" + bb, { muteHttpExceptions: true }), j;
  try { j = JSON.parse(r.getContentText()); } catch (x) { return { error: "응답 " + r.getResponseCode() + " " + r.getContentText().slice(0, 300) }; }
  return { f: (j.features || []).map(function (f) { var g = f.geometry || {}, cs = g.type === "Polygon" ? [g.coordinates] : (g.coordinates || []), q = f.properties || {}, o = {};
    Object.keys(q).forEach(function (k) { if (k !== "bbox") o[k] = q[k]; });
    return [o, cs.map(function (pl) { return pl[0].map(function (p) { return [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]; }); })]; }) };
}
function kepco_(p) {  // 한전 분산전원 연계정보(여유용량): 지번 → 리 → 읍면동 순으로 조회
  if (!KEPCO_KEY || /여기에/.test(KEPCO_KEY)) return { error: "한전키 없음" };
  var base = { metroCd: p.metro, cityCd: p.city, addrLidong: p.emd, addrLi: p.li || "", addrJibun: p.jibun || "" }, tries = [["지번", base]];
  if (base.addrLi) tries.push(["리", { metroCd: base.metroCd, cityCd: base.cityCd, addrLidong: base.addrLidong, addrLi: base.addrLi }]);
  tries.push(["읍면동", { metroCd: base.metroCd, cityCd: base.cityCd, addrLidong: base.addrLidong }]);
  for (var i = 0; i < tries.length; i++) { var q = tries[i][1], qs = Object.keys(q).filter(function (k) { return q[k]; }).map(function (k) { return k + "=" + encodeURIComponent(q[k]); }).join("&");
    var r = UrlFetchApp.fetch("https://bigdata.kepco.co.kr/openapi/v1/dispersedGeneration.do?" + qs + "&apiKey=" + encodeURIComponent(KEPCO_KEY.trim()) + "&returnType=json", { muteHttpExceptions: true });
    if (r.getResponseCode() === 404) continue; var j; try { j = JSON.parse(r.getContentText()); } catch (x) { return { error: "응답 " + r.getResponseCode() + " " + r.getContentText().slice(0, 200) }; }
    var d = j.data || []; if (!d.length) continue;
    return { level: tries[i][0], rows: d.slice(0, 30).map(function (x) { return { sub: x.substNm, mtr: x.mtrNo, dl: x.dlNm, v1: +x.vol1, v2: +x.vol2, v3: +x.vol3, subPwr: +x.substPwr, mtrPwr: +x.mtrPwr, dlPwr: +x.dlPwr }; }) }; }
  return { level: null, rows: [] };
}
// 배포 시 이 중계 함수를 적용한 웹 앱을 먼저 재배포한다. screen.js는 v3 이전의 지번 조회 결과를 신뢰하지 않는다.
function bld_(list) {  // 표제부 주용도. 정상 0건만 b[p] = []. 오류 또는 불완전한 결과는 e[p]에만 표시.
  var ps = String(list || "").split(",").filter(function (p) { return /^\d{19}$/.test(p); }).slice(0, 60);
  if (!ps.length) return { v: 3, b: {}, e: {}, error: "pnu" };
  var key = encodeURIComponent(decodeURIComponent(DATA_KEY.trim())), cache = CacheService.getScriptCache();
  var out = {}, bad = {}, todo = [], prefix = "bld3:", limit = 30;
  ps.forEach(function (p, i) {
    if (ps.indexOf(p) !== i) return;
    if (!/^[12]$/.test(p.charAt(10))) { bad[p] = "PNU 일반·산 구분 오류"; return; }
    var v = cache.get(prefix + p);
    if (v !== null) out[p] = JSON.parse(v);
    else todo.push(p);
  });
  // 화면에서 이미 PNU로 변환했다. 같은 번지의 일반·산은 서로 다른 토지이므로 뒤집어 재조회하지 않는다.
  function fields(p) {
    return { sigunguCd: p.slice(0, 5), bjdongCd: p.slice(5, 10), platGbCd: p.charAt(10) === "2" ? "1" : "0",
      bun: p.slice(11, 15), ji: p.slice(15, 19) };
  }
  function request(p) {
    var f = fields(p), query = Object.keys(f).map(function (k) { return k + "=" + f[k]; }).join("&");
    return { url: "https://apis.data.go.kr/1613000/BldRgstHubService/getBrTitleInfo?serviceKey=" + key
      + "&" + query + "&numOfRows=" + limit + "&pageNo=1&_type=json", muteHttpExceptions: true };
  }
  function one(p, r) {
    if (!r) return "응답 없음";
    if (r.getResponseCode() !== 200) return "HTTP " + r.getResponseCode();
    var j;
    try { j = JSON.parse(r.getContentText()); } catch (err) { return "응답 형식 오류"; }
    var response = j && j.response, code = response && response.header && response.header.resultCode;
    if (String(code) !== "00" && String(code) !== "0") return "대장 조회 오류";
    var body = response.body;
    if (!body || !/^\d+$/.test(String(body.totalCount))) return "조회 건수 미확인";
    var total = Number(body.totalCount), raw = body.items && body.items.item;
    var rows = !raw ? [] : Array.isArray(raw) ? raw : [raw];
    if (total > limit || rows.length !== total) return "표제부 일부 누락";
    var expected = fields(p), uses = [];
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      // 숫자형으로 내려온 본번·부번은 선행 0만 무시한다. 누락·불일치 시 다른 필지의 용도를 쓰지 않는다.
      if (!row || Object.keys(expected).some(function (k) {
        var value = String(row[k]).trim();
        return !/^\d+$/.test(value) || Number(value) !== Number(expected[k]);
      })) return "표제부 지번 미확인 또는 불일치";
      var use = typeof row.mainPurpsCdNm === "string" ? row.mainPurpsCdNm.trim() : "";
      if (!use && typeof row.etcPurps === "string") use = row.etcPurps.trim();
      if (!use || use === "?") return "표제부 용도 미확인";
      uses.push(use);
    }
    out[p] = uses;
    if (uses.length) cache.put(prefix + p, JSON.stringify(uses), 21600);
    return "";
  }
  for (var k = 0; k < 2 && todo.length; k++) {
    if (k) Utilities.sleep(800);
    var rs, left = [];
    try { rs = UrlFetchApp.fetchAll(todo.map(request)); } catch (err) { rs = []; }
    todo.forEach(function (p, i) {
      var e = one(p, rs[i]);
      if (e) { bad[p] = e; left.push(p); }
      else delete bad[p];
    });
    todo = left;
  }
  return { v: 3, b: out, e: bad, error: Object.keys(out).length ? "" : bad[Object.keys(bad)[0]] };
}
function law_(p) {  // 법제처 자치법규 API 중계(브라우저 직접 호출이 막힐 때). OC는 브라우저가 보낸 값만 쓰고 저장·기록하지 않음
  var path = String(p.path || ""); if (!/^(lawSearch|lawService)\.do$/.test(path) || !p.oc) return json_({ error: "bad request" });
  var q = Object.keys(p).filter(function (k) { return ["action", "path", "oc"].indexOf(k) < 0; }).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(p[k]); }).join("&");
  var r = UrlFetchApp.fetch("https://www.law.go.kr/DRF/" + path + "?OC=" + encodeURIComponent(p.oc) + "&" + q, { muteHttpExceptions: true });
  return ContentService.createTextOutput(r.getContentText()).setMimeType(ContentService.MimeType.JSON);
}
function admin_(pw) {  // 관리자 화면: 비밀번호 확인(10회 틀리면 1시간 잠금) 후 기록 반환
  var c = CacheService.getScriptCache(), n = +(c.get("fail") || 0);
  if (n >= 10) return { error: "잠시 후 다시 시도하세요" };
  if (hex_(pw || "") !== "6a2dbdf30a1306f82541c097b4b7b7691c91b9a895e89a621937a2b34a64abc6") { c.put("fail", String(n + 1), 3600); return { error: "비밀번호가 맞지 않습니다" }; }
  var ss = book_(), out = {};
  ["검색", "상담", "관심 필지", "관심 매물", "카톡 상담 클릭"].forEach(function (k) { var s = ss.getSheetByName(k); if (!s || s.getLastRow() < 2) { out[k] = []; return; }
    var v = s.getDataRange().getDisplayValues(); out[k] = [v[0]].concat(v.slice(Math.max(1, v.length - 500))); });
  out.sheet = ss.getUrl(); return out;
}
function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.action === "law") return law_(p);
  if (p.action === "eco") return json_(eco_(p.bbox || ""));
  if (p.action === "bld") return json_(bld_(p.pnu || ""));
  if (p.action === "vtn") return json_(vtn_(p.bbox || ""));
  if (p.action === "kepco") return json_(kepco_(p));
  if (p.action === "admin") return json_(admin_(p.pw));
  var ss = book_(); add_(ss, "검색", HS, [new Date(), "(접속 확인)"]);
  return ContentService.createTextOutput("정상 작동 중입니다. 기록 시트: " + ss.getUrl());
}
function doPost(e) {
  var d = {}; try { d = JSON.parse(e.postData.contents); } catch (x) { return ContentService.createTextOutput("bad"); }
  var ss = book_(), s = d.summary || {};
  if (d.type === "contact") {
    add_(ss, "상담", ["받은 시각","이름","연락처","관계","관심 개발","문의 내용","땅 주소","PNU","용도지역","면적㎡","가능 판정"], [new Date(), d.name, "'" + (d.phone || ""), d.relation, d.interest, d.memo, d.addr, "'" + (d.pnu || ""), s.zone, s.area, s.best]);
    if (NOTIFY_EMAIL) MailApp.sendEmail(NOTIFY_EMAIL, "[땅의 가치] 상담 신청: " + (d.addr || ""), "이름: " + d.name + "\n연락처: " + d.phone + "\n땅: " + d.addr + "\n문의: " + (d.memo || "-"));
  } else if (d.type === "watch") {
    add_(ss, "관심 필지", HW, [new Date(), d.email || "", "'" + (d.phone || ""), d.addr, "'" + (d.pnu || ""), d.li || "", d.jimok || "", Utilities.formatDate(new Date(), "Asia/Seoul", "yyyyMMdd")]);
    if (NOTIFY_EMAIL) MailApp.sendEmail(NOTIFY_EMAIL, "[땅의 가치] 관심 필지 등록: " + (d.addr || ""), "이메일: " + (d.email || "-") + "\n연락처: " + (d.phone || "-") + "\n땅: " + d.addr);
  } else if (d.type === "listing") {
    add_(ss, "관심 매물", ["시각","땅 주소","PNU","호가(만원)","주변 시세 추정(만원)","차이(%)","용도지역","지목","면적㎡","매물 링크"], [new Date(), d.addr, "'" + (d.pnu || ""), d.ask, d.est, d.diff, d.zone, d.jimok, d.area, d.src || ""]);
  } else if (d.type === "kakao_click") add_(ss, "카톡 상담 클릭", ["시각","땅 주소","PNU","용도지역","면적㎡","가능 판정"], [new Date(), d.addr, "'" + (d.pnu || ""), s.zone, s.area, s.best]);
  else add_(ss, "검색", HS, [new Date(), d.query, d.addr, "'" + (d.pnu || ""), d.found, d.zone, d.area, d.best, d.error || ""]);
  return ContentService.createTextOutput("ok");
}
function dailyCheck() {  // 매일: 관심 필지 주변(같은 리)에 새 실거래가 올라오면 메일
  var sh = sh_(book_(), "관심 필지", HW), v = sh.getDataRange().getValues(), cache = {}, today = Utilities.formatDate(new Date(), "Asia/Seoul", "yyyyMMdd");
  for (var i = 1; i < v.length; i++) {
    var email = v[i][1], pnu = String(v[i][4]).replace("'", ""), li = v[i][5], last = String(v[i][7] || "0");
    if (!email || pnu.length < 5 || !li) continue;
    var sgg = pnu.slice(0, 5), t = cache[sgg];
    if (t === undefined) { try { t = JSON.parse(UrlFetchApp.fetch(SITE + "trades/" + sgg + ".json", { muteHttpExceptions: true }).getContentText()); } catch (x) { t = null; } cache[sgg] = t; }
    if (!t || !t.rows) continue;
    var hits = [];
    Object.keys(t.rows).forEach(function (k) { t.rows[k].forEach(function (r) { var u = r[1] || ""; if ((u === li || u.slice(-li.length - 1) === " " + li) && r[0] > last && !/지분/.test(r[7] || "")) hits.push(r); }); });
    if (hits.length) {
      var body = hits.slice(0, 10).map(function (r) { return r[0].slice(0, 4) + "." + r[0].slice(4, 6) + " " + r[2] + " " + Math.round(r[4]) + "㎡ " + Math.round(r[5]).toLocaleString() + "만원 (평당 " + Math.round(r[5] * 3.3058 / r[4]) + "만원)"; }).join("\n");
      MailApp.sendEmail(email, "[땅의 가치] " + li + " 새 토지 거래 " + hits.length + "건", v[i][3] + " 주변에 새로 신고된 토지 거래입니다.\n\n" + body + "\n\n내 땅 리포트 다시 보기: " + SITE + "land.html?addr=" + encodeURIComponent(v[i][3]) + "\n\n알림을 그만 받으려면 이 메일에 '수신거부'라고 답장해 주세요.");
    }
    sh.getRange(i + 1, 8).setValue(today);
  }
}
function setup() {  // 한 번만 실행: 매일 오전 8시 dailyCheck 예약
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "dailyCheck") ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("dailyCheck").timeBased().everyDays(1).atHour(8).inTimezone("Asia/Seoul").create();
}

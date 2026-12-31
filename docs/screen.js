/* 태양광 사전 스크리닝 엔진
   필지 경계 안을 일정 간격 격자로 나눠, 칸마다 [필지·용도지역·생태자연도 등급·경사]를 붙인 뒤 판정 기준(screen-rules.js)으로 면적을 셈.
   - 지적·용도지역: 브이월드 연속지적도/용도지역 레이어(지적 좌표 그대로)
   - 생태자연도·경사·건물: 실제 위치 기준 → 지적 좌표가 밀린 지역은 BFGeo.shiftAt 보정값만큼 옮겨서 조회
   필요: geo.js(BFGeo), site-config.js(KT_CFG.endpoint: 생태자연도 중계) */
(function () {
  var R = window.SCREEN_RULES, CFG = window.KT_CFG || {};
  var SIDO = { "충남": "충청남도", "충북": "충청북도", "경북": "경상북도", "경남": "경상남도", "전남": "전라남도", "전북": "전북특별자치도", "강원": "강원특별자치도", "경기": "경기도", "대구": "대구광역시", "부산": "부산광역시", "울산": "울산광역시", "광주": "광주광역시", "대전": "대전광역시", "세종": "세종특별자치시", "제주": "제주특별자치도", "서울": "서울특별시", "인천": "인천광역시" };

  /* 시·군 조례 경사 기준 찾기: 경북 수기 확인본(시군구 코드) → 전국 자동 추출본(주소의 시도·시군 이름) */
  var PKS = [["서울", "서울"], ["부산", "부산"], ["대구", "대구"], ["인천", "인천"], ["광주", "광주"], ["대전", "대전"], ["울산", "울산"], ["세종", "세종"], ["경기", "경기"], ["강원", "강원"], ["충청북", "충북"], ["충북", "충북"], ["충청남", "충남"], ["충남", "충남"], ["전북", "전북"], ["전라북", "전북"], ["전라남", "전남"], ["전남", "전남"], ["경상북", "경북"], ["경북", "경북"], ["경상남", "경남"], ["경남", "경남"], ["제주", "제주"]];
  function pkOf(t) { t = String(t || ""); for (var i = 0; i < PKS.length; i++) if (t.indexOf(PKS[i][0]) === 0) return PKS[i][1]; return null; }
  function ordKey(P) { var t = String((P[0] && P[0].addr) || "").split(/\s+/), p = pkOf(t[0]); return p ? [p + " " + (t[1] || ""), p] : []; }
  function ordFind(P) { var r = ordFind0(P); if (!r || !r.big) return r; var A = P.reduce(function (s, p) { return s + (p.area || 0); }, 0); if (A < r.big.area) return r;
    /* 개발면적이 크면 더 엄한 경사 기준(예: 하동군 5천㎡ 이상 17° 미만) */ return Object.assign({}, r, { deg: r.big.deg, rule: r.rule + " → 이 부지는 개발면적 약 " + Math.round(A).toLocaleString() + "㎡로 " + r.big.area.toLocaleString() + "㎡ 이상이라 " + r.big.deg + "도 미만 적용" }); }
  function ordFind0(P) { var R = window.SCREEN_RULES || {}; if (!P[0]) return null; var c = String(P[0].pnu || "").slice(0, 5); if (R.ordSlope && R.ordSlope[c]) return R.ordSlope[c];
    var O = window.SCREEN_ORD; if (O) { var k = ordKey(P); for (var i = 0; i < k.length; i++) if (O.N[k[i]]) return O.N[k[i]]; }
    var LV = window.SCREEN_ORD_LIVE; if (LV && LV[c] && LV[c].deg) return LV[c]; /* 표에 없으면 법제처 실시간 조회로 읽은 기준 */ return null; }
  /* 조례 전문에서 개발행위 경사 기준 자동 추출: 일반 기준(경사도 N도 미만, 여럿이면 가장 엄한 값) + 큰 면적 기준(N제곱미터 이상이면 M도 미만) */
  function ordParse(t) { t = String(t || "").replace(/\s+/g, " ");
    var big = null, bspan = [], mb, reB = /(\d[\d,.]*)\s*(천|만)?\s*(?:제곱미터|㎡|m2|m²)\s*이상[^.。|]{0,40}?경사도?[^.。|\d]{0,12}(\d+(?:\.\d+)?)\s*(?:도|°)\s*(미만|이하)/g;
    while ((mb = reB.exec(t))) { var a = parseFloat(mb[1].replace(/,/g, "")) * (mb[2] === "천" ? 1000 : mb[2] === "만" ? 10000 : 1), d = +mb[3]; if (a >= 500 && d > 0 && d <= 45 && (!big || d < big.deg)) big = { area: a, deg: d, txt: mb[0].trim() }; bspan.push([mb.index, mb.index + mb[0].length]); }
    var g = [], mg, reG = /(?:평균\s*)?경사도?(?:가|는|를|이)?\s*(\d+(?:\.\d+)?)\s*(?:도|°)\s*(미만|이하)/g;
    while ((mg = reG.exec(t))) { var at = mg.index; if (bspan.some(function (sp) { return at >= sp[0] && at < sp[1]; })) continue; var v = +mg[1]; if (v >= 5 && v <= 45) g.push({ deg: v, txt: t.slice(Math.max(0, at - 30), at + mg[0].length + 10).trim() }); }
    if (!g.length) return big ? { big: big, none: true } : null;
    g.sort(function (x, y) { return x.deg - y.deg; });
    return { deg: g[0].deg, big: big, rule: "개발행위 경사 기준(자동 추출): “…" + g[0].txt + "…”" + (g.length > 1 ? " (경사 문구 " + g.length + "곳 중 가장 엄한 값)" : "") + (big ? " · 큰 면적 기준: “" + big.txt + "”" : "") }; }
  /* 조례 「부지 경계 ↔ 발전설비」 최소 이격(m) 자동 추출: 조례 발췌문에서 "부지 경계로부터 N미터 이상 이격/완충공간" 문구를 찾음(30m 이하만) */
  function edgeParse(t) { t = String(t || ""); var re = /(부지|부지의|부지\s)\s*경계(?:선)?\s*(?:로부터|에서|와|으로부터)[^.。|]{0,25}?(\d+(?:\.\d+)?)\s*(?:m|미터)\s*이상[^.。|]{0,12}?(이격|완충|떨어)/g, m, best = null;
    while ((m = re.exec(t))) { var v = +m[2]; if (v > 0 && v <= 30 && (!best || v > best.m)) best = { m: v, txt: m[0].trim() }; } return best; }
  /* 구거 물길 판정 [추정 규칙]: 이용상황·이어진 물길·부지 안 저지대로 점수. 3점 이상 높음, 1~2 보통, 0 이하 낮음 */
  function guScore(g) {
    var sc = 0, why = [], u = String(g.use || "");
    if (/하천|구거|유지|수로|저수|제방/.test(u)) { sc += 2; why.push("토지특성 이용상황 '" + u + "' — 지금도 물길로 쓰임(+2)"); }
    else if (u) { sc -= 2; why.push("토지특성 이용상황 '" + u + "' — 현황은 물길이 아님(기능 상실 추정, −2)"); }
    else why.push("이용상황 자료 없음(0)");
    if (g.inSite) {
      var cn = g.conn || [], st = cn.filter(function (c) { return c.c === "천" || c.c === "유"; }), gu = cn.filter(function (c) { return c.c === "구"; });
      var lst = cn.map(function (c) { return c.j + "(" + c.n + (c.inside ? "·사업지 안" : "") + ")"; }).join(", ");
      if (st.length) { sc += 2; why.push("하천·유지와 이어짐: " + lst + "(+2)"); }
      else if (gu.length >= 2) { sc += 2; why.push("양쪽으로 구거가 이어짐: " + lst + "(+2)"); }
      else if (gu.length === 1) { sc += 1; why.push("한쪽만 구거와 이어짐: " + lst + "(+1)"); }
      else { sc -= 1; why.push("이어진 물길 필지 없음 — 끊긴 구거 추정(−1)"); }
      var mp = g.map || {}, hs = mp.hits || [];
      if (hs.length) {
        var ht = hs.map(function (h) { return h.k + (/건천/.test(h.t) ? "(건천)" : /유천/.test(h.t) ? "(유천)" : /세류/.test(h.t) ? "(세류)" : /농업/.test(h.t) ? "(농업용수로)" : ""); }), dry = hs.every(function (h) { return /건천/.test(h.t); });
        if (dry) { sc += 1; why.push("국토지리정보원 지형도에 " + ht.join("·") + " 표시 — 평소엔 마른 물길(+1)"); }
        else { sc += 3; why.push("국토지리정보원 지형도·수자원 하천망에 " + ht.join("·") + " 표시(+3)"); }
      } else if ((mp.ok || []).length) { sc -= 1; why.push("지형도(" + mp.ok.join("·") + ")에 이 자리 물길 표시 없음(−1)"); }
      else if ((mp.fail || []).length) why.push("지형도 물길 조회 실패: " + mp.fail.join(", ") + "(0)");
      if (g.cat) {
        var ha = g.cat.ha, em = g.cat.edge ? "(700m 밖에서도 흘러들 수 있어 실제는 더 클 수 있음)" : "";
        if (ha >= 10) { sc += 2; why.push("표고로 계산한 상류 집수면적 약 " + ha + "ha" + em + " — 비 오면 물이 모이는 골짜기(+2)"); }
        else if (ha >= 2) { sc += 1; why.push("상류 집수면적 약 " + ha + "ha" + em + "(+1)"); }
        else if (ha < 0.5) { sc -= 1; why.push("상류 집수면적 약 " + ha + "ha — 모이는 물이 거의 없음(−1)"); }
        else why.push("상류 집수면적 약 " + ha + "ha(0)");
      } else if (g.catErr) why.push("집수면적 계산 실패(" + g.catErr + ")");
      if (g.low === true) { sc += 1; why.push("부지 안에서 낮은 쪽(하위 30%)에 있음 — 빗물이 모이는 자리(+1)"); }
      else if (g.low === false) why.push("부지 안 낮은 쪽은 아님(0)");
    }
    var lv = sc >= 4 ? "높음" : sc >= 1 ? "보통" : "낮음";
    if (!g.inSite) lv = /하천|구거|유지|수로|저수|제방/.test(u) ? "물길(이용상황)" : u ? "기능 상실 추정" : "확인 필요";
    var o = g.own || {}, ow = o.own || "", own = ow ? ow + (o.inst ? "(" + o.inst + ")" : "") : "확인 불가";
    var how = /국유|국가/.test(ow) ? "국유 구거 — 기능이 없으면 용도폐지 후 매수, 쓰는 중이면 사용·점용허가 [확인 필요: 관리청]" :
      /도유|시유|군유|구유|시·도|시도|시군/.test(ow) ? "시·군(도) 소유 — 해당 시·군과 용도폐지·사용허가 협의 [확인 필요]" :
      /법인/.test(ow) ? "법인 소유 — 한국농어촌공사 농업기반시설이면 사용이 어려울 수 있음 [확인 필요]" :
      /개인|종중|단체/.test(ow) ? "사유 구거 — 소유자 매매·사용승낙, 물길이면 배수 대체 필요" : "소유 확인 필요(등기부)";
    var act = !g.inSite ? "사업지 빗물을 이쪽으로 빼면 점용·사용허가 필요" : lv === "높음" ? "배치에서 빼거나, 흄관 매설로 물길을 살리고 점용·사용허가" : lv === "보통" ? "현장(우기) 물 흐름 확인 후 결정" : "용도폐지·매입 또는 사용허가로 부지에 포함 검토";
    return { sc: sc, lv: lv, why: why, own: own, how: how, act: act };
  }
  function edgeFind(P) { var R = window.SCREEN_RULES || {}, c = String((P[0] && P[0].pnu) || "").slice(0, 5), src = [];
    if (R.ordSlope && R.ordSlope[c]) src.push(R.ordSlope[c]); var O = window.SCREEN_ORD; if (O) { var k = ordKey(P); for (var i = 0; i < k.length; i++) if (O.N[k[i]]) { src.push(O.N[k[i]]); break; } }
    if (!src.length) return null; for (var j = 0; j < src.length; j++) { var o = src[j], e = edgeParse([o.setbackOrd, o.rule, o.jichim].join(" | ")); if (e) return { m: e.m, txt: e.txt, name: String(o.name || "").replace(/^.*\s/, ""), src: o.src || "", st: "자동 추출" }; }
    return { none: true, name: String(src[0].name || "").replace(/^.*\s/, "") }; }
  function ordUnk(P) { var O = window.SCREEN_ORD; if (!O) return null; var k = ordKey(P); for (var i = 0; i < k.length; i++) if (O.U[k[i]]) return O.U[k[i]]; return null; }
  function polys(G) { if (!G) return []; if (G.type === "Polygon") return [G.coordinates[0]]; if (G.type === "MultiPolygon") return G.coordinates.map(function (p) { return p[0]; }); return []; }
  function pip(pt, r) { var x = pt[0], y = pt[1], c = false; for (var i = 0, j = r.length - 1; i < r.length; j = i++) { var a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function bbox(r) { var b = [Infinity, Infinity, -Infinity, -Infinity]; r.forEach(function (p) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; }); return b; }
  function inB(p, b) { return p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]; }
  /* 생태자연도 캐시: 큰 응답은 저장 안 함, eco: 키는 최근 15개만 — 보고서 넘기기용 저장공간 확보 */
  function ecoTrim() { try { var ks = []; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf("eco:") === 0) { var t = 0, v = localStorage.getItem(k); if (v.length > 400000) { localStorage.removeItem(k); i--; continue; } try { t = JSON.parse(v).t || 0; } catch (_) {} ks.push([k, t]); } } ks.sort(function (a, b) { return b[1] - a[1]; }); ks.slice(14).forEach(function (x) { localStorage.removeItem(x[0]); }); } catch (_) {} }
  window.ecoTrim = ecoTrim; setTimeout(ecoTrim, 1500);
  function tm5186(lon, lat) { var a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), ep2 = e2 / (1 - e2), lat0 = 38 * Math.PI / 180, lon0 = 127 * Math.PI / 180;
    function M(p) { return a * ((1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 * e2 * e2 / 256) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32 + 45 * e2 * e2 * e2 / 1024) * Math.sin(2 * p) + (15 * e2 * e2 / 256 + 45 * e2 * e2 * e2 / 1024) * Math.sin(4 * p) - (35 * e2 * e2 * e2 / 3072) * Math.sin(6 * p)); }
    var p = lat * Math.PI / 180, l = lon * Math.PI / 180, N = a / Math.sqrt(1 - e2 * Math.pow(Math.sin(p), 2)), T = Math.pow(Math.tan(p), 2), C = ep2 * Math.pow(Math.cos(p), 2), A = (l - lon0) * Math.cos(p);
    return [200000 + N * (A + (1 - T + C) * Math.pow(A, 3) / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5) / 120),
      600000 + (M(p) - M(lat0) + N * Math.tan(p) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4) / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6) / 720))]; }

  /* ── 입력 해석: "…명천리 214, 214-3, 산140" 또는 줄마다 전체 주소 ── */
  function parcelParts(s) {
    // 도로명 건물번호는 지번과 다르므로 본번·부번 비교와 뒷 지번의 주소 보충에 쓰지 않는다.
    if (/(?:^|\s)[가-힣0-9]+(?:로|길)\s*\d+(?:-\d+)?(?:\s*\([^()]+\))?$/.test(s)) return {road:true};
    var m = s.match(/^(?:(.+?[리동가읍면])\s*)?(산\s*)?(\d{1,4})(?:-(\d{1,4}))?$/);
    if (!m || +m[3] === 0) return null;
    return {prefix:m[1], san:!!m[2], bon:+m[3], bu:+(m[4] || 0),
      number:(m[2] ? "산" : "") + m[3] + (m[4] ? "-" + m[4] : "")};
  }
  function parseInput(txt) {
    var out = [], prefix = "";
    String(txt || "").split(/[\n,;]+/).map(function (s) { return s.replace(/\s+/g, " ").trim(); }).filter(Boolean).forEach(function (s) {
      if (/외\s*\d+\s*(?:개\s*)?필지|일괄\s*$/.test(s)) throw new Error("‘외 몇 필지’ 대신 전체 지번을 쉼표로 나누어 입력하세요.");
      s = s.replace(/^(\S+)/, function (m) { return SIDO[m] || m; }).replace(/\s*번지$/, "");
      var lot = parcelParts(s);
      if (!lot) throw new Error("주소 형식을 확인하세요. 예) 김천시 지례면 신평리 348-1, 349");
      if (lot.road) { prefix = ""; out.push(s); return; }
      if (lot.prefix) prefix = lot.prefix;
      if (!prefix) throw new Error("첫 지번은 시·군과 읍·면·동 등 주소를 함께 입력하세요.");
      out.push(prefix + " " + lot.number);
    });
    var seen = {}; return out.filter(function (a) { if (seen[a]) return false; seen[a] = 1; return true; });
  }

  /* ── 표고(Mapzen Terrarium 타일, z15) ── */
  var TILES = {}, Z = 15, NT = Math.pow(2, Z);
  function tpx(lon, lat) { var s = Math.sin(lat * Math.PI / 180); return [(lon + 180) / 360 * NT * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * NT * 256]; }
  function loadTile(x, y) { var k = x + "/" + y; if (TILES[k]) return TILES[k].p;
    var o = { d: null }; o.p = new Promise(function (ok, no) { var img = new Image(); img.crossOrigin = "anonymous";
      img.onload = function () { try { var c = document.createElement("canvas"); c.width = c.height = 256; var g = c.getContext("2d"); g.drawImage(img, 0, 0); var d = g.getImageData(0, 0, 256, 256).data, e = new Float32Array(65536);
        for (var i = 0; i < 65536; i++) e[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; o.d = e; ok(e); } catch (err) { no(err); } };
      img.onerror = function () { no(new Error("표고 타일을 받지 못했습니다")); };
      img.src = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/" + Z + "/" + x + "/" + y + ".png"; });
    TILES[k] = o;
    o.p.catch(function () { if (TILES[k] === o) delete TILES[k]; });
    return o.p; }
  function demPrep(b) { var a = tpx(b[0], b[3]), c = tpx(b[2], b[1]), ps = [];
    // elev()는 인접한 네 픽셀을 보간하므로 타일 경계 양쪽이 필요하다.
    for (var x = Math.floor((a[0] - .5) / 256); x <= Math.floor((c[0] + .5) / 256); x++) for (var y = Math.floor((a[1] - .5) / 256); y <= Math.floor((c[1] + .5) / 256); y++) ps.push(loadTile(x, y));
    return Promise.all(ps); }
  function elev(lon, lat) { var P = tpx(lon, lat), X = P[0] - 0.5, Y = P[1] - 0.5, x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0;
    function v(xx, yy) { var t = TILES[Math.floor(xx / 256) + "/" + Math.floor(yy / 256)]; if (!t || !t.d) return NaN; return t.d[(yy & 255) * 256 + (xx & 255)]; }
    return v(x0, y0) * (1 - fx) * (1 - fy) + v(x0 + 1, y0) * fx * (1 - fy) + v(x0, y0 + 1) * (1 - fx) * fy + v(x0 + 1, y0 + 1) * fx * fy; }

  /* Apps Script 중계는 가끔 응답 없이 멈춤 → 시간 제한을 둔 fetch(넘으면 실패로 처리하고 계속 진행) */
  function tfetch(url, ms) { var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, ms);
    return fetch(url, { signal: ac.signal }).then(function (r) { clearTimeout(t); return r; }, function (e) { clearTimeout(t); throw e.name === "AbortError" ? new Error("시간 초과(" + Math.round(ms / 1000) + "초)") : e; }); }
  /* 중계가 멈추면 hedge ms마다 같은 요청을 다시 보내(최대 3번) 먼저 온 JSON을 씀. total ms 넘으면 실패 */
  function hjson(url, hedge, total) { return new Promise(function (res, rej) { var acs = [], done = false, n = 0, errs = [];
      function end(f, v) { if (done) return; done = true; clearInterval(iv); clearTimeout(to); acs.forEach(function (a) { try { a.abort(); } catch (e) {} }); f(v); }
      function go() { if (done || n >= 3) return; n++; var ac = new AbortController(); acs.push(ac);
        fetch(url + (url.indexOf("?") < 0 ? "?" : "&") + "_h=" + n, { signal: ac.signal }).then(function (r) { return r.json(); }).then(function (j) { end(res, j); })
          .catch(function (e) { if (e.name === "AbortError") return; errs.push(e.message); if (errs.length >= n && n < 3) go(); else if (errs.length >= 3) end(rej, new Error(errs[0])); }); }
      go(); var iv = setInterval(go, hedge), to = setTimeout(function () { end(rej, new Error("시간 초과(" + Math.round(total / 1000) + "초)")); }, total); }); }
  /* ── 생태자연도(국립생태원 WFS, Apps Script 중계) ── */
  function ecoFetch(bReal) {
    if (!CFG.endpoint) return Promise.resolve({ err: "생태자연도 중계 주소(site-config.js) 없음" });
    var a = tm5186(bReal[0], bReal[1]), c = tm5186(bReal[2], bReal[3]), bb = [Math.min(a[0], c[0]) - 5, Math.min(a[1], c[1]) - 5, Math.max(a[0], c[0]) + 5, Math.max(a[1], c[1]) + 5].map(function (v) { return v.toFixed(1); }).join(",");
    // 같은 범위는 이 브라우저에 30일 보관(생태자연도는 자주 안 바뀜)
    var ck = "eco:" + bb, hit = null; try { hit = JSON.parse(localStorage.getItem(ck) || "null"); } catch (e) {}
    function conv(j) { return { attrs: j.f.some(function (f) { return f.length > 2; }), f: j.f.map(function (f) { return { g: String(f[0]), v: f.length > 2 ? String(f[2] || "") : null, pn: f[3] || "", x: f[5] || null, rs: f[1].map(function (r) { return { r: r, b: bbox(r) }; }) }; }) }; }
    if (hit && hit.t > Date.now() - 30 * 864e5 && hit.j && hit.j.f) return Promise.resolve(conv(hit.j));
    // Apps Script 중계가 가끔 수십 초 멈춤 → 6초 안에 안 오면 같은 요청을 한 번 더 보내 먼저 온 답을 씀(최대 25초)
    var ctrls = [], fin = false;
    function one() { var ac = new AbortController(); ctrls.push(ac);
      return fetch(CFG.endpoint + "?action=eco&bbox=" + bb + "&r=" + ctrls.length, { signal: ac.signal }).then(function (r) { return r.json(); }).then(function (j) { if (!j || !j.f) throw new Error((j && j.error) || "응답 형식 이상"); return j; }); }
    return new Promise(function (res) {
      var errs = [], n = 0;
      function go() { n++; one().then(function (j) { if (fin) return; fin = true; ctrls.forEach(function (c) { try { c.abort(); } catch (e) {} }); clearTimeout(t2); clearTimeout(t3);
          try { var sj = JSON.stringify({ t: Date.now(), j: j }); if (sj.length < 400000) { ecoTrim(); localStorage.setItem(ck, sj); } } catch (e) {} res(conv(j)); })
        .catch(function (e) { if (fin) return; errs.push(e.name === "AbortError" ? "시간 초과" : e.message); if (errs.length >= 2 || (errs.length >= n && n >= 2)) { fin = true; clearTimeout(t2); clearTimeout(t3); res({ err: errs.join(" / ") }); } else if (n < 2) { clearTimeout(t2); go(); } }); }
      go(); var t2 = setTimeout(function () { if (!fin && n < 2) go(); }, 6000);
      var t3 = setTimeout(function () { if (fin) return; fin = true; ctrls.forEach(function (c) { try { c.abort(); } catch (e) {} }); res({ err: "시간 초과(25초)" }); }, 25000);
    });
  }

  /* ── 산림청 산사태정보시스템 격자(10m): 경사(Slope), 산사태위험등급(hazard2025) — EPSG:5181 ── */
  var FS = "https://sansatai.forest.go.kr/gis1/ictout/iserver/services/data-HazardParam2025/rest/data/datasources/HazardParam2025/datasets/";
  var FSG = { Slope: { L: -11019.2162346517, T: 584060.6190678639, r: 10 }, hazard2025: { L: -7279.2162346516, T: 570000.6190678641, r: 10 } };
  async function forestGrid(pts5181, prog) { // pts: [[x,y],...] → {Slope: [..], hazard2025: [..]} (null = 값 없음)
    var out = { Slope: [], hazard2025: [] }, keys = {}, jobs = [];
    Object.keys(FSG).forEach(function (d) { var g = FSG[d]; pts5181.forEach(function (p, i) { var c = Math.floor((p[0] - g.L) / g.r), r = Math.floor((g.T - p[1]) / g.r), k = d + ":" + c + ":" + r; out[d][i] = k; if (!keys[k]) { keys[k] = { v: undefined }; jobs.push({ k: k, d: d, x: g.L + (c + 0.5) * g.r, y: g.T - (r + 0.5) * g.r }); } }); });
    if (jobs.length > 6000) throw new Error("사업지가 너무 커서 산림청 격자 조회를 건너뜀(" + jobs.length + "칸)");
    var done = 0, fail = 0, idx = 0;
    async function worker() { while (idx < jobs.length) { var j = jobs[idx++];
      try { var r = await fetch(FS + j.d + "/gridValue.json?x=" + j.x.toFixed(2) + "&y=" + j.y.toFixed(2)); var t = await r.json(); var v = t && t.value != null ? +t.value : null;
        if (v !== null && (v < -1e30 || v > 1e6 || (j.d === "hazard2025" && (v < 1 || v > 5)))) v = null; keys[j.k].v = v; } catch (e) { fail++; keys[j.k].v = null; }
      done++; if (prog && done % 50 === 0) prog("산림청 경사·산사태위험 격자를 받고 있습니다 (" + done + "/" + jobs.length + ")", 75 + Math.round(done / jobs.length * 15)); } }
    var W = []; for (var w = 0; w < 16; w++) W.push(worker()); await Promise.all(W);
    if (fail > jobs.length * 0.3) throw new Error("산림청 격자 조회 실패 " + fail + "/" + jobs.length);
    Object.keys(out).forEach(function (d) { out[d] = out[d].map(function (k) { return keys[k].v; }); });
    out.n = jobs.length; out.fail = fail; return out; }

  /* 식생보전등급(국립생태원 식생평가 WFS, Apps Script 중계 action=vtn) — 속성 이름이 확정 안 돼 '등급'으로 보이는 값(1~5, Ⅰ~Ⅴ)을 찾음 */
  function vtnFetch(bReal) {
    if (!CFG.endpoint) return Promise.resolve({ err: "중계 없음" });
    var a = tm5186(bReal[0], bReal[1]), c = tm5186(bReal[2], bReal[3]), bb = [Math.min(a[0], c[0]) - 5, Math.min(a[1], c[1]) - 5, Math.max(a[0], c[0]) + 5, Math.max(a[1], c[1]) + 5].map(function (v) { return v.toFixed(1); }).join(",");
    return fetch(CFG.endpoint + "?action=vtn&bbox=" + bb).then(function (r) { return r.text(); }).then(function (t) { var j; try { j = JSON.parse(t); } catch (e) { return { err: "중계가 아직 식생평가를 지원하지 않음(Apps Script 새 버전 필요)" }; }
      if (!j.f) return { err: j.error || "응답 형식" };
      return { f: j.f.map(function (f) { return { g: vgrade(f[0]), o: f[0], rs: f[1].map(function (r) { return { r: r, b: bbox(r) }; }) }; }) };
    }).catch(function (e) { return { err: e.message }; });
  }
  function vgrade(o) { var R5 = { "Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5, "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5 };
    function val(v) { if (v === null || v === undefined) return null; var t = String(v).trim().replace(/등급$/, ""); if (R5[t]) return R5[t]; var n = +t; return n >= 1 && n <= 5 ? n : null; }
    var pref = ["vtn_cnsv_grad", "vtn_cnsv_grd", "vtncnsv_grad", "cnsv_grad", "cnsv_grd"];
    for (var i = 0; i < pref.length; i++) if (o[pref[i]] !== undefined && val(o[pref[i]]) !== null) return val(o[pref[i]]);
    return null; }

  var Housing = (function () {
    function toPnu(sn) {
      if (typeof BFGeo !== "undefined" && BFGeo.buildingPnu) return BFGeo.buildingPnu(sn);
      var s = String(sn || "").trim().slice(0, 19);
      if (!/^\d{10}[01]\d{8}$/.test(s) || s.slice(11, 15) === "0000") return "";
      return s.slice(0, 10) + (s[10] === "1" ? "2" : "1") + s.slice(11);
    }
    function closeRing(r) {
      if (!Array.isArray(r) || r.length < 3 || !r.every(function (p) {
        return Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
      })) return null;
      var a = r[0], z = r[r.length - 1];
      if (a[0] !== z[0] || a[1] !== z[1]) r = r.concat([a]);
      return r.length >= 4 ? r : null;
    }
    function side(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
    function distance(a, b, kx, ky) {
      // 부지에 걸치거나 안에 있는 건물도 점검한다. 꼭짓점→상대 변 양방향 및 변끼리 교차.
      if (pip(a[0], b) || pip(b[0], a)) return 0;
      var d = Infinity;
      for (var i = 1; i < a.length; i++) {
        var x = a[i-1], y = a[i];
        d = Math.min(d, ringDist(x, b, kx, ky));
        for (var j = 1; j < b.length; j++) {
          var v = b[j-1], w = b[j];
          if (side(x,y,v)*side(x,y,w) < 0 && side(v,w,x)*side(v,w,y) < 0) return 0;
        }
      }
      for (var k = 1; k < b.length; k++) d = Math.min(d, ringDist(b[k-1], a, kx, ky));
      return d;
    }
    function read(result) {
      if (!result || !Array.isArray(result.features)) return {pool:[], partial:true};
      var seen = new Set(), pool = [], partial = !!result.partial;
      result.features.forEach(function (f) {
        var g = f && f.geometry, rings;
        try { rings = polys(g).map(closeRing); } catch (_) { rings = []; }
        if (!rings.length || rings.some(function (r) { return !r; })) partial = true;
        rings = rings.filter(Boolean);
        if (!rings.length) return;
        var pr = f.properties || {}, pnu = toPnu(pr.bd_mgt_sn);
        var id = JSON.stringify([pnu, rings]);
        if (seen.has(id)) return;
        seen.add(id);
        var name = [pr.rd_nm, pr.buld_no, pr.buld_nm].filter(Boolean).join(" ").trim();
        if (!name && pnu) name = (pnu[10] === "2" ? "산" : "") + (+pnu.slice(11,15)) + (+pnu.slice(15) ? "-" + (+pnu.slice(15)) : "");
        pool.push({pnu:pnu, name:name || "주소 미확인", rings:rings});
      });
      return {pool:pool, partial:partial};
    }
    function measure(pool, P, shift, kx, ky, far) {
      var site = [], out = [];
      P.forEach(function (p) { p.rings.forEach(function (o) {
        site.push(closeRing(o.r.map(function (v) { return [v[0] + (shift ? shift.dx : 0), v[1] + (shift ? shift.dy : 0)]; })));
      }); });
      pool.forEach(function (h) {
        var d = Infinity, nearest;
        h.rings.forEach(function (a) { site.forEach(function (b) {
          if (!b || d === 0) return;
          var m = distance(a, b, kx, ky);
          if (m < d) { d = m; nearest = a; }
        }); });
        if (!Number.isFinite(d) || d >= far) return;
        var x = 0, y = 0, n = nearest.length - 1;
        for (var i = 0; i < n; i++) { x += nearest[i][0]; y += nearest[i][1]; }
        out.push(Object.assign({}, h, {d:d, c:[y/n,x/n]}));
      });
      return out.sort(function (a,b) { return a.d - b.d; });
    }
    function valid(v) {
      return Array.isArray(v) && v.every(function (s) { return typeof s === "string" && !!s.trim() && s.trim() !== "?"; });
    }
    async function lookup(houses, request) {
      var ps = Array.from(new Set(houses.map(function (h) { return h.pnu; }).filter(Boolean)));
      var uses = {}, errors = {}, need = [], prefix = "bld:v3:";
      ps.forEach(function (p) {
        try {
          var c = JSON.parse(localStorage.getItem(prefix + p));
          if (c && Date.now() < c.until && valid(c.use) && c.use.length) { uses[p] = c.use; return; }
        } catch (_) {}
        need.push(p);
      });
      for (var i = 0; i < need.length; i += 20) {
        var part = need.slice(i, i + 20), data = null;
        if (request) {
          for (var attempt = 0; attempt < 2; attempt++) {
            try { data = await request(part); if (data) break; } catch (_) {}
          }
        }
        part.forEach(function (p) {
          // 구 중계 결과에는 다른 산/일반 지번의 주용도가 섞일 수 있다.
          var v = data && data.v === 3 && data.b && data.b[p];
          if (!valid(v) || (data.e && data.e[p])) {
            errors[p] = data && data.b && data.v !== 3 ? "조회 서버 업데이트 필요" : "대장 조회 실패";
            return;
          }
          uses[p] = v;
          if (v.length) try {
            localStorage.setItem(prefix + p, JSON.stringify({use:v, until:Date.now() + 6*3600000}));
          } catch (_) {}
        });
      }
      houses.forEach(function (h) {
        h.use = uses[h.pnu] || [];
        h.error = h.pnu ? errors[h.pnu] || "" : "지번 미확인";
        h.fail = !!h.error;
      });
      return Object.assign(uses, {_fail:errors});
    }
    function isHome(s) { return /주택|아파트|연립|다세대|다가구/.test(s) && !/기숙사|주택전시/.test(s); }
    function kind(h) {
      if (!h.pnu || h.fail || !valid(h.use) || !h.use.length) return "unk";
      if (h.use.some(isHome)) return "home";
      return h.use.some(function (s) { return /기숙사|미상|미분류|미확인|^기타$/.test(s); }) ? "unk" : "non";
    }
    // 대장 응답은 지번 단위이다. 같은 지번의 여러 동을 중복 집계하거나 확정 호수로 쓰지 않는다.
    function group(houses) {
      var byLot = new Map(), list = {home:[], unk:[], non:[], multi:new Set()};
      houses.slice().sort(function (a,b) { return a.d - b.d; }).forEach(function (h) {
        var key = h.pnu || h, row = byLot.get(key);
        if (row) {
          list.multi.add(row);
          return;
        }
        byLot.set(key, h);
        list[kind(h)].push(h);
        if (h.use && h.use.length > 1) list.multi.add(h);
      });
      return list;
    }
    function assess(D, rule, village) {
      var near = R.houses.near, far = R.houses.far, SB = R.setback;
      var raw = Array.isArray(D.houses) ? D.houses : [];
      var invalid = raw.some(function (h) { return !h || !Number.isFinite(h.d) || h.d < 0; });
      var list = group(raw.filter(function (h) { return h && Number.isFinite(h.d) && h.d >= 0 && h.d < far; }));
      var missed = (D.miss || []).length;
      var failed = list.unk.filter(function (h) { return h.fail; }).length;
      var partial = !!(invalid || missed || D.buildingPartial || failed || !Array.isArray(D.houses) || (D.bldUse && D.bldUse._err));
      var multi = list.home.some(function (h) { return list.multi.has(h); });
      var overlaps = list.home.some(function (h) { return h.d === 0; });
      var tiers = rule && Array.isArray(rule.tiers) && rule.tiers.every(function (t) {
        return t && Number.isFinite(t.d) && t.d > 0 && t.d <= far && Number.isInteger(t.n) && t.n > 0;
      }) ? rule.tiers : null;
      function count(d) { return list.home.filter(function (h) { return h.d < d; }).length; }
      // 사내 기준은 조례 별표 조회와 무관하다. 원시 거리로 판정하고, 외벽이 정확히 200m인 지번은 제외한다.
      var internal = {d:SB.cap,n:SB.n,inh:true};
      var hit = count(internal.d) >= internal.n ? internal : (tiers || []).find(function (t) { return count(t.d) >= t.n; });
      var state = "review", reason;
      if (village) { state = "exempt"; reason = "주민참여형 특례 요건 충족 여부 확인"; }
      else if (missed) reason = "사업부지 " + missed + "필지 조회 누락";
      else if (D.buildingPartial || !Array.isArray(D.houses) || invalid) reason = "주변 건물 조회 불완전";
      else if (partial) reason = list.unk.some(function (h) {return h.error === "조회 서버 업데이트 필요";}) ?
        "건축물대장 조회 서버 업데이트 필요" : "건축물대장 조회 불완전";
      else if (list.unk.length) reason = "건물 용도 미확인 " + list.unk.length + "곳";
      else if (multi) reason = "같은 지번의 주택 동수 확인";
      else if (overlaps) reason = "사업부지 안 또는 경계에 걸친 주택 확인";
      else if (hit && (hit.inh || (!rule.auto && !rule.unverified))) {
        state = "block";
        reason = (hit.inh ? "사내 기준" : "등록 조례 기준") + " · " + hit.d + "m 미만 주택 후보 " + count(hit.d) + "곳(" + hit.n + "곳 이상) — 현 경계 조정 후 재검토";
      } else if (!tiers || rule.unverified || hit) reason = "시·군 주택 이격 기준 확인";
      else { state = "clear"; reason = far + "m 미만 주택 후보 " + list.home.length + "곳 · 제한 호수 미만"; }
      return {state:state,reason:reason,near:near,far:far,nearCount:count(near),count:list.home.length,
        unknown:list.unk.length,internalMin:SB.n,failed:failed,partial:partial,multi:multi,ruleKnown:!!(tiers && !rule.unverified),
        distance:!village && hit ? hit.d : 0,threshold:!village && hit ? hit.n : 0};
    }
    return {toPnu:toPnu, read:read, measure:measure, lookup:lookup, group:group, kind:kind, assess:assess};
  })();

  async function allFeatures(layer, b, maxPage) { var out = []; for (var pg = 1; pg <= (maxPage || 3); pg++) {
      var q = await BFGeo.vwData(layer, { geomFilter: "BOX(" + b.join(",") + ")", size: "1000", page: String(pg) }).catch(function () { return { status: "ERR", features: [] }; });
    if (q && q.status === "NOT_FOUND" && !q.error && !q.incomplete && !q.total && !out.length) break;
    if (!q || q.status !== "OK" || q.error || q.incomplete || !Array.isArray(q.features)) { out.partial = true; break; }
    out = out.concat(q.features);
    if (q.total > 0 && out.length >= q.total) break;
    if (q.features.length < 1000 || pg === (maxPage || 3)) {
      if (q.total > out.length || (q.features.length === 1000 && !(q.total > 0))) out.partial = true;
      break;
    }
  } return out; }
  function measureRoads(rdc, P, dx, dy, kx, ky) {
    var realRings = []; P.forEach(function (p) { p.rings.forEach(function (o) { realRings.push(o.r.map(function (v) { return [v[0] + dx, v[1] + dy]; })); }); });
    // 실제 도로(수치지형도 도로중심선): 사업지 경계 10m 안 도로의 폭·종류 — 지적상 도로와 별개로 '현황도로' 확인
    var acc = { ok: false, list: [], lines: [] };
    function orient(a,b,c){return (b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);}
    function crosses(a,b,c,d){return orient(a,b,c)*orient(a,b,d)<0 && orient(c,d,a)*orient(c,d,b)<0;}
    try {
      rdc.forEach(function (f) { var G = f.geometry || {}, ls = G.type === "LineString" ? [G.coordinates] : G.type === "MultiLineString" ? G.coordinates : []; var pr = f.properties || {}, d = Infinity;
        if(!ls.length||ls.some(function(line){return !line||line.length<2;})){acc.partial=true;return;}
        ls.forEach(function (l) { l.forEach(function (v) { realRings.forEach(function (r) { var dd = pip(v, r) ? 0 : ringDist(v, r, kx, ky); if (dd < d) d = dd; }); });
          realRings.forEach(function (r) { r.forEach(function (v,j) { for (var i = 0; i < l.length - 1; i++) { if(j&&crosses(r[j-1],v,l[i],l[i+1])) {d=0;return;} var dd = segDist(v, l[i], l[i + 1], kx, ky); if (dd < d) d = dd; } }); }); });
        if (d <= Math.max(10, +pr.rvwd / 2 || 0)) acc.list.push({ d: d, w: +pr.rvwd || 0, k: pr.rddv || "", pv: pr.pvqt || "", nm: pr.rdnm || pr.name || "" }); if (d <= 30) acc.lines.push({ k: pr.rddv || "", w: +pr.rvwd || 0, nm: pr.rdnm || "", ls: ls }); });
      var seen = {}; acc.list.forEach(function (a) { a.e = Math.max(0, a.d - a.w / 2); var k = a.k + "|" + a.w + "|" + a.nm; if (!seen[k] || a.e < seen[k].e) seen[k] = a; });
      acc.list = Object.keys(seen).map(function (k) { return seen[k]; }); acc.list.sort(function (a, b) { return b.w - a.w; }); acc.ok = true; acc.partial=!!(acc.partial||rdc.partial); } catch (e) { acc.err = e.message; }
    acc.source=rdc;
    return acc;
  }
  function accessRoad(acc) {
    var list = acc && acc.ok && Array.isArray(acc.list) ? acc.list : null;
    if (!list || acc.partial) return {width:null, contact:null, gap:null, status:"확인 필요(도로 자료 불완전)"};
    if (!list.length) return {width:null, contact:false, gap:null, status:"맹지 의심"};
    // 넓어도 떨어져 있는 길은 접한 진입로가 아니다. 폭 0은 미상으로 구분한다.
    var touch = list.filter(function(r){return r.e === 0 && Number.isFinite(r.w) && r.w > 0;});
    if (!touch.length) {
      var gaps = list.filter(function(r){return Number.isFinite(r.e) && r.e > 0 && r.w > 0;});
      return {width:null, contact:gaps.length === list.length ? false : null,
        gap:gaps.length ? Math.min.apply(null,gaps.map(function(r){return r.e;})) : null,
        status:"확인 필요(진입로 연결 미확인)"};
    }
    var w = Math.max.apply(null,touch.map(function(r){return r.w;}));
    return {width:w, contact:true, gap:0,status:(w<4?"주의(현황도로 폭 ":"확인됨(현황도로 폭 ")+w+"m)"};
  }

  function segDist(p, a, b, kx, ky) { var px = (p[0] - a[0]) * kx, py = (p[1] - a[1]) * ky, bx = (b[0] - a[0]) * kx, by = (b[1] - a[1]) * ky, L = bx * bx + by * by, t = L ? Math.max(0, Math.min(1, (px * bx + py * by) / L)) : 0; return Math.hypot(px - t * bx, py - t * by); }
  function ringDist(p, r, kx, ky) { var m = Infinity; for (var i = 0; i < r.length - 1; i++) { var d = segDist(p, r[i], r[i + 1], kx, ky); if (d < m) m = d; } return m; }

  /* ── 실행: 데이터 수집 + 격자 표본 ── */
  async function run(text, prog) {
    prog = prog || function () {};
    var addrs = parseInput(text); if (!addrs.length) throw new Error("지번을 입력하세요");
    if (addrs.length > 30) throw new Error("한 번에 30필지까지 됩니다");
    var P = [], miss = [];
    prog("필지를 찾고 있습니다", 5);
    for (var i = 0; i < addrs.length; i++) {
      var f = await BFGeo.findParcel(addrs[i]).catch(function () { return null; });
      if (!f) { miss.push(addrs[i]); continue; }
      // 검색이 인접 지번을 돌려줄 수 있다. 중복 제거 전에 검증해야 앞 필지로 잘못 조회된 경우도 잡힌다.
      var lot = parcelParts(addrs[i]), pnu = f.pnu;
      if (typeof pnu !== "string" || !/^\d{10}[12]\d{8}$/.test(pnu) || pnu.slice(11,15) === "0000" ||
          (!lot.road && ((pnu[10] === "2") !== lot.san || +pnu.slice(11,15) !== lot.bon || +pnu.slice(15) !== lot.bu))) {
        throw new Error("입력한 주소와 조회 지번이 일치하지 않습니다. 지도에서 필지를 확인하세요. (" + addrs[i] + ")");
      }
      if (P.some(function (p) { return p.pnu === f.pnu; })) continue;
      var g = await BFGeo.vwData("LP_PA_CBND_BUBUN", { attrFilter: "pnu:=:" + f.pnu, size: "1" });
      var rings = g.features && g.features[0] ? polys(g.features[0].geometry) : [];
      if (!rings.length) { miss.push(addrs[i]); continue; }
      var ji = BFGeo.jibunInfo(f.jibun);
      P.push({ input: addrs[i], pnu: f.pnu, addr: f.addr, jibun: String(f.jibun).replace(/\s*\S$/, "").trim() || f.jibun, jimok: ji.name, jcode: ji.code, rings: rings.map(function (r) { return { r: r, b: bbox(r) }; }) });
    }
    if (!P.length) throw new Error("찾은 필지가 없습니다: " + miss.join(", "));
    var all = []; P.forEach(function (p) { p.rings.forEach(function (o) { all = all.concat(o.r); }); });
    var B = bbox(all), lat0 = (B[1] + B[3]) / 2, lon0 = (B[0] + B[2]) / 2, kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    P.forEach(function (p) { p.area = 0; p.rings.forEach(function (o) { var s = 0, r = o.r; for (var i = 0; i < r.length - 1; i++) s += (r[i][0] - lon0) * kx * (r[i + 1][1] - lat0) * ky - (r[i + 1][0] - lon0) * kx * (r[i][1] - lat0) * ky; p.area += Math.abs(s) / 2; }); });

    prog("지적 위치를 확인하고 있습니다", 15);
    var SH = await BFGeo.shiftAt(lon0, lat0).catch(function () { return null; }), dx = SH ? SH.dx : 0, dy = SH ? SH.dy : 0;
    var Breal = [B[0] + dx, B[1] + dy, B[2] + dx, B[3] + dy];
    function pad(b, m) { return [b[0] - m / kx, b[1] - m / ky, b[2] + m / kx, b[3] + m / ky]; }

    prog("용도지역·토지이용계획·생태자연도·표고를 받고 있습니다", 25);
    var zoneP = Promise.all(["LT_C_UQ111", "LT_C_UQ112", "LT_C_UQ113", "LT_C_UQ114"].map(function (L) { return allFeatures(L, B, 2); }));
    var nedP = Promise.all(P.map(function (p) { return BFGeo.nedQuery(p.pnu).then(function (x) { return x; }).catch(function (e) { return { err: e.message }; }); }));
    var lcP = Promise.all(P.map(function (p) { return BFGeo.landChar(p.pnu).catch(function () { return null; }); }));
    var priceP = Promise.all(P.map(function (p) { return /^(전|답|과|임)$/.test(p.jcode) ? BFGeo.landPrice(p.pnu).catch(function () { return null; }) : Promise.resolve(null); }));
    var ecoP = ecoFetch(Breal), vtnP = Promise.resolve({ err: "식생평가 API에는 식생보전등급(Ⅰ~Ⅴ)이 없음" });
    var demP = demPrep(pad(Breal, 40)).then(function () { return null; }).catch(function (e) { return e.message; });
    var nbP = allFeatures("LP_PA_CBND_BUBUN", pad(B, 25), 2);
    var agP = allFeatures("LT_C_AGRIXUE101", B, 2).then(function (f) { return { f: f }; }).catch(function (e) { return { err: e.message }; });
    var bldP = (async function () {
      try { return await BFGeo.buildings(pad(Breal, R.houses.far + 20)); }
      catch (_) { return {features:[], partial:true}; }
    })();
    /* 경계 도면이 있는 규제 구역(도시계획시설·법정 보호구역 등): 토지이용계획에 '일부 걸침'으로만 나오는 구역의 실제 범위 */
    var ZG_L = [["LT_C_UPISUQ151", "도시계획시설(도로)"], ["LT_C_UPISUQ152", "도시계획시설(교통)"], ["LT_C_UPISUQ153", "도시계획시설(공간)"], ["LT_C_UPISUQ154", "도시계획시설(유통공급)"], ["LT_C_UPISUQ155", "도시계획시설(공공문화체육)"], ["LT_C_UPISUQ156", "도시계획시설(방재)"], ["LT_C_UPISUQ157", "도시계획시설(보건위생)"], ["LT_C_UPISUQ158", "도시계획시설(환경기초)"], ["LT_C_UPISUQ159", "도시계획시설(기타기반)"],
      ["LT_C_UD801", "개발제한구역", /개발제한/], ["LT_C_UM710", "상수원보호구역", /상수원보호/], ["LT_C_UM901", "습지보호지역", /습지보호/], ["LT_C_UM221", "야생생물보호구역", /야생생물|야생동식물/], ["LT_C_UF901", "백두대간보호지역", /백두대간/], ["LT_C_UF151", "산림보호구역", /산림보호구역/], ["LT_C_UO301", "국가유산 보호구역", /국가유산|문화유산|문화재|역사문화환경/]];
    var zgP = Promise.all(ZG_L.map(function (L) { return Promise.race([BFGeo.vwData(L[0], { geomFilter: "BOX(" + pad(B, 5).join(",") + ")", size: "100" }).then(function (q) { if (!q || (q.status !== "OK" && q.status !== "NOT_FOUND")) throw new Error(q && q.error ? q.error : "응답 " + (q && q.status)); return { L: L, f: q.features || [], trunc: (q.features || []).length >= 100 }; }),
      new Promise(function (_, rej) { setTimeout(function () { rej(new Error("시간 초과")); }, 15000); })]).catch(function (e) { return { L: L, err: e.message || String(e) }; }); }));
    var zr = await zoneP, ned = await nedP, eco = await ecoP, demErr = await demP, nb = await nbP, bld = await bldP, vtn = await vtnP;
    // 한전 계통 여유용량: 오래 걸리는 Apps Script 중계라 다른 계산과 동시에 진행
    var gridP = (async function () {
      var grid = null;
      try { var tk = P[0].addr.split(/\s+/), emd = "", li = "", jb = "";
        for (var ti = 0; ti < tk.length; ti++) { if (/(읍|면)$/.test(tk[ti]) || (/동$/.test(tk[ti]) && !emd && ti > 1)) emd = tk[ti]; else if (/리$/.test(tk[ti]) && emd) li = tk[ti]; }
        var mj = P[0].addr.match(/(산\s?)?(\d+(?:-\d+)?)$/); if (mj) jb = (mj[1] ? "산" : "") + mj[2];
        if (CFG.endpoint && emd) { var gq = new URLSearchParams({ action: "kepco", metro: P[0].pnu.slice(0, 2), city: P[0].pnu.slice(2, 5), emd: emd, li: li, jibun: jb });
          var gj = await tfetch(CFG.endpoint + "?" + gq.toString(), 8000).then(function (r) { return r.text(); }).then(function (t) { try { return JSON.parse(t); } catch (e) { return { error: "중계 미지원" }; } });
          if (gj && gj.rows) grid = { level: gj.level, rows: gj.rows, ts: new Date().toLocaleString("ko-KR"), src: "live" }; else grid = { err: (gj && gj.error) || "응답 없음" }; }
        if (!grid || grid.err) { var st = await fetch("kepcoq/" + P[0].pnu + ".json").then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
          if (st && st.rows) grid = { level: st.level, rows: st.rows, ts: st.ts, src: "saved" }; }
      } catch (e) { grid = { err: e.message }; }
  
      return grid; })();
    // 주변 건물 + 건축물대장 주용도: Apps Script 중계가 느려 격자 계산과 동시에 진행
    var bldUseP = (async function () {
      var data = Housing.read(bld);
      var houses = Housing.measure(data.pool, P, SH, kx, ky, R.houses.far);
      var bldUse = await Housing.lookup(houses, CFG.endpoint ? function (part) {
        return hjson(CFG.endpoint + "?action=bld&pnu=" + part.join(","), 4000, 25000);
      } : null);
      return {houses:houses, bldUse:bldUse, partial:data.partial};
    })();

    // 생태자연도 고시도면 식생 라벨(군락_식생보전등급)을 생태자연도 폴리곤에 붙임
    var vlab = { cov: false, n: 0 };
    try { if (eco.f) { var a5 = tm5186(Breal[0], Breal[1]), c5 = tm5186(Breal[2], Breal[3]), m5 = await fetch("vlab/meta.json").then(function (r) { return r.json(); });
        var X0 = Math.min(a5[0], c5[0]) - 300, Y0 = Math.min(a5[1], c5[1]) - 300, X1 = Math.max(a5[0], c5[0]) + 300, Y1 = Math.max(a5[1], c5[1]) + 300;
        vlab.cov = Object.keys(m5.sheets).some(function (k) { var b = m5.sheets[k]; return b[0] <= X0 && b[2] >= X1 && b[1] <= Y0 && b[3] >= Y1; }) ||
          Object.keys(m5.sheets).filter(function (k) { var b = m5.sheets[k]; return b[0] < X1 && b[2] > X0 && b[1] < Y1 && b[3] > Y0; }).length >= 2;
        var ks = []; for (var tx5 = Math.floor(X0 / m5.tile); tx5 <= Math.floor(X1 / m5.tile); tx5++) for (var ty5 = Math.floor(Y0 / m5.tile); ty5 <= Math.floor(Y1 / m5.tile); ty5++) ks.push(tx5 + "_" + ty5);
        var labs5 = [].concat.apply([], await Promise.all(ks.map(function (k) { return fetch("vlab/" + k + ".json").then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }); })));
        eco.f.forEach(function (f) { var g = null, cd = ""; labs5.forEach(function (l) { if (f.rs.some(function (o) { return inB([l[0], l[1]], o.b) && pip([l[0], l[1]], o.r); })) { if (g === null || l[2] < g) { g = l[2]; cd = l[3]; } } }); f.vl = g; f.vlc = cd; if (g !== null) vlab.n++; });
      } } catch (e) { vlab.err = e.message; }

    var zones = []; zr.forEach(function (fs) { fs.forEach(function (f) { var pr = f.properties || {}; polys(f.geometry).forEach(function (r) { zones.push({ n: pr.uname || "?", y: pr.dyear || "", r: r, b: bbox(r) }); }); }); });
    var agR = await agP, agri = []; if (agR.f) agR.f.forEach(function (f) { var pr = f.properties || {}; polys(f.geometry).forEach(function (r) { agri.push({ n: pr.uname || "?", r: r, b: bbox(r) }); }); });
    var lc = await lcP, prc = await priceP; P.forEach(function (p, i) { p.ned = ned[i]; p.lc = lc[i]; p.price = prc[i]; });
    // 면적: 토지특성의 토지면적(lndpclAr, 토지대장 면적)을 우선. 지적도 도형으로 잰 값과 20% 넘게 다르면 자료 오류로 보고 도형 값 유지
    P.forEach(function (p) { p.areaGeo = p.area; p.areaSrc = "도면"; var v = p.lc && p.lc.raw ? +p.lc.raw.lndpclAr : NaN; if (isFinite(v) && v > 0 && Math.abs(v - p.area) <= p.area * 0.2) { p.area = v; p.areaSrc = "대장"; } });

    prog("필지 안을 격자로 나눠 계산하고 있습니다", 70);
    var area = 0; P.forEach(function (p) { area += p.area; });
    var step = Math.max(2, Math.sqrt(area / 9000)), dlon = step / kx, dlat = step / ky, H = 5;
    var nx = Math.ceil((B[2] - B[0]) / dlon), ny = Math.ceil((B[3] - B[1]) / dlat), cells = [];
    for (var ix = 0; ix < nx; ix++) for (var iy = 0; iy < ny; iy++) {
      var q = [B[0] + (ix + 0.5) * dlon, B[1] + (iy + 0.5) * dlat], pi = -1;
      for (var k = 0; k < P.length && pi < 0; k++) if (P[k].rings.some(function (o) { return inB(q, o.b) && pip(q, o.r); })) pi = k;
      if (pi < 0) continue;
      var zn = null; for (var z = 0; z < zones.length; z++) if (inB(q, zones[z].b) && pip(q, zones[z].r)) { zn = zones[z].n; break; }
      var ag = null; for (var z2 = 0; z2 < agri.length; z2++) if (inB(q, agri[z2].b) && pip(q, agri[z2].r)) { ag = agri[z2].n; break; }
      var rl = [q[0] + dx, q[1] + dy], eg = null, ev = null, epn = "", ex = null, evl = null;
      if (eco.f) { var t = tm5186(rl[0], rl[1]); for (var e = 0; e < eco.f.length && !eg; e++) if (eco.f[e].rs.some(function (o) { return inB(t, o.b) && pip(t, o.r); })) { eg = eco.f[e].g; ev = eco.f[e].v || null; epn = eco.f[e].pn; ex = eco.f[e].x; evl = eco.f[e].vl; } }
      var vt = null; if (vtn.f) { var t2 = tm5186(rl[0], rl[1]); for (var e2 = 0; e2 < vtn.f.length; e2++) if (vtn.f[e2].g !== null && vtn.f[e2].rs.some(function (o) { return inB(t2, o.b) && pip(t2, o.r); })) { vt = vtn.f[e2].g; break; } }
      var sl = null, el = null, asp = null;
      if (!demErr) { el = elev(rl[0], rl[1]); if (!isFinite(el)) el = null; var gx = (elev(rl[0] + H / kx, rl[1]) - elev(rl[0] - H / kx, rl[1])) / (2 * H), gy = (elev(rl[0], rl[1] + H / ky) - elev(rl[0], rl[1] - H / ky)) / (2 * H); if (isFinite(gx) && isFinite(gy)) { sl = Math.atan(Math.hypot(gx, gy)) * 180 / Math.PI; asp = (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360; } }
      cells.push({ ix: ix, iy: iy, p: pi, z: zn, ag: ag, e: eg, v: ev, pn: epn, x: ex, s: sl, as: asp, vt: vt, vl: evl, el: el, mx: (q[0] - B[0]) * kx, my: (q[1] - B[1]) * ky });
    }
    // 칸 면적: 필지마다 실제 면적에 맞춤
    P.forEach(function (p, i) { var n = cells.filter(function (c) { return c.p === i; }).length; p.cellA = n ? p.area / n : 0; p.n = n; });
    /* 규제 구역 도면과 칸 겹치기: 그 필지의 토지이용계획에 같은 구역이 '포함·일부 걸침'으로 나올 때만 뺌(옆 필지 도면이 경계에서 살짝 겹치는 것은 무시) */
    var zgR = await zgP, zgErr = [], ZG = [];
    if (zr.some(function(f){return f.partial;})) zgErr.push("용도지역 자료 일부 누락");
    zgR.forEach(function (x) { if (x.err) { zgErr.push(x.L[1] + "(" + x.err + ")"); return; } if (x.trunc) zgErr.push(x.L[1] + "(자료가 많아 일부만 받음)");
      x.f.forEach(function (f) { var pr = f.properties || {}, nm = String(pr.dgm_nm || pr.uname || pr.atr_nam || x.L[1]).trim(); polys(f.geometry).forEach(function (r) { ZG.push({ L: x.L, name: nm, r: r, b: bbox(r) }); }); }); });
    var nk = function (t) { return String(t || "").replace(/\(.*?\)|\s/g, ""); };
    var gate = function (p, z) { return (p.ned || []).some(function (x) { if (!x || (x[1] !== "1" && x[1] !== "2")) return false; if (z.L[2]) return z.L[2].test(x[0]); var a = nk(x[0]), b = nk(z.name); return !!a && !!b && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0); }); };
    var zgInfo = {}, zgA = {};
    if (ZG.length) cells.forEach(function (c) { var q = [B[0] + (c.ix + 0.5) * dlon, B[1] + (c.iy + 0.5) * dlat];
      for (var zi = 0; zi < ZG.length; zi++) { var z = ZG[zi]; if (!inB(q, z.b) || !pip(q, z.r)) continue; var p = P[c.p], key = c.p + "|" + z.L[1] + "|" + z.name, ok = gate(p, z);
        zgA[key] = (zgA[key] || { p: c.p, kind: z.L[1], name: z.name, a: 0, gated: ok }); zgA[key].a += p.cellA; if (ok) { c.zc = z.L[2] ? z.L[1] + " 걸친 부분(공식 도면)" : "도시계획시설(" + z.name + ") 자리(공식 도면)"; c.zk = key; break; } } });
    Object.keys(zgA).forEach(function (k) { var o = zgA[k]; if (o.gated && o.a < 5) { cells.forEach(function (c) { if (c.zk === k) { c.zc = null; c.zk = null; } }); return; } (zgInfo[o.p] = zgInfo[o.p] || []).push({ kind: o.kind, name: o.name, a: Math.round(o.a), cut: o.gated }); });
    // 산림청 10m 경사·산사태위험등급으로 덮어쓰기(실패하면 위 표고 계산값 유지)
    var fsErr = null, fsN = 0;
    try { var p5181 = cells.map(function (c) { var rx = B[0] + (c.ix + 0.5) * dlon + dx, ry = B[1] + (c.iy + 0.5) * dlat + dy, t = tm5186(rx, ry); return [t[0], t[1] - 100000]; });
      var FG = await forestGrid(p5181, prog); fsN = FG.n;
      cells.forEach(function (c, i) { c.sd = c.s; var sv = FG.Slope[i]; if (sv !== null && sv !== undefined) { c.s = sv; c.sf = 1; } c.hz = FG.hazard2025[i]; });
    } catch (e) { fsErr = e.message; }
    // KEI 국토환경성평가 등급(2025, 10m 격자 PNG 타일 docs/kei/{tx}_{ty}.png, 값 1~5)
    var kei = { ok: false, n: 0 };
    try { var KT = {}, kp = cells.map(function (c) { return tm5186(B[0] + (c.ix + 0.5) * dlon + dx, B[1] + (c.iy + 0.5) * dlat + dy); });
      kp.forEach(function (t) { KT[Math.floor(t[0] / 5000) + "_" + Math.floor(t[1] / 5000)] = 1; });
      await Promise.all(Object.keys(KT).map(function (k) { return fetch("kei/" + k + ".png").then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(createImageBitmap).then(function (bm) {
        var cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; var g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0); KT[k] = g.getImageData(0, 0, bm.width, bm.height).data; }).catch(function () { KT[k] = null; }); }));
      cells.forEach(function (c, i) { var t = kp[i], tx = Math.floor(t[0] / 5000), ty = Math.floor(t[1] / 5000), d = KT[tx + "_" + ty]; if (!d) return;
        var col = Math.floor((t[0] - tx * 5000) / 10), row = Math.floor(((ty + 1) * 5000 - t[1]) / 10); if (col < 0 || row < 0 || col > 499 || row > 499) return;
        var v = d[(row * 500 + col) * 4]; if (v >= 1 && v <= 5) { c.kg = v; kei.n++; } });
      kei.ok = kei.n > 0; } catch (e) { kei.err = e.message; }

    // 산지 구분(국토교통부 연속주제 산지관리_보전준보전산지 2026.10, 10m 격자 PNG 타일 docs/sanji/{tx}_{ty}.png)
    // 값: 1 공익용산지, 2 임업용산지, 3 준보전산지, 4 보전산지(세부 미구분), 0 산지 아님. 지적 기준 도면이라 지적 좌표(보정 전)로 읽음. 타일이 없으면 그 5km 안에 산지 없음
    var sanji = { ok: false, n: 0 };
    try { var SM = await fetch("sanji/meta.json").then(function (r) { if (!r.ok) throw new Error("meta " + r.status); return r.json(); }), SK = {}; (SM.keys || []).forEach(function (k) { SK[k] = 1; });
      var ST = {}, sp = cells.map(function (c) { return tm5186(B[0] + (c.ix + 0.5) * dlon, B[1] + (c.iy + 0.5) * dlat); });
      sp.forEach(function (t) { var k = Math.floor(t[0] / 5000) + "_" + Math.floor(t[1] / 5000); if (SK[k]) ST[k] = 1; });
      await Promise.all(Object.keys(ST).map(function (k) { return fetch("sanji/" + k + ".png").then(function (r) { if (!r.ok) throw 0; return r.blob(); }).then(createImageBitmap).then(function (bm) {
        var cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; var g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0); ST[k] = g.getImageData(0, 0, bm.width, bm.height).data; }).catch(function () { ST[k] = "err"; }); }));
      var sErr = Object.keys(ST).some(function (k) { return ST[k] === "err"; });
      cells.forEach(function (c, i) { var t = sp[i], tx = Math.floor(t[0] / 5000), ty = Math.floor(t[1] / 5000), d = ST[tx + "_" + ty]; c.sj = 0; if (!d || d === "err" || d === 1) return;
        var col = Math.floor((t[0] - tx * 5000) / 10), row = Math.floor(((ty + 1) * 5000 - t[1]) / 10); if (col < 0 || row < 0 || col > 499 || row > 499) return;
        var v = d[(row * 500 + col) * 4]; if (v >= 1 && v <= 4) { c.sj = v; sanji.n++; } });
      sanji.ok = !sErr; sanji.date = SM.date || ""; } catch (e) { sanji.err = e.message; }

    // 진입로(지적상 도로 접함), 이웃 산림
    var mine = {}; P.forEach(function (p) { mine[p.pnu] = 1; });
    var roads = [], forestNb = {}, waterNb = [];
    // 경계를 1m 간격으로 따라가며 다른 필지와 맞닿은 길이(m)
    function shared(A, Bs) { var L = 0; for (var i = 0; i < A.length - 1; i++) { var a = A[i], b = A[i + 1], len = Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * ky), n = Math.max(1, Math.ceil(len)); for (var k = 0; k < n; k++) { var t = (k + 0.5) / n, pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; if (Bs.some(function (r) { return ringDist(pt, r, kx, ky) < 0.6; })) L += len / n; } } return L; }
    nb.forEach(function (f) { var pr = f.properties || {}; if (mine[String(pr.pnu)]) return; var ji = BFGeo.jibunInfo(pr.jibun); if (!/^(도|임|구|천|유)$/.test(ji.code)) return;
      var rs = polys(f.geometry), touch = [];
      P.forEach(function (p, i) { var bx = p.rings.reduce(function (m, o) { return [Math.min(m[0], o.b[0]), Math.min(m[1], o.b[1]), Math.max(m[2], o.b[2]), Math.max(m[3], o.b[3])]; }, [Infinity, Infinity, -Infinity, -Infinity]);
        if (!rs.some(function (r) { var rb = bbox(r); return rb[0] <= bx[2] + 1e-5 && rb[2] >= bx[0] - 1e-5 && rb[1] <= bx[3] + 1e-5 && rb[3] >= bx[1] - 1e-5; })) return;
        var L = p.rings.reduce(function (s, o) { return s + shared(o.r, rs); }, 0); if (L > 0.5) touch.push({ i: i, L: L }); });
      if (!touch.length) return;
      if (/^(구|천|유)$/.test(ji.code)) { waterNb.push({ jibun: String(pr.jibun).replace(/\s*\S$/, "").trim() || String(pr.jibun), name: ji.name, code: ji.code, pnu: String(pr.pnu || ""), touch: touch.map(function (t) { return t.i; }) }); return; }
      if (ji.code === "도") roads.push({ jibun: String(pr.jibun), touch: touch }); else touch.forEach(function (t) { if (t.L >= 2) forestNb[t.i] = (forestNb[t.i] || 0) + 1; }); });
    // 사업지 안 지목 '임' 필지와 맞닿은 경작지도 산림 연접으로 봄
    P.forEach(function (p, i) { if (p.jcode !== "임") return; P.forEach(function (q, j) { if (i === j || forestNb[j]) return;
      var L = q.rings.reduce(function (s, o) { return s + shared(o.r, p.rings.map(function (x) { return x.r; })); }, 0); if (L >= 2) forestNb[j] = (forestNb[j] || 0) + 1; }); });

    /* 구거 객관 지표: 사업지 안 구거 + 맞닿은 바깥 구거 — 이용상황(토지특성), 소유구분(토지소유정보), 이어진 물길, 부지 안 저지대 여부 */
    var guCheck = [];
    /* 구거 객관 지표 ①: 국토지리정보원 수치지형도 물길(하천중심선·용수로) + 수자원 하천망 — 실제 위치 기준 */
    var GL = [["LT_L_N3E0020000", "하천중심선"], ["LT_L_N3E0060000", "용수로"], ["LT_C_WKMSTRM", "하천망"]], wl = { ok: [], fail: [], f: [] };
    if (P.some(function (p) { return p.jcode === "구"; })) {
      var wq = await Promise.all(GL.map(function (L) { return Promise.race([BFGeo.vwData(L[0], { geomFilter: "BOX(" + pad(Breal, 40).join(",") + ")", size: "300" }), new Promise(function (_, rej) { setTimeout(function () { rej(new Error("시간 초과")); }, 15000); })]).then(function (q) { return { L: L, q: q }; }).catch(function (e) { return { L: L, err: e.message }; }); }));
      wq.forEach(function (r) {
        if (r.err || !r.q || (r.q.status !== "OK" && r.q.status !== "NOT_FOUND")) { wl.fail.push(r.L[1] + "(" + (r.err || (r.q && (r.q.error || r.q.status)) || "응답 없음") + ")"); return; }
        wl.ok.push(r.L[1]);
        (r.q.features || []).forEach(function (f) { var G = f.geometry || {}, pr = f.properties || {}, ls = G.type === "LineString" ? [G.coordinates] : G.type === "MultiLineString" ? G.coordinates : polys(G);
          var t = Object.keys(pr).map(function (k) { return pr[k]; }).filter(function (v) { return v !== null && v !== undefined && v !== ""; }).join(" ");
          wl.f.push({ k: r.L[1], ls: ls, poly: /Polygon/.test(G.type || ""), t: t }); });
      });
    }
    /* 구거 객관 지표 ②: 표고로 흐름 누적(D8) — 구거 자리로 모이는 상류 집수면적 */
    async function flowAcc(Bw, st) {
      await demPrep(Bw).catch(function () {});
      var nx = Math.ceil((Bw[2] - Bw[0]) * kx / st), ny = Math.ceil((Bw[3] - Bw[1]) * ky / st), N = nx * ny, z = new Float64Array(N), hi = -1e9;
      for (var iy = 0; iy < ny; iy++) for (var ix = 0; ix < nx; ix++) { var v = elev(Bw[0] + (ix + 0.5) * st / kx, Bw[3] - (iy + 0.5) * st / ky); z[iy * nx + ix] = isFinite(v) ? v : NaN; if (isFinite(v) && v > hi) hi = v; }
      var bad = 0; for (var i0 = 0; i0 < N; i0++) if (!isFinite(z[i0])) { z[i0] = hi; bad++; }
      if (bad > N * 0.3) throw new Error("표고 타일 부족");
      var H = [], key = new Float64Array(N), done = new Uint8Array(N), ord = [];
      function push(i) { H.push(i); var c = H.length - 1; while (c > 0) { var p2 = (c - 1) >> 1; if (key[H[p2]] <= key[H[c]]) break; var t = H[p2]; H[p2] = H[c]; H[c] = t; c = p2; } }
      function pop() { var top = H[0], last = H.pop(); if (H.length) { H[0] = last; var c = 0; for (;;) { var l = 2 * c + 1, r2 = l + 1, m = c; if (l < H.length && key[H[l]] < key[H[m]]) m = l; if (r2 < H.length && key[H[r2]] < key[H[m]]) m = r2; if (m === c) break; var t = H[m]; H[m] = H[c]; H[c] = t; c = m; } } return top; }
      for (var e = 0; e < N; e++) { var ex = e % nx, ey = (e / nx) | 0; if (ex === 0 || ey === 0 || ex === nx - 1 || ey === ny - 1) { key[e] = z[e]; done[e] = 1; push(e); } }
      var rec = new Int32Array(N).fill(-1);
      while (H.length) { var c0 = pop(); ord.push(c0); var cx = c0 % nx, cy = (c0 / nx) | 0;
        for (var dy2 = -1; dy2 <= 1; dy2++) for (var dx2 = -1; dx2 <= 1; dx2++) { if (!dx2 && !dy2) continue; var xx = cx + dx2, yy = cy + dy2; if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue; var n2 = yy * nx + xx; if (done[n2]) continue; done[n2] = 1; key[n2] = Math.max(z[n2], key[c0] + 1e-4); rec[n2] = c0; push(n2); } }
      var acc = new Float64Array(N).fill(1), eac = new Float64Array(N), edge = new Uint8Array(N);
      for (var e2 = 0; e2 < N; e2++) { var ex2 = e2 % nx, ey2 = (e2 / nx) | 0; if (ex2 === 1 || ey2 === 1 || ex2 === nx - 2 || ey2 === ny - 2) eac[e2] = 1; } /* 가장자리 바로 안쪽 칸: 여기서 흘러들면 창 밖 상류가 더 있을 수 있음 */
      for (var k2 = ord.length - 1; k2 >= 0; k2--) { var c1 = ord[k2], r1 = rec[c1]; if (r1 >= 0) { acc[r1] += acc[c1]; eac[r1] += eac[c1]; } }
      for (var e3 = 0; e3 < N; e3++) edge[e3] = eac[e3] >= 5 ? 1 : 0; /* 창(700m) 가장자리 칸이 5개 이상 흘러들면 실제 집수면적은 더 클 수 있음 */
      return { nx: nx, ny: ny, acc: acc, edge: edge, Bw: Bw, st: st };
    }
    var FA = null, faErr = null;
    if (P.some(function (p) { return p.jcode === "구"; })) { try { FA = await flowAcc(pad(Breal, 700), 10); } catch (e) { faErr = e.message; } }
    try {
      var wAll = {}; waterNb.forEach(function (w) { if (!wAll[w.pnu]) wAll[w.pnu] = w; });
      var inGu = []; P.forEach(function (p, i) { if (p.jcode === "구") inGu.push(i); });
      var outGu = Object.keys(wAll).map(function (k) { return wAll[k]; }).filter(function (w) { return w.code === "구"; }).slice(0, 8);
      var els = cells.filter(function (c) { return c.el !== null && c.el !== undefined; }).map(function (c) { return c.el; }).sort(function (a, b) { return a - b; });
      var q30 = els.length ? els[Math.floor(els.length * 0.3)] : null;
      var own = await Promise.all(inGu.map(function (i) { return P[i].pnu; }).concat(outGu.map(function (w) { return w.pnu; })).map(function (pn) { return BFGeo.possession ? BFGeo.possession(pn).catch(function () { return null; }) : Promise.resolve(null); }));
      var olc = await Promise.all(outGu.map(function (w) { return BFGeo.landChar(w.pnu).catch(function () { return null; }); }));
      inGu.forEach(function (i, k) {
        var conn = waterNb.filter(function (w) { return w.touch.indexOf(i) >= 0; }).map(function (w) { return { j: w.jibun, c: w.code, n: w.name }; });
        P.forEach(function (q, j) { if (j === i || !/^(구|천|유)$/.test(q.jcode)) return; var L = q.rings.reduce(function (s2, o) { return s2 + shared(o.r, P[i].rings.map(function (x) { return x.r; })); }, 0); if (L > 0.5) conn.push({ j: q.jibun, c: q.jcode, n: q.jimok, inside: true }); });
        var ce = cells.filter(function (c) { return c.p === i && c.el !== null && c.el !== undefined; }), me = ce.length ? ce.reduce(function (s2, c) { return s2 + c.el; }, 0) / ce.length : null;
        var RR2 = P[i].rings.map(function (o) { return o.r.map(function (v) { return [v[0] + dx, v[1] + dy]; }); }), hits = [];
        wl.f.forEach(function (f) { var hit = f.ls.some(function (l) { if (f.poly && RR2.some(function (r) { return r.some(function (v) { return pip(v, l); }); })) return true; return l.some(function (v) { return RR2.some(function (r) { return pip(v, r) || ringDist(v, r, kx, ky) < 3; }); }) || RR2.some(function (r) { return r.some(function (v) { for (var a = 0; a < l.length - 1; a++) if (segDist(v, l[a], l[a + 1], kx, ky) < 3) return true; return false; }); }); }); if (hit) hits.push({ k: f.k, t: f.t }); });
        var cat = null;
        if (FA) { var best = 0, bedge = 0; for (var gy = 0; gy < FA.ny; gy++) for (var gx = 0; gx < FA.nx; gx++) { var q2 = [FA.Bw[0] + (gx + 0.5) * FA.st / kx, FA.Bw[3] - (gy + 0.5) * FA.st / ky]; if (!RR2.some(function (r) { return pip(q2, r) || ringDist(q2, r, kx, ky) < 10; })) continue; var a2 = FA.acc[gy * FA.nx + gx]; if (a2 > best) { best = a2; bedge = FA.edge[gy * FA.nx + gx]; } } cat = { ha: Math.round(best * FA.st * FA.st / 1e3) / 10, edge: !!bedge }; }
        guCheck.push({ jibun: P[i].jibun, inSite: true, area: Math.round(P[i].area), use: (P[i].lc && P[i].lc.use) || "", own: own[k], conn: conn, low: (me !== null && q30 !== null) ? me <= q30 : null, map: { ok: wl.ok, fail: wl.fail, hits: hits }, cat: cat, catErr: faErr });
      });
      outGu.forEach(function (w, k) { guCheck.push({ jibun: w.jibun, inSite: false, use: (olc[k] && olc[k].use) || "", own: own[inGu.length + k], conn: [], touchJ: w.touch.map(function (i) { return P[i].jibun; }) }); });
    } catch (e) { guCheck = { err: e.message }; }
    var grid = await gridP;
    // 정맥(9정맥 종주코스 선형) — 실제 위치 기준 최단거리
    var ridge = null;
    try { var TT = 0.2, tl = [], rb = pad(Breal, 3000);
      for (var tx = Math.floor(rb[0] / TT); tx <= Math.floor(rb[2] / TT); tx++) for (var ty = Math.floor(rb[1] / TT); ty <= Math.floor(rb[3] / TT); ty++) tl.push(tx + "_" + ty);
      var segs = [].concat.apply([], await Promise.all(tl.map(function (k) { return fetch("ridges/" + k + ".json").then(function (r) { return r.ok ? r.json() : []; }).catch(function () { return []; }); })));
      var best = { d: Infinity, n: "" }, RR = []; P.forEach(function (p) { p.rings.forEach(function (o) { RR.push(o.r.map(function (v) { return [v[0] + dx, v[1] + dy]; })); }); });
      segs.forEach(function (sg) { var pl = sg[1]; for (var i = 0; i < pl.length; i++) { var v = pl[i];
          if (v[0] < rb[0] || v[0] > rb[2] || v[1] < rb[1] || v[1] > rb[3]) continue;
          if (RR.some(function (r) { return pip(v, r); })) { best = { d: 0, n: sg[0] }; return; }
          RR.forEach(function (r) { var dd = ringDist(v, r, kx, ky); if (dd < best.d) best = { d: dd, n: sg[0] }; });
          if (i > 0) RR.forEach(function (r) { r.forEach(function (q) { var dd = segDist(q, pl[i - 1], v, kx, ky); if (dd < best.d) best = { d: dd, n: sg[0] }; }); }); } });
      ridge = { d: isFinite(best.d) ? Math.round(best.d) : null, n: best.n, tiles: tl.length };
    } catch (e) { ridge = { err: e.message }; }

    var rdc = await allFeatures("LT_L_N3A0020000", pad(Breal, 30), 2);
    var acc = measureRoads(rdc, P, dx, dy, kx, ky);
    var _hb = await bldUseP, bldUse = _hb.bldUse, houses = _hb.houses;
    prog("판정하고 있습니다", 95);
    return { at: new Date(), P: P, miss: miss, B: B, step: step, dlon: dlon, dlat: dlat, nx: nx, ny: ny, cells: cells, shift: SH, kx: kx, ky: ky, zgInfo: zgInfo, zgErr: zgErr,
      fsErr: fsErr, fsN: fsN, agriOK: !agR.err && !!agR.f && !agR.f.partial, adjacentPartial:!!nb.partial, sanji: sanji, kei: kei, acc: acc, grid: grid, vlab: vlab, vtn: vtn.err ? { err: vtn.err } : { ok: true, n: vtn.f.length, keys: vtn.f[0] ? Object.keys(vtn.f[0].o) : [] }, ridge: ridge, sgg: P[0].pnu.slice(0, 5), eco: eco.err ? { err: eco.err } : { ok: true, n: eco.f.length, attrs: eco.attrs, extra: eco.f.some(function (f) { return !!f.x; }) }, bldUse: bldUse, buildingPartial: _hb.partial, demErr: demErr, zones: zones, roads: roads, forestNb: forestNb, waterNb: waterNb, guCheck: guCheck, houses: houses };
  }

  /* ── 판정: 식생보전등급 입력(veg2: 2등급 구간, vegP[i]: 필지별 그 밖의 구간)에 따라 다시 계산 ──
     식생 값: "3+" = Ⅲ등급 이상, "4" = Ⅳ등급, "4+" = Ⅳ등급 이상, "5" = Ⅴ등급 이하(농경지 등), "" = 모름 */
  function judge(D, veg2, vegP, opt) {
    opt = opt || {}; var village = opt.biz === "village";
    var S = R.slope, rows = [], P = D.P, sum = function (fn) { var a = 0; D.cells.forEach(function (c) { if (fn(c)) a += P[c.p].cellA; }); return Math.round(a); };
    /* 식생보전등급 판단: 생태자연도 '식생 평가등급'(vtn_evl_grad)이 있으면 그것으로, 없으면 사용자 입력으로.
       생태·자연도 작성지침: 식생 1등급 = 식생보전 Ⅰ·Ⅱ, 2등급 = Ⅲ·Ⅳ(또는 조사 안 된 자연식생 임상도 2영급 이상), 그 밖은 3등급(→ Ⅴ로 해석)
       ge3 = Ⅲ등급 이상인가, ge4 = Ⅳ등급 이상인가 (true / false / null=모름) */
    /* [추정 규칙] 생태자연도 식생 평가 2(= 식생보전 Ⅲ 또는 Ⅳ)를 군락명으로 나눔:
       식재림·조림 → Ⅳ, 초지·관목·덤불 → 판단 안 함, 그 밖의 자연림 군락 → Ⅲ.
       근거: 자연환경조사 식생보전등급 기준에서 인공식재림은 Ⅳ, 자연림(2차림 포함)은 Ⅲ 이상으로 보는 경우가 일반적. 에코뱅크 화면(곰솔-상수리나무군락 = Ⅲ)과 일치 */
    function commGe3(n) { if (/식재림|조림|식재/.test(n)) return false; if (/초지|관목|덤불|나지|경작|과수|묘포/.test(n)) return null; return /군락/.test(n) ? true : null; }
    function vegOf(c) {
      function inp(v) { return v === "3+" ? { ge3: true, ge4: true } : v === "4" ? { ge3: false, ge4: true } : v === "4+" ? { ge3: null, ge4: true } : v === "5" ? { ge3: false, ge4: false } : { ge3: null, ge4: null }; }
      if (c.vt) return { ge3: c.vt <= 3, ge4: c.vt <= 4, src: "vtn" };
      if (c.vl && !veg2) return { ge3: c.vl <= 3, ge4: c.vl <= 4, src: "pdf" };
      if (c.v === "1") return { ge3: true, ge4: true, src: "eco" };
      if (c.v === "3") return { ge3: false, ge4: false, src: "eco" };
      if (c.v === "2" || c.e === "2") { var x = inp(veg2); if (x.ge3 !== null) return { ge3: x.ge3, ge4: true, src: "user" };
        var g3 = c.pn ? commGe3(c.pn) : null;
        // 군락명이 없거나(임상도 영급으로 지정된 2등급 등) 판단이 안 되면: 고시도면에 Ⅲ 표시가 없는 2등급이므로 Ⅳ로 봄 [추정]
        return { ge3: g3 === true, ge4: true, src: "eco", est: true }; }
      if (vegP[c.p]) return inp(vegP[c.p]);
      var u = useOf(c.p); if (u) { var y = inp(u); y.est = true; y.src = "use"; return y; }
      // 마지막: 지목으로 — 임야면 Ⅳ 이상, 그 밖은 Ⅴ [추정]
      return P[c.p].jcode === "임" ? { ge3: false, ge4: true, src: "use", est: true } : { ge3: false, ge4: false, src: "use", est: true }; }
    /* [추정] 생태자연도 식생 평가가 없는 곳: 토지특성 '이용상황'으로 식생 추정. 자연림·조림·임야 → Ⅳ 이상, 전·답·과수원·대지·공장 등 → Ⅴ */
    function useOf(i) { var u = (P[i].lc && P[i].lc.use) || ""; if (!u) return ""; if (/자연림|조림|임야|목장/.test(u)) return "4+"; if (/전|답|과수|주거|상업|공업|공장|대|창고|도로|하천|나지|주차|묘지|기타/.test(u)) return "5"; return ""; }
    function slopeSrc() { return fsCov > 0.95 ? "산림청 산사태정보시스템 경사 격자(10m)" : fsCov > 0 ? "산림청 경사 격자(10m) " + Math.round(fsCov * 100) + "% + 공개 표고(약 30m)" : "공개 표고(약 30m, Mapzen Terrarium)"; }
    function slopeNote() { return fsCov > 0.95 ? "경사는 산림청 산사태위험지도 작성용 10m 경사 격자 값. 허가 서류의 평균경사도는 산지관리법 방식으로 따로 산정" : fsCov > 0 ? "경사 일부(" + Math.round((1 - fsCov) * 100) + "%)는 산림청 격자 값이 없어 공개 표고로 계산 [추정, 실제보다 작게 나올 수 있음]" : "[추정] 산림청 경사 격자 조회 실패" + (D.fsErr ? "(" + D.fsErr + ")" : "") + " — 공개 표고(약 30m)로 계산해 실제보다 작게 나올 수 있음"; }
    var ecoOK = !D.eco.err, fsCov = D.cells.length ? D.cells.filter(function (c) { return c.sf; }).length / D.cells.length : 0, demOK = !D.demErr || fsCov > 0;
    // 칸별 상태: 2 = 회피, 1 = 신중, 3 = 식생 확인 시 회피 가능, 0 = 해당 없음
    var ordS0 = ordFind(P), siteM = wmean(D.cells.filter(function (c) { return c.s !== null; })), ordNone0 = !ordS0 && P[0] && P[0].pnu && R.ordNone ? R.ordNone[String(P[0].pnu).slice(0, 5)] || null : null, ordOK = !!(ordS0 && siteM !== null && siteM < ordS0.deg) || !!ordNone0; // 조례에 경사 수치 기준이 없는 시·군은 경사 때문에 막히지 않음
    D.cells.forEach(function (c) { var v = vegOf(c), st = 0, cw = null, steep = c.s !== null && c.s >= S.avoid;
      if (c.e === "1") st = 2;
      else if (R.kei && c.kg === R.kei.avoid) st = 2; // 국토환경성평가 1등급(동진 검토·환경청 협의 실무 기준)
      else if (c.e === "2" && v.ge3 === true) st = 2;
      else if (steep && v.ge4 === true) st = 2;
      else if (c.e === "2" && v.ge3 === null) st = 3;
      else if (steep && v.ge4 === null) st = 3;
      else if (c.e === "2" && v.ge3 === false && v.ge4 === true && c.s !== null && c.s < S.avoid) { st = 1; cw = "k1"; }
      else if (/^(전|답|과)$/.test(P[c.p].jcode) && D.forestNb[c.p] && c.s !== null && c.s >= S.crop) { st = 1; cw = "k2"; }
      else if (R.kei && c.kg === 2) { st = 1; cw = "kei2"; } // 국토환경성평가 2등급: 협의지침 신중검토(설치에서 빼지는 않고 "협의 필요"로 따로 셈)
      else if (steep && !ordOK) { st = 1; cw = "ord"; } // 조례 경사 기준을 모르거나 부지 평균이 기준 이상이면 신중. 기준 확인+평균 미만이면 법적으로 막히지 않음(토목비 문구로 안내) // 숲 아닌 15° 이상 땅: 환경청 회피 대상은 아니나 시군 조례 개발행위허가 경사 기준을 모르므로 "확실"에서 뺌(보수적)
      c.st = st; c.cw = st === 1 ? cw : null; c.vg = v; });

    var ned = {}; P.forEach(function (p, i) { (Array.isArray(p.ned) ? p.ned : []).forEach(function (x) { var k = x[0]; (ned[k] = ned[k] || []).push({ i: i, c: x[1] }); }); });
    var nedErr = P.filter(function (p) { return p.ned && p.ned.err; }).map(function (p) { return p.jibun; });
    function legalHits(item) { var h = []; Object.keys(ned).forEach(function (k) { R.legal.forEach(function (L) { if (L.item === item && L.re.test(k)) h.push({ name: k, list: ned[k] }); }); }); return h; }
    function hitText(h) { return h.map(function (x) { return x.name + "(" + uniq(x.list.map(function (y) { return P[y.i].jibun + (y.c === "1" ? " 포함" : y.c === "2" ? " 저촉" : y.c === "3" ? " 접합" : ""); })).join(", ") + ")"; }).join(" · "); }
    function hitArea(h) { var s = {}; h.forEach(function (x) { x.list.forEach(function (y) { if (y.c !== "3") s[y.i] = 1; }); }); var a = 0; Object.keys(s).forEach(function (i) { a += P[i].area; }); return Math.round(a); }
    function V(group, id, title, verdict, ar, detail, basis, data) { rows.push({ g: group, id: id, t: title, v: verdict, a: ar, d: detail, b: basis, src: data }); }
    var G = "육상태양광 협의지침 — 입지 회피", G2 = "육상태양광 협의지침 — 신중 검토", G3 = "개발행위허가·인허가 사전 확인";
    var luSrc = "토지이용계획(브이월드 NED) " + D.at.toLocaleDateString("ko-KR") + " 조회";
    var nedNote = nedErr.length ? " (토지이용계획 조회 실패: " + nedErr.join(", ") + " → 그 필지는 확인 불가)" : "";

    // a) 백두대간·정맥
    var ha = legalHits("a"), rg = D.ridge || {}, rgOK = rg && !rg.err && rg.d !== undefined, rgNear = rgOK && rg.d !== null && rg.d <= R.ridgeNear;
    V(G, "a", "백두대간·정맥 보호지역, 주요 산줄기 능선축(기맥 좌우 100m, 지맥 50m)", ha.length ? "회피" : rgNear ? "회피(정맥 근접)" : rgOK ? "해당없음(정맥 기준)" : "자료 없음", ha.length ? hitArea(ha) : null,
      (ha.length ? hitText(ha) : "백두대간보호지역은 토지이용계획상 없음" + nedNote) + ". " +
        (rgOK ? (rg.d === null ? "가까운 9정맥 능선 없음(약 3km 안)" : "가장 가까운 정맥: " + rg.n + " 약 " + rg.d.toLocaleString() + "m" + (rgNear ? " — " + R.ridgeNear + "m 안" : "")) : "정맥 거리 계산 실패" + (rg.err ? "(" + rg.err + ")" : "")) +
        ". 기맥·지맥 선형은 공개 데이터가 없어 판정 못 함 — 산림청 산줄기 지도로 확인",
      "지침 입지회피 1", luSrc + " / 9정맥 종주코스 선형(한국등산트레킹지원센터, 공공데이터포털)");
    // b) 법정보호지역
    var hb = legalHits("b"), e9 = ecoOK ? sum(function (c) { return c.e === "9"; }) : 0;
    V(G, "b", "생태·경관보전지역, 야생생물보호구역, 습지보호지역, 상수원보호구역 등 법정보호지역", hb.length ? "회피" : nedErr.length === P.length ? "확인 불가" : e9 ? "수동확인필요" : "해당없음", hb.length ? hitArea(hb) : (e9 || null),
      (hb.length ? hitText(hb) : "토지이용계획에 해당 지역·지구 없음" + nedNote) + (e9 ? " / 생태자연도 '별도관리지역' " + e9.toLocaleString() + "㎡ — 지정 사유(법정보호지역 여부) 확인" : ""),
      "지침 입지회피 2", luSrc);
    // c) 법정보호종
    var ex = D.eco.extra, sm1 = ex ? A(function (c) { return c.x && c.x.smld === "1"; }) : 0, sm2 = ex ? A(function (c) { return c.x && c.x.smld === "2"; }) : 0,
      smN = {}; D.cells.forEach(function (c) { if (c.x && c.x.smldNm) smN[c.x.smldNm] = 1; });
    V(G, "c", "멸종위기 야생생물·천연기념물 등 법정보호종 서식지·산란처·철새도래지", !ex ? "수동확인필요" : (sm1 || sm2) ? "회피" : "해당없음(생태자연도 기준)", ex ? ((sm1 + sm2) || null) : null,
      ex ? (sm1 ? "생태자연도 '멸종위기 야생생물 서식' 평가 1등급 구간 " + sm1.toLocaleString() + "㎡" + (Object.keys(smN).length ? "(" + Object.keys(smN).join(", ") + ")" : "") + " — 서식 확인 지역. " : "생태자연도 멸종위기종 평가 1등급(서식 확인) 구간 없음. ") + (sm2 ? "평가 2등급(주변 서식 가능) " + sm2.toLocaleString() + "㎡도 회피로 보고 설치에서 뺌(사내 보수 기준 — 협의지침은 '서식지'만 명시). " : "") + "생태자연도에 반영 안 된 서식지·철새도래지는 현지조사로만 확인 가능" : "공개 위치 데이터 없음 — Apps Script를 새 코드로 배포하면 생태자연도 멸종위기종 평가가 자동 반영됨. 그 전에는 에코뱅크 '멸종위기 야생 생물 서식 여부'로 확인",
      "지침 입지회피 3", "국립생태원 생태자연도(멸종위기종 평가)");
    // d) 생태자연도 1등급
    var a1 = ecoOK ? sum(function (c) { return c.e === "1"; }) : null;
    V(G, "d", "생태·자연도 1등급(식생보전 Ⅰ-Ⅱ등급 / 비오톱 Ⅰ-Ⅱ등급)", !ecoOK ? "확인 불가" : a1 ? "회피" : "해당없음", a1, ecoOK ? "1등급 " + (a1 || 0).toLocaleString() + "㎡ (조회 결과에 폴리곤이 없는 곳은 1·2등급·별도관리지역 밖, 곧 3등급으로 봄)" : "생태자연도 조회 실패: " + D.eco.err, "지침 입지회피 4", "국립생태원 생태자연도(WFS) 조회 시점 기준");
    // e) 생태자연도 2등급 + 식생 Ⅲ 이상
    function A(fn) { return sum(fn); }
    var a2 = ecoOK ? A(function (c) { return c.e === "2"; }) : null,
      eY = ecoOK ? A(function (c) { return c.e === "2" && c.vg.ge3 === true; }) : null,
      eN = ecoOK ? A(function (c) { return c.e === "2" && c.vg.ge3 === false; }) : null,
      eU = ecoOK ? A(function (c) { return c.e === "2" && c.vg.ge3 === null; }) : null;
    var eEst = ecoOK ? A(function (c) { return c.e === "2" && c.vg.est; }) : 0, ePdf = ecoOK ? A(function (c) { return c.e === "2" && c.vg.src === "pdf"; }) : 0;
    // 2등급 구간 군락 구성(면적 큰 순)
    var cl = {}; D.cells.forEach(function (c) { if (c.e === "2" && c.pn) cl[c.pn] = (cl[c.pn] || 0) + P[c.p].cellA; });
    var clT = Object.keys(cl).sort(function (x, y) { return cl[y] - cl[x]; }).slice(0, 4).map(function (k) { return k + " " + Math.round(cl[k]).toLocaleString() + "㎡"; }).join(", ");
    var hasV = D.eco.attrs;
    var eVS = ecoOK ? vsrc(function (c) { return c.e === "2" && c.vg.ge3 === true; }) : null;
    V(G, "e", "생태·자연도 2등급이면서 식생보전등급 Ⅲ등급 이상", !ecoOK ? "확인 불가" : !a2 ? "해당없음" : eY ? (eEst ? "회피(추정)" : "회피") : eU ? "수동확인필요" : (eEst ? "해당없음(추정)" : "해당없음"), ecoOK ? (eY || eU || 0) : null,
      ecoOK ? (eY && eVS.t ? "[근거 면적] " + eVS.t + ". " : "") + "2등급 " + (a2 || 0).toLocaleString() + "㎡ 중 식생 Ⅲ 이상 " + (eY || 0).toLocaleString() + "㎡, Ⅳ " + (eN || 0).toLocaleString() + "㎡" + (eU ? ", 미확정 " + eU.toLocaleString() + "㎡(Ⅲ인지 Ⅳ인지 입력 필요)" : "") + (ePdf ? ". 그중 " + ePdf.toLocaleString() + "㎡는 2026년 생태자연도 고시도면에 적힌 식생보전등급으로 확인" : "") + (eEst ? ". [추정] 그중 " + eEst.toLocaleString() + "㎡는 군락명으로 나눔(식재림 → Ⅳ, 자연림 군락 → Ⅲ) — 에코뱅크 '등급 지정 사유'의 식생보전등급으로 확인하거나 위에서 직접 고르면 바뀜" : "") +
        (hasV ? ". 생태자연도 식생 평가 2등급은 식생보전 Ⅲ 또는 Ⅳ라 둘을 구분하지 못함" : ". 생태자연도 식생 평가값을 받지 못해 입력값으로만 판정(Apps Script 갱신 필요)") + (clT ? " / 군락: " + clT + " [참고: 식재림은 보통 Ⅳ, 자연림은 Ⅲ 이상일 수 있음 — 추정]" : "") : "생태자연도 조회 실패",
      "지침 입지회피 5", "국립생태원 생태자연도" + (eVS && eVS.n ? " — " + eVS.n : ""));
    // 식생 근거 나눔: 실제로 쓴 자료만 이름 붙이고 확정/추정 면적을 나눔
    function vsrc(fn) { var g = { pdf: 0, eco: 0, est: 0, use: 0, user: 0 };
      D.cells.forEach(function (c) { if (!fn(c)) return; var a = P[c.p].cellA, v = c.vg || {};
        if (v.src === "pdf" || v.src === "vtn") g.pdf += a; else if (v.src === "user") g.user += a; else if (v.src === "use") g.use += a; else if (v.src === "eco" && v.est) g.est += a; else g.eco += a; });
      var L = [], N = [], fx = Math.round(g.pdf + g.eco), es = Math.round(g.est + g.use);
      if (g.pdf) N.push("생태자연도 고시도면(확정)"); if (g.eco) N.push("생태자연도 식생 평가(확정)"); if (g.est) N.push("군락명으로 추정"); if (g.use) N.push("토지 이용상황·지목으로 추정"); if (g.user) N.push("직접 고른 값");
      if (fx) L.push("확정 " + fx.toLocaleString() + "㎡"); if (es) L.push("추정 " + es.toLocaleString() + "㎡"); if (g.user) L.push("직접 고른 값 " + Math.round(g.user).toLocaleString() + "㎡");
      return { t: L.join(" · "), n: N.join(" + "), es: es }; }
    // f) 경사 15° 이상 + 식생 Ⅳ 이상
    var fS = demOK ? A(function (c) { return c.s !== null && c.s >= S.avoid; }) : null,
      fY = demOK ? A(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.ge4 === true; }) : null,
      fU = demOK ? A(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.ge4 === null; }) : null,
      fE = demOK ? A(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.src === "eco" && c.vg.ge4 !== null; }) : null,
      fUse = demOK ? A(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.src === "use"; }) : 0;
    var fVS = demOK ? vsrc(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.ge4 === true; }) : null;
    V(G, "f", "경사도 15° 이상이면서 식생보전등급 Ⅳ등급 이상", !demOK ? "확인 불가" : fY ? (fUse ? "회피(일부 추정)" : "회피") : fU ? "수동확인필요" : "해당없음", demOK ? (fY || fU || 0) : null,
      demOK ? (fY && fVS.t ? "[식생 근거 면적] " + fVS.t + ". " : "") + "경사 15° 이상 " + fS.toLocaleString() + "㎡ 중 식생 Ⅳ 이상 " + fY.toLocaleString() + "㎡" + (fU ? ", 식생 미입력 " + fU.toLocaleString() + "㎡" : "") + (fE ? " (그중 " + fE.toLocaleString() + "㎡는 생태자연도 식생 평가값으로 판단)" : "") + (fUse ? ". [추정] " + fUse.toLocaleString() + "㎡는 토지특성 이용상황(" + uniq(P.map(function (p) { return p.lc && p.lc.use; })).join("·") + ")으로 식생을 추정 — 위에서 직접 고르면 바뀜" : "") + ". " + slopeNote() : "경사 자료 조회 실패: " + (D.fsErr || D.demErr),
      "지침 입지회피 6(경사 산정은 산지관리법 준용)", slopeSrc() + (fVS && fVS.n ? " + 식생: " + fVS.n : ""));
    // g) 지형변화지수 [추정]: 회피 구간을 뺀 곳을 약 30m 블록(어레이 몇 열 크기)마다 한 평면으로 정지한다고 가정 → (절토+성토)/면적
    function planeVol(cs) { var n0 = 0, sx = 0, sy = 0, sz = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0;
      cs.forEach(function (c) { var w = P[c.p].cellA; n0 += w; sx += w * c.mx; sy += w * c.my; sz += w * c.el; sxx += w * c.mx * c.mx; syy += w * c.my * c.my; sxy += w * c.mx * c.my; sxz += w * c.mx * c.el; syz += w * c.my * c.el; });
      function det(m) { return m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]); }
      var M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n0]], V3 = [sxz, syz, sz], dt = det(M), v = 0;
      if (Math.abs(dt) < 1e-6) { var mz = sz / n0; cs.forEach(function (c) { v += Math.abs(c.el - mz) * P[c.p].cellA; }); return v; }
      var co = [0, 1, 2].map(function (k) { return det(M.map(function (r, i) { return r.map(function (x, j) { return j === k ? V3[i] : x; }); })) / dt; });
      cs.forEach(function (c) { v += Math.abs(c.el - (co[0] * c.mx + co[1] * c.my + co[2])) * P[c.p].cellA; }); return v; }
    var gz = D.cells.filter(function (c) { return c.st !== 2 && c.el !== null && c.el !== undefined; }), gIdx = null, gAll = null, gA = 0;
    if (gz.length >= 10) { gz.forEach(function (c) { gA += P[c.p].cellA; }); gAll = planeVol(gz) / gA;
      var blk = {}; gz.forEach(function (c) { var k = Math.floor(c.mx / 30) + ":" + Math.floor(c.my / 30); (blk[k] = blk[k] || []).push(c); });
      var vb = 0; Object.keys(blk).forEach(function (k) { vb += blk[k].length >= 3 ? planeVol(blk[k]) : 0; }); gIdx = vb / gA; }
    V(G, "g", "지형변화지수 1.5 이상 예상 지역 (절토+성토 ㎥ ÷ 사업면적 ㎡)", gIdx === null ? "수동확인필요" : gIdx >= 1.5 ? "수동확인필요" : "해당없음(추정)", null,
      gIdx === null ? "표고 자료가 부족해 계산 못 함" : "[추정] 회피 구간을 뺀 " + Math.round(gA).toLocaleString() + "㎡를 약 30m 블록마다 평면으로 정지(계단식)하면 지수 약 " + gIdx.toFixed(2) + (gIdx >= 1.5 ? " — 1.5 이상" : " — 1.5 미만") + " / 전체를 한 평면으로 깎으면 약 " + gAll.toFixed(2) + ". 공개 표고(약 30m)라 작은 요철은 빠짐. 확정은 토공 설계로",
      "지침 입지회피 7", "공개 표고(약 30m) 기반 추정");
    // h) 경관보전
    var hh = legalHits("h");
    V(G, "h", "생태·경관보전지역, 문화재보호구역 등 경관보전이 필요한 지역", hh.length ? "회피" : nedErr.length === P.length ? "확인 불가" : "해당없음", hh.length ? hitArea(hh) : null, hh.length ? hitText(hh) : "토지이용계획에 해당 지역·지구 없음" + nedNote, "지침 입지회피 8", luSrc);
    // i) 산사태위험
    /* 산지: 지목 임야 + 지목은 달라도 토지특성 이용상황(공시지가 현황조사)이 임야·자연림 등인 필지(현황 산지) */
    function useRaw(i) { return (P[i].lc && P[i].lc.use) || ""; }
    var sanCur = P.map(function (p, i) { return i; }).filter(function (i) { return P[i].jcode !== "임" && /임야|자연림|조림|산림/.test(useRaw(i)); });
    var san = P.map(function (p, i) { return i; }).filter(function (i) { return P[i].jcode === "임" || sanCur.indexOf(i) >= 0; }), hzOK = D.cells.some(function (c) { return c.hz !== undefined; });
    var h12 = hzOK ? A(function (c) { return san.indexOf(c.p) >= 0 && c.hz !== null && c.hz <= 2; }) : null, h12all = hzOK ? A(function (c) { return c.hz !== null && c.hz <= 2; }) : null;
    var hzB = {}; if (hzOK) D.cells.forEach(function (c) { if (san.indexOf(c.p) >= 0 && c.hz) hzB[c.hz] = (hzB[c.hz] || 0) + P[c.p].cellA; });
    // 국토환경성평가(KEI) 등급 판정: 1등급 회피, 2등급 신중(동진 검토 기준)
    var kA1 = 0, kA2 = 0, kAll = 0; D.cells.forEach(function (c) { var a = P[c.p].cellA; if (c.kg) kAll += a; if (c.kg === 1) kA1 += a; if (c.kg === 2) kA2 += a; });
    var keiOK = D.kei && D.kei.ok;
    V(G, "kei1", "국토환경성평가 1등급 지역 (사내 보수 기준 — 협의지침 조문 아님)", !keiOK ? "확인 불가" : kA1 ? "회피" : "해당없음", keiOK ? Math.round(kA1) : null,
      keiOK ? "1등급 " + Math.round(kA1).toLocaleString() + "㎡" + (kA2 ? ", 2등급 " + Math.round(kA2).toLocaleString() + "㎡" : "") + " (전체 등급 확인 면적 " + Math.round(kAll).toLocaleString() + "㎡). 1등급은 환경적으로 가장 보전 가치가 높은 등급이라 설치 불가로 뺐습니다. " + (R.kei ? R.kei.why : "") : "KEI 등급 자료 조회 실패 — 국토환경성평가지도(ecvam.neins.go.kr)에서 확인", R.kei ? R.kei.law : "", "국토환경성평가지도 2025(한국환경연구원, 10m 격자)");
    V(G2, "kei2", "국토환경성평가 2등급 지역 (사내 보수 기준 — 협의지침 조문 아님)", !keiOK ? "확인 불가" : kA2 ? "신중검토" : "해당없음", keiOK ? Math.round(kA2) : null,
      keiOK ? (kA2 ? "2등급 " + Math.round(kA2).toLocaleString() + "㎡ — 설치는 가능하나 환경청 협의에서 보전 대책(녹지 존치·배치 조정)을 요구받을 수 있음" : "2등급 없음") : "KEI 등급 자료 조회 실패", R.kei ? R.kei.law : "", "국토환경성평가지도 2025");
    V(G, "i", "산사태위험 1·2등급지 (사업지구가 산지인 경우)", !san.length ? (hzOK && h12all >= 1 ? "주의(산지 아님 — 위험지도 1·2등급 " + Math.round(h12all).toLocaleString() + "㎡)" : "해당없음") : !hzOK ? "수동확인필요" : h12 ? "회피" : "해당없음", san.length ? (hzOK ? h12 : null) : null,
      !san.length ? "산지 필지 없음(지목 임야 없음, 토지특성 이용상황도 경작지 등)" + (h12all ? " — 다만 위험지도 1·2등급 " + h12all.toLocaleString() + "㎡ 있음(산지 아닌 필지)" : "")
        : hzOK ? "산지(지목 임야 " + san.map(function (i) { return P[i].jibun; }).join(", ") + ") 위험등급 면적: " + [1, 2, 3, 4, 5].filter(function (g) { return hzB[g]; }).map(function (g) { return g + "등급 " + Math.round(hzB[g]).toLocaleString() + "㎡"; }).join(", ") + (Object.keys(hzB).length ? "" : "위험지도 값 없음") + ". 10m 격자 값이라 경계부는 ±10m 오차"
        : "산림청 격자 조회 실패" + (D.fsErr ? "(" + D.fsErr + ")" : "") + " — 산사태정보시스템 위험지도로 확인",
      "지침 입지회피 9", "산림청 산사태위험지도(2025) 10m 격자");

    // 신중검토
    var c1 = ecoOK && demOK ? A(function (c) { return c.st === 1 && c.e === "2"; }) : null, c1U = ecoOK && demOK ? A(function (c) { return c.e === "2" && c.vg.ge3 === null && c.s !== null && c.s < S.avoid; }) : null;
    V(G2, "k1", "생태·자연도 2등급(식생보전 Ⅳ등급)이면서 경사도 15° 미만", !ecoOK ? "확인 불가" : c1 ? "신중검토" : c1U ? "수동확인필요" : "해당없음", ecoOK ? (c1 || c1U || 0) : null,
      (c1 ? "식생 Ⅳ·경사 15° 미만 " + c1.toLocaleString() + "㎡" : "") + (c1U ? (c1 ? ", " : "") + "식생 미확정 " + c1U.toLocaleString() + "㎡(Ⅳ이면 신중검토, Ⅲ 이상이면 회피)" : "") || "해당 구간 없음", "지침 신중검토 1", "생태자연도 + 표고[추정]");
    var crops = P.map(function (p, i) { return i; }).filter(function (i) { return /^(전|답|과)$/.test(P[i].jcode); });
    var c2 = demOK ? sum(function (c) { return crops.indexOf(c.p) >= 0 && D.forestNb[c.p] && c.s !== null && c.s >= S.crop; }) : null;
    V(G2, "k2", "산림으로 둘러싸이거나 산림 경계와 연접한 경작지로 경사도 20° 이상", !crops.length ? "해당없음" : !demOK ? "확인 불가" : c2 ? "신중검토" : "해당없음", c2,
      crops.length ? "경작지(전·답·과) " + crops.map(function (i) { return P[i].jibun + (D.forestNb[i] ? "(산림 연접)" : ""); }).join(", ") + (demOK ? " — 20° 이상 " + (c2 || 0).toLocaleString() + "㎡ [추정]" : "") : "지목 전·답·과 필지 없음", "지침 신중검토", "지목·인접 필지 지목 + 표고[추정]");

    // 인허가
    var zA = {}; D.cells.forEach(function (c) { var k = c.z || "(용도지역 없음)"; zA[k] = (zA[k] || 0) + P[c.p].cellA; });
    var ratio = 0, zt = []; Object.keys(zA).forEach(function (k) { var a = Math.round(zA[k]); zt.push(k + " " + a.toLocaleString() + "㎡"); var th = R.seia.zones[k]; if (th) ratio += a / th; });
    var urbZ = Object.keys(zA).filter(function (k) { return /주거|상업|공업|녹지/.test(k); }), urb = false;
    /* 별표4 제2·3·6·7호(개발제한·생태경관·습지·하천·소하천 등): 토지이용계획에 포함(1)이면 필지 면적, 일부(2)면 공식 도면으로 겹친 면적(없으면 필지 면적으로 보수적 계산) */
    var spA = {}, spEst = {}, spI = {}; P.forEach(function (p, i) { if (!Array.isArray(p.ned)) return; p.ned.forEach(function (x) { if (x[1] === "3") return; (R.seia.special || []).forEach(function (sp) { if (!sp.re.test(x[0])) return; var a = p.area; if (x[1] === "2") { var zi = (D.zgInfo && D.zgInfo[i] || []).filter(function (z) { var t = (z.kind || "") + " " + (z.name || ""); return sp.k ? (t.indexOf(sp.k) >= 0 && !(sp.x && t.indexOf(sp.x) >= 0)) : sp.re.test(t); })[0]; if (zi && zi.a) a = zi.a; else spEst[sp.n] = 1; } spA[sp.n] = (spA[sp.n] || 0) + a; spI[i] = spI[i] || {}; spI[i][sp.n] = Math.max(spI[i][sp.n] || 0, a); }); }); });
    /* 같은 땅이 용도지역과 하천·소하천 등 구역에 겹치면 한 번만 셈(필지별로 겹친 부분은 더 엄격한 쪽 비율 하나) [추정 — 별표4 비고의 중복 처리 원문 확인 필요] */
    ratio = 0; var spTh = {}; (R.seia.special || []).forEach(function (sp) { spTh[sp.n] = sp.a; });
    P.forEach(function (p, i) { var zi = {}, Ap = 0; D.cells.forEach(function (c) { if (c.p !== i) return; var k = c.z || "(용도지역 없음)"; zi[k] = (zi[k] || 0) + p.cellA; Ap += p.cellA; });
      var rz = 0; Object.keys(zi).forEach(function (k) { var th = R.seia.zones[k]; if (th) rz += zi[k] / th; });
      var best = 0, cov = 0; Object.keys(spI[i] || {}).forEach(function (n) { var a = Math.min(spI[i][n], Ap || spI[i][n]), r = spTh[n] ? a / spTh[n] : 0; if (r > best) { best = r; cov = Ap ? a / Ap : 1; } });
      var rp = rz * (1 - cov) + Math.max(rz * cov, best); ratio += rp; p._seia = rp; });
    var spT = []; (R.seia.special || []).forEach(function (sp) { if (spA[sp.n]) { spT.push(sp.n + " " + Math.round(spA[sp.n]).toLocaleString() + "㎡" + (spEst[sp.n] ? "(일부 걸침 — 경계 도면 없어 필지 면적으로 계산)" : "") + " ÷ " + sp.a.toLocaleString() + "㎡"); } });
    V(G3, "s1", "소규모 환경영향평가 대상 여부", ratio >= 1 ? "대상" : "대상 아님(면적 기준)", Math.round(area(P)),
      zt.join(", ") + (spT.length ? " / " + spT.join(", ") + " (같은 땅이 용도지역·구역에 겹치면 엄격한 쪽 하나로 한 번만 셈 [추정 — 중복 처리 원문 확인 필요])" : "") + " → 면적÷기준면적 합 " + ratio.toFixed(2) + (ratio >= 1 ? " (1 이상)" : " (1 미만)") + (urbZ.length ? ". 도시지역(" + urbZ.join("·") + ")은 별표4 제1호가목상 체육시설·골재채취·어항·기반시설 계획·지구단위계획 사업에만 기준(녹지 1만㎡)이 있어, 개발행위허가 태양광은 이 기준에 넣지 않았습니다(환경청 확인 권장)" : "") + (spT.length ? ". 용도지역과 하천구역 등이 겹치는 자리는 양쪽에 모두 넣어 보수적으로 합산(비고 9호 해석은 환경청 확인)" : "") + ". 사업면적을 줄이면 달라짐. 용도지역 경계는 지적과 다를 수 있어 토지이음으로 확인",
      R.seia.law + " — " + R.seia.status, "브이월드 용도지역 레이어(고시연도 " + uniq(D.zones.map(function (z) { return z.y; }).filter(function (y) { return y && y !== "0000"; })).join("/") + ")");
    // 개발행위허가 규모(국토계획법 시행령 제55조①②, 시행 2026.9.18 원문 확인) — 용도지역마다 걸친 부분을 각각 비교
    var DEVS = { "제1종전용주거지역": 10000, "제2종전용주거지역": 10000, "제1종일반주거지역": 10000, "제2종일반주거지역": 10000, "제3종일반주거지역": 10000, "준주거지역": 10000, "중심상업지역": 10000, "일반상업지역": 10000, "근린상업지역": 10000, "유통상업지역": 10000, "자연녹지지역": 10000, "생산녹지지역": 10000, "전용공업지역": 30000, "일반공업지역": 30000, "준공업지역": 30000, "보전녹지지역": 5000, "보전관리지역": 30000, "생산관리지역": 30000, "계획관리지역": 30000, "농림지역": 30000, "자연환경보전지역": 5000 };
    var devOver = Object.keys(zA).filter(function (k) { return DEVS[k] && zA[k] > DEVS[k]; }), devUnk = Object.keys(zA).filter(function (k) { return !DEVS[k]; });
    var totA = Math.round(area(P)), sanA = Math.round(san.reduce(function (a, i) { return a + P[i].area; }, 0));
    var disNeed = totA < 5000 ? false : sanA > 0 ? true : devOver.length ? true : devUnk.length ? null : false;
    var disWhy = totA < 5000 ? "사업 부지 " + totA.toLocaleString() + "㎡ — 기준 5,000㎡ 미만" :
      sanA > 0 ? "산지(임야) " + sanA.toLocaleString() + "㎡가 들어 있어 산지일시사용허가(태양에너지발전시설) 사업으로 봄 → 부지면적 " + totA.toLocaleString() + "㎡ ≥ 5,000㎡. 부지면적을 산지 부분만으로 볼지 사업 전체로 볼지는 시·군 재난부서 확인" :
      devOver.length ? "개발행위허가 규모 초과(" + devOver.map(function (k) { return k + " " + Math.round(zA[k]).toLocaleString() + "㎡ > " + DEVS[k].toLocaleString() + "㎡"; }).join(", ") + ") + 부지 5,000㎡ 이상" :
      devUnk.length ? "용도지역 확인 안 된 부분(" + devUnk.join(", ") + ")이 있어 판단 보류" :
      "농지·기타 땅을 개발행위허가로만 하는 사업은 용도지역별 허가 규모(" + Object.keys(zA).map(function (k) { return k + " " + (DEVS[k] || 0).toLocaleString() + "㎡"; }).join(", ") + ")를 넘을 때만 대상 — 이 부지는 넘지 않음. 농지전용허가는 별표1 대상 목록에 없음";
    V(G3, "s10", "재해영향평가등의 협의(자연재해대책법)", disNeed === null ? "수동확인필요" : disNeed ? "대상" : "대상 아님", totA, disWhy + ". 자연재해위험개선지구·해일위험지구에 부지 전부가 들어가면 면적과 상관없이 대상",
      "자연재해대책법 제4조·시행령 별표1 제2호 및 비고 1(개정 2025.9.23) — 법제처 원문 확인(2026.11.19)", "지목·용도지역 면적");
    var preCond = [];
    if (devOver.length) preCond.push("개발행위허가 규모 초과(" + devOver.join(", ") + "): 태양광(공작물 설치 형질변경)은 시·도 도시계획위원회 심의를 거치면 허가 가능 — 국토계획법 시행령 제55조제3항제3호의2. 심의 일정(보통 수개월)을 사업 일정에 반영");
    if (sanA > 30000) preCond.push("산지 편입 면적 " + sanA.toLocaleString() + "㎡: 태양광 산지일시사용은 사업계획에 편입된 산지면적 3만㎡ 이하여야 함(산지관리법 시행령 별표3의2 제2호나목6), 시행 2026.9.18) — 산지 면적을 3만㎡ 이하로 줄여야 함");
    var disInfo = { need: disNeed, why: disWhy };
    var rdOK = D.roads.filter(function (r) { return r.touch.some(function (t) { return t.L >= 2; }); }), rd = rdOK.length;
    var lcT = P.map(function (p) { return p.lc && p.lc.road ? p.jibun + " " + p.lc.road + (p.lc.year ? "(" + p.lc.year + "년 조사)" : "") : null; }).filter(Boolean);
    var lcBlind = P.some(function (p) { return p.lc && /맹지/.test(p.lc.road || ""); }), lcAll = P.every(function (p) { return p.lc && /맹지/.test(p.lc.road || ""); });
    var lcRoad = P.filter(function (p) { return p.lc && p.lc.road && !/맹지/.test(p.lc.road); });
    var AC = D.acc && D.acc.ok ? D.acc.list : null, KN = { RDD001: "고속도로", RDD002: "국도", RDD003: "지방도", RDD009: "소로" };
    function acTxt(a) { return (a.nm || KN[a.k] || "도로") + " 폭 " + a.w + "m" + (a.pv === "RDQ005" ? "(비포장 추정)" : "") + (a.e > 0 ? ", 도로 가장자리까지 약 " + Math.ceil(a.e*10)/10 + "m" : ", 경계에 붙음"); }
    var access = accessRoad(D.acc), acW = access.width;
    var s2v = access.status;
    if (s2v==="맹지 의심" && (rd || lcRoad.length)) s2v="확인 필요(도로 자료 불일치)";
    V(G3, "s2", "진입로 — 실제 차가 다닐 길이 붙어 있는지(수치지형도 도로 + 지적도 + 토지특성)", s2v, null,
      (AC === null || D.acc.partial ? "실제 도로선 조회 불완전. " : AC.length ? "사업지 10m 안 도로: " + AC.slice(0, 3).map(acTxt).join(" / ") + (acW == null ? " → 진입로 연결 확인 필요. " : acW < 4 ? " → 공사차량 진입 확인(4m는 사내 검토 기준). " : ". ") : "사업지 10m 안에 수치지형도 도로가 없음 → 실제 진입로 확인 필요. ")
      + (rd ? "지적도상 맞닿은 도로 필지: " + rdOK.map(function (r) { return r.jibun + "(약 " + Math.round(Math.max.apply(null, r.touch.map(function (t) { return t.L; }))) + "m 접함)"; }).join(", ") + ". " : "지적도상 맞닿은 도로 필지 없음. ")
      + (lcT.length ? "토지특성 도로접면: " + lcT.join(", ") + ". " : "") + "허가에 필요한 도로 폭은 시군 조례 기준으로 확인(수치지형도는 갱신 시점에 따라 최근 개설 도로가 빠질 수 있음).", "개발행위허가 기준(진입로)", "국토지리정보원 수치지형도 도로중심선(브이월드) + 연속지적도 + 토지특성");
    rows[rows.length - 1].road = access;
    var SB = R.setback, rule = SB.sgg[D.sgg] || null;
    if (rule) rule = { name: rule.name, src: rule.src, road: rule.road, unverified: /확인 필요|추정/.test(rule.src), auto: /확인 필요|추정/.test(rule.src), tiers: [{ d: rule.house, n: rule.n }] };
    else { var bk = ordKey(P).filter(function (k) { return SB.byName && SB.byName[k]; })[0]; if (bk) { var oe = ordFind(P) || {}; rule = { name: bk.split(" ")[1] || bk, src: (SB.byName[bk].s || oe.src || "시군 조례") + ", 법제처 원문 2026.12.11 조회 — 조례 수치를 법 상한(200m·5호 이상)에 맞춰 적용 [추정]", road: 0, tiers: SB.byName[bk].tiers, auto: 1 }; } }
    var hs = Housing.assess(D, rule, village);
    var counts = hs.partial && !hs.count ? "주택 후보 집계 미완료" : hs.far + "m 미만 주택 후보 " + hs.count + "곳(" + hs.near + "m 미만 " + hs.nearCount + "곳)";
    if (hs.unknown) counts += " · 용도 미확인 " + hs.unknown + "곳" + (hs.failed ? "(조회 실패 " + hs.failed + "곳 포함)" : "");
    if (hs.partial) counts += " · 일부 누락";
    V(G3, "s3", "주변 주택 후보", "참고", null, counts + ". 지번별 최단거리 기준이며 실제 주택 동수는 별도 확인.", R.houses.src, "도로명주소 건물 외곽선 및 건축물대장 주용도");
    rows[rows.length - 1].housing = hs;
    var hsRule = rule && rule.tiers && rule.tiers.length ? rule.name + " " + rule.tiers.map(function (t) {
      return t.n + "호 이상 " + t.d + "m";
    }).join(" / ") + (rule.auto ? " (추정)" : "") : "";
    var hsLabel = {review:"확인 필요",block:"회피",clear:"해당없음",exempt:"조건부 특례"};
    V(G3, "s4", "주거지 이격거리", hsLabel[hs.state], null, hs.reason + (hsRule && !village ? " · " + hsRule : ""),
      SB.law + (rule ? " · " + rule.src : "") + " · 일반 사업 사내 기준 " + SB.cap + "m 미만 " + SB.n + "곳 이상", "건축물대장 주용도 · 건물 외곽선");
    rows[rows.length - 1].housing = hs;
    var GR = D.grid, gbest = null;
    if (GR && GR.rows && GR.rows.length) GR.rows.forEach(function (r) { var f = Math.min(r.v1, r.v2, r.v3); if (isFinite(f) && (gbest === null || f > gbest.f)) gbest = { f: f, r: r }; });
    V(G3, "s6", "한전 계통 여유용량(공개자료 참고값)", "참고", null,
      gbest ? "한전 공개자료(분산전원 연계정보) 기준: " + gbest.r.sub + " 변전소 · 변압기 " + gbest.r.mtr + " · " + gbest.r.dl + " 선로 — 여유 변전소 " + Math.round(gbest.r.v1).toLocaleString() + "kW / 변압기 " + Math.round(gbest.r.v2).toLocaleString() + "kW / 선로 " + Math.round(gbest.r.v3).toLocaleString() + "kW → 이 중 가장 작은 " + Math.round(gbest.f).toLocaleString() + "kW까지 접속 여유. " + (GR.level !== "지번" ? "[주의] 지번 단위 자료가 없어 '" + GR.level + "' 단위 대표 선로 값 — 실제 연결 선로는 한전 확인 필요. " : "") + "조회 " + GR.ts + (GR.src === "saved" ? "(저장된 값)" : "") + ". 공개값에는 이미 접수돼 대기 중인 물량이 빠져 있을 수 있어 [추정] 실제 여유와 다를 수 있음 — 실제 접속 가능 여부는 한전 문의 결과가 우선"
        : "조회 못 함" + (GR && GR.err ? "(" + GR.err + ")" : "") + " — Apps Script에 한전키를 넣으면 자동 조회",
      "한전 분산전원 연계정보(여유 = 기준용량 − 접속용량, 단위 kW)", "한전 전력데이터 개방포털");
    var hzK = Object.keys(ned).filter(function (k) { return R.hazardZone && R.hazardZone.test(k); }), CD = { "1": "포함", "2": "일부 걸침(저촉)", "3": "경계에 닿음(접합)" };
    V(G3, "s9", "자연재해위험개선지구 등 재해 관련 지구", hzK.length ? "주의(협의 필요)" : "해당없음", null,
      hzK.length ? hzK.map(function (k) { return k + " — " + ned[k].map(function (y) { return P[y.i].jibun + " " + (CD[y.c] || y.c); }).join(", "); }).join(" / ") + ". 시군 재난안전 부서와 협의가 필요합니다(재해 저감대책·배수계획 요구 가능). 사업부지 전부가 자연재해위험개선지구 안이면 면적과 관계없이 재해영향평가등 협의 대상(자연재해대책법 시행령 별표1 비고)" : "재해 관련 지구 없음" + nedNote, "자연재해대책법 제12조·시행령 별표1", luSrc);
    var info = []; Object.keys(ned).forEach(function (k) { if (R.info.test(k)) info.push(k + "(" + uniq(ned[k].map(function (y) { return P[y.i].jibun; })).join(", ") + ")"); });
    var nH = legalHits("n"), nL = R.legal.filter(function (L) { return L.item === "n"; });
    function nCell(c) { return nH.some(function (x) { return x.list.some(function (y) { if (y.i !== c.p || y.c === "3") return false; if (x.name === "농업진흥구역" && y.c === "2" && D.agriOK) return c.ag === "농업진흥구역"; if (x.name === "공익용산지" && y.c === "2" && D.sanji && D.sanji.ok) return c.sj === 1; if (y.c === "2") return false; return true; }); }); }
    var sjPart = nH.some(function (x) { return x.name === "공익용산지" && x.list.some(function (y) { return y.c === "2"; }); }) && D.sanji && D.sanji.ok;
    var nPart = nH.filter(function (x) { return !(x.name === "농업진흥구역" && D.agriOK) && !(x.name === "공익용산지" && D.sanji && D.sanji.ok) && x.list.some(function (y) { return y.c === "2"; }); }).map(function (x) { return x.name; });
    var nA = nH.length ? sum(nCell) : 0, agPart = nH.some(function (x) { return x.name === "농업진흥구역" && x.list.some(function (y) { return y.c === "2"; }); }) && D.agriOK;
    V(G3, "s8", "태양광 설치가 막히는 지역(농업진흥구역·공익용산지·사방지·휴양림·국가유산구역 등)", nH.length && nA > 0 ? "회피" : nPart.length ? "주의(일부 걸침 — 범위 확인)" : nH.length ? "해당없음(경계만 닿음)" : "해당없음", nH.length ? nA : null,
      nH.length ? (function () { var inH = nH.filter(function (x) { return x.list.some(function (y) { return y.c !== "3"; }); }), edgeH = nH.filter(function (x) { return inH.indexOf(x) < 0; }); /* 경계만 닿은 구역(예: 옆 필지의 보전산지)은 걸린 구역처럼 앞에 쓰지 않음 — 준보전산지 부지가 보전산지로 잘못 보이던 문제(2026.12.22) */
        return inH.map(function (x) { var L = nL.filter(function (l) { return l.re.test(x.name); })[0]; return x.name + "(" + uniq(x.list.filter(function (y) { return y.c !== "3"; }).map(function (y) { return P[y.i].jibun; })).join(", ") + ") — " + (L ? L.why : ""); }).join(" / ") + (edgeH.length ? (inH.length ? " / " : "") + "경계만 닿음(설치 제한 아님): " + edgeH.map(function (x) { return x.name; }).join(", ") : ""); })() +
        (sjPart ? ". 공익용산지에 '일부 걸침'인 필지는 국토교통부 산지 구분 도면(" + (D.sanji.date || "") + ")에서 공익용산지인 칸만 뺐습니다(겹친 면적 " + sum(function (c) { return c.sj === 1 && nH.some(function (x) { return x.name === "공익용산지" && x.list.some(function (y) { return y.i === c.p && y.c === "2"; }); }); }).toLocaleString() + "㎡, 10m 격자라 경계부 ±10m 오차)" : "") + (agPart ? ". 농업진흥구역에 '일부 걸침'인 필지는 브이월드 농업진흥구역 도면과 겹치는 부분만 뺐습니다(겹친 면적 " + nA.toLocaleString() + "㎡" + (nA === 0 ? " — 도면상 경계선만 닿아 실제로 걸친 땅이 없음" : "") + "). 도면 경계와 지적 경계 차이가 있을 수 있어 토지이음 확인도면으로 재확인" : "") + (nPart.length ? ". " + nPart.join("·") + "은(는) 필지 일부에만 걸쳐(저촉) 있고 공개 경계 도면이 없어 걸친 면적을 계산하지 못했습니다 — 그 부분은 설치 불가이니 토지이음 확인도면·시군 담당 부서로 범위 확인(필지 전체를 빼지는 않음)" : "") : "해당 지역 없음" + nedNote, "농지법 시행령 제29조 / 산지관리법 제12조 / 사방사업법 / 자연공원법 등", luSrc);
    // 토지이용계획 이름 전부 분류 — 어느 기준에도 안 걸린 이름은 '분류 안 됨'으로 보여 줌(조용히 버리지 않음)
    var GRP = {}, zunk = [], refL = [];
    function jl(k) { return uniq(ned[k].map(function (y) { return P[y.i].jibun + (y.c === "3" ? "(경계에 닿음)" : y.c === "2" ? "(일부 걸침)" : ""); })).join(", "); }
    Object.keys(ned).forEach(function (k) {
      if (R.legal.some(function (L) { return L.re.test(k); })) return;
      if (R.hazardZone && R.hazardZone.test(k)) return;
      if (R.zoneName && R.zoneName.test(k)) return;
      var g = (R.groups || []).filter(function (g) { return g.re.test(k); })[0];
      if (!g) { zunk.push(k + "(" + jl(k) + ")"); return; }
      if (g.k === "ref") { refL.push(k + "(" + jl(k) + ")"); return; }
      (GRP[g.k] = GRP[g.k] || { g: g, l: [] }).l.push(k + "(" + jl(k) + ")");
    });
    D.zoneGroups = GRP; D.zoneUnk = zunk;
    // 농업보호구역 안 태양광은 부지 1만㎡ 미만만 허용(농지법 시행령 제30조제1항제3호) — 걸친 필지 면적 합(일부 걸침도 필지 전체로 보는 보수값)
    var agpI = uniq((ned["농업보호구역"] || []).filter(function (y) { return y.c === "1" || y.c === "2"; }).map(function (y) { return String(y.i); })).map(Number), agpA = agpI.reduce(function (s2, i) { return s2 + (P[i].area || 0); }, 0), agpP = (ned["농업보호구역"] || []).some(function (y) { return y.c === "2"; });
    D.agp = agpI.length ? { a: agpA, part: agpP, over: agpA >= 10000, j: agpI.map(function (i) { return P[i].jibun; }) } : null;
    if (agpI.length) V(G3, "agp", "농업보호구역 안 태양광 부지 면적(1만㎡ 미만만 허용)", agpA >= 10000 ? "회피(면적 초과)" : "해당없음(1만㎡ 미만)", null, "농업보호구역 걸친 필지 " + agpI.map(function (i) { return P[i].jibun; }).join(", ") + " 합계 " + Math.round(agpA).toLocaleString() + "㎡" + (agpP ? "(일부 걸침 필지도 전체 면적으로 본 보수값 — 실제 보호구역 안 면적은 토지이음 도면으로 확인)" : "") + (agpA >= 10000 ? " → 1만㎡ 이상이라 현 사업 경계로는 설치 불가. 최소 " + Math.ceil(agpA - 9999).toLocaleString() + "㎡를 사업부지 밖으로 빼야 함(모듈만 비워 둔 면적은 빠지지 않음)" : " → 기준 충족"), "농지법 시행령 제30조제1항제3호(태양에너지 발전설비로서 농업보호구역 안의 부지 면적이 1만㎡ 미만인 것)", luSrc);
    (R.groups || []).forEach(function (g) { if (g.k === "ref") return; var x = GRP[g.k];
      V(G3, "z_" + g.k, g.label, x ? "주의(확인 필요)" : "해당없음", null, x ? x.l.join(" · ") + " — " + g.act : "해당 없음" + nedNote, "토지이용계획(지역·지구 이름 기준)", luSrc); });
    V(G3, "z_unk", "분류 안 된 지역·지구(도구 기준표에 없는 이름)", zunk.length ? "주의(확인 필요)" : "해당없음", null, zunk.length ? zunk.join(" · ") + " — 도구가 아직 판단 기준을 갖고 있지 않은 이름입니다. 태양광 제한 여부를 시군에 확인하세요" : "없음 — 토지이용계획의 모든 이름을 분류했습니다" + nedNote, "토지이용계획", luSrc);
    V(G3, "s5", "그 밖의 지역·지구(참고)", refL.length ? "참고" : "해당없음", null, refL.length ? refL.join(" · ") : "해당 지역·지구 없음" + nedNote, "토지이용계획", luSrc);

    // 필지별 표
    var per = P.map(function (p, i) { var C = D.cells.filter(function (c) { return c.p === i; }), A = p.cellA;
      function s(fn) { return Math.round(C.filter(fn).length * A); }
      return { jibun: p.jibun, jimok: p.jimok, area: Math.round(p.area), e1: s(function (c) { return c.e === "1"; }), e2: s(function (c) { return c.e === "2"; }), e3: s(function (c) { return !c.e || c.e === "3"; }), e0: s(function (c) { return c.e === "9"; }),
        s15: s(function (c) { return c.s !== null && c.s >= S.avoid; }), av: s(function (c) { return c.st === 2; }), cau: s(function (c) { return c.st === 1; }), unk: s(function (c) { return c.st === 3; }), forest: !!D.forestNb[i] }; });
    var tot = { av: per.reduce(function (a, r) { return a + r.av; }, 0), cau: per.reduce(function (a, r) { return a + r.cau; }, 0), unk: per.reduce(function (a, r) { return a + r.unk; }, 0), area: Math.round(area(P)) };
    tot.ok = tot.area - tot.av - tot.cau - tot.unk;
    rows.forEach(function (r) { if (r.v === "수동확인필요") r.v = "주의"; });
    // ── 한눈 결론: 칸마다 설치 불가 사유(먼저 걸린 것 하나) ──
    var rdlAg = {}, legalI = {}, agCell = {}, sjCell = {}, partN = {}; ["n", "a", "b", "h"].forEach(function (it) { legalHits(it).forEach(function (x) { x.list.forEach(function (y) {
      if (y.c === "3") return;
      if (opt && opt.roadLease && P[y.i].jcode === "도" && /^농업진흥/.test(x.name)) { rdlAg[y.i] = 1; return; } // 고속도로 법면 등 도로 부지 임대: 농업진흥구역이어도 설치 가능하다는 사용자 확인 전제(도로공사·시 확인 필요)
      if (x.name === "농업진흥구역" && y.c === "2" && D.agriOK) { agCell[y.i] = 1; return; } // 일부 걸침: 농업진흥구역 도면 범위 칸만 제외
      if (/^(공익용산지|임업용산지|보전산지)$/.test(x.name) && y.c === "2" && D.sanji && D.sanji.ok) { sjCell[y.i] = 1; return; } // 일부 걸침: 산지 구분 도면에서 공익용 칸만 제외
      if (it === "n" && y.c === "2") { (partN[y.i] = partN[y.i] || []).push(x.name); return; } // 일부 걸침인데 경계 도면이 없음 → 필지 전체를 빼지 않고 '범위 확인 필요'로
      legalI[y.i] = x.name; }); }); });
    var why = {}, noA = 0, kx = D.kx, ky = D.ky, sh = D.shift || { dx: 0, dy: 0 };
    /* 하천·구거·도로·철도·제방 등: 지목이 그렇거나 하천구역·도로구역 등에 '포함'(필지 전체)이면 그 필지는 설치 불가. '저촉'(일부)은 경계 도면이 없어 빼지 않고 지도에 빗금으로 표시 */
    var infRe = ((R.groups || []).filter(function (g) { return g.k === "infra"; })[0] || {}).re, infP = {}, infPart = {};
    /* 고속도로 유휴부지(법면·IC 부지 등) 임대 사업: 도로구역 안이 사업 전제이므로 도로구역 '포함'을 설치 불가로 보지 않음(도로관리청 임대·도로점용허가 전제) */
    var RDL = !!(opt && opt.roadLease), rdlP = {}, rdlGu = {};
    var FLT = !!(opt && opt.floating), fltP = {}, fltPct = (opt && +opt.floatPct > 0) ? +opt.floatPct : 10;
    P.forEach(function (p, i) { var GX = (opt && opt.guEx) || []; if (RDL && p.jcode === "도") rdlP[i] = 1; else if (RDL && p.jcode === "구" && GX.indexOf(p.jibun) < 0) { rdlP[i] = 1; rdlGu[i] = 1; } /* 구거: 도로구역 임대면 기본 포함, 물이 흐르는 구거는 사용자가 골라 뺌 */
      else if (RDL && p.jcode === "구") { infP[i] = "지목 구거(물 흐름 — 사용자 지정, 설치 불가)"; return; }
      else if (FLT && p.jcode === "유") fltP[i] = 1; /* 수상형: 지목 유지(저수지) 수면을 설치 가능으로 계산 */ /* 도로구역 임대 사업이면 지목 도로(법면 등)도 계산 — 도로관리청 임대·도로점용허가 전제 */
      else if (/^(천|구|도|철|제|유)$/.test(p.jcode)) { infP[i] = "지목 " + p.jimok + "(설치 불가)"; return; }
      if (infRe && Array.isArray(p.ned)) p.ned.forEach(function (x) { if (!infRe.test(x[0]) || /^(국가하천|지방\d?급?하천|소하천)$/.test(x[0])) return; /* 하천 이름(지방1급하천 등)은 하천과 관련 있다는 표시라 범위는 「하천구역」 포함·저촉으로 판단 */ if (RDL && /^도로구역$/.test(x[0])) { rdlP[i] = 1; return; } if (x[1] === "1" && !infP[i]) infP[i] = x[0] + " 포함(필지 전체)"; else if (x[1] === "2") (infPart[i] = infPart[i] || []).push(x[0]); }); });
    D.infPart = infPart; var alsoL = {}; P.forEach(function (p, i) { if (infP[i] && legalI[i]) alsoL[legalI[i]] = (alsoL[legalI[i]] || []).concat([p.jibun]); });
    /* 소규모 환경영향평가 비대상(면적 기준)이면 환경청 협의가 없으므로 협의지침의 회피·신중 항목은 참고로만 보고 설치 가능 면적에서 빼지 않음(opt.seiaGate===false면 예전처럼 적용). 생태자연도 1등급은 보수적으로 계속 제외 */
    var GATE = opt && opt.seiaGate !== false && !urb && ratio < 1;
    if (GATE) D.cells.forEach(function (c) { if (c.st === 1 && (c.cw === "k1" || c.cw === "k2" || c.cw === "kei2")) { c.st = 0; c.cw = null; } else if ((c.st === 2 || c.st === 3) && c.e !== "1") c.st = 0;
      /* 협의지침 항목을 되돌려도 시·군 조례 경사 기준은 그대로 적용: 기준을 모르거나 부지 평균이 기준 이상이면 15° 이상 땅은 신중(2026.12.18 하동 두곡리 오류 수정) */
      if (c.st === 0 && !ordOK && c.e !== "1" && c.s !== null && c.s >= S.avoid) { c.st = 1; c.cw = "ord"; } });
    D.cells.forEach(function (c) { var r = null;
      if (infP[c.p]) r = infP[c.p];
      else if (legalI[c.p]) r = legalI[c.p];
      else if (c.zc) r = c.zc;
      else if (agCell[c.p] && c.ag === "농업진흥구역") r = "농업진흥구역";
      else if (sjCell[c.p] && c.sj === 1) r = "공익용산지"; else if (sjCell[c.p] && (c.sj === 2 || c.sj === 4)) r = "보전산지(임업용산지)";
      else if (c.e === "1") r = "생태자연도 1등급";
      else if (!GATE && R.kei && c.kg === R.kei.avoid) r = "국토환경성평가 1등급";
      else if (c.st === 2 && c.e === "2" && c.vg.ge3) r = "생태자연도 2등급 + 식생 양호";
      else if (c.st === 2 && c.s !== null && c.s >= S.avoid) r = "경사 15° 이상 산림";
      else if (c.st === 3) r = "식생등급 자료 없음(안전하게 제외)";
      if (!r && !GATE && san.indexOf(c.p) >= 0 && c.hz !== null && c.hz !== undefined && c.hz <= 2) r = "산사태위험 1·2등급";
      if (!r && !GATE && c.x && (c.x.smld === "1" || c.x.smld === "2")) r = "멸종위기종 서식(생태자연도 평가 " + c.x.smld + "등급)";
      if (!r && !GATE && rgNear) r = "정맥 100m 안";
      // 일반 사업 이격은 현 사업경계 전체를 판정한다. 격자 일부만 제외해도 통과되지 않는다.
      if (!r && hs.state === "block") r = "주택 이격 기준 미충족 — " + hs.reason;
      c.no = r; if (r) { why[r] = (why[r] || 0) + P[c.p].cellA; noA += P[c.p].cellA; } });
    // 사용자가 지도에 그린 "뺄 구역"(경사 센 곳 등): 칸 중심이 그 안이면 사업부지에서 제외. 평균경사·면적·배치 모두 남은 땅으로 다시 계산
    var CUTS = (opt && opt.cut) || [], cutA = 0;
    var SCUT = opt && opt.cutSlope != null ? +opt.cutSlope : null;
    if (SCUT != null) D.cells.forEach(function (c) { if (c.no || c.s === null || c.s < SCUT) return; var a = P[c.p].cellA, r = "직접 뺀 구역(경사 " + SCUT + "° 이상)"; c.no = r; why[r] = (why[r] || 0) + a; noA += a; cutA += a; });
    var CX = (opt && opt.cutCells) || null;
    if (CX && CX.size) D.cells.forEach(function (c) { if (c.no || !CX.has(c.ix + "," + c.iy)) return; var a = P[c.p].cellA, r = "직접 뺀 구역(칸 선택)"; c.no = r; why[r] = (why[r] || 0) + a; noA += a; cutA += a; });
    // 토지이음 확인도면에서 읽은 걸침 범위(소하천구역 등) — 칸 단위로 빼고 이름을 붙임
    var ZC = opt && opt.cutZone; if (ZC && ZC.cells && ZC.cells.size) D.cells.forEach(function (c) { if (c.no || !ZC.cells.has(c.ix + "," + c.iy)) return; var a = P[c.p].cellA, r = "직접 뺀 구역(" + (ZC.label || "토지이음 도면") + ")"; c.no = r; why[r] = (why[r] || 0) + a; noA += a; cutA += a; });
    if (CUTS.length) { var cb = CUTS.map(function (r) { return { r: r, b: bbox(r) }; });
      D.cells.forEach(function (c) { if (c.no) return; var q = [D.B[0] + (c.ix + 0.5) * D.dlon, D.B[1] + (c.iy + 0.5) * D.dlat];
        if (cb.some(function (o) { return inB(q, o.b) && pip(q, o.r); })) { var a = P[c.p].cellA, r = "직접 뺀 구역(지도에 그림)"; c.no = r; why[r] = (why[r] || 0) + a; noA += a; cutA += a; } }); }
    // 산지 평균경사도(산지관리법 시행령 별표3의2: 태양광 산지일시사용 평균경사도 15° 이하) — 회피 구간 뺀 나머지로도 계산
    function wmean(cs) { var a = 0, w = 0; cs.forEach(function (c) { a += c.s * P[c.p].cellA; w += P[c.p].cellA; }); return w ? a / w : null; }
    var sanC = D.cells.filter(function (c) { return san.indexOf(c.p) >= 0 && c.s !== null; }), mAll = wmean(sanC), mRest = wmean(sanC.filter(function (c) { return !c.no; }));
    // 경사 제척: 평균경사 기준을 넘으면 가파른 칸부터 빼서 나머지 평균을 기준 아래로 맞춤(실무에서 가파른 구간을 사업부지에서 빼고 신청하는 방식). window.SCR_CARVE===false면 예전처럼 전체 제외
    var CARVE = window.SCR_CARVE !== false, carve = { san: 0, ord: 0, sanM: null, ordM: null, ordM0: null };
    function carveTo(cs, lim, reason) { var R0 = cs.filter(function (c) { return !c.no; }).sort(function (a, b) { return b.s - a.s; }), S0 = 0, W0 = 0, cut = 0;
      R0.forEach(function (c) { S0 += c.s * P[c.p].cellA; W0 += P[c.p].cellA; });
      for (var i = 0; i < R0.length && W0 > 0 && S0 / W0 >= lim; i++) { var c = R0[i], a = P[c.p].cellA; S0 -= c.s * a; W0 -= a; c.no = reason; why[reason] = (why[reason] || 0) + a; noA += a; cut += a; }
      return { cut: cut, m: W0 > 0 ? S0 / W0 : null }; }
    if (mRest !== null && mRest > 15) { if (CARVE) { var cs1 = carveTo(sanC, 14.5, "산지 평균경사도 15° 맞추려 뺀 가파른 구간(산지관리법)"); carve.san = Math.round(cs1.cut); carve.sanM = cs1.m; }
      else sanC.forEach(function (c) { if (!c.no) { c.no = "산지 평균경사도 15° 초과(산지관리법)"; why[c.no] = (why[c.no] || 0) + P[c.p].cellA; noA += P[c.p].cellA; } }); }
    if (CARVE && ordS0 && !ordNone0) { var oc = D.cells.filter(function (c) { return c.s !== null && !c.no; }), om = wmean(oc);
      if (om !== null && om >= ordS0.deg) { carve.ordM0 = om; var cs2 = carveTo(oc, ordS0.deg - 0.5, "조례 평균경사 " + ordS0.deg + "° 맞추려 뺀 가파른 구간(" + ordS0.name + ")"); carve.ord = Math.round(cs2.cut); carve.ordM = cs2.m; }
      if (om !== null) { var om2 = carve.ordM !== null ? carve.ordM : om; if (om2 < ordS0.deg) { ordOK = true; siteM = om2; D.cells.forEach(function (c) { if (c.st === 1 && c.cw === "ord" && !c.no) { c.st = 0; c.cw = null; } }); } } }
    var bins = [0, 0, 0, 0, 0, 0, 0], binN = 0; D.cells.forEach(function (c) { if (c.s === null) return; bins[Math.min(6, Math.floor(c.s / 5))] += P[c.p].cellA; binN += P[c.p].cellA; });
    function ppOf(fn) { return P.map(function (p, i) { var a = 0; D.cells.forEach(function (c) { if (c.p === i && fn(c)) a += p.cellA; }); return a >= 1 ? [p.jibun, Math.round(a), a / p.area] : null; }).filter(Boolean); }
    var rep = { pp: { d: ppOf(function (c) { return c.e === "1"; }), e: ppOf(function (c) { return c.e === "2" && c.vg.ge3 === true; }), f: ppOf(function (c) { return c.s !== null && c.s >= S.avoid && c.vg.ge4 === true; }),
        i: ppOf(function (c) { return san.indexOf(c.p) >= 0 && c.hz !== null && c.hz !== undefined && c.hz <= 2; }), k1: ppOf(function (c) { return c.st === 1 && c.cw === "k1"; }), k2: ppOf(function (c) { return c.st === 1 && c.cw === "k2"; }), ord: ppOf(function (c) { return c.st === 1 && c.cw === "ord"; }) },
      slope: { bins: bins.map(Math.round), total: Math.round(binN), mAll: mAll, mRest: mRest, src: slopeSrc() }, ridge: D.ridge, legal: legalI };
    if (mAll !== null && san.length) rows.push({ g: G3, id: "s7", t: "산지 평균경사도 15° 이하(태양광 산지일시사용, 산지관리법 시행령 별표3의2)", v: mRest !== null && mRest > 15 ? (carve.san ? "주의(가파른 구간 " + carve.san.toLocaleString() + "㎡ 빼면 가능)" : "회피") : mAll > 15 ? "주의(전체 평균 15° 초과)" : "해당없음", a: null,
      d: (carve.san ? "회피 구간을 뺀 산지 평균 약 " + mRest.toFixed(1) + "°로 15°를 넘어, 가장 가파른 칸부터 " + carve.san.toLocaleString() + "㎡를 빼서 나머지 평균을 약 " + (carve.sanM != null ? carve.sanM.toFixed(1) : "?") + "°로 맞췄습니다(빼는 구간은 사업부지·일시사용 신청 면적에서 제외). [실무] 이렇게 신청 면적을 줄여 평균경사도를 맞추는 방식은 허가청이 받아주는지 사전 확인 필요. " : "") + (mAll > 15 && !(mRest > 15) ? "필지 전체로 보면 15° 초과 — 가파른 구간을 빼고 계획해야 허가 기준 충족. " : "") + "산지 전체 평균 약 " + mAll.toFixed(1) + "°" + (mRest !== null && Math.abs(mRest - mAll) > 0.05 ? ", 회피 구간을 뺀 나머지 평균 약 " + mRest.toFixed(1) + "°" : "") + " (" + slopeSrc() + " 칸 평균 — 허가용 평균경사도 조사서와 산정 방식이 다를 수 있음)", b: "산지관리법 시행령 별표3의2", src: slopeSrc() });
    var total = Math.round(area(P)), ok = Math.max(0, Math.round(total - noA));
    var cond = preCond.slice(); if (D.agp && D.agp.over) cond.unshift("⚠ 농업보호구역 안 태양광 부지 " + Math.round(D.agp.a).toLocaleString() + "㎡ — 1만㎡ 미만만 허용(농지법 시행령 제30조제1항제3호). 현 경계로는 불가 → 최소 " + Math.ceil(D.agp.a - 9999).toLocaleString() + "㎡를 사업부지 밖으로 빼는 축소안으로 다시 검토"); var fltA = 0, fltJ = []; Object.keys(fltP).forEach(function (i) { fltA += P[i].area; fltJ.push(P[i].jibun); });
    if (FLT && fltJ.length) cond.unshift("🌊 수상형(저수지 수상태양광) 전제로 계산: 지목 유지 " + fltJ.join(", ") + "(수면 " + Math.round(fltA).toLocaleString() + "㎡)를 설치 가능으로 보고, 수면의 " + fltPct + "%(약 " + Math.round(fltA * fltPct / 100).toLocaleString() + "㎡)까지만 배치 — 농어촌공사 원칙(저수지 수면 10% 이내), 설치면적 11㎡/kW 가정 [추정]. [확인 필요] ① 수면 관리자(농어촌공사·시군) 사용허가(농어촌정비법 제23조 목적외 사용) ② 상수원보호구역·낚시금지 지정 사유 ③ 수위 변동·계류(앵커)·제방·여수토 이격 ④ 3MW 이하는 햇빛소득마을(농어촌공사 소규모 저수지) 연계 가능"); if (RDL && Object.keys(rdlGu).length) cond.unshift("구거 필지도 배치에 넣음: " + Object.keys(rdlGu).map(function (i) { return P[i].jibun; }).join(", ") + " — 실제로 물이 흐르는 구거는 지도 위 「물 흐르는 구거」에서 골라 빼세요. [확인 필요] 소유자(도로공사·농어촌공사·국공유)에 따라 도로점용·목적외 사용승인·국공유재산 사용허가가 필요하고, 물이 흐르는 배수로면 기능을 막지 않는 구조로 설계해야 함. 구거 상부 태양광 허가 근거를 새로 만드는 법 개정은 추진 중(통과 여부 확인 필요)"); if (RDL && Object.keys(rdlAg).length) cond.unshift("도로 부지(지목 도로) 농업진흥구역 걸침은 설치 가능으로 계산: " + Object.keys(rdlAg).map(function (i) { return P[i].jibun; }).join(", ") + " — 고속도로 법면은 농업진흥구역이어도 설치 가능하다는 확인(사용자 전달)을 전제로 함. [확인 필요] 한국도로공사·시 농지부서 공문으로 확인"); if (RDL && Object.keys(rdlP).length) cond.unshift("도로구역 안 사업(고속도로 유휴부지 임대) 전제로 계산: 도로구역은 설치 가능 면적에서 빼지 않았습니다(" + Object.keys(rdlP).map(function (i) { return P[i].jibun; }).join(", ") + "). 도로관리청(한국도로공사) 임대·도로점용허가(도로법 제61조) 조건 — 법면 안정·배수·도로 시설과의 이격·유지관리 — 을 도로공사에 확인");
    var slTake = P.map(function (p, i) { return Array.isArray(p.ned) && p.ned.some(function (x) { return /산사태취약/.test(x[0]) && x[1] !== "3"; }) ? p.jibun : null; }).filter(Boolean);
    if (slTake.length) cond.unshift("⚠ 산사태취약지역(산림보호법) 지정 필지: " + slTake.join(", ") + " — 토지이용계획에 지정됨. 개발행위·산지전용 제한이 클 수 있어 시·군 산림부서 확인 필수");
    if (!san.length && hzOK && h12all >= 1) {
      var useL = P.map(function (p, i) { return p.jibun + " " + (useRaw(i) || "자료 없음"); }).join(", "), vtN = D.cells.filter(function (c) { return c.vt !== null && c.vt !== undefined; }).length;
      cond.push("산사태위험지도 1·2등급 " + Math.round(h12all).toLocaleString() + "㎡(부지의 " + Math.round(h12all / area(P) * 100) + "%) — 자동 확인 결과: ① 현황: 토지특성 이용상황(" + ((P[0].lc && P[0].lc.year) || "최근") + "년 조사) " + useL + " → 경작지로 조사돼 산지로 보지 않음" + (vtN ? "" : ", 식생보전등급(산림) 자료도 없음") + " ② 산사태취약지역: 토지이용계획 지역·지구 목록에 지정 없음 → 협의지침 입지회피(산지인 경우)는 해당 없음. 다만 소규모 환경영향평가·개발행위허가에서 배수·사면 안정 대책을 요구받을 수 있음");
    }
    if (sanCur.length) cond.push("현황 산지로 본 필지: " + sanCur.map(function (i) { return P[i].jibun + "(지목 " + P[i].jimok + ", 이용상황 " + useRaw(i) + ")"; }).join(", ") + " — 지목은 임야가 아니지만 토지특성 이용상황이 산림이라 산지 기준(산사태위험 1·2등급 회피, 평균경사 15°)을 적용. 산지 여부는 시·군 산림부서 판단");
    if (GATE) cond.push("소규모 환경영향평가 대상 아님(면적÷기준면적 합 " + ratio.toFixed(2) + ") → 환경청 협의가 없어 「육상태양광 협의지침」의 회피·신중 항목(생태자연도 2등급·식생, 경사 15° 산림, 국토환경성평가, 산사태위험, 정맥 등)은 참고로만 보고 설치 가능 면적에서 빼지 않았습니다. 생태자연도 1등급만 계속 제외. 사업면적을 늘려 대상이 되면 다시 적용됩니다. [확인 필요] 시·군이 개발행위허가 때 같은 기준을 따로 보는지는 허가부서 확인");
    if (carve.ord) cond.push("조례 경사 기준(" + (ordS0 ? ordS0.name + " " + ordS0.deg + "°" : "") + "): 남은 땅 평균 약 " + carve.ordM0.toFixed(1) + "°라 기준 이상 → 가장 가파른 칸부터 " + carve.ord.toLocaleString() + "㎡를 빼서 나머지 평균을 약 " + (carve.ordM != null ? carve.ordM.toFixed(1) : "?") + "°로 맞춰 계산했습니다(공공 지형자료 오차를 감안해 기준보다 0.5° 낮게 맞춤). 빼는 구간은 사업부지에서 제외(분할 또는 신청 면적 조정)하고, 측량 평균경사도로 다시 확인. [실무] 허가청이 이 방식을 받아주는지 사전 확인");
    if (carve.san) cond.push("산지 평균경사도 15°: 가장 가파른 칸부터 " + carve.san.toLocaleString() + "㎡를 빼서 나머지 평균을 약 " + (carve.sanM != null ? carve.sanM.toFixed(1) : "?") + "°로 맞춰 계산(기준보다 0.5° 낮게 여유) — 빼는 구간은 일시사용 신청 면적에서 제외. [실무] 허가청 사전 확인");
    var s2r = rows.filter(function (r) { return r.id === "s2"; })[0].v; if (!/^확인됨/.test(s2r)) cond.push(/맹지/.test(s2r) ? "진입로: 실제 도로가 안 붙어 있음 — 진입로 확보(토지 사용승낙·도로 개설) 필요" : "진입로: 길이 좁거나 지적도에만 있음 — 현장에서 폭·통행 확인");
    if (ratio >= 1 && !urb) cond.push("소규모 환경영향평가 대상(환경청 협의 절차 필요)");
    /* 국가 겨울철새 서식지 100곳(국립생물자원관 2026.11) — 위치는 중심점·반경 근사 [추정] */
    var birdHit = null; try { var BL = window.SCREEN_BIRDS || [], cx = 0, cy = 0, cn = 0; D.cells.forEach(function (c) { cx += D.B[0] + (c.ix + 0.5) * D.dlon; cy += D.B[1] + (c.iy + 0.5) * D.dlat; cn++; }); if (cn) { cx /= cn; cy /= cn; var bh = BL.map(function (b) { var dx = (cx - b[4]) * 111.32 * Math.cos(b[3] * Math.PI / 180), dy = (cy - b[3]) * 110.95, d = Math.sqrt(dx * dx + dy * dy); return { r: b[0], t: b[1], n: b[2], d: d, rad: b[5], m: d - b[5] }; }).filter(function (x) { return x.m <= 5; }).sort(function (a, b) { return a.m - b.m; }); if (bh.length) birdHit = bh; } } catch (_) {}
    if (birdHit) { var bb0 = birdHit[0], insideBird = bb0.m <= 0; cond.push("철새도래지: 국가 겨울철새 서식지 100곳 중 「" + bb0.n + "」(" + bb0.t + ", 전국 " + bb0.r + "위) " + (insideBird ? "범위 안" : "가장자리에서 약 " + Math.max(1, Math.round(bb0.m)) + "km") + " [위치·범위는 근사] → 협의지침 입지 회피 항목(법정보호종 서식지·철새도래지). " + (bb0.t === "핵심보전형" ? "핵심보전형이라 환경청 협의에서 반려·대폭 축소될 가능성이 큼 — 사업 전 환경청 사전상담 필수" : "환경청 사전상담과 겨울철 조류 현지조사 필요")); }
    V(G3, "bird", "철새도래지(국가 겨울철새 서식지 100곳, 국립생물자원관 2026.11)", birdHit ? (birdHit[0].m <= 0 ? "회피 검토" : "주의") : "해당없음", null, birdHit ? birdHit.slice(0, 3).map(function (x) { return x.n + "(" + x.t + ", " + x.r + "위) 중심에서 약 " + x.d.toFixed(1) + "km"; }).join(" · ") + " — 위치는 지명 검색으로 잡은 중심점과 어림 반경이라 경계가 아님 [추정]. 실제 서식 범위는 소규모환평 겨울철 조류조사로 확인" : "100곳 범위(어림 반경 + 5km) 밖 — 공개되지 않은 소규모 도래지는 현지조사로 확인", "국립생물자원관 「한국의 겨울철새 서식지역의 물새류 군집 특성」(2026.11.11) · 협의지침 입지 회피 항목", "겨울철 조류 동시센서스");
    if (ratio < 1) cond.push("[확인 필요] 연접 합산(별표4 비고 11호): 같은 사업자(동일인 포함)가 10년 안에 이 부지 경계에서 50m 이내에 소규모 환경영향평가 없이 승인받은 땅이 있으면 면적을 합쳐 판정합니다(합계가 기준 이상이고 추가분이 기준의 30% 이상이면 대상). 국가·지방하천, 왕복 2차로 이상 도로, 철도로 떨어진 경우는 제외");
    if (gIdx !== null && gIdx >= 1.5) cond.push("토공량이 많을 수 있음(계단식 배치 필요)");
    var field = ["생태자연도에 없는 보호종·철새도래지", "기맥·지맥 능선(정맥만 자동 확인)"]; if (hs.unknown) field.push("용도 미확인 건물 " + hs.unknown + "곳이 주택인지");
    var est = D.cells.some(function (c) { return !c.no && c.vg && c.vg.est; });
    var miss = []; if (!ecoOK) miss.push("생태자연도"); if (!demOK) miss.push("경사"); if (nedErr.length) miss.push("토지이용계획(" + nedErr.join(", ") + ")"); if (!hzOK && san.length) miss.push("산사태위험지도");
    var verdict = ok < 100 ? "불가" : ok < 1000 ? "소규모 가능" : noA < total * 0.05 ? "가능" : "일부 가능";
    var partL = uniq([].concat.apply([], Object.keys(partN).map(function (k) { return partN[k]; })));
    if (partL.length && verdict === "가능") verdict = "일부 가능";
    // 핵심 자료(생태자연도)를 못 받았으면 "가능" 계열 판정을 내지 않고 "확인 필요"로 보류(받았다면 나왔을 판정은 verdict0)
    var zgFail = !!(D.zgErr && D.zgErr.length);
    var verdict0 = verdict; if ((!ecoOK || zgFail || hs.state === "review") && verdict !== "불가") verdict = "확인 필요";
    if (hs.state === "review" || hs.state === "block" || village) cond.unshift("주택 이격: " + hs.reason);
    if (partL.length) cond.unshift(partL.join("·") + "에 일부가 걸침(" + uniq(Object.keys(partN).map(function (k) { return P[k].jibun; })).join(", ") + ") — 걸친 부분은 법으로 설치 불가. 공개 경계 도면이 없어 몇 ㎡인지는 자동 계산 못 함 → 토지이음 확인도면이나 시군 산림·담당 부서로 범위 확인. 설치 가능 면적은 이 부분을 빼기 전 값");
    if (miss.length) cond.unshift("자료 조회 실패: " + miss.join(", ") + " — 다시 실행하거나 직접 확인");
    var gridTxt = gbest ? "한전 공개자료상 여유 " + Math.round(gbest.f).toLocaleString() + "kW (" + gbest.r.sub + " 변전소 · " + gbest.r.dl + " 선로" + (GR.level !== "지번" ? ", " + GR.level + " 단위" : "") + ") — 참고값, 실제 접속 가능 여부는 한전 문의" : "한전 여유용량: 공개자료 조회 못 함 — 한전 문의";
    if (hzK.length) cond.push("재해 관련 지구(" + hzK.join("·") + ") — 시군 재난안전 부서 협의 필요");
    (R.groups || []).forEach(function (g) { var x = (D.zoneGroups || {})[g.k]; if (x && g.k !== "ref") cond.push(g.label + ": " + x.l.join("·") + " — " + g.act); });
    if ((D.zoneUnk || []).length) cond.push("분류 안 된 지역·지구: " + D.zoneUnk.join("·") + " — 태양광 제한 여부 시군 확인");
    cond.push("매장유산(문화재) 조사 필요 여부: 2025.2.13부터 지표조사 대상 규정이 「국가유산영향진단법」으로 옮겨짐 — 시군 문화유산 담당에 확인");
    cond.push("한전 계통 접속 가능 여부 문의(공개자료와 실제가 다를 수 있음)");
    if (village) cond.push("햇빛소득마을 공고상 이격 요건과 시·군 조례의 특례 적용 여부 확인" + (hsRule ? " — " + hsRule : ""));
    // 신뢰도: 설치 불가로 뺀 면적 중 공식 자료로 확정된 것 / 추정이 섞인 것, 그리고 직접 확인할 것
    var cf = { fix: 0, est: 0, items: [] }, ce = { veg: 0, slope: 0, gx: 0 };
    D.cells.forEach(function (c) { if (!c.no) return; var a = P[c.p].cellA, e = false;
      if (/생태자연도 2등급|경사 15/.test(c.no) && c.vg && (c.vg.est || c.vg.src === "use")) { e = true; ce.veg += a; }
      if (/^주택 이격/.test(c.no)) e = true;
      if (/경사 15/.test(c.no) && !c.sf) { e = true; ce.slope += a; }
      if (e) cf.est += a; else cf.fix += a; });
    cf.fix = Math.round(cf.fix); cf.est = Math.round(cf.est);
    if (ce.veg) cf.items.push({ t: "숲 상태(식생보전등급) 추정 " + Math.round(ce.veg).toLocaleString() + "㎡", how: "고시도면이 없어 군락명·토지 이용상황으로 Ⅲ/Ⅳ등급을 추정 → 에코뱅크 식생도 확인 또는 동진 현장 식생조사로 확정. Ⅳ등급으로 나오면 설치 가능 면적이 늘 수 있음" });
    if (ce.slope) cf.items.push({ t: "경사 추정 " + Math.round(ce.slope).toLocaleString() + "㎡", how: "산림청 경사 격자가 없어 공개 표고(약 30m)로 계산 → 측량·평균경사도 조사서로 확인" });
    if (hs.unknown) cf.items.push({ t: "용도 미확인 건물 " + hs.unknown + "곳", how: "주택인지 현장·항공사진으로 확인(주택이면 이격거리에 들어감)" });
    rows.forEach(function (r) { if (r.id === "s8" && /^주의/.test(r.v)) cf.items.push({ t: "법으로 막힌 구역 일부 걸침", how: "토지이음 '이음지도로 보기'로 걸친 범위 확인" }); });
    if (!ecoOK) cf.items.push({ t: "생태자연도 조회 실패", how: "다시 검토하거나 에코뱅크에서 직접 확인" });
    cf.items.push({ t: "보호종 서식지·철새도래지", how: "공개 자료로는 확인 불가 → 소규모환평 현지조사로 확인" });
    cf.items.push({ t: "기맥·지맥 능선", how: "정맥만 자동 확인 → 산림청 산줄기 지도로 확인" });
    var cauA = 0, steepFarm = 0, steepAll = 0, sfb = [0, 0, 0], ordS = ordFind(P), ordOver = 0; D.cells.forEach(function (c) { var a = P[c.p].cellA; if (!c.no && c.st === 1) cauA += a; if (c.s !== null && c.s >= S.avoid) { steepAll += a; if (!c.no) { steepFarm += a; sfb[c.s < 20 ? 0 : c.s < 25 ? 1 : 2] += a; if (ordS && c.s >= ordS.deg) ordOver += a; } } });
    if (ordS && ordS.setbackOrd && !village) cond.push(ordS.name + " 조례 이격 기준(원문): " + ordS.setbackOrd + " — 재생에너지법 제27조의3·시행령 제27조의3(시행 2026.11.17, 법제처 원문 확인): 태양광은 주거지 이격만 둘 수 있고(조례로 최대 200m, 그 거리 안 주택이 조례 호수(최소 5호) 미만이면 미적용), 도로 이격은 둘 수 없음. 예외 지역(국가유산 보존지역·보호구역, 생태·경관보전지역, 관광지·관광단지, 자연취락지구)은 조례 그대로. 조례가 아직 개정 전이면 허가부서가 어느 기준을 쓰는지 확인");
    if (steepFarm >= 1 && !ordOK) cond.push("경사 15° 이상인 땅 " + Math.round(steepFarm).toLocaleString() + "㎡: 환경청 회피 대상은 아니지만 시·군 조례의 개발행위허가 경사 기준(시군마다 다름)을 확인하기 전까지 신중검토로 분류 — 시·군 허가부서에 기준 경사도 확인");
    var cauBy = { k1: 0, k2: 0, kei2: 0, ord: 0 }; D.cells.forEach(function (c) { if (!c.no && c.st === 1 && c.cw && cauBy[c.cw] !== undefined) cauBy[c.cw] += P[c.p].cellA; });
    /* 실제 사업면적(배치에서 뺀 칸 제외) — 부담금·환경영향평가 재산정용(2026.12.22) */
    P.forEach(function (p, i) { var k = 0; D.cells.forEach(function (c) { if (c.p === i && !c.no) k++; }); p.useA = Math.min(p.area, Math.round(k * p.cellA)); });
    var useTot = P.reduce(function (a, p) { return a + p.useA; }, 0), seiaUse = P.reduce(function (a, p) { return a + (p._seia || 0) * (p.area ? p.useA / p.area : 0); }, 0);
    rows.forEach(function (r) { if (r.id === "s1") { r.d += " / 배치에서 뺀 구역을 사업부지에서 제외하면(실제 사업면적 약 " + useTot.toLocaleString() + "㎡) 합 약 " + seiaUse.toFixed(2) + (seiaUse >= 1 ? " → 여전히 대상" : " → 대상 아님(사업부지 경계를 그렇게 잡을 때)"); r.use = seiaUse; } });
    var sum = { housing: hs, seiaUse: seiaUse, useTot: useTot, bird: birdHit ? birdHit[0] : null, seiaGate: GATE, restM: wmean(D.cells.filter(function (c) { return !c.no && c.s !== null; })), userCut: Math.round(cutA), carve: carve, dis: disInfo, whyAlso: Object.keys(alsoL).map(function (k) { return k + " (" + alsoL[k].join(", ") + ")"; }), cau: Math.round(cauA), cauBy: { k1: Math.round(cauBy.k1), k2: Math.round(cauBy.k2), ord: Math.round(cauBy.ord), kei2: Math.round(cauBy.kei2) }, steepAll: Math.round(steepAll), steepLeft: Math.round(steepFarm), steepLeftBins: sfb.map(Math.round), ord: ordS ? { name: ordS.name, deg: ordS.deg, src: ordS.src, rule: ordS.rule, jichim: ordS.jichim, setbackOrd: ordS.setbackOrd, mean: siteM, ok: ordOK, over: Math.round(ordOver) } : null, conf: cf, grid: gridTxt, verdict: verdict, verdict0: verdict0, ecoErr: ecoOK ? null : (D.eco.err || "조회 실패"), zgErr: zgFail ? D.zgErr : null, total: total, ok: ok, no: Math.round(noA), why: Object.keys(why).sort(function (a, b) { return why[b] - why[a]; }).map(function (k) { return [k, Math.round(why[k])]; }), cond: cond, field: field, est: est };
    var kA = [0, 0, 0, 0, 0], kN = 0; D.cells.forEach(function (c) { var a = P[c.p].cellA; if (c.kg) kA[c.kg - 1] += a; else kN += a; });
    rep.kei = D.kei && D.kei.ok ? { a: kA.map(Math.round), none: Math.round(kN) } : null;
    sum.slope = rep.slope;
    // 평균경사도(면적 가중): 사업지 전체 / 임야·임야 외 지목 따로(시군 조례가 지목별 따로 산정하라는 곳이 많음) / 최종 설치 구역
    try { var sc0 = D.cells.filter(function (c) { return c.s !== null && c.s !== undefined; });
      var isLim = function (c) { return P[c.p].jcode === "임"; };
      sum.slope.avg = { all: wmean(sc0), lim: wmean(sc0.filter(isLim)), etc: wmean(sc0.filter(function (c) { return !isLim(c); })), use: wmean(sc0.filter(function (c) { return !c.no; })),
        limA: Math.round(sc0.filter(isLim).reduce(function (s, c) { return s + P[c.p].cellA; }, 0)), etcA: Math.round(sc0.filter(function (c) { return !isLim(c); }).reduce(function (s, c) { return s + P[c.p].cellA; }, 0)) };
    } catch (e) {}
    var farm = P.map(function (p, i) { return i; }).filter(function (i) { return /^(전|답|과)$/.test(P[i].jcode); });
    if (farm.length) {
      var G4 = "농지(전·답·과) 개발행위 확인", fA = farm.reduce(function (a, i) { return a + P[i].area; }, 0);
      V(G4, "f1", "농지전용 허가(농지법 제34조)", "대상", Math.round(fA), farm.map(function (i) { return P[i].jibun + " " + P[i].jimok; }).join(", ") + " — 농업진흥구역 밖 농지에 일반 태양광을 놓으려면 농지전용 허가가 필요합니다(개발행위허가 때 함께 의제 처리되는지는 시·군 확인). 농사를 계속 짓는 영농형 태양광은 별도 법(2026.12.17 시행 예정, 최대 30년)으로 따로 허가 [보조자료]", "농지법 제34조 / 영농형 태양광법", "지목");
      var fee = 0, fmiss = [], fdet = [], fjh = [];
      farm.forEach(function (i) { var pr = P[i].price, UA = P[i].useA != null ? P[i].useA : P[i].area; if (!UA) return; /* 배치에서 전부 빠진 필지는 전용 안 함 */ if (!pr || !pr.won) { fmiss.push(P[i].jibun); return; } var jh = Array.isArray(P[i].ned) && P[i].ned.some(function (x) { return /농업진흥구역|농업보호구역/.test(x[0]) && x[1] !== "3"; }), rt = jh ? 0.3 : 0.2, u = Math.min(pr.won * rt, 50000), a = UA * u; fee += a; if (jh) fjh.push(P[i].jibun);
        fdet.push(P[i].jibun + " " + Math.round(UA).toLocaleString() + "㎡" + (UA < P[i].area ? "(설치 구역만, 필지 " + Math.round(P[i].area).toLocaleString() + "㎡)" : "") + " × " + pr.won.toLocaleString() + "원(" + pr.year + "년)×" + (jh ? "30%(진흥지역)" : "20%") + (pr.won * rt > 50000 ? "→상한 5만원" : "") + " = 약 " + Math.round(a / 10000).toLocaleString() + "만원"); });
      V(G4, "f2", "농지보전부담금(전용 면적 × 공시지가 20%, 농업진흥지역은 30%, ㎡당 상한 5만원)", fmiss.length === farm.length ? "확인 불가" : "참고", Math.round(fA),
        (fee ? "약 " + Math.round(fee / 10000).toLocaleString() + "만원" + (fmiss.length ? " (공시지가를 못 받은 " + fmiss.join(", ") + " 제외)" : "") + " — " + fdet.join(" · ") : "공시지가를 받지 못했습니다") + ". 배치에서 뺀 구역(진흥구역 등)을 제외한 설치 구역 면적으로 계산 — 실제 전용허가 면적·감면 여부에 따라 달라짐. 공시지가 기준연도가 오래됐으면 최신 값으로 다시 계산. 요율: 농지법 시행령 제53조제1항(농업진흥지역 100분의 30, 그 밖 100분의 20), 상한: 같은 법 시행규칙 제47조의2(㎡당 5만원, 시행 2026.9.22) — 법제처 원문 확인(2026.11.19)" + (fjh.length ? ". 진흥지역(농업진흥·보호구역) 걸친 필지 " + fjh.join(", ") + "는 30% 적용(일부만 걸쳐도 필지 전체에 30%로 잡은 보수적 값)" : ""), "농지법 제38조 / 시행령 제53조 / 시행규칙 제47조의2", "개별공시지가(브이월드)");
      V(G4, "f3", "농지 경사 — 시·군 조례 개발행위(태양광) 경사 기준", !ordS && ordNone0 ? "해당없음(조례에 수치 기준 없음)" : ordS ? (ordOK ? (siteM != null && siteM >= ordS.deg - 1.5 ? "주의(기준 근접)" : "해당없음") : "주의(기준 이상)") : "수동확인필요", null,
        ordS ? ordS.src + ": " + ordS.rule + ". 이 부지 평균 경사 약 " + (siteM != null ? siteM.toFixed(1) : "?") + "° [추정] → " + (ordOK ? (siteM != null && siteM >= ordS.deg - 1.5 ? "기준 미만이지만 차이가 " + (ordS.deg - siteM).toFixed(1) + "°뿐이라, 공공 지형자료 추정값 오차를 감안해 측량 평균경사로 꼭 확인" : "기준 미만") : "기준 이상(측량 평균경사로 다시 확인)") : ((R.ordNone || {})[String(P[0].pnu).slice(0, 5)] || (ordUnk(P) ? ordUnk(P) + ": 법제처 원문에서 경사 수치 기준을 자동으로 찾지 못함(별표·용도지역별 규정일 수 있음) — 원문 확인" : "이 시·군의 조례 경사 기준은 도구 표에 아직 없음 — 시·군 도시계획 조례의 개발행위허가(태양광) 기준 확인")), "시·군 도시계획 조례", "조례 표 + 표고[추정]");
      var nedAll = P.map(function (p) { return Array.isArray(p.ned) ? p.ned.map(function (x) { return x[0]; }).join(",") : ""; }).join(","), kj = /경지정리|농업생산기반|농업기반/.test(nedAll);
      V(G4, "f4", "우량농지·경지정리(집단화된 농지) 여부", kj ? "주의(지역·지구에 표시됨)" : "수동확인필요", null,
        kj ? "토지이용계획에 농업생산기반 관련 지구가 있음 — 많은 시·군 조례가 집단화된 농지 한가운데 입지를 제한" : "공개 자료로 판정하지 않음 — 시·군 농정과나 한국농어촌공사에 경지정리(농업생산기반정비) 구역인지 확인. 많은 시·군 조례가 집단화된 농지 한가운데 입지를 제한", "시·군 조례 / 농어촌정비법", "토지이용계획");
      var WN = D.waterNb || [], wseen = {}; WN = WN.filter(function (w) { if (wseen[w.jibun]) return false; wseen[w.jibun] = 1; return true; });
      V(G4, "f5", "배수 — 구거·하천·유지와 맞닿음", WN.length ? "주의(점용 확인)" : "수동확인필요", null,
        WN.length ? "맞닿은 " + WN.map(function (w) { return w.jibun + "(" + w.name + ")"; }).join(", ") + " — 이쪽으로 배수하면 구거·하천 점용허가 필요(관리 주체: 시·군 또는 한국농어촌공사)" : "맞닿은 구거·하천 필지 없음 — 빗물을 어디로 뺄지 배수 계획 필요(주변 논 물길을 막지 않게)", "농어촌정비법·하천법", "연속지적도 이웃 필지");
      var GC = D.guCheck;
      if (GC && GC.err) V(G4, "f6", "구거 — 물이 흐르는 구거인지(객관 지표)", "수동확인필요", null, "구거 자료 조회 실패(" + GC.err + ") — 위성사진·현장으로 확인", "국유재산법·농어촌정비법", "토지특성·토지소유정보");
      else if (GC && GC.length) {
        var gin = GC.filter(function (g) { return g.inSite; }), gout = GC.filter(function (g) { return !g.inSite; });
        var line = function (g) { var r = guScore(g); return "■ " + g.jibun + (g.inSite ? "(사업지 안" + (g.area ? " " + g.area.toLocaleString() + "㎡" : "") + ")" : "(바깥, " + (g.touchJ || []).join("·") + "와 맞닿음)") + (g.inSite ? " — 물길 가능성 " + r.lv + "(" + r.sc + "점): " : " — " + r.lv + ": ") + r.why.join(" · ") + " · 소유 " + r.own + " → " + r.act + ". " + r.how; };
        var hi = gin.filter(function (g) { return guScore(g).lv === "높음"; }).length;
        V(G4, "f6", "구거 — 물이 흐르는 구거인지(객관 지표)", gin.length ? (hi ? "주의(물길 " + hi + "곳 — 제외·관로)" : "주의(사업지 안 구거 " + gin.length + "곳)") : "주의(바깥 구거와 맞닿음)", null,
          gin.concat(gout).map(line).join(" ") + " ※ [추정 규칙] 이용상황 물길 +2/아님 −2 · 하천·유지 연결 +2, 구거 양쪽 +2·한쪽 +1·없음 −1 · 수치지형도(하천중심선·용수로)·하천망 표시 +3(건천 +1)/없음 −1 · 상류 집수면적 10ha↑ +2, 2~10ha +1, 0.5ha↓ −1(공개 표고 약 30m 기준) · 부지 안 저지대 +1 → 4점 이상 높음, 1~3 보통, 0 이하 낮음. 최종 판단은 위성사진·우기 현장 확인.", "국유재산법·농어촌정비법·공간정보관리법(지목)", "토지특성·토지소유정보·연속지적도·수치지형도·하천망·표고[추정]");
      }
    }
    var stA = 0; D.cells.forEach(function (c) { if (c.s !== null && c.s >= 15) stA += P[c.p].cellA; });
    var ordWarn = (!ordFind(P) && !(R.ordNone || {})[String((P[0] && P[0].pnu) || "").slice(0, 5)] && stA >= 100) ? { a: Math.round(stA) } : null;
    sum.terrainHigh = gIdx !== null && gIdx >= 1.5;
    sum.ordNone = !!ordNone0;
    sum.missing = miss.slice();
    if (D.adjacentPartial) sum.missing.push("인접 지적도");
    if (D.agriOK===false && crops.length) sum.missing.push("농업진흥지역도");
    return { ordWarn: ordWarn, rows: rows, per: per, tot: tot, sum: sum, rep: rep, flt: (FLT && fltJ.length) ? { a: Math.round(fltA), j: fltJ, pct: fltPct } : null };
  }
  function uniqA(a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }); }
  function area(P) { return P.reduce(function (s, p) { return s + p.area; }, 0); }
  function uniq(a) { var s = {}; return a.filter(function (x) { if (!x || s[x]) return false; s[x] = 1; return true; }); }


  /* ── 사업부지 경계(필지 일부만 쓰는 경우): 경계 안 칸·필지 부분만 남긴 새 자료를 돌려줌 ── */
  function siteView(D0, site) {
    var PC = window.polygonClipping; if (!PC) throw new Error("경계 계산 모듈(polygon-clipping)을 불러오지 못했습니다");
    var kx = D0.kx, ky = D0.ky, o = D0.B;
    function ar(r) { var s = 0; for (var i = 0; i < r.length - 1; i++) s += (r[i][0] - o[0]) * kx * (r[i + 1][1] - o[1]) * ky - (r[i + 1][0] - o[0]) * kx * (r[i][1] - o[1]) * ky; return Math.abs(s) / 2; }
    function cl(r) { var a = r[0], z = r[r.length - 1]; return a[0] === z[0] && a[1] === z[1] ? r : r.concat([a]); }
    var S = site.map(function (r) { return [cl(r)]; }), sb = site.map(function (r) { return { r: cl(r), b: bbox(r) }; });
    var map = {}, P2 = [];
    D0.P.forEach(function (p, i) {
      var g = 0, rs = [];
      p.rings.forEach(function (x) { g += ar(x.r); });
      var it = []; try { it = PC.intersection(p.rings.map(function (x) { return [cl(x.r)]; }), S); } catch (e) { it = []; }
      var a2 = 0; it.forEach(function (poly) { poly.forEach(function (r, k) { var A = ar(r); a2 += k ? -A : A; if (!k) rs.push({ r: r, b: bbox(r) }); }); });
      if (a2 < 1 || !rs.length) return;
      var q = Object.assign({}, p); q.rings = rs; q.areaFull = p.area; q.area = p.area * a2 / (g || 1); q.sitePart = a2 < g * 0.995;
      map[i] = P2.length; P2.push(q);
    });
    var cells = [];
    D0.cells.forEach(function (c) { if (map[c.p] === undefined) return; var q = [o[0] + (c.ix + 0.5) * D0.dlon, o[1] + (c.iy + 0.5) * D0.dlat];
      if (!sb.some(function (x) { return inB(q, x.b) && pip(q, x.r); })) return; var c2 = Object.assign({}, c); c2.p = map[c.p]; cells.push(c2); });
    P2.forEach(function (p, i) { var n = cells.filter(function (c) { return c.p === i; }).length; p.n = n; p.cellA = n ? p.area / n : 0; });
    // 경계 안에 칸이 하나도 없는 필지(아주 작은 조각)는 빼고 번호를 다시 맞춤
    var re = {}, P3 = []; P2.forEach(function (p, i) { if (p.n > 0) { re[i] = P3.length; P3.push(p); } });
    cells.forEach(function (c) { c.p = re[c.p]; }); P2 = P3;
    var ix = {}; Object.keys(map).forEach(function (i) { if (re[map[i]] !== undefined) ix[i] = re[map[i]]; });
    var D2 = Object.assign({}, D0); D2.P = P2;
    // 경계가 좁아지면 원래 접했던 길과 떨어질 수 있으므로 원자료로 재계산한다.
    var moved = D0.shift||{};
    D2.acc = D0.acc && D0.acc.source ? measureRoads(D0.acc.source,P2,moved.dx||0,moved.dy||0,kx,ky)
      : {ok:false,partial:true,list:[],lines:[]};
    // 부지 재지정은 원래 부지의 부분집합이다. 원부지 안 건물도 원자료에 포함되어 있다.
    var rawBuildings = Array.isArray(D0.houses) ? D0.houses : [];
    var outlines = rawBuildings.filter(function (h) { return h && Array.isArray(h.rings) && h.rings.length; });
    if (!Array.isArray(D0.houses) || outlines.length !== rawBuildings.length) D2.buildingPartial = true;
    D2.houses = Housing.measure(outlines, P2, D0.shift, kx, ky, R.houses.far);
    if (P2.length) D2.sgg = P2[0].pnu.slice(0, 5);
    if (D0.zgInfo) { D2.zgInfo = {}; Object.keys(D0.zgInfo).forEach(function (i) { if (ix[i] !== undefined) D2.zgInfo[ix[i]] = D0.zgInfo[i]; }); }
    if (Array.isArray(D0.roads)) D2.roads = D0.roads.map(function (r) { var t = (r.touch || []).filter(function (x) { return ix[x.i] !== undefined; }).map(function (x) { return Object.assign({}, x, { i: ix[x.i] }); }); return Object.assign({}, r, { touch: t }); }).filter(function (r) { return r.touch.length; });
    if (D0.forestNb) { D2.forestNb = {}; Object.keys(D0.forestNb).forEach(function (i) { if (ix[i] !== undefined) D2.forestNb[ix[i]] = D0.forestNb[i]; }); } D2.cells = cells; D2.site = { rings: site.map(cl), fullArea: D0.P.reduce(function (s, p) { return s + p.area; }, 0), area: P2.reduce(function (s, p) { return s + p.area; }, 0), dropped: D0.P.length - P2.length };
    return D2;
  }
  window.Screen = { housing: Housing, ordParse: ordParse, guScore: guScore, edgeFind: edgeFind, edgeParse: edgeParse, siteView: siteView, run: run, judge: judge, parseInput: parseInput, tm5186: tm5186, ecoFetch: ecoFetch, demPrep: demPrep, elev: elev, forestGrid: forestGrid };
})();

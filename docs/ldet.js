/* 상세 모듈 배치 잠금 — 남이 화면을 볼 때 모듈 배치가 바로 보이지 않게 하는 가림막(보안 장치 아님).
   코드는 이 브라우저에만 해시로 저장(localStorage ldet_h), 풀린 상태는 탭을 닫으면 다시 잠김(sessionStorage). */
(function () {
  var KH = "ldet_h", KO = "ldet_ok";
  function g(s, k) { try { return s.getItem(k); } catch (e) { return null; } }
  function p(s, k, v) { try { v == null ? s.removeItem(k) : s.setItem(k, v); } catch (e) {} }
  function sha(t) { return crypto.subtle.digest("SHA-256", new TextEncoder().encode("ldet:" + t)).then(function (b) { return Array.from(new Uint8Array(b)).map(function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }); }
  /* 브라우저 기본 prompt/alert/confirm 창이 막힌 환경(앱 내장 브라우저 등)이 있어 화면 안 입력 상자로 받음 */
  function ask(title, cb, pw) { var bg = document.createElement("div"); bg.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:99999;display:flex;align-items:center;justify-content:center";
    bg.innerHTML = "<form style='background:#fff;color:#111;padding:18px 20px;border-radius:10px;min-width:300px;font:14px sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.3)'><div style='font-weight:700;margin-bottom:10px'></div><input style='width:100%;box-sizing:border-box;padding:8px;font-size:15px;border:1px solid #bbb;border-radius:6px'><div class='m' style='color:#c0392b;min-height:18px;margin-top:6px;font-size:13px'></div><div style='text-align:right;margin-top:6px'><button type='button' style='margin-right:6px;padding:6px 12px'>취소</button><button type='submit' style='padding:6px 14px;background:#1f3f9e;color:#fff;border:0;border-radius:6px'>확인</button></div></form>";
    var f = bg.querySelector("form"), i = bg.querySelector("input"), m = bg.querySelector(".m"); bg.querySelector("div").textContent = title; i.type = pw === false ? "text" : "password";
    function close() { if (bg.parentNode) bg.parentNode.removeChild(bg); }
    bg.querySelector("button[type=button]").onclick = close; f.onsubmit = function (e) { e.preventDefault(); var r = cb(i.value, function (msg) { m.textContent = msg; i.select(); }); if (r !== false) close(); };
    document.body.appendChild(bg); setTimeout(function () { i.focus(); }, 30); }
  var hooks = [];
  function fire() { hooks.forEach(function (f) { try { f(); } catch (e) {} }); }
  window.LDET = {
    ok: function () { return g(sessionStorage, KO) === "1" && !!g(localStorage, KH); },
    onChange: function (f) { hooks.push(f); },
    lock: function () { p(sessionStorage, KO, null); fire(); },
    unlock: function () {
      var h = g(localStorage, KH);
      if (!h) {
        ask("상세 배치를 볼 때 쓸 코드를 새로 정해 주세요 (4자 이상, 이 브라우저에만 저장)", function (a0, err) { var a = (a0 || "").trim(); if (a.length < 4) { err("4자 이상으로 정해 주세요."); return false; }
          setTimeout(function () { ask("확인을 위해 한 번 더 입력해 주세요", function (b, err2) { if ((b || "").trim() !== a) { err2("두 번 입력한 코드가 다릅니다."); return false; }
            sha(a).then(function (x) { p(localStorage, KH, x); p(sessionStorage, KO, "1"); fire(); }); }); }, 0); });
        return;
      }
      ask("코드", function (c, err) { if (!c || !c.trim()) { err("코드를 넣어 주세요."); return false; } sha(c.trim()).then(function (x) { if (x === h) { p(sessionStorage, KO, "1"); fire(); var d = document.querySelector("form input"); var ov = d && d.closest("div[style*='position:fixed']"); if (ov) ov.parentNode.removeChild(ov); } else err("코드가 맞지 않습니다."); }); return false; });
    },
    reset: function () { ask("코드를 지우고 새로 정하려면 \"지움\"이라고 입력하세요", function (v, err) { if ((v || "").trim() !== "지움") { err("\"지움\"이라고 입력해야 지워집니다."); return false; } p(localStorage, KH, null); p(sessionStorage, KO, null); fire(); }, false); }
  };
  /* 다른 탭에서 잠그거나 풀면 따라가기는 하지 않음(탭마다 따로). Esc 가리기와 함께 잠금 */
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !e.repeat && window.LDET.ok()) window.LDET.lock(); });
})();

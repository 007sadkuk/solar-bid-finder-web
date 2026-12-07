# GitHub Actions에서 입지검토 엔진(Screen.run/judge, 공개 JS)을 헤드리스 브라우저로 돌려 결과·위성타일을 JSON으로 저장
import asyncio, json, os, math, sys
from playwright.async_api import async_playwright
URL = "https://007sadkuk.github.io/solar-bid-finder-web/screen.html"
ADDRS = [a.strip() for a in os.environ.get("ADDRS", "").split("|") if a.strip()]
OUT = os.environ.get("OUT", "out")
os.makedirs(OUT, exist_ok=True)
JS_RUN = r"""async (addrs)=>{
  const d=await Screen.run(addrs.join("\n"),()=>{});
  const J=Screen.judge(d,"",d.P.map(()=>""),{biz:"gen"});
  const S=J.sum, safe=JSON.parse(JSON.stringify(S,(k,v)=>typeof v==="function"?undefined:v));
  return {P:d.P.map(p=>({jibun:p.jibun,addr:p.addr,jimok:p.jimok,area:p.area,cellA:p.cellA,pnu:p.pnu,rings:p.rings.map(q=>q.r),ned:p.ned,use:p.lc&&p.lc.use})),
    miss:d.miss,B:d.B,dlon:d.dlon,dlat:d.dlat,nx:d.nx,ny:d.ny,kx:d.kx,ky:d.ky,shift:d.shift||{dx:0,dy:0},
    cells:d.cells.map(c=>[c.ix,c.iy,c.p,c.no||"",c.s,c.el,c.e,c.hz,c.cw||"",c.st||0]),
    houses:d.houses,ecoErr:d.eco&&d.eco.err||null,sum:safe,rows:J.rows.map(r=>({id:r.id,t:r.t,v:r.v,a:r.a,d:r.d}))};
}"""
JS_TILES = r"""async (spec)=>{ const key=BFGeo.getKey(); const out={};
  for(const t of spec.tiles){ try{ const r=await fetch("https://api.vworld.kr/req/wmts/1.0.0/"+key+"/Satellite/"+spec.z+"/"+t[1]+"/"+t[0]+".jpeg");
      if(!r.ok){out[t.join(",")]="ERR"+r.status;continue} const b=new Uint8Array(await r.arrayBuffer()); let s="";for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]); out[t.join(",")]=btoa(s);}catch(e){out[t.join(",")]="ERR "+e} }
  return out;}"""
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch()
        pg = await br.new_page(viewport={"width": 1200, "height": 900})
        logs = []
        pg.on("console", lambda m: logs.append(m.type + ": " + m.text[:300]))
        errs = []
        pg.on("pageerror", lambda e: errs.append("PAGEERR " + str(e)[:300]))
        reqf = []
        pg.on("requestfailed", lambda r: reqf.append(r.url[:120] + " " + (r.failure or "")))
        await pg.goto(URL, wait_until="networkidle", timeout=90000)
        await pg.wait_for_timeout(3000)
        print("PAGEERRS", errs[:10]); print("REQFAIL", reqf[:15])
        hosts = await pg.evaluate("""async ()=>{const o={};for(const u of ["https://www.vworld.kr/","https://api.vworld.kr/req/data?service=data&request=GetFeature&data=LP_PA_CBND_BUBUN&key=x&format=json","https://map.vworld.kr/","https://xdworld.vworld.kr/"]){try{const r=await fetch(u,{mode:"no-cors"});o[u]="ok "+r.type}catch(e){o[u]=String(e)}}return o}""")
        print("HOSTS", hosts)
        await pg.wait_for_function("!!(window.Screen && window.Screen.run && window.BFGeo)", timeout=60000)
        diag = await pg.evaluate("""async (a)=>{const o={};try{const f=await BFGeo.findParcel(a);o.find=JSON.stringify(f).slice(0,300)}catch(e){o.findErr=String(e&&e.message||e).slice(0,400)}
          try{const r=await fetch("https://api.vworld.kr/req/search?service=search&request=search&version=2.0&query="+encodeURIComponent(a)+"&type=address&category=parcel&format=json&key="+BFGeo.getKey());o.vw=r.status+" "+(await r.text()).slice(0,300)}catch(e){o.vwErr=String(e)}
          try{const r=await fetch("https://api.vworld.kr/req/search?service=search&request=search&version=2.0&query="+encodeURIComponent(a)+"&type=address&category=parcel&format=jsonp&callback=cb&key="+BFGeo.getKey());o.vwp=r.status+" "+(await r.text()).slice(0,200)}catch(e){o.vwpErr=String(e)}
          return o}""", ADDRS[0])
        print("DIAG", json.dumps(diag, ensure_ascii=False))
        open(f"{OUT}/diag.json", "w").write(json.dumps(diag, ensure_ascii=False))
        try:
            res = await pg.evaluate(JS_RUN, ADDRS)
        except Exception as e:
            open(f"{OUT}/console.txt", "w").write("\n".join(logs)); print("CONSOLE", "\n".join(logs[-30:])); raise
        json.dump(res, open(f"{OUT}/result.json", "w"), ensure_ascii=False)
        # 위성 타일(z19) — 필지 범위 + 여유 60m
        lo = [v[0] for P in res["P"] for r in P["rings"] for v in r]; la = [v[1] for P in res["P"] for r in P["rings"] for v in r]
        sh = res["shift"]; z = 19; pad = 60
        def tx(lon): return (lon + 180) / 360 * 2 ** z
        def ty(lat): r = math.radians(lat); return (1 - math.log(math.tan(r) + 1 / math.cos(r)) / math.pi) / 2 * 2 ** z
        lo0 = min(lo) + sh["dx"] - pad / res["kx"]; lo1 = max(lo) + sh["dx"] + pad / res["kx"]
        la0 = min(la) + sh["dy"] - pad / res["ky"]; la1 = max(la) + sh["dy"] + pad / res["ky"]
        tiles = [[x, y] for x in range(int(tx(lo0)), int(tx(lo1)) + 1) for y in range(int(ty(la1)), int(ty(la0)) + 1)]
        print("tiles", len(tiles))
        tl = await pg.evaluate(JS_TILES, {"z": z, "tiles": tiles[:400]})
        json.dump({"z": z, "tiles": tl}, open(f"{OUT}/tiles.json", "w"))
        open(f"{OUT}/console.txt", "w").write("\n".join(logs))
        s = res["sum"]; print("verdict", s.get("verdict"), "ok", s.get("ok"), "total", s.get("total"), "eco", res["ecoErr"], "miss", res["miss"])
        await br.close()
asyncio.run(main())

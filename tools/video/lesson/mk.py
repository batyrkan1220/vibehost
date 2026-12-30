import re,json,sys
l=sys.argv[1]; R="/home/claude/vibehost/"; c=open(R+"tools/video/connect.html").read()
fonts="".join(re.findall(r"@font-face\{.*?\}",c)).replace("../../public/","file://"+R+"public/").replace("U+0490-0491,","U+0490-0491,U+04B0-04B1,").replace("U+0460-052F","U+0460-048F,U+0492-04AF,U+04B2-052F")
lg=re.search(r'<symbol id="lg".*?</symbol>',c,re.S)[0]; d=json.load(open(l+".d.json")); d["partial"]=not any(w[0]==10 for w in d["words"])
open(l+".html","w").write(f'<!doctype html><html lang="{l}"><meta charset="utf-8"><style>{fonts}{open("css.css").read()}</style><body><svg width="0" height="0" style="position:absolute">{lg}</svg><div id="bars"></div><div id="ttl"></div><div id="st"></div><div id="sub"></div><div id="rip"></div><div id="dot"></div><script>const L="{l}",DATA={json.dumps(d,ensure_ascii=False)};\n{open("sc.js").read()}\n{open("eng.js").read()}</script>')

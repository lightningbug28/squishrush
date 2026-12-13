"""Pacing map from a run folder's telemetry: first +/s, each new squishy, longest stretch with no new squishy / no rate jump."""
import json, sys, glob
def num(s):
    s = str(s).replace(",", "").replace("/s", "").strip()
    m = {"K":1e3,"M":1e6,"B":1e9,"T":1e12}
    try: return float(s[:-1])*m[s[-1]] if s and s[-1] in m else float(s)
    except: return 0
for pat in sys.argv[1:]:
    for d in sorted(glob.glob(f"playtest/runs/*{pat}")):
        S=[json.loads(l) for l in open(d+"/telemetry.jsonl") if '"sample"' in l]
        first=next((x["t"] for x in S if num(x["rate"])>0),None)
        owned=[]; last=1; rates=[]; lr=0
        for x in S:
            if x["owned"]>last: owned.append((x["t"],x["owned"])); last=x["owned"]
            r=num(x["rate"])
            if r>lr*1.5 and r>0: rates.append((x["t"],r)); lr=r
        ts=[0]+[t for t,_ in owned]+[S[-1]["t"]]
        gap=max(b-a for a,b in zip(ts,ts[1:]))
        end=S[-1]
        print(d.split("/")[-1], "dur",end["t"],"first+/s",first,"owned@",owned,"longest no-new-squishy",round(gap),"final coins",round(end["coins"]),"rate",end["rate"],"rate-jumps",len(rates), "view",end["vw"],end["vh"])

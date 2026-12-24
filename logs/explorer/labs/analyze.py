"""Summarize the nine-lab differential probe without requiring a browser."""
from collections import Counter, defaultdict
import json
from pathlib import Path

root = Path(__file__).resolve().parent
rows=[json.loads(line) for line in (root/'cases.jsonl').read_text().splitlines()]
rec={(x['mode'], x['slug'], x['build']):x for x in rows}
different=lambda x,y:abs(x-y)>1e-6
modes = dict.fromkeys(x['mode'] for x in rows)
slugs = dict.fromkeys(x['slug'] for x in rows)
for mode in modes:
    print(mode)
    sums=Counter()
    print('Lab           states markers hidden   base/test  bare/test   fix/test   CSS/attr  Δdepth  Δlines  Δarrows  badWire   maxΔpx')
    for slug in slugs:
        if any((mode,slug,k) not in rec for k in ('base','swap','fix')):continue
        rr=[rec[(mode,slug,k)] for k in ('base','swap','fix')]
        c=Counter()
        delta=0
        hidden=Counter()
        for row in rr:
            for msg in row['messages']:
                if 'GPU stall' not in msg: print(slug,row['build'],msg)
        for state, v in rr[0]['states'].items():
            st=[r['states'][state] for r in rr]
            assert all(record['mode']==mode and not record['preview'] for record in st)
            c['states']+=1
            for ii,d in enumerate(zip(*(q['angles'] for q in st),strict=True)):
                b,s,f=d
                for r in d:
                    assert abs(b['az']-r['az'])<1e-6 and abs(b['el']-r['el'])<1e-6
                    c['badWire']+=sum((bool(w) and n>0)!=(mode=='cpu') for w,n in r['wire'])
                    c['badHead']+=sum(different(alpha,.45 if h else 1) for h,alpha,px in r['arrows'])
                c['hiddenLines']+=sum(h>0 for _,h in f['lines'])
                c['hiddenArrows']+=sum(h for h,_,_ in f['arrows'])
                c['diffLines']+=sum(any(different(x,y) for x,y in zip(l1,l2,strict=True)) for l1,l2 in zip(b['lines'],f['lines'],strict=True))
                c['diffArrows']+=sum(any(different(x,y) for x,y in zip(a1,a2,strict=True)) for a1,a2 in zip(b['arrows'],f['arrows'],strict=True))
                for jj,pts in enumerate(zip(*(q['pts'] for q in d),strict=True)):
                    old,swap,fix=pts
                    c['markers']+=1
                    c['hidden']+=fix['test']
                    c['depthDiff']+=old['test']!=fix['test']
                    c['bareFixDepthDiff']+=swap['test']!=fix['test']
                    c['labelDiff']+=old['label']!=fix['label']
                    c['xyzDiff']+=old['xyz']!=fix['xyz']
                    c['missingBare']+=swap['getter'] is None
                    c['missingFix']+=fix['getter'] is None
                    c['bareFades']+=different(swap['fill'],1)
                    c['pinnedInconsistent']+=old['getter']!=old['test']
                    c['fixInconsistent']+=fix['getter']!=fix['test']
                    c['faded']+=not different(fix['fill'],.45)
                    delta=max(delta,*(abs(i-j) for i,j in zip(old['xy'],fix['xy'],strict=True)))
                    if fix['test']:hidden[(state,fix['name'] or str(jj))]+=1
                    for k,p in zip(['base','swap','fix'],pts):
                        target=.45 if p['test'] else 1
                        c[k]+=different(p['fill'],target) or different(p['stroke'],target)
                        c['css']+=different(p['cssFill'],p['fill']) or different(p['cssStroke'],p['stroke'])
        sums.update(c)
        print(f"{slug:13s} {c['states']:6} {c['markers']:7} {c['hidden']:6} {c['base']:11} {c['swap']:10} {c['fix']:10} {c['css']:10} {c['depthDiff']:7} {c['diffLines']:7} {c['diffArrows']:8} {c['badWire']:8} {delta:8.6g}")
        print(' '*14+' '.join([f'{state}:{name}={x}/12' for (state,name),x in hidden.items()]))
    print(dict(sums))
print('Warnings and errors',Counter(m.split(']')[-1] for r in rows for m in r['messages']))

"""Check a complete run of the lab marker probe and summarize the observations."""
from collections import Counter
from pathlib import Path
import csv, json

root=Path(__file__).resolve().parent
data=[json.loads(line) for line in (root/'cases.jsonl').read_text().splitlines()]
assert len(data)==54
modes=['webgl2','cpu']
builds=['base','swap','fix']
states={'pendulums':2,'valley':2,'bifurcation':2,'springs':3,'flood':3,'waves':2,'scan':3,'knot':2,'railway':3}
records={(r['mode'],r['slug'],r['build']):r for r in data}
rows=[]
diff=lambda x,y:abs(x-y)>1e-6
def match(a,b):
    assert len(a)==len(b)
    return all(not diff(i,j) for i,j in zip(a,b))
for mode in modes:
    for slug,nstates in states.items():
        c=Counter()
        rr=[records[mode,slug,k] for k in builds]
        screens=[]
        for r in rr:
            assert not r['messages'],r['messages']
            assert len(r['states'])==nstates
            assert r['api']==(['undefined','object',1] if r['build']=='base' else ['function','undefined',1])
        for state in rr[0]['states']:
            sets=[r['states'][state] for r in rr]
            for s in sets:
                assert s['mode']==mode and not s['preview'] and len(s['angles'])==12
                assert s['occluders']==sets[0]['occluders']
            for views in zip(*(s['angles'] for s in sets),strict=True):
                old,bare,fix=views
                c['poses']+=1
                c['surface_samples']+=len(old['wire'])
                c['line_samples']+=len(old['lines'])
                c['lines_with_hidden_runs']+=sum(h>0 for _,h in old['lines'])
                c['arrow_samples']+=len(old['arrows'])
                c['hidden_heads']+=sum(h for h,_,_ in old['arrows'])
                for v in views:
                    assert old['axes']==v['axes']
                    assert match((old['az'],old['el']),(v['az'],v['el']))
                    assert len(old['wire'])==len(v['wire'])
                    assert all((bool(on) and size>0)==(mode=='cpu') for on,size in v['wire'])
                    assert all(not diff(op,.45 if h else 1) for h,op,_ in v['arrows'])
                    for key in ('lines','arrows'):
                        c['different_'+key]+=sum(not match(l1,l2) for l1,l2 in zip(old[key],v[key],strict=True))
                for p,q,f in zip(*(v['pts'] for v in views),strict=True):
                    c['markers']+=1
                    c['hidden']+=p['test']
                    c['labelled']+=bool(p['label'])
                    assert p['xyz']==q['xyz']==f['xyz']
                    assert p['label']==q['label']==f['label']
                    assert p['test']==q['test']==f['test']
                    assert p['test']==p['getter']==f['getter']
                    assert q['getter'] is None
                    for k,m in zip(builds,(p,q,f)):
                        screens.extend(abs(i-j) for i,j in zip(p['xy'],m['xy'],strict=True))
                        assert match([m['fill'],m['stroke']],[m['cssFill'],m['cssStroke']])
                        assert m['alpha']==1
                        c[k+'_wrong']+=not match([m['fill'],m['stroke']],[.45 if m['test'] else 1]*2)
                        if k=='swap':assert match([m['fill'],m['stroke']],[1,1])
        assert not c['base_wrong'] and not c['fix_wrong'] and c['swap_wrong']==c['hidden']
        rows.append({'mode':mode,'lab':slug,'states':nstates,**dict(c),'max_position_difference_px':max(screens,default=0)})
    print(mode,dict(sum((Counter({k:v for k,v in row.items() if isinstance(v,int)}) for row in rows if row['mode']==mode),Counter())))
with (root/'per-lab.csv').open('w',newline='') as stream:
    w=csv.DictWriter(stream,fieldnames=rows[0].keys())
    w.writeheader()
    w.writerows(rows)

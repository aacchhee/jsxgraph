"""Run behind the shared browser lock. Local loopback only, with edits made solely in memory."""
import collections, hashlib, json, math, mimetypes, os, re, threading, time
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlparse, unquote
from playwright.sync_api import sync_playwright

out = Path(__file__).resolve().parent
site = Path(os.environ['CTM_SITE']).resolve()
port = Path(os.environ['GL3D_DISTRIB']).resolve()
origin = None
digest = lambda b:hashlib.sha256(b).hexdigest()
manifest = json.loads((site/'build.json').read_text())
assert manifest['jsxgraph']=='1f187ac6ceee1ee15d54c056517ce27c8bccfef8'
for group, folder in [('runtime','distrib'),('standalone','distrib'),('labs','labs')]:
    assert all(digest((site/folder/name).read_bytes())==sha for name,sha in manifest[group].items())
new = {name:(port/name).read_bytes() for name in ['jsxgraphcore.js', 'jsxgraph-gl3d.js']}
assert digest(new['jsxgraphcore.js'])=='a38b1edc14f6624ddf261490421ad185ebff18559bb6d8788e22dca838ce3473'
assert digest(new['jsxgraph-gl3d.js'])=='5e492659e8e052d9062bdb45b727c7460aa9f91516c343dd14d7a99440acd64a'
view_src = (site/'labs/view.js').read_text()
patched = view_src
for before, after in [
    ("view.create('point3d', [() => scene.points[i].xyz.slice()], {", "GL3D.occlude(view.create('point3d', [() => scene.points[i].xyz.slice()], {"),
    ("                    occlusion,\n                    label:", "                    label:"),
    ('size: size ?? 5\n                }));', 'size: size ?? 5\n                }), occlusion));')
]:
    assert patched.count(before)==1
    patched=patched.replace(before,after)
labs = ['pendulums','valley','bifurcation','springs','flood','waves','scan','knot','railway']
poses = [[.37+i*math.pi/3,e] for e in [.24,-.24] for i in range(6)]
states={
    'pendulums':[('tips',{'t':4.5})],
    'valley':[('sweep',{'t':12})],
    'bifurcation':[('hold',{'t':1})],
    'springs':[('mechanism',{'measure':True, 'force':1}),('response',{'b':2,'omega':1.41})],
    'flood':[('bottoms',{'measure':True,'t':0}),('mark',{'map':True,'t':.9})],
    'waves':[('trough',{'t':.5})],
    'scan':[('solid',{'measure':True, 'display':'solid','t':2.5}), ('tip',{'t':3})],
    'knot':[('guide',{'t':50})],
    'railway':[('return',{'t':1}), ('ring',{'measure':True,'ribbon':'ring','t':1})],
}
setstate="""state => {
    for (const [key,val] of Object.entries(state)) {
        if (key==='measure') { document.querySelector('.lab-measure').click();continue; }
        const el=document.querySelector(key==='t'?'.lab-clock input[type=range]':'#lab-'+key);
        if (!el) throw Error('No control '+key);
        el.value = String(val);
        el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input', {bubbles:true}));
    }
}"""
sample="""async poses=>{
    const board = Object.values(JXG.boards)[0];
    const view = board.objectsList.find(e=>e.elType==='view3d'), layer=view.glLayer();
    const kind = type => board.objectsList.filter(e=>e.elType===type);
    const points=kind('point3d').filter(e=>typeof e.F==='function' && e.element2D?.visPropCalc.visible);
    const arrows=kind('arrow3d'), lines=kind('polyline3d').filter(e=>!arrows.some(a=>a.shaft===e));
    const angles=[];
    for (const [az,el] of poses) {
            view.setView(az, el<0?2*Math.PI+el:el);
            // The renderer defers most SVG writes by 1 ms and animates opacity.
            // Wait for attribute writes, then advance any finite CSS transitions to their targets.
            await new Promise(resolve=>setTimeout(resolve,10));
            for(const a of board.renderer.svgRoot.getAnimations({subtree:true})) {
                if (a instanceof CSSTransition && a.playState==='running') a.finish();
            }
            angles.push({
                az:view.angles.az,el:view.angles.el,
                pts:points.map(p=>{
                    const node=p.element2D.rendNode, css=getComputedStyle(node);
                    const label=p.element2D.label?.rendNode;
                    return {
                        name:p.name, xyz:p.coords.slice(1), xy:p.element2D.coords.scrCoords.slice(1),
                        test:view.isOccluded(p,{bias:.001}), getter:p.occluded??null,
                        fill:+node.getAttribute('fill-opacity'),stroke:+node.getAttribute('stroke-opacity'),cssFill:+css.fillOpacity,cssStroke:+css.strokeOpacity,alpha:+css.opacity,
                        label:label?{text:label.textContent,fill:+getComputedStyle(label).fillOpacity}:null
                    };
                }),
                lines:lines.map(l=>[l.occlusionStats?.visible,l.occlusionStats?.hidden]),
                arrows:arrows.map(a=>[a.tipOccluded(),+a.head.rendNode.getAttribute('fill-opacity'),a.shaft.occlusionStats?.hidden]),
                wire:kind('glsurface3d').map(e=>[e._wireOn, e.element2D.rendNode.getAttribute('d')?.length||0]),
                axes:board.renderer.svgRoot.querySelectorAll('text').length
            });
        }
    return {mode:layer.mode,occluders:layer.occluders().length,preview:layer.previewDepth,angles};
}"""

class SiteHandler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*args):
        pass
    def do_GET(self):
        rel=unquote(urlparse(self.path).path).lstrip('/')
        build,_,f=rel.partition('/')
        src=(site/f).resolve()
        if not src.is_relative_to(site) or not src.is_file() or build not in ('base','swap','fix'):
            data=b''
            code=204 if rel.endswith('favicon.ico') else 404
        else:
            data=src.read_bytes()
            code=200
            if build!='base':
                if f=='distrib/jsxgraphcore.js': data=new['jsxgraphcore.js']
                if f=='distrib/jsxgraph-surface.js': data=new['jsxgraph-gl3d.js']
                if build=='fix' and f=='labs/view.js': data=patched.encode()
        self.send_response(code)
        self.send_header('Content-Type',mimetypes.guess_type(f)[0] or 'application/octet-stream')
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)

def probe(browser, slug, build, mode):
    page=browser.new_page(viewport={'width':1280,'height':900},device_scale_factor=1,service_workers='block')
    page.set_default_timeout(8000)
    rec={'slug':slug,'build':build,'mode':mode,'messages':[],'states':{}}
    page.route(re.compile('^(?!'+re.escape(origin)+'/)'),lambda r:r.abort())
    page.on('console',lambda m:rec['messages'].append(m.type+' '+m.text) if m.type in ('warning','error') else None)
    page.on('pageerror',lambda e:rec['messages'].append('exception '+str(e)))
    if mode=='cpu':
        page.add_init_script("""{const g=HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext=function(kind,...args){return /webgl/i.test(kind)?null:g.call(this,kind,...args)};}""")
    try:
        page.goto(f'{origin}/{build}/lab-{slug}.html')
        page.wait_for_selector('#lab[data-ready=true]')
        page.evaluate('document.fonts.ready')
        page.locator('.lab-board').scroll_into_view_if_needed()
        page.wait_for_function("""()=>['webgl2','webgl1','cpu'].includes(Object.values(JXG.boards)[0].objectsList.find(e=>e.elType==='view3d').glLayer().mode)""")
        rec['api']=page.evaluate("()=>[typeof JXG.registerView3DExtension,typeof window.SurfaceExplorer,Object.keys(JXG.boards).length]")
        for name,actions in [('opening',{}),*states[slug]]:
            if actions.get('map'):
                svg=page.locator('.lab-graphic svg')
                svg.scroll_into_view_if_needed()
                xy=svg.evaluate('svg=>{const t=new DOMPoint(150,114).matrixTransform(svg.getScreenCTM());return [t.x,t.y]}')
                page.mouse.click(*xy)
            page.evaluate(setstate,{k:v for k,v in actions.items() if k!='map'})
            page.locator('.lab-board').scroll_into_view_if_needed()
            page.wait_for_function("""()=>!Object.values(JXG.boards)[0].objectsList.find(e=>e.elType==='view3d').glLayer().previewDepth""")
            rec['states'][name]=page.evaluate(sample,poses)
    except Exception as e:
        rec['messages'].append('probe '+str(e))
    finally:
        page.close()
    return rec

def summary(rec):
    a=[a for v in rec['states'].values() for a in v['angles']]
    pts=[p for d in a for p in d['pts']]
    expect=lambda p:.45 if p['test'] else 1
    bad=lambda p:abs(p['fill']-expect(p))>1e-6 or abs(p['stroke']-expect(p))>1e-6
    return dict(count=len(pts), hidden=sum(p['test'] for p in pts),faded=sum(abs(p['fill']-.45)<1e-6 for p in pts),
        cssMismatch=sum(abs(p['cssFill']-p['fill'])>1e-6 or abs(p['cssStroke']-p['stroke'])>1e-6 for p in pts),
        noGetter=sum(p['getter']==None for p in pts), mismatch=sum(bad(p) for p in pts),
        hiddenLines=sum(h>0 for d in a for _,h in d['lines']),
        hiddenHeads=sum(h for d in a for h,_,_ in d['arrows']),
        badHeads=sum(abs(op-(.45 if h else 1))>1e-6 for d in a for h,op,_ in d['arrows']),
        badWire=sum((bool(w) and n>0)!=(rec['mode']=='cpu') for d in a for w,n in d['wire']),
        modeErrors=sum(v['mode']!=rec['mode'] for v in rec['states'].values()),
        other=sum('GPU stall' not in m for m in rec['messages']))

def main():
    global origin
    server=ThreadingHTTPServer(('127.0.0.1',0),SiteHandler)
    threading.Thread(target=server.serve_forever,daemon=True).start()
    origin=f'http://127.0.0.1:{server.server_port}'
    data=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ['CHROMIUM'], args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        print('chromium',browser.version,flush=True)
        with (out/'cases.jsonl').open('w') as stream:
            for mode in ['webgl2','cpu']:
                for slug in labs:
                    for build in ['base','swap','fix']:
                        start=time.monotonic()
                        rec=probe(browser,slug,build,mode)
                        print(json.dumps(rec,separators=(',',':')),file=stream,flush=True)
                        data.append(rec)
                        msgs=[m for m in rec['messages'] if 'GPU stall' not in m]
                        print(mode, slug, build, round(time.monotonic()-start,2), summary(rec), list(set(msgs))[:3],flush=True)
                        if len(rec['states'])!=1+len(states[slug]): print('ERROR',mode,slug,build,flush=True)
        browser.close()
    server.shutdown()
    server.server_close()
    result=[dict(mode=r['mode'],slug=r['slug'],build=r['build'],**summary(r)) for r in data]
    (out/'summary.json').write_text(json.dumps(result,indent=2)+'\n')
    for mode in ['webgl2','cpu']:
        for build in ['base','swap','fix']:
            print(mode,build,sum((collections.Counter(summary(r)) for r in data if r['mode']==mode and r['build']==build),collections.Counter()))
if __name__=='__main__': main()

"""Native View3D vs glsurface3d: build, frame and pick times in headless Chromium.

The native part reproduces the initial experiment: core functiongraph3d (SVG faces, 40×40) on a
view3d, rotated through its az slider, and picked with projectScreenCoords. The glsurface3d part
draws the same function with the WebGL layer of distrib/jsxgraph-gl3d.js (createSurfaceView in the
explorer layout) at several resolutions and measures:

  build   creating the element and the first board.update (mesh, upload, first frame)
  frame   one camera step: setView + board.update (GL draw + occlusion state), median and p95
  pick    view.pick at the screen positions of known surface points that are visible
          (isOccluded false) and not grazing after the rotation, with the largest uv error,
          which must be <= 1e-3 (fix h; the script fails otherwise)

Run from the repository root after `make surface`:
    python3 extensions/surface/bench/native.py
CHROMIUM may name the browser executable (default: /opt/pw-browsers/chromium or
/usr/bin/chromium when present, else Playwright's own); WebGL goes through SwiftShader as in the tests.
"""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
DISTRIB = ROOT / 'distrib'
ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']

NATIVE = """async()=>{
  const b=JXG.JSXGraph.initBoard('graph',{boundingbox:[-5,5,5,-5],axis:false});
  const d=[-2,2], v=b.create('view3d',[[-3,-3],[6,6],[d,d,d]],{});
  let start=performance.now();
  const f=v.create('functiongraph3d',[(x,y)=>7*x*y/Math.exp(x*x+y*y),d,d],
      {type:'colormap',tiling:'triangle',stepsU:40,stepsV:40,fillColor:'#119999'});
  b.update();
  const build=performance.now()-start, frames=[];
  for(let i=0;i<8;i++){
    await new Promise(requestAnimationFrame);
    start=performance.now();
    v.az_slide.setValue(1+i/20);
    b.update();
    frames.push(performance.now()-start);
  }
  const screen=v.project3DTo2D([1,0,0,0]).slice(1);
  const picks=[[0,0],[.7,.7],[-.7,-.7],[-.5,.5],[.5,-.5]].map(seed=>{
      const t=performance.now(), p=f.projectScreenCoords(screen,seed), ms=performance.now()-t;
      const q=v.project3DTo2D(p);
      return {ms,error:Math.hypot(q[1]-screen[0],q[2]-screen[1])};
  });
  const out={build,frames,picks,elements:document.querySelectorAll('svg *').length,
    webgl:!!document.createElement('canvas').getContext('webgl2')};
  JXG.JSXGraph.freeBoard(b);
  return out;
}"""

GL = """async(resolutions)=>{
  const G=JXG.GL3D, F=(x,y)=>7*x*y/Math.exp(x*x+y*y), out=[];
  const stat=(a)=>{const s=a.slice().sort((x,y)=>x-y);return {median:s[s.length>>1],p95:s[Math.min(s.length-1,Math.floor(s.length*.95))]};};
  for(const n of resolutions){
    const div=document.getElementById('graph'), W=div.clientWidth, H=div.clientHeight, s=Math.min(W/3.31,H/3.05);
    const b=JXG.JSXGraph.initBoard(div,{boundingbox:[-W/2/s,H/2/s,W/2/s,-H/2/s],axis:false,showNavigation:false,showCopyright:false});
    const v=G.createSurfaceView(b,{box3D:[[-2,2],[-2,2],[-1.3,1.3]],boxAspect:[1,1,0.74]});
    const layer=v.glLayer();
    const t0=performance.now();
    while(layer.mode==='pending'&&performance.now()-t0<5000) await new Promise(requestAnimationFrame);
    let start=performance.now();
    const S=v.create('glsurface3d',[F,[-2,2],[-2,2]],{resolution:n});
    b.update();
    const build=performance.now()-start, frames=[];
    for(let i=0;i<30;i++){
      await new Promise(requestAnimationFrame);
      start=performance.now();
      b._change3DView=false;
      v.setView((v.angles.az+0.02)%(2*Math.PI),v.angles.el);
      frames.push(performance.now()-start);
    }
    await new Promise(requestAnimationFrame);
    // Fix h: pick only at targets that are visible after the rotation (isOccluded false); the
    // old fixed target (1, 0.5) ends up occluded or grazing, where the front sheet is the answer.
    // Grazing targets (the surface seen almost edge-on: the screen images of the x and y
    // directions nearly parallel) pin uv down only to the pixel, so they are skipped as well.
    const scrOf=(p)=>{const q=v.project3DTo2D(p);return [q[1]/q[0]*b.unitX,-q[2]/q[0]*b.unitY];};
    const facing=([x,y])=>{const h=1e-4,c=scrOf([x,y,F(x,y)]),a=scrOf([x+h,y,F(x+h,y)]),d=scrOf([x,y+h,F(x,y+h)]);
      const ux=a[0]-c[0],uy=a[1]-c[1],vx=d[0]-c[0],vy=d[1]-c[1];
      return Math.abs(ux*vy-uy*vx)/(Math.hypot(ux,uy)*Math.hypot(vx,vy));};
    const candidates=[[1,0.5],[0,0],[0.7,0.7],[-0.5,0.5],[0.5,-0.5],[-1.2,0.3],[1.5,-1.5],[-0.7,-0.7],[0.3,1.2],[-1.5,1]];
    const targets=candidates.filter((c)=>facing(c)>=0.25).map(([x,y])=>[x,y,F(x,y)])
      .filter((p)=>!v.isOccluded(p,{on:S,uv:[p[0],p[1]]})).slice(0,5);
    const picks=[];
    for(let i=0;i<10;i++){
      const p=targets[i%targets.length], q=v.project3DTo2D(p);
      const scr=[b.origin.scrCoords[1]+q[1]/q[0]*b.unitX,b.origin.scrCoords[2]-q[2]/q[0]*b.unitY];
      if(i%2) v.setView(v.angles.az,v.angles.el); // alternate: cached buffer and a fresh readback
      start=performance.now();
      const hit=v.pick(scr,{element:S});
      picks.push({ms:performance.now()-start,error:hit?Math.max(Math.abs(hit.uv[0]-p[0]),Math.abs(hit.uv[1]-p[1])):null});
    }
    out.push({resolution:n,mode:layer.mode,vertices:S.mesh().positions.length/3,build,frame:stat(frames),
      pick:{...stat(picks.map(x=>x.ms)),targets:targets.length,skipped:candidates.length-targets.length,uvError:Math.max(...picks.map(x=>x.error??Infinity))}});
    JXG.JSXGraph.freeBoard(b);
  }
  return out;
}"""

with sync_playwright() as pw:
    executable = os.environ.get('CHROMIUM') or next(
        (c for c in ('/opt/pw-browsers/chromium', '/usr/bin/chromium') if os.path.exists(c)), None)
    browser = pw.chromium.launch(args=ARGS, **({'executable_path': executable} if executable else {}))
    page = browser.new_page()
    page.set_content('<div id="graph" style="width:460px;height:460px;position:relative"></div>')
    page.add_script_tag(path=DISTRIB / 'jsxgraphcore.js')
    print('native View3D (functiongraph3d 40×40, SVG):')
    print(json.dumps(page.evaluate(NATIVE), indent=1))
    page.add_script_tag(path=DISTRIB / 'jsxgraph-gl3d.js')
    print('glsurface3d (WebGL layer):')
    results = page.evaluate(GL, [40, 96, 250])
    print(json.dumps(results, indent=1))
    for r in results:
        assert r['pick']['targets'] >= 3, 'too few visible pick targets: %r' % r
        assert r['pick']['uvError'] <= 1e-3, 'pick uv error %g > 1e-3 at resolution %d' % (r['pick']['uvError'], r['resolution'])
    print('pick uv error <= 1e-3 at every resolution')
    browser.close()

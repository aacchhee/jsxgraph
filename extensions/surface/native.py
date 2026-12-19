from playwright.sync_api import sync_playwright
from pathlib import Path

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium', args=['--no-sandbox'])
    page = browser.new_page()
    page.set_content('<div id="graph" style="width:460px;height:460px"></div>')
    page.add_script_tag(path=Path(__file__).resolve().parents[2]/'distrib/jsxgraphcore.js')
    print(page.evaluate("""async()=>{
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
          const p=f.projectScreenCoords(screen,seed);
          const q=v.project3DTo2D(p);
          return {p,error:Math.hypot(q[1]-screen[0],q[2]-screen[1])};
      });
      return {build,frames,picks,elements:document.querySelectorAll('svg *').length,
        screenPick:typeof f.projectScreenCoords,webgl:!!document.createElement('canvas').getContext('webgl2')};
    }"""))
    browser.close()

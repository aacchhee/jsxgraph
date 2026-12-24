'use strict';
// NODE_PATH=<playwright module dir> CHROMIUM=<browser> node probe.cjs [bundle-dir] [rendered-site]
// All network requests are fulfilled from disk or blocked. No server, file writes or live requests.
const fs = require('node:fs');
const path = require('node:path');
const {createHash} = require('node:crypto');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const site = path.resolve(process.argv[3] || process.env.SITE || '_site');
const bundles = path.resolve(process.argv[2] || path.join(site, 'distrib'));
const base = 'http://127.0.0.1';
const manifest = JSON.parse(fs.readFileSync(path.join(site,'build.json')));
const pages = {
  index: ['explorer'], question: ['horizontal'], lessons: ['road','slope','saddle','plane','level'],
  optimize: ['critical','lagrange'], plot3d: ['plot3d','parametric'],
  gallery: ['mobius','intersect','vectors','wave','coordinates','planes','frenet'],
  signals: ['clock','circuit']
};
const counts = {plot3d:3,parametric:5,mobius:4,intersect:4,vectors:7,wave:2,coordinates:4,planes:5,frenet:2};
const source = new Map(['jsxgraphcore.js','jsxgraph-surface.js','jsxgraph-time.js','jsxgraph.css','explorer.css'].map(name =>
  [name,fs.readFileSync(name==='explorer.css' && !fs.existsSync(path.join(bundles,name)) ? path.join(bundles,'../extensions/surface',name) : path.join(bundles,name))]));
const hashes = Object.fromEntries([...source].map(([name,body]) =>
  [name, createHash('sha256').update(body).digest('hex')]));
const noGL = process.env.PROBE_NOGL === '1';
const result = {renderedWith: [manifest.jsxgraph,manifest['jsxgraph-quarto']], hashes, noGL, pages:[]};
const clean = e => String(e?.message || e).replace(/data:[^\s]+/g,'data:…').replace(/blob:[^\s]+/g,'blob:…').slice(0,320);
const twoFrames = frame => frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
async function ask(host) {
  return host.evaluate(el => new Promise((resolve,reject) => {
    const protocol='jsxgraph-quarto-assessment', requestId='local-probe', assessmentId=el.id;
    const receive = ({source,data}) => {
      if(source!==el.contentWindow || data?.type!=='response' || data.protocol!==protocol ||
          data.version!==1 || data.requestId!==requestId || data.assessmentId!==assessmentId) return;
      clearTimeout(timer);
      removeEventListener('message', receive);
      resolve(data.payload);
    };
    const timer = setTimeout(() => {removeEventListener('message',receive);reject(Error('No answer from assessment bridge'));},5000);
    addEventListener('message',receive);
    el.contentWindow.postMessage({protocol, requestId, assessmentId, version:1, type:'request'},'*');
  }));
}
function snapshot({id, iframe, module}) {
  const root= document.getElementById(iframe?'lesson':id);
  const f=iframe ? (typeof figure!=='undefined' ? figure : null) : root?.figure;
  const alert=(root?.matches('[role=alert]') ? root : root?.querySelector('.sx-error,[role=alert]'))?.textContent?.trim();
  if(alert) throw Error(alert.slice(0,150));
  if(!f) throw Error('No figure');
  if(module==='time') return {mode:'2d',plots:root.querySelectorAll('.sx-board svg').length,
    output:root.querySelector('.sx-controls > output')?.value};
  const i=f.inspect(), cam=f.camera(), s=f.shareState();
  const v=root.querySelector('.sx-view svg');
  const layer=(f.view3d || f.view)?.glLayer?.(false);
  return {mode:i.mode, linkedPlots:root.querySelectorAll('.sx-map svg').length, objects:Object.keys(i.objects||{}).length,
    surfaces:layer?.drawables.filter(d=>d.kind==='surface').length,
    width:v?.clientWidth, height:v?.clientHeight, answer:f.answer(), az:cam?.azimuth, stateKind:s?.k,
    stateVersion:s?.v, sharing:root.querySelectorAll('.sx-share').length,
    critical:i.analysis?.critical?.length, marks:i.analysis?.marks};
}
async function exercise(page,host,cfg,row) {
  const tab=await host.evaluate(el=>el.closest('.tab-pane:not(.active)')?.getAttribute('aria-labelledby'));
  if(tab) await page.locator('#'+tab).click();
  await host.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForFunction(({id,iframe})=>{
    const el=document.getElementById(id), prev=el?.previousElementSibling;
    if(prev?.getAttribute('role')==='alert') throw Error(prev.textContent.slice(0,150));
    return iframe ? !!el?.srcdoc && el.hasAttribute('data-loaded') : !!el?.figure;
  }, cfg);
  const frame=cfg.iframe ? await (await host.elementHandle()).contentFrame() : page.mainFrame();
  const root=cfg.iframe ? frame.locator('#lesson') : host;
  if(cfg.iframe) {
    assert.equal(cfg.mode,'eager');
    assert.equal(await host.getAttribute('sandbox'),'allow-scripts');
    assert.equal(await frame.evaluate(()=>origin),'null');
    assert.ok(!cfg.share);
  }
  if(cfg.module!=='time') {
    await frame.waitForFunction(({id,iframe})=>{
      const el=document.getElementById(iframe?'lesson':id);
      const msg=(el?.matches('[role=alert]')?el:el?.querySelector('.sx-error'))?.textContent?.trim();
      if(msg) throw Error(msg.slice(0,160));
      const f=iframe ? (typeof figure!=='undefined'?figure:null) : el?.figure;
      const mode=f?.inspect().mode;
      return !!mode && mode!=='pending' && mode!=='released';
    },cfg);
  }
  await twoFrames(frame);
  const before = row.before = await frame.evaluate(snapshot, cfg);
  if(cfg.module==='time') {
    assert.equal(before.plots,2);
    const slider=root.locator('input[type=range]').last();
    if (cfg.scene==='clock') await slider.fill('4');
    else await slider.press('End');
    const after=await frame.evaluate(snapshot,cfg);
    row.output=after.output;
    assert.ok(after.output && before.output!==after.output, 'Time readout unchanged');
    return;
  }
  assert.ok(['webgl2','webgl1','cpu'].includes(before.mode), 'Unexpected mode '+before.mode);
  if(noGL) assert.equal(before.mode,'cpu');
  assert.ok(before.width>50 && before.height>50,'Empty view');
  assert.equal(before.stateVersion,1);
  assert.equal(before.stateKind,counts[cfg.scene]?'scene':'explorer');
  if(counts[cfg.scene]) {
    assert.equal(before.objects,counts[cfg.scene]);
    assert.ok(before.answer?.points);
  } else {
    assert.ok(before.linkedPlots>0, 'No linked map or profile');
    assert.ok(Object.hasOwn(before.answer,'point'));
    assert.ok(before.surfaces>=1,'Missing surface drawable');
  }
  await root.locator('.sx-view').press('ArrowRight');
  await twoFrames(frame);
  const after = await frame.evaluate(snapshot,cfg);
  row.azimuth=after.az;
  assert.ok(Number.isFinite(after.az)&&Math.abs(after.az-before.az)>1e-5,'ArrowRight did not change azimuth');
  assert.deepEqual(after.answer,before.answer,'Orbit changed answer');
  if(cfg.iframe) {
    const initial=cfg.scene==='explorer'?[.5,.25]:null;
    assert.deepEqual(before.answer.point,initial);
    assert.deepEqual((await ask(host)).point,initial);
    await root.locator('input[type=text][name=x]').fill('1');
    await root.locator('input[type=text][name=y]').fill('0');
    await root.locator('input[type=text][name=y]').press('Enter');
    row.bridge=await ask(host);
    assert.deepEqual(row.bridge.point,[1,0]);
    if(cfg.scene==='horizontal') {
      await page.getByRole('button',{name:'Sjekk svar'}).click();
      await page.waitForFunction(()=>[...document.querySelectorAll('output')].some(x=>x.textContent.trim()==='Riktig.'));
      row.grade='Riktig.';
    }
  }
  if(cfg.scene==='critical') {
    await page.waitForFunction(id=>document.getElementById(id).figure.inspect().analysis.critical?.length===4, cfg.id);
    row.marks=(await frame.evaluate(snapshot,cfg)).marks;
    assert.equal(row.marks?.map,4);
    assert.equal(row.marks?.view,4);
  }
  if(cfg.scene==='lagrange') {
    await page.waitForFunction(id=>document.getElementById(id).querySelector('.sx-readout')?.textContent.includes('λ'),cfg.id);
  }
  if(cfg.share?.key) {
    assert.equal(after.sharing,1);
    await page.waitForFunction(({key,az})=>{
      const s=window.SurfaceShare, v=s?.decode(s.read(location.hash,key));
      return v?.v===1 && Math.abs(v.cam?.azimuth-az)<1e-5;
    },{key:cfg.share.key,az:after.az});
    row.urlCamera=true;
  }
}
async function probe(browser,name,names) {
  const report={page:name, served:{}, hosts:[], errors:[], warnings:[]};
  result.pages.push(report);
  const context=await browser.newContext({viewport:{width:1280,height:940}});
  if(noGL) await context.addInitScript(()=>{
    const get=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...rest){ return /webgl/i.test(type)?null:get.call(this,type,...rest); };
  });
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==base) {
      report.errors.push('Blocked external request to '+url.origin);
      return route.abort();
    }
    const file=decodeURIComponent(url.pathname).replace(/^\/+/,''), tail=path.basename(file);
    if(source.has(tail)) {
      report.served[tail]=(report.served[tail]||0)+1;
      return route.fulfill({body:source.get(tail),contentType:tail.endsWith('.css')?'text/css':'application/javascript'});
    }
    const absolute=path.resolve(site,file);
    if(!absolute.startsWith(site+path.sep)||!fs.existsSync(absolute)||!fs.statSync(absolute).isFile()) {
      report.errors.push('Local file absent: '+file);
      return route.fulfill({status:404});
    }
    return route.fulfill({path:absolute});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>report.errors.push(clean(e)));
  page.on('console',m=>{
    if(m.type()==='error')report.errors.push(clean(m.text()));
    if(m.type()==='warning' && report.warnings.length<6)report.warnings.push(clean(m.text()));
  });
  try {
    await page.goto(base+'/'+name+'.html',{waitUntil:'load',timeout:25000});
    const hosts=page.locator('[data-linked]');
    const cfg=await hosts.evaluateAll(els=>els.map(el=>({...JSON.parse(el.dataset.linked),iframe:el.tagName==='IFRAME'})));
    assert.deepEqual(cfg.map(c=>c.scene),names);
    for (const [i,c] of cfg.entries()){
      const row={scene:c.scene, mode:c.mode, share:c.share?.key??null};
      report.hosts.push(row);
      try {
        await exercise(page,hosts.nth(i),c,row);
        row.ok=true;
      } catch(e){row.ok=false;row.error=clean(e);}
      console.error(name+'/'+c.scene+' '+(row.ok?'ok':row.error));
    }
    const target=cfg[0].iframe ? await (await hosts.first().elementHandle()).contentFrame():page.mainFrame();
    report.disposal=await target.evaluate(()=>{
      const counts=()=>({boards:Object.keys(globalThis.JXG?.boards||{}).length, live:globalThis.JXG?.GL3D?.GLBudget?.live?.()||0});
      const before=counts();
      dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}));
      return {before,after:counts()};
    });
    assert.deepEqual(report.disposal.after,{boards:0,live:0},'Resources left after pagehide');
    assert.deepEqual(report.served,{'explorer.css':1,'jsxgraph.css':1,'jsxgraphcore.js':1,[name==='signals'?'jsxgraph-time.js':'jsxgraph-surface.js']:1});
  } catch(e){report.errors.push(clean(e));}
  finally {await context.close();}
}
(async()=>{
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,
    args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  try { for (const [name,names] of Object.entries(pages)) await probe(browser,name,names); }
  finally {await browser.close();}
  const hosts=result.pages.flatMap(p=>p.hosts);
  result.summary={tested:hosts.length, passed:hosts.filter(h=>h.ok).length,
    errors:result.pages.reduce((n,p)=>n+p.errors.length,0), urlChecks:hosts.filter(h=>h.urlCamera).length,
    bridgeChecks:hosts.filter(h=>h.bridge).length};
  result.ok = result.summary.passed===20 && !result.summary.errors && result.summary.urlChecks===9 && result.summary.bridgeChecks===2;
  console.log(JSON.stringify(result,null,2));
  if(!result.ok) process.exitCode=1;
})().catch(e=>{console.error(clean(e));process.exitCode=1;});

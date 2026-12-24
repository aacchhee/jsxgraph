"""Retry only timed-out navigations at the original eight-second timeout."""
import json
import probe as p

attempts=p.out/'attempts'
attempts.mkdir(exist_ok=True)
source=p.out/'cases.jsonl'
rows=[json.loads(line) for line in source.read_text().splitlines()]
assert len(rows)==54
failed=[i for i,r in enumerate(rows) if any('probe Page.goto: Timeout' in m for m in r['messages'])]
if not failed:
    print('No navigation timeouts')
    raise SystemExit()
if (attempts/'03-navigation-retry.jsonl').exists():
    raise RuntimeError('An earlier retry is already recorded')
(attempts/'02-first-pass.jsonl').write_bytes(source.read_bytes())
server=p.ThreadingHTTPServer(('127.0.0.1',0),p.SiteHandler)
p.threading.Thread(target=server.serve_forever,daemon=True).start()
p.origin=f'http://127.0.0.1:{server.server_port}'
try:
    with p.sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=p.os.environ['CHROMIUM'], args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        print('chromium',browser.version,flush=True)
        with (attempts/'03-navigation-retry.jsonl').open('x') as stream:
            for i in failed:
                r=rows[i]
                print('Retrying',r['slug'],r['build'],r['mode'],flush=True)
                retry=p.probe(browser,r['slug'],r['build'],r['mode'])
                print(json.dumps(retry,separators=(',',':')),file=stream,flush=True)
                print(p.summary(retry), retry['messages'],flush=True)
                rows[i]=retry
        browser.close()
finally:
    server.shutdown()
    server.server_close()
with source.open('w') as f:
    for rec in rows:
        print(json.dumps(rec,separators=(',',':')),file=f)
summary=[dict(mode=r['mode'], slug=r['slug'],build=r['build'],**p.summary(r)) for r in rows]
(p.out/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')

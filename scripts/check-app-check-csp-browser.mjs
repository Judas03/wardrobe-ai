// Reproduce the hosted CSP defect and verify the correction. The browser
// intercepts and blocks the synthetic probe before any request reaches Google.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { browserSession } from './browser-session.mjs';

const config=JSON.parse(await readFile('vercel.json','utf8'));
const policy=config.headers[0].headers.find(header=>header.key==='Content-Security-Policy').value;
const sdk=await readFile('node_modules/@firebase/app-check/dist/index.cjs.js','utf8');
const endpoint=sdk.match(/const BASE_ENDPOINT = ['"]([^'"]+)['"]/);
assert(endpoint);
const host=new URL(endpoint[1]).origin;
assert(policy.includes(host));
const oldPolicy=policy.replace(` ${host}`,'');
const server=createServer((req,res)=>{
  res.setHeader('Content-Type','text/html');
  res.setHeader('Content-Security-Policy',req.url==='/old'?oldPolicy:policy);
  res.end('<!doctype html><title>App Check CSP regression</title><p>Synthetic network probe</p>');
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin=`http://127.0.0.1:${server.address().port}`;
let b;
try {
  b=await browserSession({origin});
  await b.send('Page.addScriptToEvaluateOnNewDocument',{source:`globalThis.violations=[];document.addEventListener('securitypolicyviolation',event=>violations.push({directive:event.effectiveDirective,blocked:event.blockedURI}));`});
  const probe=`fetch(${JSON.stringify(host+'/v1/synthetic-csp-probe')},{method:'POST',body:'{}'}).catch(()=>{})`;
  await b.send('Page.navigate',{url:origin+'/old'});
  await b.until(`location.pathname==='/old'&&document.readyState==='complete'&&document.title==='App Check CSP regression'`);
  await b.evaluate(probe);
  await b.until(`violations.some(event=>event.directive==='connect-src'&&event.blocked.startsWith(${JSON.stringify(host)}))`);
  assert.equal(b.external.size,0,'The original CSP stops the request before transport');
  await b.send('Page.navigate',{url:origin+'/fixed'});
  await b.until(`location.pathname==='/fixed'&&document.readyState==='complete'&&document.title==='App Check CSP regression'`);
  await b.evaluate(probe);
  assert.deepEqual(await b.evaluate('violations'),[],'The corrected CSP permits the actual SDK endpoint');
  assert(b.external.has(new URL(host).hostname),'The allowed probe reaches interception, where it is blocked without sending');
  assert.deepEqual(b.exceptions,[]);
  console.log('PASS: original hosted CSP blocks the Firebase SDK App Check endpoint before transport; corrected CSP permits it. Synthetic probe intercepted; no Google requests sent.');
} finally {
  await b?.close();
  await new Promise(resolve=>server.close(resolve));
}

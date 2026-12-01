import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const pause = ms => new Promise(resolve=>setTimeout(resolve,ms));
export async function browserFixture(name,preload='') {
  const targetUrl=process.env.FITNESS_UI_URL||'http://127.0.0.1:5173/';
  const offline=new URL(targetUrl).protocol==='file:';
  const project=fileURLToPath(new URL('../',import.meta.url));
  const output=path.join(project,'preview',name+(offline?'-offline':''));
  await mkdir(output,{recursive:true});
  if(offline)assert.ok((await readFile(fileURLToPath(targetUrl))).length);else assert.ok((await fetch(targetUrl,{signal:AbortSignal.timeout(3000)})).ok);
  const profile=await mkdtemp(path.join(tmpdir(),'fitness-'+name+'-'));
  const chrome=spawn(process.env.CHROME_PATH||'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let ws,port,nextId=0;const pending=new Map(),errors=[],checks=[],failures=[];
  try {
    for(let n=0;n<100;n++){try{port=(await readFile(path.join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{await pause(100)}}
    assert.ok(port,'Chrome started');
    const pages=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    ws=new WebSocket(pages.find(page=>page.type==='page').webSocketDebuggerUrl);
    await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  }catch(error){chrome.kill();throw error;}
  function cdp(method,params={}) {
    return new Promise((resolve,reject)=>{const id=++nextId,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout: '+method));},30000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
  }
  ws.addEventListener('message',event=>{const message=JSON.parse(event.data);if(message.id&&pending.has(message.id)){const job=pending.get(message.id);clearTimeout(job.timer);pending.delete(message.id);message.error?job.reject(Error(JSON.stringify(message.error))):job.resolve(message.result);}if(message.method==='Runtime.exceptionThrown')errors.push(message.params.exceptionDetails.exception?.description||message.params.exceptionDetails.text);});
  async function evaluate(expression){const result=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;}
  async function waitFor(expression,description,milliseconds=8000){const deadline=Date.now()+milliseconds;while(Date.now()<deadline){if(await evaluate(expression).catch(()=>false))return;await pause(45);}throw Error('Timed out: '+description);}
  async function check(condition,name){assert.ok(await condition,name);checks.push(name);}
  async function equal(expression,expected,name){assert.deepEqual(await evaluate(expression),expected,name);checks.push(name);}
  async function click(selector){await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e||e.disabled)throw Error('Unavailable '+${JSON.stringify(selector)});e.click()})()`);}
  async function viewport(width,height=844){await cdp('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:true});await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});}
  async function tap(selector){await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`);const p=await evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return{x,y,hit:e.contains(document.elementFromPoint(x,y))}})()`);assert.ok(p.hit,'Touch target reachable: '+selector);await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:p.x,y:p.y,id:1,force:1}]});await cdp('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await pause(70);}
  async function shot(name){const image=await cdp('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});await writeFile(path.join(output,name+'.png'),Buffer.from(image.data,'base64'));}
  async function scenario(name,run){try{await run();}catch(error){failures.push({scenario:name,error:error.stack||String(error)});console.error(name+': '+error.message);await shot('failure-'+failures.length).catch(()=>{});await evaluate('closeOverlay()').catch(()=>{});}}
  async function finish(extra={}){try{await check(errors.length===0,'No uncaught runtime exceptions');}catch(error){failures.push({scenario:'runtime',error:String(error)});}const report={targetUrl,offline,passed:checks.length,checks,failures,errors,...extra};await writeFile(path.join(output,'verification.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));await cdp('Browser.close').catch(()=>{});ws.close();if(chrome.exitCode===null)chrome.kill();process.exitCode=failures.length||errors.length?1:0;return report;}
  try {
    await cdp('Page.enable');await cdp('Runtime.enable');
    if(preload)await cdp('Page.addScriptToEvaluateOnNewDocument',{source:preload});
    if(offline){await cdp('Network.enable');await cdp('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});}
    await viewport(390);await cdp('Page.navigate',{url:targetUrl});
    await waitFor(`typeof state!=='undefined'&&!!document.querySelector('#view')`,'game initialization');
  }catch(error){if(errors.length)error.message+='; runtime errors: '+errors.join(' | ');await cdp('Browser.close').catch(()=>{});ws.close();if(chrome.exitCode===null)chrome.kill();throw error;}
  return {targetUrl,offline,output,errors,checks,failures,cdp,evaluate,waitFor,check,equal,click,tap,viewport,shot,scenario,finish};
}

// Loads a snapshot with the engine behind Chrome's Memory panel, to compare with bloodSeep (macOS, Node 22+).
//
//   node examples/chrome.mjs FILE.heapsnapshot SECONDS
//
// It uses a temporary Chrome profile, and stops if the computer runs low on memory.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
const file=path.resolve(process.argv[2]),limit=process.argv[3]??90,C='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',port=9555,prof=fs.mkdtempSync(path.join(os.tmpdir(),'bloodseep-chrome-'))
const ch=spawn(C,['--headless=new',`--remote-debugging-port=${port}`,`--user-data-dir=${prof}`,'--no-first-run','about:blank'],{stdio:'ignore'})
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let peak=0,timer,t0=Date.now()
const rss=()=>{const l=execFileSync('ps',['-axo','rss=,command=']).toString().split('\n').filter(l=>l.includes(prof)&&l.includes('--type=renderer')).map(l=>parseInt(l));return Math.max(0,...l)/1024}
try{
let v;for(let i=0;i<100&&!v;i++){await sleep(100);try{v=await(await fetch(`http://127.0.0.1:${port}/json/version`)).json()}catch{}}
const ws=new WebSocket(v.webSocketDebuggerUrl);await new Promise(r=>ws.onopen=r);let n=0;const w={};
ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id){w[m.id](m);delete w[m.id]}else if(m.method==='Target.targetCrashed'||m.method==='Inspector.targetCrashed')console.log('CRASHED',JSON.stringify(m.params))}
const send=(method,params={},sessionId)=>new Promise(r=>{w[++n]=r;ws.send(JSON.stringify({id:n,method,params,sessionId}))})
const t=await send('Target.createTarget',{url:'devtools://devtools/bundled/devtools_app.html'});
const s=(await send('Target.attachToTarget',{targetId:t.result.targetId,flatten:true})).result.sessionId;await send('Inspector.enable',{},s);await send('DOM.enable',{},s);await sleep(2500)
const ev=async(x,p=true)=>{const r=await send('Runtime.evaluate',{expression:x,awaitPromise:p,returnByValue:true},s);if(r.result?.exceptionDetails)throw Error(r.result.exceptionDetails.exception?.description);return r.result?.result?.value}
await ev(`const i=document.createElement('input');i.type='file';i.id='pick';document.body.append(i);1`,false)
const doc=await send('DOM.getDocument',{},s),q=await send('DOM.querySelector',{nodeId:doc.result.root.nodeId,selector:'#pick'},s);await send('DOM.setFileInputFiles',{nodeId:q.result.nodeId,files:[file]},s)
console.log('idle renderer MB',Math.round(rss()));const swap=()=>parseFloat(execFileSync('sysctl',['-n','vm.swapusage']).toString().match(/used = ([\d.]+)M/)[1]);timer=setInterval(()=>{const r=rss();peak=Math.max(peak,r);if(r>5200||swap()>2500){console.log('STOPPED by the safety limit at renderer MB',Math.round(r),'swap MB',swap(),'after',((Date.now()-t0)/1000).toFixed(1),'s');ch.kill('SIGKILL');process.exit(3)}},500)
await ev(`window.out={stage:'start'};(async()=>{try{const {HeapSnapshotProxy:P,HeapSnapshotModel:M}=await import('devtools://devtools/bundled/models/heap_snapshot/heap_snapshot.js');const f=document.getElementById('pick').files[0],t0=performance.now(),s=()=>+((performance.now()-t0)/1000).toFixed(2);
 const wk=new P.HeapSnapshotWorkerProxy((name,d)=>{out.event=name+' '+String(d&&d.string||d).slice(0,80)});let done;const ready=new Promise(r=>done=r);const ld=wk.createLoader(1,p=>done(p));out.stage='reading';
 const C=10e6;const td=new TextDecoder();for(let a=0;a<f.size;a+=C){await ld.write(td.decode(await f.slice(a,a+C).arrayBuffer(),{stream:true}))}out.read=s();out.stage='analysing';await ld.close();const p=await ready;out.loaded=s();
 out.total=p.totalSize;out.nodes=p.staticData&&p.staticData.nodeCount;const g=await p.aggregatesWithFilter(new M.NodeFilter());out.summary=s();for(const k in g)if(g[k].name==='Session')out.session={count:g[k].count,self:g[k].self,retained:g[k].maxRet};out.stage='done'}catch(e){out.stage='error';out.error=String(e&&e.stack||e)}})();1`,false)
t0=Date.now();let o;while(Date.now()-t0<limit*1000){await sleep(1000);o=await Promise.race([ev('window.out',false),sleep(5000).then(()=>({stage:'page not answering'}))]);if(['done','error'].includes(o?.stage))break}
console.log(JSON.stringify(o),'| waited',Math.round((Date.now()-t0)/1000),'s | peak renderer MB',Math.round(Math.max(peak,rss())))
}finally{clearInterval(timer);ch.kill()}

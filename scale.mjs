import puppeteer from 'puppeteer';
import assert from 'node:assert/strict';
const b=await puppeteer.launch({headless:true,args:['--enable-unsafe-webgpu']});
try{
const p=await b.newPage(),errs=[];p.on('pageerror',e=>{console.log(e.message.slice(0,400));errs.push(e.message)});p.on('console',m=>{if(m.type()==='error'||m.type()==='warn'||/GPUValidationError|WGSL parsing/i.test(m.text())){console.log(m.text().slice(0,440));if(m.type()==='error'||/GPUValidationError|WGSL parsing/i.test(m.text()))errs.push(m.text().slice(0,100))}});await p.setOfflineMode(true);await p.setViewport({width:1280,height:800});
for(const n of [1,2,4,8]){
const start=Date.now();await p.goto('file://'+process.cwd()+'/galaxy.html?benchmark&millions='+n);
await p.waitForFunction(()=>window.galaxy||document.querySelector('#hint').textContent.indexOf('Preparing')<0,{timeout:40000});
const ms=Date.now()-start
const result=await p.evaluate(async()=>{
 const a=window.galaxy,count=a.count,times=[],gpu=[],sample=async()=>new Float32Array(await a.renderer.getArrayBufferAsync(a.positions.value,null,0,256)),before=await sample()
 const read=async()=>{const v=new Float32Array(await a.renderer.getArrayBufferAsync(a.bins._output.value));let peak=0;const energy=[0,0,0];for(let i=0;i<v.length;i+=8)for(let j=0;j<3;j++){peak=Math.max(peak,v[i+j+4]);energy[j]+=v[i+j+4]}return {peak,energy}}
 const initial=await read(),occupied=a.occupied
 for(let i=0;i<45;i++){
 const t=performance.now();a.timer.begin();a.frame(1/45);const m=a.timer.end();await a.renderer.backend.device.queue.onSubmittedWorkDone();const dt=performance.now()-t,ms=(await m)?.delta;if(i>=10){times.push(dt);gpu.push(ms)}
 }
 const after=await sample();await a.countBins(); const end=await read()
 const med=x=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)]
 return {count,occupied,initial,after:a.occupied,end,motion:Math.abs(after[4]-before[4]),GPU:med(gpu),frame:med(times),times,gpu}
});
console.log(JSON.stringify({n,ms,...result}));assert.equal(result.count,n*1e6);assert(result.motion>0&&result.end.peak<640);assert.deepEqual(errs,[]);
await p.screenshot({path:'stars-'+n+'.jpg',type:'jpeg',quality:93});
await p.goto('about:blank')
}
}finally{await b.close()}

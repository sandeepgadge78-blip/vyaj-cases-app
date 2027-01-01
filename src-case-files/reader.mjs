import { processPixels } from "../core/background.js";
import { isNativeAndroid, nativeOcrDevanagari, nativeRenderPdfPage } from "../core/native-bridge.js";
const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@5.6.205/build/';
const mainHash='sha384-sfVIUNurWp6s9lXJDrPCvC2JDtjF871M0ER6b5/miQp0vmd0DMcYNG9T/P3JWHSk';
const workerHash='sha384-r+v7valyP+Zngo8+Z4PXjhQQPVmnAGB76tYU0BRrtcyH5ueek2POzl/YQtvRmVBB';
let loading,cachedWorkerUrl;
async function load(){
if(!loading)loading=new Promise((resolve,reject)=>{
const script=document.createElement('script');
const fail=()=>{script.remove();clearTimeout(timer);loading=null;reject(Error('PDF reader unavailable. Check connection.'))};
const timer=setTimeout(fail,60000);
script.type='module';script.crossOrigin='anonymous';script.integrity=mainHash;
script.src=base+'pdf.min.mjs';
script.onload=()=>{
if(globalThis.pdfjsLib?.version!=='5.6.205')return fail();
clearTimeout(timer);resolve(globalThis.pdfjsLib);
};
script.onerror=fail;document.head.append(script);
});
return loading;
}
export function bounded(promise,ms){
let timer;
return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Document processing timed out')),ms)})]).finally(()=>clearTimeout(timer));
}
function scanLayout(canvas){
const thumb=document.createElement("canvas");
thumb.width=120;thumb.height=160;
const ctx=thumb.getContext("2d");
ctx.imageSmoothingQuality="high";
ctx.drawImage(canvas,0,0,120,160);
const pixels=ctx.getImageData(6,6,108,148).data;
const columns=new Uint16Array(108),rows=new Uint16Array(148);
let count=0,dark=0;
for(let i=0;i<pixels.length;i+=4){
const l=(pixels[i]+pixels[i+1]+pixels[i+2])/3;
if(l<160)dark++;
if(l>=215)continue;
count++;columns[(i/4)%108]++;rows[Math.floor(i/432)]++;
}
const ink=count/(108*148);
thumb.width=1;thumb.height=1;ctx.clearRect(0,0,1,1);
return {ink,dark:dark/(108*148),height:rows.filter(x=>x>=16).length/148,
width:columns.filter(x=>x>=22).length/108,vertical:Math.max(...columns)/148};
}
export async function preprocessForOcr(src, deep = false){
const pad=10,w=src.width,h=src.height;
const out=document.createElement("canvas");
out.width=w+pad*2;out.height=h+pad*2;
const ctx=out.getContext("2d");
ctx.fillStyle="#ffffff";ctx.fillRect(0,0,out.width,out.height);
ctx.drawImage(src,pad,pad);
try{
const img=ctx.getImageData(pad,pad,w,h),d=img.data;
const processed=await processPixels(d, { width: w, height: h, deep: Boolean(deep) });
ctx.putImageData(new ImageData(processed,w,h),pad,pad);
}catch{ /* ignore tainted canvas */ }
return out;
}
function releaseCanvas(c){
if(!c)return;
const ctx=c.getContext?.("2d");
c.width=1;c.height=1;ctx?.clearRect(0,0,1,1);
}
function countRealWords(s){
let real=0;
for(const t of s.trim().split(/\s+/)){
const w=t.replace(/^[^A-Za-z0-9\u0900-\u097f]+|[^A-Za-z0-9\u0900-\u097f]+$/g,'');
if(!w)continue;
if(/^[\u0900-\u097f]{2,}$/.test(w)||(/^(?:[A-Z]{2,}|[A-Z]?[a-z]{2,})$/.test(w)&&/[aeiouyAEIOUY]/.test(w))||/^\d+(?:[.,/-]\d+)*$/.test(w))real++;
}
return real;
}
const GOOD_DOC_KW=/\b(?:plaintiff|defendant|court|suit|order|notice|challan|grn|affidavit|promissory|vakalat|plaint|form\s*(?:no\.?)?\s*10|bank|balance|aadhaar|indiapost|department\s+of\s+posts|decree|execution|salary|licen[cs]e|tracking|delivered|booked|verification|particulars|index)\b/i;
function isNoisyOrLegacyFont(s){
const clean=s.trim();
if(clean.length<30)return true;
const tokens=clean.split(/\s+/);
if(tokens.length<8)return true;
const real=countRealWords(clean);
const legacyGarble=(clean.match(/\bo:|:[a-z]{2,}|[a-z]N\b/g)||[]).length>=3;
if(legacyGarble)return true;
if(real>=12&&clean.length>=120&&GOOD_DOC_KW.test(clean))return false;
if(real<8||real/tokens.length<0.38)return true;
const weird=(clean.match(/[~`^|\\{}[\]<>@#$%*_+=;]/g)||[]).length;
if(clean.length>80&&weird/clean.length>0.07&&!/[\u0900-\u097f]{4}/.test(clean)&&!GOOD_DOC_KW.test(clean))return true;
return false;
}
async function readPagesNativeAndroidOffline(file,progress,signal,onMiss){
const b64=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>{const s=String(r.result||"");res(s.includes(",")?s.split(",")[1]:s)};r.onerror=()=>rej(Error('PDF read failed'));r.readAsDataURL(file);});
const first=await bounded(nativeRenderPdfPage(b64,0,1.8),25000);
if(!first?.base64Png||!first.pageCount)return null;
const total=Math.min(first.pageCount,60),pages=new Array(total).fill("");
for(let idx=0;idx<total;idx++){
signal?.throwIfAborted(); progress(idx+1,total,'OCR');
const pg=idx===0?first:await bounded(nativeRenderPdfPage(b64,idx,1.8),25000);
if(!pg?.base64Png){onMiss?.(idx+1);continue;}
try{ const o=await bounded(nativeOcrDevanagari(pg.base64Png),18000); pages[idx]=String(o?.text||"").replace(/[ \t]+/g,' ').trim(); if(!pages[idx])onMiss?.(idx+1); }catch{onMiss?.(idx+1);}
}
return pages;
}
export async function readPages(file,progress=()=>{},recognize,signal,onMiss,layouts,preview){
if(!file.size||file.size>32*1024*1024)throw Error('Choose a PDF up to 32 MB');
let lib;
try{lib=await load();}catch(loadErr){
if(!preview&&isNativeAndroid()){ const np=await readPagesNativeAndroidOffline(file,progress,signal,onMiss); if(np)return np; }
throw loadErr;
}
if(!cachedWorkerUrl){
const response=await fetch(base+'pdf.worker.min.mjs',{integrity:workerHash,credentials:'omit',signal:AbortSignal.timeout(60000)});
if(!response.ok)throw Error('PDF worker unavailable');
cachedWorkerUrl=URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:'text/javascript'}));
}
const url=cachedWorkerUrl;
let port,worker,task,ocr,offline=false;
try{
signal?.throwIfAborted();
port=new Worker(url,{type:'module'});
worker=lib.PDFWorker.create({port});
task=lib.getDocument({worker,data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false,useWasm:false,enableXfa:false,stopAtErrors:false,maxImageSize:16000000});
const pdf=await bounded(task.promise,60000);
if(!preview && pdf.numPages>500)throw Error('Split files larger than 500 pages');
if(preview)return await preview(pdf);
const pages=new Array(pdf.numPages).fill("");
const ocrQueue=[];
for(let n=1;n<=pdf.numPages;n++){
signal?.throwIfAborted(); progress(n,pdf.numPages,'PDF');
let page=null;
try{
page=await bounded(pdf.getPage(n),25000);
const content=await bounded(page.getTextContent({normalizeWhitespace:true}),25000);
let s='',last;
for(const item of content.items){
if(!item.str)continue;
const [,,,,x,y]=item.transform;
if(last)s+=Math.abs(last.y-y)>Math.max(4,item.height*.48)?'\n':x-last.end>item.height*.18?' ':'';
s+=item.str;last={y,end:x+item.width};
if(s.length>80000)break;
}
pages[n-1]=s.replace(/[ \t]+/g,' ').trim();
if(recognize && isNoisyOrLegacyFont(pages[n-1]))ocrQueue.push(n);
}catch{
signal?.throwIfAborted();
if(recognize)ocrQueue.push(n);else onMiss?.(n);
}finally{page?.cleanup()}
}
if(ocrQueue.length && recognize){
const digitalHeavy=pdf.numPages>20&&ocrQueue.length<pdf.numPages*0.65;
const priority=(n)=>n<=5?0:n>=pdf.numPages-3?1:2;
const ordered=digitalHeavy?[...ocrQueue].sort((a,b)=>priority(a)-priority(b)||a-b):ocrQueue;
const ocrStart=Date.now(),ocrBudgetMs=Math.max(90000,ordered.length*14000);

let done=0;
for(const n of ordered){
signal?.throwIfAborted();

done++;
progress(done,ordered.length,'OCR');
const canvas=document.createElement('canvas');
let page=null,proc=null;
try{
page=await bounded(pdf.getPage(n),20000);
const view=page.getViewport({scale:1});
const targetPx=pdf.numPages>20?1050:pdf.numPages>10?1250:1550;
const viewport=page.getViewport({scale:Math.min(1.8,targetPx/Math.max(view.width,view.height))});
canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
await bounded(page.render({canvas,viewport}).promise,30000);
const shape=scanLayout(canvas);
if(layouts)layouts[n-1]=shape;
if(shape.ink<0.015 || offline){onMiss?.(n);continue;}
if(!offline){
if(!ocr){
try{ocr=await bounded(recognize(),60000)}
catch(initErr){signal?.throwIfAborted();if(!onMiss)throw initErr;offline=true;onMiss(n);continue}
}
const runOcr=async(rotDelta)=>{
if(rotDelta){
const rotated=page.getViewport({scale:viewport.scale,rotation:(view.rotation+rotDelta)%360});
canvas.width=Math.ceil(rotated.width);canvas.height=Math.ceil(rotated.height);
await bounded(page.render({canvas,viewport:rotated}).promise,30000);
}
releaseCanvas(proc);
proc=await preprocessForOcr(canvas);
signal?.throwIfAborted();
if(isNativeAndroid()){
try{
const native=await bounded(nativeOcrDevanagari(proc.toDataURL("image/jpeg",0.88)),15000);
const nt=(native?.text||"").trim(),nrw=countRealWords(nt);
if(nt.length>=10&&nrw>=3)return {txt:nt,conf:92,rw:nrw,score:nrw*92};
}catch{}
}
const {data}=await bounded(ocr.recognize(proc),22000);
const t=(data?.text||"").trim(),c=Number(data?.confidence||0),rw=countRealWords(t);
return {txt:t,conf:c,rw,score:rw*Math.max(20,c)};
};
const sideways=shape.vertical>.78&&shape.height<.35&&shape.ink<.25;
const denseForm=shape.ink>=0.055&&shape.width>=0.48&&shape.height>=0.48;
let best=await runOcr(sideways?90:0);
if(best.rw<5&&Date.now()-ocrStart<ocrBudgetMs-8000){
const deltas=sideways?[0,270,180]:denseForm?[180,90,270]:[180];
for(const delta of deltas){
signal?.throwIfAborted();
const alt=await runOcr(delta);
if(alt.score>best.score)best=alt;
if(best.rw>=8)break;
}
}
const txt=best.txt;
if(/salary month|pay commission|basic pay|gross pay|net salary|वेतन पत्रक/i.test(txt))shape.pay=true;
if(/सावकारी|अनुज्ञप्ती|money lending licen[cs]e|form\s*no\.?\s*3/i.test(txt))shape.licence=true;
if(/आधार|aadhaar|year of birth|identification authority|ओळखपत्र/i.test(txt))shape.identity=true;
if(txt && (best.conf>=30 || best.rw>=5 || /[\u0900-\u097f]{3}|[A-Za-z]{4}/.test(txt))){
const existing=pages[n-1];
pages[n-1]=(existing&&!isNoisyOrLegacyFont(existing)?existing+"\n"+txt:txt).replace(/[ \t]+/g,' ').trim();
}else onMiss?.(n);
}
}catch{
signal?.throwIfAborted();
onMiss?.(n);
}finally{
releaseCanvas(proc);releaseCanvas(canvas);page?.cleanup();
}
}
}
return pages;
}finally{
await ocr?.terminate().catch(()=>{});
if(task)await bounded(task.destroy(),3000).catch(()=>{});
worker?.destroy();port?.terminate();
}
}

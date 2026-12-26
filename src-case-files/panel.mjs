import {analyse,matchCases,compatible,hash,storeFile,restoreFile,reviewedCase,refillFromExistingFile,slots,readIndex} from '../features/case-intake.js';
const FIELD_LABELS={
borrowerName:"प्रतिवादी नाव (Defendant)",mobile:"प्रतिवादी मोबाईल",cnr:"CNR क्र.",caseNo:"केस क्र.",courtName:"कोर्टाचे नाव",
claimAmount:"दावा रक्कम (₹)",challan:"कोर्ट फी चलन (₹)",challanGrn:"GRN क्र.",loanDate:"कर्ज दिनांक",
noticeDate:"नोटीस दिनांक",filingDate:"दाखल दिनांक",hearing:"पुढील सुनावणी",decreeDate:"हुकूमनामा दिनांक",
chequeBounceDate:"चेक बाऊन्स दिनांक",advocateName:"वकील नाव",advocateMobile:"वकील मोबाईल",
oppositeAdvocate:"विरुद्ध वकील",judgeName:"न्यायाधीश",trackingNo:"पोस्ट RPAD क्र.",
plaintiff:"वादी नाव (Plaintiff)",constitutedAttorney:"मुखत्यार (CA/POA)",
defendantResidenceAddr:"प्रतिवादी घरचा पत्ता",defendantOfficeAddr:"प्रतिवादी ऑफिस पत्ता",
defendantEmpId:"प्रतिवादी Emp ID",garnisheeEmployer:"नोकरीचे ठिकाण (Garnishee)",
garnisheeNetSalary:"निव्वळ पगार (₹)",claimedRate:"मागणी व्याज (%)",courtInterestPct:"कोर्ट मंजूर व्याज (%)",
decreePrincipal:"हुकूमनामा मुद्दल (₹)",serviceResult:"समन्स स्थिती",licenseNo:"परवाना क्र."
};
function el(tag,text='',parent){
const node=document.createElement(tag);
node.textContent=text;
parent?.append(node);
return node;
}
function option(sel,label,value){sel.add(new Option(label,value))}
function button(parent,title,fn){
const b=el('button',title,parent);b.type='button';
b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn()}catch(e){alert(e.message)}finally{b.disabled=false}};
return b;
}
function pageList(tags){
const groups=[];
for(const [i,t] of tags.entries()){
if(groups.at(-1)?.tag===t)groups.at(-1).end=i+1;
else groups.push({tag:t,start:i+1,end:i+1});
}
return groups;
}
let _warmOcrWorker=null,_warmOcrPromise=null;
async function getWarmOcrWorker(api,limit){
if(_warmOcrWorker)return _warmOcrWorker;
if(!_warmOcrPromise){
_warmOcrPromise=(async()=>{
const mod=await api.ocr();
const w=await limit(mod.createWorker("mar+eng"),60000);
_warmOcrWorker=w;
return w;
})().catch(e=>{_warmOcrPromise=null;throw e;});
}
return _warmOcrPromise;
}
async function loadHeicConverter(){
if(typeof window.heic2any==='function')return window.heic2any;
await new Promise((res,rej)=>{
const sc=document.createElement('script');
sc.src='https://cdn.jsdelivr.net/npm/heic2any-lite@1/dist/heic2any.min.js';
sc.onload=()=>typeof window.heic2any==='function'?res():rej(Error('HEIC converter unavailable'));
sc.onerror=()=>rej(Error('HEIC converter लोड होऊ शकला नाही (इंटरनेट तपासा)'));
document.head.append(sc);
});
return window.heic2any;
}
async function normalizeInputFile(file,onStatus){
if(!file||!file.size||file.size>32*1024*1024)throw Error('कृपया PDF किंवा फोटो (JPG, PNG, WebP, HEIC) निवडा — कमाल 32 MB.');
const head=new Uint8Array(await file.slice(0,16).arrayBuffer());
const txt4=await file.slice(0,4).text();
const txt5=await file.slice(0,5).text();
const txt8_12=await file.slice(8,12).text();
if(txt5==='%PDF-')return{file,kind:'application/pdf'};
if(txt4==='RIFF'&&txt8_12==='WEBP')return{file,kind:'image/webp'};
if(head[0]===255&&head[1]===216&&head[2]===255)return{file,kind:'image/jpeg'};
if(head.slice(0,8).join(',')==='137,80,78,71,13,10,26,10')return{file,kind:'image/png'};
const ftyp=await file.slice(4,8).text();
const brand=await file.slice(8,12).text();
const isHeic=ftyp==='ftyp'&&/^(heic|heix|hevc|hevx|mif1|msf1|heis|heim|avic)$/i.test(brand)||/\.(heic|heif)$/i.test(file.name||'')||/heic|heif/i.test(file.type||'');
const isOtherImg=(file.type||'').startsWith('image/')||/\.(avif|bmp|gif|jfif|tiff?)$/i.test(file.name||'');
if(!isHeic&&!isOtherImg)throw Error('कृपया PDF किंवा फोटो (JPG, PNG, WebP, HEIC) निवडा — कमाल 32 MB.');
onStatus?.(isHeic?'🔄 HEIC फोटो JPG मध्ये रूपांतरित होत आहे…':'🔄 फोटो ऑप्टिमाइझ होत आहे…');
const outName=(file.name||'photo').replace(/\.[^.]+$/,'')+'.jpg';
try{
const bmp=await createImageBitmap(file);
try{
const sc=Math.min(1,2200/Math.max(bmp.width,bmp.height));
const cv=document.createElement('canvas');
cv.width=Math.ceil(bmp.width*sc);cv.height=Math.ceil(bmp.height*sc);
cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
const blob=await new Promise(r=>cv.toBlob(r,'image/jpeg',0.9));
cv.width=1;cv.height=1;
if(blob&&blob.size)return{file:new File([blob],outName,{type:'image/jpeg'}),kind:'image/jpeg'};
}finally{bmp.close();}
}catch{}
if(isHeic){
const conv=await loadHeicConverter();
const out=await conv({blob:file,toType:'image/jpeg',quality:0.9});
const jpgBlob=Array.isArray(out)?out[0]:out;
if(jpgBlob&&jpgBlob.size)return{file:new File([jpgBlob],outName,{type:'image/jpeg'}),kind:'image/jpeg'};
}
throw Error('हा फोटो ब्राउझरमध्ये उघडता आला नाही. कृपया JPG/PNG किंवा PDF निवडा.');
}
export function openFiles(api){
const {selected,cases,check,borrowers}=api;
check();
const root=el('dialog','',document.body);
root.style.cssText='box-sizing:border-box;overflow-wrap:anywhere;width:min(94vw,650px);max-height:88vh;overflow:auto;padding:18px;border:1px solid #8293a2;border-radius:14px;color:CanvasText;background:Canvas';
root.classList.add("case-file-review");
el("style",`
dialog.case-file-review :is(input,select,button){box-sizing:border-box;max-width:100%;min-width:0}
dialog.case-file-review label{display:block;margin:10px 0}
dialog.case-file-review label input:not([type=checkbox]){display:block;width:100%}
dialog.case-file-review [data-pending]{margin:6px 0;font-weight:600}
dialog.case-file-review [data-page]{border-bottom:1px solid #8996a655;display:grid;grid-template-columns:2em 1fr;align-items:center}
dialog.case-file-review [data-page] small{grid-column:1/-1}
dialog.case-file-review [data-page] select{width:100%}
dialog.case-file-review button:disabled{opacity:.6}
`,root);
let busy=false, saving=false;
const controller=new AbortController();
const guard=setInterval(()=>{try{check()}catch{root.close()}},500);
root.addEventListener('close',()=>{controller.abort();clearInterval(guard)});
root.oncancel=e=>{if(saving)e.preventDefault()};
root.onclose=()=>root.remove();
button(root,'Close',()=>{if(!saving)root.close()});
el('h3',selected?.borrowerName||'📥 Smart PDF Auto-Import',root);
el('p','PDF किंवा कोणताही फोटो (JPG, PNG, WebP, HEIC) निवडा. तपशील तपासून केसला लागू करा. अनेक फाइलचे तपशील फक्त मसुद्यात राहतील.',root);
for(const r of selected?.caseFiles||[]){
const details=el('details','',root);
const revCnt=(r.tags||[]).filter(t=>t==="Review").length;
el('summary',r.fileName+' · '+r.tags.length+' pages'+(revCnt?' · ⚠️ '+revCnt+' अस्पष्ट':''),details);
const find=el("input","",details);
find.type="search";find.placeholder="संपूर्ण PDF मध्ये शोधा";
const hits=el("div","",details);
let fullPages;
button(details,"सर्व पानांमध्ये शोधा",async()=>{
 check();
 const q=find.value.trim().toLocaleLowerCase();
 if(!q)return;
 hits.textContent="वाचत आहे…";
 if(!fullPages){
   const blob=await restoreFile(r,id=>api.read(selected.id,id));
   check();
   if(blob.type==="application/pdf"){
     const {readPages}=await import("./reader.mjs");
     const misses=new Set();
     const pages=await readPages(blob,(n,t)=>{check();hits.textContent=n+" / "+t},async()=>(await api.ocr()).createWorker("mar+eng"),controller.signal,n=>misses.add(n));
     fullPages={pages,missing:[...misses]};
   }else fullPages={pages:r.pageTexts||[],missing:[]};
 }
 check();
 hits.replaceChildren();
 let count=0;
 fullPages.pages.forEach((text,i)=>{
   const at=text.toLocaleLowerCase().indexOf(q);
   if(at<0)return;
   count++;
   el("p","पान "+(i+1)+" · "+text.slice(Math.max(0,at-50),at+q.length+70),hits);
 });
 el("p",count+" पानांवर मजकूर सापडला"+(fullPages.missing.length?" · OCR तपासा "+fullPages.missing.join(", "):""),hits);
});
const notePage=el("input","",details);
notePage.type="number";notePage.min="1";notePage.max=String(r.tags.length);notePage.value="1";notePage.setAttribute("aria-label","टीप पान क्रमांक");
const note=el("textarea","",details);note.maxLength=500;note.placeholder="पानाची टीप";
const showNote=()=>{note.value=r.pageNotes?.[notePage.value]||"";};
notePage.oninput=showNote;showNote();
button(details,"टीप सेव्ह करा",async()=>{
 check();
 if(!notePage.value||!notePage.checkValidity())throw Error("Check page");
 const pageNotes={...r.pageNotes,[notePage.value]:note.value.trim()};
 const caseFiles=selected.caseFiles.map(x=>x.sha256===r.sha256?{...x,pageNotes}:x);
 await api.save({...selected,caseFiles});check();root.close();await api.refresh(selected.id);
});
button(details,'🔬 अस्पष्ट पाने Deep Re-Scan करा (Auto-Fix)',async()=>{
check();status.textContent='📥 सेव्ह केलेली फाईल लोड होत आहे…';
const blob=await restoreFile(r,id=>api.read(selected.id,id));
const f=new File([blob],r.fileName,{type:r.mime||'application/pdf'});
await processFile(f,selected);
});
if(r.inferred?.length)el("p","Layout suggestions · p. "+r.inferred.join(", "),details);
for(const [k,v] of Object.entries(r.fields))el('div',(FIELD_LABELS[k]||k)+' · '+v+' (प. '+(r.source[k]||'manual')+')',details);
for(const event of r.events||[])el("p",event.kind+" · प. "+event.page+" · "+Object.values(event.facts).join(" · "),details);
let url;
root.addEventListener('close',()=>{if(url)URL.revokeObjectURL(url)});
for(const g of pageList(r.tags)){
button(details,g.tag+' · '+g.start+'–'+g.end,async()=>{
check();
if(!url){
const pdf=await restoreFile(r,id=>api.read(selected.id,id));
check();if(!root.open)return;
url=URL.createObjectURL(pdf);
}
const a=el('a','Open PDF · p. '+g.start,details);
a.rel='noopener noreferrer';a.target='_blank';a.href=url+'#page='+g.start;a.click();
});
}
}

if(!selected){
const unclearJobs=[];
for(const c of cases||[]){
for(const r of c.caseFiles||[]){
const rev=(r.tags||[]).filter(t=>t==="Review").length;
if(rev>0)unclearJobs.push({c,r,rev});
}
}
if(unclearJobs.length){
const totalRev=unclearJobs.reduce((a,x)=>a+x.rev,0);
const box=el('div','',root);
box.style.cssText='padding:10px;border-radius:10px;margin:8px 0 12px;background:rgba(245,158,11,0.12);border:1px solid rgba(245,158,11,0.4);';
el('div','🔬 आधी अपलोड केलेल्या '+unclearJobs.length+' PDF मध्ये एकूण '+totalRev+' अस्पष्ट पाने सापडली आहेत.',box).style.cssText='font-weight:700;font-size:0.84rem;margin-bottom:6px;';
const batchSt=el('div','नवीन Deep OCR + QR इंजिनने ही सर्व अस्पष्ट पाने आपोआप स्वच्छ करून रिकामे तपशील अपडेट करता येतील.',box);
batchSt.style.cssText='font-size:0.75rem;margin-bottom:8px;opacity:0.85;';
const batchBtn=button(box,'⚡ सर्व जुन्या PDF ऑटो Deep Re-Scan व सेव्ह करा ('+unclearJobs.length+')',async()=>{
check();
batchBtn.disabled=input.disabled=busy=true;
const revisions=new Map();
let fixedFiles=0,fixedPages=0,failed=0;
try{
const {readPages,preprocessForOcr,bounded:limit}=await import('./reader.mjs');
for(let idx=0;idx<unclearJobs.length;idx++){
if(!root.open)break;
const {r,rev}=unclearJobs[idx];
const c=revisions.get(unclearJobs[idx].c.id)||unclearJobs[idx].c;
batchSt.textContent='🔄 ('+(idx+1)+'/'+unclearJobs.length+') '+c.borrowerName+' — सेव्ह PDF लोड होत आहे…';
try{
const blob=await restoreFile(r,id=>api.read(c.id,id));
const f=new File([blob],r.fileName,{type:r.mime||'application/pdf'});
const layouts=[];
let pages;
if((r.mime||'application/pdf')!=='application/pdf'){
const bmp=await createImageBitmap(f);
let ocrW;
try{
const sc=Math.min(1,2100/Math.max(bmp.width,bmp.height));
const cv=document.createElement('canvas');cv.width=Math.ceil(bmp.width*sc);cv.height=Math.ceil(bmp.height*sc);
cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
const proc=await preprocessForOcr(cv,true);
ocrW=await limit((await api.ocr()).createWorker('mar+eng'),60000);
const {data:d}=await limit(ocrW.recognize(proc),45000);
pages=[String(d?.text||'').slice(0,80000)];
cv.width=1;cv.height=1;proc.width=1;proc.height=1;
}finally{bmp.close();await ocrW?.terminate().catch(()=>{});}
}else{
pages=await readPages(f,(p,t,mode='PDF')=>{
check();batchSt.textContent='🔬 ('+(idx+1)+'/'+unclearJobs.length+') '+c.borrowerName+' · '+mode+' '+p+'/'+t;
},api.ocr?async()=>{const mod=await api.ocr();check();return mod.createWorker('mar+eng')}:undefined,controller.signal,undefined,layouts);
}
const analysed=analyse(pages,layouts);
const newRev=analysed.tags.filter(t=>t==='Review').length;
const rec={
sha256:r.sha256,mime:r.mime||'application/pdf',roles:analysed.roles,starts:analysed.starts,
titles:analysed.titles,fileName:r.fileName,tags:[...analysed.tags],inferred:analysed.inferred,
fields:analysed.fields,events:analysed.events,originalFields:analysed.fields,source:analysed.source,
pageTexts:analysed.pageTexts,verified:false,pageSubDocIds:r.pageSubDocIds||[],uploadedAt:r.uploadedAt||new Date().toISOString()
};
if(r.verified)continue;
const updated=refillFromExistingFile(c,analysed.fields,rec,false,borrowers,false);
check();
revisions.set(c.id,await api.save(updated));
fixedFiles++;
if(rev>newRev)fixedPages+=(rev-newRev);
}catch{failed++;}
}
batchSt.textContent='✅ पूर्ण! '+fixedFiles+' जुन्या PDF अपडेट झाल्या ('+fixedPages+' अस्पष्ट पाने स्पष्ट झाली'+(failed?', '+failed+' अयशस्वी':'')+').';
if(fixedFiles>0&&api.refresh)await api.refresh(unclearJobs[0].c.id,false);
}finally{batchBtn.disabled=input.disabled=busy=false;}
});
}
}

const aiTopBar=el('div','',root);
aiTopBar.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 10px;border-radius:10px;margin:8px 0 10px;background:rgba(37,99,235,0.10);border:1px solid rgba(37,99,235,0.32);font-size:0.78rem;';
const aiTopTxt=el('span','',aiTopBar);
const refreshAiBar=async()=>{
const pm=await import('../core/pdf-ai-pro.js').catch(()=>null);
const hasKey=Boolean(pm?.getSavedGeminiKey?.());
aiTopTxt.textContent=hasKey?'⚡ Turbo AI Vision चालू (पाठवण्यापूर्वी पुष्टी आवश्यक)':'💡 2–3 सेकंदात अचूक फोटो स्कॅनसाठी मोफत Gemini AI Key जोडा';
aiTopBar.style.background=hasKey?'rgba(22,163,74,0.12)':'rgba(37,99,235,0.10)';
aiTopBar.style.borderColor=hasKey?'rgba(22,163,74,0.38)':'rgba(37,99,235,0.32)';
};
button(aiTopBar,'🔑 AI Key',async()=>{
const pm=await import('../core/pdf-ai-pro.js').catch(()=>null);
if(pm){pm.promptSetGeminiKey();await refreshAiBar();}
});
void refreshAiBar();
const pickRow=el('div','',root);
pickRow.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:6px 0;';
const input=el('input','',pickRow);input.type='file';input.multiple=true;input.accept='.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.avif,image/*';
const camInput=el('input','',pickRow);camInput.type='file';camInput.accept='image/*';camInput.setAttribute('capture','environment');camInput.style.display='none';
button(pickRow,'📷 थेट कॅमेरा फोटो',()=>{if(!busy)camInput.click();});
const status=el('p','',root),result=el('section','',root);
async function processFile(file,refillTarget=null){
result.replaceChildren();
input.disabled=busy=true;
try{
check();
const norm=await normalizeInputFile(file,msg=>{status.textContent=msg;});
file=norm.file;
const kind=norm.kind;
status.textContent="फाईल तपासत आहे…";
const sha256=await hash(await file.arrayBuffer());
const existing=refillTarget?null:cases.find(c=>c.caseFiles?.some(r=>r.sha256===sha256));
if(existing){
status.textContent="आधीच अपलोड आहे · "+[existing.borrowerName,existing.caseNo,existing.cnr].filter(Boolean).join(" · ");
button(result,"📂 सेव्ह केलेली कागदपत्रे उघडा",async()=>{check();root.close();await api.refresh(existing.id,true)});
button(result,"🔄 पुन्हा स्कॅन करून सर्व तपशील व पाने अपडेट करा",async()=>{await processFile(file,existing)});
if(api.removeFile)button(result,"🗑️ ही चुकीची PDF हटवा",async()=>{if(!confirm("ही PDF कायमची हटवायची का?"))return;await api.removeFile(existing,sha256);root.close();await api.refresh(existing.id,true)});
return;
}
const {readPages}=await import('./reader.mjs');
const missingPages=new Set();let missed=false;
const layouts=[];
let pages;
let autoAiRes=null,diagErr="";
const proModEarly=await import('../core/pdf-ai-pro.js').catch(()=>null);
const hasAiKey=Boolean(proModEarly?.getSavedGeminiKey?.());
if(kind!=="application/pdf"){
if(hasAiKey){
status.textContent="⚡ Turbo AI Vision फोटो वाचत आहे…";
try{
autoAiRes=await proModEarly.runAiVisionDeepRead(file,kind,["Review"],{silent:true,signal:controller.signal});
pages=[autoAiRes.extractedText||autoAiRes.summaryNote||""];
}catch(e){autoAiRes=null;diagErr="AI: "+(e?.message||"अयशस्वी");}
}
if(!autoAiRes){
status.textContent="⚡ फास्ट OCR · 1 / 1";
const image=await createImageBitmap(file);
try{
check();controller.signal.throwIfAborted();
const scale=Math.min(1,1400/Math.max(image.width,image.height));
const canvas=document.createElement("canvas");
canvas.width=Math.ceil(image.width*scale);canvas.height=Math.ceil(image.height*scale);
canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
const {bounded:limit,preprocessForOcr}=await import("./reader.mjs");
const enhanced=await preprocessForOcr(canvas,false);
const worker=await getWarmOcrWorker(api,limit);
controller.signal.throwIfAborted();
let {data}=await limit(worker.recognize(enhanced),35000);
enhanced.width=1;enhanced.height=1;
if((data.confidence||0)<50||(data.text||"").trim().length<35){
status.textContent="🔬 अस्पष्ट फोटो — Deep Enhance OCR…";
const deepCv=await preprocessForOcr(canvas,true);
const r2=await limit(worker.recognize(deepCv),35000);
deepCv.width=1;deepCv.height=1;
if((r2.data.text||"").trim().length>(data.text||"").trim().length||(r2.data.confidence||0)>(data.confidence||0))data=r2.data;
}
pages=[(data.confidence>=25||/[\u0900-\u097f]{3}|[A-Za-z]{4}/.test(data.text||""))?data.text.slice(0,80000):""];
missed=!pages[0];
canvas.width=1;canvas.height=1;
}catch(e){pages=[""];missed=true;diagErr=(diagErr?diagErr+" | ":"")+"OCR: "+(e?.message||"अयशस्वी");}finally{image.close();}
}
}else pages=await readPages(file,(n,total,phase="PDF")=>{check();status.textContent=phase+" · "+n+" / "+total},api.ocr?async()=>{
const tess=await api.ocr();
check();return tess.createWorker("mar+eng");
}:undefined,controller.signal,n=>{missed=true;missingPages.add(n)},layouts);
if(!root.open)return;
check();
const data=analyse(pages,layouts);
if(kind==="application/pdf"&&hasAiKey&&(data.tags.includes("Review")||Object.keys(data.fields).length<2)){
status.textContent="⚡ Turbo AI Vision अस्पष्ट पाने वाचत आहे…";
try{autoAiRes=await proModEarly.runAiVisionDeepRead(file,kind,data.tags,{silent:true,signal:controller.signal});}catch{}
}
if(autoAiRes){
for(const [k,v] of Object.entries(autoAiRes.fields||{})){
if(v&&(!data.fields[k]||kind!=="application/pdf")){data.fields[k]=v;data.source[k]="AI";}
}
if(autoAiRes.docSlot&&slots.includes(autoAiRes.docSlot)&&data.tags.length===1&&(data.tags[0]==="Review"||kind!=="application/pdf")){
data.tags[0]=autoAiRes.docSlot;
}
}
const match=matchCases(cases,data);
if(!refillTarget&&match.blocked)throw Error('Multiple CNRs or duplicate case records. Review separately.');
const locked=refillTarget||selected;
if(locked&&(!compatible(locked,data.fields)||(!refillTarget&&match.exact&&match.candidates[0].id!==locked.id)))throw Error('CNR belongs to another case');
const suggestion=locked||(match.exact?match.candidates[0]:data.tags.includes("Execution")?null:match.suggested);
status.textContent=refillTarget?'पुन्हा स्कॅन पूर्ण · रिकामे तपशील भरा':match.exact?'CNR जुळला':selected?'निवडलेली केस':suggestion?'जुळणारी केस सुचवली · तपासून सेव्ह करा':'तपशील तयार आहेत · सेव्ह करा';
if(data.inferred.length)el("p","लेआउट अंदाज · प. "+data.inferred.join(", "),result);
if(missed)el("p","OCR अपूर्ण. पाने तपासा · "+([...missingPages].join(", ")||"1"),result);
if(!pages.some(t=>/[\p{L}]{2}/u.test(t)))el("p","मजकूर सापडला नाही. मूळ फाईल सेव्ह होईल.",result);
const target=el('select','',result);
option(target,'केस निवडा','');
for(const c of locked?[locked]:match.exact?match.candidates:[...new Set([...match.candidates,...cases])]){
if(compatible(c,data.fields))option(target,[c.borrowerName,c.caseNo,c.cnr,c.status].filter(Boolean).join(' · '),c.id);
}
if(!locked&&!match.exact)option(target,'✨ नवीन केस तयार करा (New Case)','+');
if(suggestion)target.value=suggestion.id;
else if(!locked&&!match.exact&&match.candidates.length===0&&data.fields.borrowerName)target.value='+';
if(!locked&&!suggestion&&match.candidates.length>0){const w=el("p","⚠️ याच व्यक्तीची आधीची केस सापडली आहे! डुप्लिकेट टाळण्यासाठी वरून जुनी केस निवडा.",result);w.style.cssText="color:#f59e0b;font-weight:700;margin:6px 0";}
const type=el('select','',result);
for(const t of ['summary37','civil','execution','ni138','notice'])option(type,t,t);
const joinedFirst=pages.slice(0,5).join("\n");
if(data.tags.includes("Execution"))type.value="execution";
else if(/section\s*138\b|n\.?i\.?\s*act/i.test(joinedFirst))type.value="ni138";
else if(/sum(?:mary)?\s*(?:civil\s*)?suit|order\s*(?:xxxvii|37)/i.test(joinedFirst))type.value="summary37";
else type.value="civil";
const parent=el("select","",result);
option(parent,"मूळ केस (दरखास्त असल्यास)…","");
for(const c of cases)if(c.caseType!=="execution"&&c.id!==locked?.id)option(parent,[c.borrowerName,c.caseNo,c.cnr].filter(Boolean).join(" · "),c.id);
const changes=el("p","",result);
function showTarget(){
type.hidden=target.value!=="+";
const c=cases.find(x=>x.id===target.value);
parent.hidden=(c?.caseType||type.value)!=="execution";
parent.value=c?.parentCaseId||(match.candidates.length===1&&match.candidates[0].caseType!=="execution"?match.candidates[0].id:"");
const differences=Object.entries(data.fields).filter(([key,v])=>c?.[key]&&String(c[key])!==String(v));
changes.textContent=differences.map(([k,v])=>(FIELD_LABELS[k]||k)+" · जुने "+c[k]+" / PDF "+v).join(" | ");
}
type.onchange=target.onchange=showTarget;showTarget();

const proMod=await import('../core/pdf-ai-pro.js').catch(()=>null);
if(proMod){
const radarBox=el('div','',result);
radarBox.style.cssText='padding:8px 10px;border-radius:8px;margin:8px 0;background:rgba(59,130,246,0.09);border:1px solid rgba(59,130,246,0.28);font-size:0.78rem;';
const renderRadar=()=>{
const r=proMod.computeMissingDocRadar(type.value,data.tags,pages);
radarBox.innerHTML='<strong>📡 कागदपत्र रडार ('+type.value+'):</strong> '
+(r.found.length?'<span style="color:#16a34a;">✅ '+r.found.join(', ')+'</span>':'')
+(r.missing.length?'<div style="color:#d97706;margin-top:3px;">⚠️ मिसिंग: '+r.missing.join(', ')+'</div>':'<div style="color:#16a34a;margin-top:3px;">🎉 सर्व मुख्य कागदपत्रे सापडली!</div>');
};
renderRadar();
const prevOnChange=type.onchange;
type.onchange=()=>{prevOnChange?.();renderRadar();};

const proBar=el('div','',result);
proBar.style.cssText='display:flex;gap:6px;flex-wrap:wrap;margin:8px 0;';
const aiMsg=el('p','',result);
aiMsg.style.cssText='font-size:0.76rem;margin:4px 0;color:#2563eb;';
const aiBtn=button(proBar,'✨ AI Deep Read (अस्पष्ट/हस्तलिखित)',async()=>{
aiBtn.disabled=true;aiMsg.textContent='✨ AI Vision अस्पष्ट व हस्तलिखित पाने वाचत आहे...';
try{
const res=await proMod.runAiVisionDeepRead(file,kind,data.tags);
let filled=0;
for(const [k,val] of Object.entries(res.fields)){
let inp=editors.get(k);
if(!inp){
const cell=el("label",(FIELD_LABELS[k]||k)+" · ✨ AI",result);
inp=el("input","",cell);inp.maxLength=150;editors.set(k,inp);
}
if(!inp.value||overwrite.checked){inp.value=val;inp.readOnly=false;inp.style.borderColor="#16a34a";filled++;}
}
aiMsg.textContent='✅ AI Deep Read पूर्ण ('+filled+' तपशील भरले): '+res.summaryNote;
}catch(e){aiMsg.textContent='⚠️ '+(e?.message||'AI स्कॅन अयशस्वी');}
finally{aiBtn.disabled=false;}
});
button(proBar,'🔑 AI Key',()=>{
const k=proMod.promptSetGeminiKey();
aiMsg.textContent=k?'✅ Gemini AI Key सेव्ह झाली!':'ℹ️ Gemini AI Key काढून टाकली.';
});
button(proBar,'🧼 स्पष्ट प्रत (Clean PNG)',async()=>{
aiMsg.textContent='🧼 पान स्वच्छ करून डाउनलोड होत आहे...';
try{await proMod.downloadCleanEnhancedPage(file,kind,1);aiMsg.textContent='✅ स्पष्ट केलेली प्रत (PNG) डाउनलोड झाली!';}
catch(e){aiMsg.textContent='⚠️ '+(e?.message||'डाउनलोड अयशस्वी');}
});
}

const filledCnt=Object.keys(data.fields).length;
el('h4','🎯 ऑटो-फिल तपशील ('+filledCnt+' भरले'+(autoAiRes?.docSlot?' · 🧾 '+autoAiRes.docSlot:'')+')',result);
if(autoAiRes?.summaryNote){const sn=el('p','⚡ AI सारांश: '+autoAiRes.summaryNote,result);sn.style.cssText='font-size:0.78rem;color:#15803d;font-weight:600;margin:4px 0 8px;';}
if(diagErr){const de=el('p','⚠️ निदान (Diagnostic): '+diagErr,result);de.style.cssText='font-size:0.76rem;color:#dc2626;font-weight:600;margin:4px 0 8px;background:rgba(220,38,38,0.08);padding:6px 8px;border-radius:6px;';}
const rawPreview=pages.join('\n').trim();
if(rawPreview){const rd=el('details','',result);rd.style.margin='4px 0 8px';el('summary','📄 वाचलेला मजकूर पहा ('+rawPreview.length+' अक्षरे)',rd);const pre=el('pre',rawPreview.slice(0,2500),rd);pre.style.cssText='white-space:pre-wrap;font-size:0.72rem;max-height:180px;overflow:auto;padding:6px;background:rgba(148,163,184,0.12);border-radius:6px;';}
if(data.conflicts.length)el("p","विसंगत मूल्ये वगळली · "+data.conflicts.join(", "),result);
const editors=new Map();
for(const k of new Set(["borrowerName","mobile","cnr","caseNo","courtName","claimAmount","decreePrincipal","courtInterestPct","courtInterestStartDate","decreeDate","challan","challanGrn","loanDate","noticeDate","filingDate","hearing","advocateName","advocateMobile","trackingNo",...Object.keys(data.fields)])){
if(!["borrowerName","cnr","caseNo","courtName","claimAmount"].includes(k)&&!data.fields[k])continue;
const cell=el("label",(FIELD_LABELS[k]||k)+(data.source[k]?" · प. "+data.source[k]:" · manual"),result);
const field=el("input","",cell);field.value=data.fields[k]||"";field.maxLength=150;if(data.fields[k])field.style.borderLeft="3px solid #16a34a";
field.readOnly=k==="cnr"&&Boolean(field.value);editors.set(k,field);
}
for(const event of data.events)el("p",event.kind+" · प. "+event.page+" · "+Object.entries(event.facts).map(([k,v])=>k+" "+v).join(" · "),result);
const tags=[...data.tags];
const preview=el('a','मूळ फाईल पहा (Review)',result);
preview.href=URL.createObjectURL(file.slice(0,file.size,kind));preview.target='_blank';preview.rel='noopener noreferrer';
root.addEventListener('close',()=>URL.revokeObjectURL(preview.href));
const summary=el("p","",result);
summary.dataset.pending="";summary.setAttribute("role","status");
const advanced=el("details","",result);
el("summary","कागदपत्रे विभाग · बदल करायचे असल्यास",advanced);
advanced.addEventListener("toggle",function buildEditor(){
if(!advanced.open)return;
advanced.removeEventListener("toggle",buildEditor);
const controls=[];
const all=el('select','',advanced);option(all,'Assign page range…','');
const start=el("input","",advanced),end=el("input","",advanced);
for(const x of [start,end]){x.type="number";x.min="1";x.max=String(pages.length);x.value="1";x.style.width="5em"}
start.setAttribute("aria-label","From page");end.setAttribute("aria-label","To page");
for(const slot of slots)option(all,slot,slot);
button(advanced,"Apply range",()=>{
if(!all.value||!start.checkValidity()||!end.checkValidity()||!start.value||!end.value||+end.value<+start.value)throw Error("Check page range");
tags.fill(all.value,+start.value-1,+end.value);
for(const x of controls.slice(+start.value-1,+end.value))x.value=all.value;
updateReview();
});
const list=el('div','',advanced);list.style.cssText='max-height:32vh;overflow:auto';
for(const [i,tag] of data.tags.entries()){
const row=el('div','',list);row.style.padding='5px';row.dataset.page=String(i+1);
el('b',(i+1)+'  ',row);
const s=el('select','',row);controls.push(s);
for(const slot of slots)option(s,slot,slot);
s.value=tag;
s.setAttribute("aria-label","Page "+(i+1));
s.addEventListener("change",()=>{tags[i]=s.value;updateReview()});
el('small',' '+(pages[i].slice(0,90)||'Scan • review manually'),row);
}
const indexLabel=el('label','Optional saved page index (.json) ',advanced);
const indexInput=el('input','',indexLabel);
indexInput.type='file';indexInput.accept='.json';
indexInput.onchange=async()=>{
const f=indexInput.files[0];if(!f||busy)return;
save.disabled=input.disabled=true;
try{
if(f.size>65536)throw Error('Index is too large');
const loaded=readIndex(JSON.parse(await f.text()),sha256,controls.length);
tags.splice(0,tags.length,...loaded);
controls.forEach((s,i)=>s.value=tags[i]);
status.textContent='Index verified against PDF · '+tags.length+' pages';
}catch(e){status.textContent=e.message}
finally{save.disabled=input.disabled=false;updateReview()}
};
button(advanced,'Export page index',()=>{
const groups=pageList(tags).map(({tag,start,end})=>({from:start,to:end,slot:tag}));
const a=el('a');a.download='case-index.json';a.href=URL.createObjectURL(new Blob([JSON.stringify({version:1,sha256,groups})],{type:'application/json'}));
a.click();setTimeout(()=>URL.revokeObjectURL(a.href),10000);
});
});
function updateReview(){
const pending=tags.filter(t=>t==="Review").length;
summary.textContent=(tags.length-pending)+" / "+tags.length+" पाने ओळखली"+(pending?" · "+pending+" अस्पष्ट पाने मूळ फाईलसह जतन":"");
}
const label=el("label","",result);
const apply=el("input","",label);apply.type="checkbox";apply.checked=false;
label.append(" PDF मधील सर्व तपशील, तारखा व हिशोब ऑटो-फिल करा");
const owLbl=el("label","",result);owLbl.style.display="block";
const overwrite=el("input","",owLbl);overwrite.type="checkbox";overwrite.checked=false;
owLbl.append(" जुनी चुकीची माहिती PDF मधील अचूक माहितीने बदला (Overwrite)");
const save=button(result,refillTarget?'✅ रिकामे तपशील अपडेट करा':'✅ सेव्ह व फाईल करा',async()=>{
check();
if(!target.value)throw Error('कृपया केस निवडा');
const fields=Object.fromEntries([...editors].map(([k,inp])=>[k,inp.value.trim()]).filter(([,v])=>v));
if(fields.cnr){
fields.cnr=fields.cnr.replace(/[\s-]/g,"").toUpperCase();
if(!/^[A-Z0-9]{16}$/.test(fields.cnr))throw Error("Check CNR");
if(cases.some(x=>x.id!==target.value&&x.cnr?.replace(/[\s-]/g,"").toUpperCase()===fields.cnr))throw Error("CNR belongs to another case");
}
if(target.value==="+"&&!fields.borrowerName)throw Error("प्रतिवादीचे नाव टाका");
const c=refillTarget||(target.value==='+'?api.create(fields.borrowerName,type.value,fields.cnr,sha256):cases.find(x=>x.id===target.value));
if(!c||(!apply.checked&&!c.cnr&&fields.cnr))throw Error('Confirm CNR before creating a case');
if(!refillTarget&&c.borrowerName&&fields.borrowerName&&fields.borrowerName.toLowerCase()!==c.borrowerName.toLowerCase()&&!confirm("वेगळी नावे: "+c.borrowerName+" / "+fields.borrowerName+". खात्री आहे का?"))return;
if(!refillTarget&&target.value==="+"&&match.candidates.length&&!confirm("समान नावाची केस आधीच आहे. वेगळी नवीन केस बनवायची का?"))return;
if(overwrite.checked&&!apply.checked)throw Error("Confirm fields first");
if(apply.checked){
 const diff=Object.entries(fields).map(([k,v])=>k+" · "+(c[k]??"—")+" → "+v).join("\n");
 if(!confirm("तपशील तपासा. निर्णय तारखेमुळे केस बंद होऊ शकते. चलनामुळे खर्च नोंदवला जाऊ शकतो.\n"+diff+"\nबदल लागू करायचे?"))return;
}
const staged=[],record={sha256,mime:kind,roles:data.roles.map((role,i)=>tags[i]===data.tags[i]?role:"Review"),
starts:data.starts,titles:Object.fromEntries(Object.entries(data.titles).filter(([n])=>tags[n-1]==="Review")),
fileName:file.name.slice(0,180),tags:[...tags],inferred:data.inferred.filter(n=>tags[n-1]===data.tags[n-1]),
fields,events:data.events.map(e=>({...e,kind:tags[e.page-1]})),originalFields:data.fields,source:data.source,
pageTexts:data.pageTexts,verified:apply.checked,pageSubDocIds:staged,uploadedAt:new Date().toISOString()};
const next=refillTarget
?refillFromExistingFile(c,fields,record,apply.checked,borrowers,overwrite.checked)
:reviewedCase(c,fields,record,apply.checked,borrowers,overwrite.checked);
if(!parent.hidden&&parent.value&&next.caseType==="execution")next.parentCaseId=parent.value;
saving=true;
input.disabled=busy=true;save.disabled=true;
try{
if(!refillTarget){
await storeFile(file,(id,url)=>{check();status.textContent='अपलोड होत आहे (भाग '+staged.length+')…';return api.write(c.id,id,url)},staged);
}
check();await api.save(next);
}catch(e){
for(let i=0;i<staged.length;i+=6)await api.discard(c.id,staged.slice(i,i+6)).catch(()=>{status.textContent='Check incomplete upload'});
throw e;
}finally{input.disabled=busy=saving=false}
root.close();await api.refresh(next.id);
});
updateReview();
}catch(e){status.textContent=e.message}finally{input.disabled=busy=false}
}
async function processBatchPhotos(fileList){
if(!selected){
status.textContent="अनेक फाइलसाठी प्रथम एक केस उघडा. कोणतीही फाइल सेव्ह केली नाही.";
return;
}
result.replaceChildren();
input.disabled=busy=saving=true;
let curCase=selected,savedCnt=0,fieldsAdded=0,failedCnt=0;
try{
const proModB=await import('../core/pdf-ai-pro.js').catch(()=>null);
const useAi=Boolean(proModB?.getSavedGeminiKey?.());
const {bounded:limit,preprocessForOcr}=await import('./reader.mjs');
for(let i=0;i<fileList.length;i++){
if(!root.open)break;
const staged=[];
try{
check();
status.textContent='📸 ('+(i+1)+'/'+fileList.length+') फोटो तयार होत आहे…';
const norm=await normalizeInputFile(fileList[i],m=>{status.textContent='📸 ('+(i+1)+'/'+fileList.length+') '+m;});
const f=norm.file,k=norm.kind;
const sha=await hash(await f.arrayBuffer());
if(curCase.caseFiles?.some(r=>r.sha256===sha)){continue;}
let pages=[''],aiR=null;
if(k!=='application/pdf'&&useAi){
status.textContent='⚡ ('+(i+1)+'/'+fileList.length+') Turbo AI Vision स्कॅन…';
try{aiR=await proModB.runAiVisionDeepRead(f,k,['Review'],{silent:true,signal:controller.signal});pages=[aiR.extractedText||aiR.summaryNote||''];}catch{aiR=null;}
}
const layouts=[];
if(k==='application/pdf'){
 const {readPages}=await import('./reader.mjs');
 pages=await readPages(f,(p,t)=>{check();status.textContent=f.name+' · '+p+'/'+t},async()=> (await api.ocr()).createWorker('mar+eng'),controller.signal,undefined,layouts);
}
if(!aiR&&k!=='application/pdf'){
status.textContent='⚡ ('+(i+1)+'/'+fileList.length+') फास्ट OCR…';
const bmp=await createImageBitmap(f);
try{
const sc=Math.min(1,1400/Math.max(bmp.width,bmp.height));
const cv=document.createElement('canvas');cv.width=Math.ceil(bmp.width*sc);cv.height=Math.ceil(bmp.height*sc);
cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
const enh=await preprocessForOcr(cv,false);
const w=await getWarmOcrWorker(api,limit);
const {data:d}=await limit(w.recognize(enh),35000);
pages=[String(d?.text||'').slice(0,80000)];
cv.width=1;cv.height=1;enh.width=1;enh.height=1;
}finally{bmp.close();}
}
const analysed=analyse(pages,layouts);
if(aiR){
for(const [fk,fv] of Object.entries(aiR.fields||{})){if(fv){analysed.fields[fk]=fv;analysed.source[fk]='AI';}}
if(aiR.docSlot&&slots.includes(aiR.docSlot))analysed.tags[0]=aiR.docSlot;
}
if(!compatible(curCase,analysed.fields))throw Error("CNR conflict");
const rec={sha256:sha,mime:k,roles:analysed.roles,starts:analysed.starts,titles:analysed.titles,
fileName:f.name.slice(0,180),tags:[...analysed.tags],inferred:analysed.inferred,fields:analysed.fields,
events:analysed.events,originalFields:analysed.fields,source:analysed.source,pageTexts:analysed.pageTexts,
verified:false,pageSubDocIds:staged,uploadedAt:new Date().toISOString()};
await storeFile(f,(id,url)=>{check();return api.write(curCase.id,id,url)},staged);
const next=reviewedCase(curCase,analysed.fields,rec,false,borrowers,false);
check();
curCase=await api.save(next);
fieldsAdded+=Object.keys(analysed.fields).length;
savedCnt++;
}catch(e){
failedCnt++;
el("p",fileList[i].name+" · "+(e?.message||"Upload failed"),result);
for(let j=0;j<staged.length;j+=6)await api.discard(curCase.id,staged.slice(j,j+6)).catch(()=>el("p","Cleanup pending",result));
}
}
status.textContent='✅ बॅच पूर्ण! '+savedCnt+' फाइल सेव्ह झाल्या. तपशील लागू करण्यासाठी तपासा ('+fieldsAdded+' तपशील काढले'+(failedCnt?', '+failedCnt+' अयशस्वी':'')+').';
if(savedCnt>0&&api.refresh)await api.refresh(curCase.id,false);
}finally{input.disabled=busy=saving=false;}
}
input.onchange=async()=>{
if(busy)return;
if(api.initial){const f=api.initial;api.initial=null;await processFile(f,null);return;}
const files=Array.from(input.files||[]);
if(!files.length)return;
if(files.length>1)await processBatchPhotos(files);
else await processFile(files[0],null);
};
camInput.onchange=async()=>{
if(busy)return;
const f=camInput.files?.[0];camInput.value='';
if(f)await processFile(f,null);
};
root.showModal();
if(api.initial)void input.onchange();
}
export async function showGroup(api){
const {selected:c,record,group:g,check}=api;
check();
const dialog=el("dialog","",document.body);
dialog.style.cssText="width:min(96vw,780px);max-height:90vh;box-sizing:border-box;overflow:auto;padding:12px;color:CanvasText;background:Canvas;border-radius:12px";
const controller=new AbortController();
let url;
const guard=setInterval(()=>{try{check()}catch{dialog.close()}},500);
dialog.onclose=()=>{controller.abort();clearInterval(guard);if(url)URL.revokeObjectURL(url);dialog.remove()};
button(dialog,"Close",()=>dialog.close());
el("strong",g.title+" · "+g.role,dialog);
const status=el("p","Verifying original…",dialog);
dialog.showModal();
try{
const pdf=await restoreFile(record,id=>{check();controller.signal.throwIfAborted();return api.read(c.id,id)});
check();if(!dialog.open)return;
url=URL.createObjectURL(pdf);
const link=el("a","⬇️ मूळ PDF डाउनलोड करा · "+record.fileName,dialog);
link.href=url;link.download=record.fileName;link.style.cssText="display:block;margin:6px 0 8px;word-break:break-word";
if(pdf.type!=="application/pdf"){
const image=el("img","",dialog);image.style.width="100%";image.src=url;status.textContent="Verified original";return;
}
const {readPages}=await import("./reader.mjs");
await readPages(pdf,undefined,undefined,controller.signal,undefined,undefined,async doc=>{
check();controller.signal.throwIfAborted();
let at=g.start;
const total=g.end-g.start+1;
const nav=el("div","",dialog);nav.style.cssText="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0";
const prev=el("button","← मागील",nav),next=el("button","पुढील →",nav);
let jump=null;
if(total>1){
jump=el("select","",nav);jump.style.cssText="min-height:40px;padding:4px 8px";
for(let p=g.start;p<=g.end;p++)option(jump,"पान "+(p-g.start+1)+" / "+total+" (PDF #"+p+")",String(p));
jump.onchange=()=>draw(Number(jump.value)).catch(e=>{status.textContent=e.message});
}
prev.onclick=()=>draw(at-1).catch(e=>{status.textContent=e.message});
next.onclick=()=>draw(at+1).catch(e=>{status.textContent=e.message});
const canvas=el("canvas","",dialog);canvas.style.cssText="width:100%;display:block;margin:8px auto";
async function draw(n){
if(n<g.start||n>g.end)return;
check();controller.signal.throwIfAborted();
prev.disabled=next.disabled=true;
const page=await doc.getPage(n);
try{
const view=page.getViewport({scale:1});
const viewport=page.getViewport({scale:Math.min(2.5,1900/Math.max(view.width,view.height))});
canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
await page.render({canvas,viewport}).promise;
check();at=n;if(jump)jump.value=String(n);
status.textContent="पान "+(n-g.start+1)+" / "+total+" (PDF पृ. "+g.start+"–"+g.end+") · SHA-256 OK";
}finally{page.cleanup();prev.disabled=at<=g.start;next.disabled=at>=g.end}
}
await draw(at);
if(dialog.open)await new Promise(resolve=>dialog.addEventListener("close",resolve,{once:true}));
});
}catch(e){if(dialog.open)status.textContent="Preview unavailable · "+e.message}
}

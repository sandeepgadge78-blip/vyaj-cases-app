import {test} from "node:test";
import assert from "node:assert/strict";
const user={uid:"owner"};
let licenses=[{id:"owner-only"}];
const fake={collection:()=>fake,doc:()=>fake,get:async()=>({exists:!!licenses,data:()=>({items:licenses})})};
globalThis.window={addEventListener(){},firebase:{apps:[1],app:()=>({}),auth:()=>({currentUser:user}),firestore:()=>fake}};
const {setState}=await import("../src/core/store.js");
setState({user});
const repo=await import("../src/data/cases-repo.js");
const intake=await import("../src/features/case-intake.js");
const vault=await import("../src/features/cases-vault.js");
const license=await import("../src/features/license-vault.js");
const recovery=await import("../src/features/vasuli-pro.js");
const ai=await import("../src/core/pdf-ai-pro.js");
const base={id:"A",caseType:"civil",status:"active",claimAmount:100000,borrowerName:"Example"};
const totals=repo.computeCasesPortfolioTotals;
test("closed receipts cannot reduce active claims",()=>{
 const t=totals([base,{...base,id:"B",status:"closed",recoveredTotal:80000}]);
 assert.equal(t.netPendingPaise,10000000n);assert.equal(t.recoveredPaise,8000000n);
});
test("linked copies excluded from all totals",()=>{
 assert.deepEqual(totals([base,{...base,id:"B",duplicateOf:"A",expensesTotal:10}]),totals([base]));
});
test("overpayment stays on originating case",()=>{
 assert.equal(totals([base,{...base,id:"B",recoveredTotal:150000}]).netPendingPaise,10000000n);
});
test("deposits and withdrawals stay separate down to paise",()=>{
 const t=recovery.computeCaseVasuliStats({...base,salaryReceipts:[{amount:0.1,status:"withdrawn"},{amount:0.2,status:"withdrawn"},{amount:10,status:"pending"}]});
 assert.equal(t.withdrawnTotal,0.3);assert.equal(t.courtPendingTotal,10);assert.equal(t.balanceRemaining,99989.7);
});
test("unverified OCR cannot post expenses or close cases",()=>{
 const fields={decided:"2026-01-01",challan:"500"};
 const record={sha256:"abcdef",verified:false,fields};
 assert.throws(()=>intake.reviewedCase(base,fields,record,true),/Confirm/);
 const row=intake.reviewedCase(base,fields,record,false);
 assert.equal(row.status,"active");assert.equal(row.expensesTotal,undefined);
 assert.throws(()=>intake.refillFromExistingFile(row,fields,record,true),/Confirm/);
});
test("verified field application checks amounts",()=>{
 assert.throws(()=>intake.reviewedCase(base,{claimAmount:"-20"},{verified:true},true));
});
test("chunk roundtrip and incomplete restore prevention",async()=>{
 const file=new Blob([new Uint8Array(1000000).fill(17)]),ids=[],blobs=new Map();
 await intake.storeFile(file,(id,data)=>blobs.set(id,data),ids);
 const record={sha256:await intake.hash(await file.arrayBuffer()),pageSubDocIds:ids};
 assert.equal(ids.length,3);
 assert.equal((await intake.restoreFile(record,id=>blobs.get(id))).size,file.size);
 const backup={backupKind:"full",courtCases:[{...base,caseFiles:[record]}],courtDocuments:ids.map(id=>({caseId:"A",doc:{id,dataUrl:blobs.get(id)}}))};
 const parse=()=>vault.parseBackupFile(new Blob([JSON.stringify(backup)]));
 await parse(); backup.courtDocuments.pop();await assert.rejects(parse);
});
test("reject duplicate restore IDs",async()=>{
 await assert.rejects(vault.parseBackupFile(new Blob([JSON.stringify([base,base])])),/duplicate/);
});
test("encrypted vault roundtrip",async()=>{
 const {jsonString}=await vault.encryptCasesBackup({courtCases:[base]},"synthetic passphrase");
 assert.deepEqual(await vault.decryptVyajBackup(JSON.parse(jsonString),"synthetic passphrase"),{courtCases:[base]});
});
test("license cache isolated on owner switch",async()=>{
 assert.equal((await license.syncLicensesFromCloud(user.uid)).length,1);
 setState({user:{uid:"B"}});licenses=null;
 assert.deepEqual(license.getSavedLicenses(),[]);
 assert.deepEqual(await license.syncLicensesFromCloud("B"),[]);
 setState({user});
});
test("AI requests use headers and are aborted on lock",async()=>{
 const original=globalThis.fetch;
 window.prompt=()=>"fake-test-value";
 globalThis.fetch=async(url,options)=>({url,options});
 try{
  const key=ai.promptSetGeminiKey();
  const {url,options}=await ai.geminiRequest("model",key,{});
  assert.ok(!url.includes(key));assert.equal(options.headers["x-goog-api-key"],key);
  ai.clearGeminiSession();assert.ok(options.signal.aborted);assert.equal(ai.getSavedGeminiKey(),"");
 }finally{globalThis.fetch=original;}
});
test("duplicate review preserves matches and excludes linked children",async()=>{
 const rows=[base,{...base,id:"B"},{...base,id:"C",duplicateOf:"A"}];
 assert.deepEqual(await repo.reviewDuplicateGroups(rows,()=>true),[[base,rows[1]]]);
 assert.equal(await repo.reviewDuplicateGroups(rows,()=>false),null);
});
test("outside recovery survives salary deposit, withdrawal and reversal",()=>{
 const prev={...base,recoveredTotal:123.45};
 const receipt={amount:100,status:"court_deposited"};
 const dep=recovery.syncCaseVasuliTotals({...prev,salaryReceipts:[receipt]},prev);
 assert.equal(dep.recoveredTotal,123.45);assert.equal(dep.courtDepositedTotal,100);
 const paid=recovery.syncCaseVasuliTotals({...dep,salaryReceipts:[{...receipt,status:"withdrawn"}]},dep);
 assert.equal(paid.recoveredTotal,223.45);assert.equal(paid.courtWithdrawnTotal,100);
 const reversed=recovery.syncCaseVasuliTotals({...paid,salaryReceipts:[]},paid);
 assert.equal(reversed.recoveredTotal,123.45);assert.equal(reversed.courtWithdrawnTotal,0);
});
test("unverified PDF cannot become claim via fallback",()=>{
 assert.equal(repo.getEffectivePrincipal({caseFiles:[{verified:false,fields:{claimAmount:"500"}}]}),0);
});

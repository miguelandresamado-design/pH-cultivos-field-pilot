import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import {pathToFileURL} from "node:url";
import {JSDOM} from "jsdom";
import {IDBFactory} from "fake-indexeddb";
const root=path.resolve("piloto/app"), profile=process.argv[2];
const mod=p=>import(pathToFileURL(path.join(root,p)).href);
const w=new JSDOM(await fs.readFile(path.join(root,"index.html"),"utf8"),{url:`https://test.invalid/piloto/app/${profile?`?perfil=${profile}#/farms`:""}`}).window;
w.scrollTo=()=>{};
for(const [k,v] of Object.entries({window:w,document:w.document,history:w.history,location:w.location,navigator:w.navigator,localStorage:w.localStorage,indexedDB:new IDBFactory(),Option:w.Option}))
 Object.defineProperty(globalThis,k,{value:v,configurable:true,writable:true});
globalThis.fetch=async url=>{const u=new URL(url);assert(u.pathname.startsWith(path.dirname(root)+"/"));return new Response(await fs.readFile(u,"utf8"));};
const $=s=>document.querySelector(s), change=(el,v)=>{el.value=v;el.dispatchEvent(new w.Event("change"));};
const wait=async fn=>{for(let i=0;i<150;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error($("#app").textContent);};
let scoped, catalog;
if(profile){
 const {selectedProfile,profileCatalog}=await mod("profiles.js");
 catalog=profileCatalog;
 ({APP_CONFIG:scoped}=await mod("config.js"));
 if(!selectedProfile.north) {
   const oldDB=await mod(selectedProfile.path+"assets/js/core/db.js");
   oldDB.setStorageScope(scoped.storageScope);
   await oldDB.put("farms",{id:"old-farm",code:"TEST",name:"Finca que ya guardé",technician_id:scoped.technicianId,region:""});
   if(catalog) {
     const {importFarmCatalog}=await mod(selectedProfile.path+"assets/js/modules/farms.js");
     await importFarmCatalog({format:"ph-a-la-vista-catalog",version:1,scope:scoped.storageScope,farms:[{...catalog[0],name:"Nombre guardado previamente"}]},scoped);
   }
 }
}
await mod("launch.js");
if(!profile){
 change($("[name=country]"),"Colombia");
 assert.equal($("[name=crop]").value,"Café");
 assert.equal($("[name=profile]").options.length,4);
 assert.equal($("[name=profile]").closest("label").hidden,false);
 change($("[name=country]"),"Costa Rica");
 change($("[name=crop]"),"Banano");
 assert.equal($("[name=profile]").value,"robert-arrieta");
 assert.equal($("[name=profile]").closest("label").hidden,true);
 change($("[name=crop]"),"Café");
 assert.equal($("[name=profile]").value,"jeudy-mora");
 change($("[name=country]"),"El Salvador");
 change($("[name=crop]"),"Café");
 assert.equal($("[name=profile]").value,"mardoqueo-barrera-gt");
 change($("[name=crop]"),"Caña");
 assert.equal($("[name=profile]").value,"mardoqueo-barrera-sv");
 change($("[name=country]"),"Guatemala");
 change($("[name=crop]"),"Café");
 assert.equal($("[name=profile]").value,"arturo-cruz");

}else{
 await wait(()=>$("#app h1")?.textContent==="Fincas");
 assert.equal($("#profile-form").hidden,true);
 assert(!$("#catalogForm"));
 const {selectedProfile}=await mod("profiles.js");
 if (!selectedProfile.north) assert($("#app").textContent.includes("Finca que ya guardé"));
 if (catalog) {
   const db=await mod("assets/js/core/db.js");
   const {seedDemoData}=await mod("assets/js/core/seed.js");
   const initial=await db.getAll("farms");
   if(profile==="mardoqueo-barrera-sv") {
     assert.equal(initial.length,4);
     assert(initial.some(f=>f.name==="SV-CN-04"));
   }
   if(profile==="mardoqueo-barrera-gt") {
     assert.equal((await db.getAll("technicians"))[0].country_id,"gt");
     assert.match($("#profile-label").textContent,/El Salvador · Café · Fincas en Guatemala/);
   }

   for(const row of catalog) assert(initial.some(f=>f.id==="local-farm-"+row.id),row.name);
   assert.equal(initial.length,catalog.length+(selectedProfile.north?0:1));
   assert.equal((await seedDemoData()).farms.length,initial.length,"Reabrir no duplica");
   assert.equal((await db.getAll("lots")).length,0);
   if(!selectedProfile.north){
     assert($("#app").textContent.includes("Nombre guardado previamente"));
     const {readBackupData, restoreBackup}=await mod("assets/js/modules/backup.js");
     const snapshot={format:"ph-a-la-vista-backup",version:1,scope:scoped.storageScope,exported_at:new Date().toISOString(),data:await readBackupData()};
     // Use a separate device database while retaining the same profile scope.
     globalThis.indexedDB=new IDBFactory();
     await seedDemoData();
     // The extra simulated farm is not a valid user-created record in this fixture.
     snapshot.data.farms=snapshot.data.farms.filter(f=>f.id!=="old-farm");
     await restoreBackup(snapshot,scoped);
     assert((await db.getAll("farms")).some(f=>f.name==="Nombre guardado previamente"));
   }
 }
 location.hash="#/quick";
 await wait(()=>$("#quickCrop"));
 assert.equal($("#quickCrop").value,scoped.defaultCrop);
 const {interpretValue,loadAgronomy}=await mod("assets/js/modules/agronomy.js");
 const agr=await loadAgronomy();
 const samples={
   coffee:[[6.5,"adequate"],[6.51,"high"],[7,"very-high"]],
   sugarcane:[[4,"low"],[5.5,"adequate"],[6.5,"high"],[8,"very-high"]],
   avocado:[[5,"low"],[5.5,"adequate"],[6.5,"high"],[7,"very-high"]]
 };
 if(selectedProfile.north) for(const [ph,tone] of samples[scoped.defaultCrop]) assert.equal(interpretValue(ph,scoped.defaultCrop,agr).tone,tone);
 const input=$("#manualPh");input.value="5,60";input.dispatchEvent(new w.Event("input",{bubbles:true}));
 assert.equal($("#phInterpretation").textContent,interpretValue(5.6,scoped.defaultCrop,agr).label);
}
console.log(profile||"selector","OK");
w.close();

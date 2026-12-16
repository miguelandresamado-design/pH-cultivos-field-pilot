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
if(profile){
 const {selectedProfile,profileFile}=await mod("profiles.js");
 const {APP_CONFIG}=await import(profileFile("app.js"));
 const oldDB=await mod(selectedProfile.path+"assets/js/core/db.js");
 oldDB.setStorageScope(APP_CONFIG.storageScope);
 await oldDB.put("farms",{id:"old-farm",code:"TEST",name:"Finca que ya guardé",technician_id:APP_CONFIG.technicianId,region:""});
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
}else{
 await wait(()=>$("#app h1")?.textContent==="Fincas");
 assert($("#app").textContent.includes("Finca que ya guardé"));
 assert.equal($("#profile-form").hidden,true);
 const coffee=profile!=="robert-arrieta";
 location.hash="#/quick";
 await wait(()=>$("#quickCrop"));
 assert.equal($("#quickCrop").value,coffee?"coffee":"banana");
 const input=$("#manualPh");input.value="5,60";input.dispatchEvent(new w.Event("input",{bubbles:true}));
 assert.equal($("#phInterpretation").textContent,profile.startsWith("juan")||profile==="efrain-ospina"?"Adecuado":coffee?"Alto":"Medio (adecuado)");
}
console.log(profile||"selector","OK");
w.close();

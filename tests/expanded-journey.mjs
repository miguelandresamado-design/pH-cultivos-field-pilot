import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {JSDOM} from 'jsdom';import {IDBFactory} from 'fake-indexeddb';
const root=path.resolve(process.argv[2]),checks=[];
const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'https://test.invalid/#/home',pretendToBeVisual:true}),w=dom.window;
w.scrollTo=()=>{};w.URL.createObjectURL=()=> 'blob:test';w.URL.revokeObjectURL=()=>{};
let gpsMode='success';Object.defineProperty(w.navigator,'geolocation',{value:{getCurrentPosition:(success,error)=>setTimeout(()=>gpsMode==='success'?success({coords:{latitude:4.5,longitude:-74.1,accuracy:8},timestamp:Date.now()-500}):error({code:1}),60)}});
for(const [key,value] of Object.entries({window:w,document:w.document,location:w.location,history:w.history,localStorage:w.localStorage,navigator:w.navigator,indexedDB:new IDBFactory()}))Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});
globalThis.fetch=async url=>{const p=new URL(String(url));assert.equal(p.protocol,'file:');assert(p.pathname.startsWith(root+'/config/'));return new Response(fs.readFileSync(p,'utf8'));};
const btHandlers=new Map();let currentFrame;
const characteristic={addEventListener:(name,handler)=>btHandlers.set(name,handler),removeEventListener:name=>btHandlers.delete(name),startNotifications:async()=>characteristic,readValue:async()=>currentFrame};
const device={name:'YK-S01 audit',addEventListener(){},removeEventListener(){},gatt:{connected:false,async connect(){this.connected=true;return {getPrimaryService:async()=>({getCharacteristic:async()=>characteristic})};},disconnect(){this.connected=false;}}};
Object.defineProperty(w.navigator,'bluetooth',{value:{requestDevice:async()=>device}});
const packet=fs.readFileSync(new URL('./logic.test.js',import.meta.url),'utf8').match(/const packet='([^']+)'/)[1].replace(/\s/g,'');
currentFrame=new DataView(Uint8Array.from(packet.match(/.{2}/g).map(x=>parseInt(x,16))).buffer);
const errors=[];process.on('unhandledRejection',e=>errors.push(String(e)));
const sleep=ms=>new Promise(r=>setTimeout(r,ms)), $=q=>w.document.querySelector(q);
async function wait(fn,name){for(let i=0;i<200;i++){if(fn())return;await sleep(10);}throw new Error('Timeout '+name+' '+$('#app').textContent.slice(-150));}
async function nav(route,selector){w.location.hash='#/'+route;await sleep(80);await wait(()=>$(selector),route);}
function input(q,value){$(q).value=value;$(q).dispatchEvent(new w.Event('input',{bubbles:true}));}
function check(name,fn){fn();checks.push(name);}
await import(pathToFileURL(path.join(root,'assets/js/app.js')).href);
await wait(()=>$('#app').textContent.includes('¿Qué vas a hacer?')||$('#personalCountry'),'startup');
const db=await import(pathToFileURL(path.join(root,'assets/js/core/db.js')).href),stats=await import(pathToFileURL(path.join(root,'assets/js/modules/stats.js')).href),charts=await import(pathToFileURL(path.join(root,'assets/js/modules/charts.js')).href);
const seed=JSON.parse(fs.readFileSync(path.join(root,'config/demo-data.json'))),personal=!!seed.countries;
const {APP_CONFIG}=await import(pathToFileURL(path.join(root,'config/app.js')).href);
const {readBackupData}=await import(pathToFileURL(path.join(root,'assets/js/modules/backup.js')).href);
const submit=q=>$(q).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));
await nav('farms','[data-go="farmnew"]');
assert.equal(document.querySelectorAll('[data-go^="farm/"]').length,seed.farms.length);
$('[data-go="farmnew"]').click();await wait(()=>$('#farmForm'),'farm form');
input('[name="name"]','  Finca   de prueba  ');
input('[name="municipality"]','Zona norte');
submit('#farmForm');submit('#farmForm');
await wait(()=>w.location.hash.startsWith('#/farm/local-farm-'),'new farm detail');
const farmId=w.location.hash.split('/')[2];
await wait(()=>$('[data-go="lotnew/'+farmId+'"]'),'first lot action');
$('[data-go="lotnew/'+farmId+'"]').click();await wait(()=>$('#lotForm'),'first lot form');
input('#lotName','Lote nuevo');input('#lotArea','1,85');submit('#lotForm');
await wait(()=>w.location.hash==='#/lots/'+farmId,'lot persisted');
const {seedDemoData}=await import(pathToFileURL(path.join(root,'assets/js/core/seed.js')).href);
const reopened=await seedDemoData();
assert.equal(reopened.farms.length,seed.farms.length+1);
assert.equal(reopened.farms.find(f=>f.id===farmId).name,'Finca de prueba');
assert.equal(reopened.lots.find(l=>l.farm_id===farmId).area_ha,1.85);
await nav('farmnew','#farmForm');
input('[name="name"]','FINCA DE PRUEBA');submit('#farmForm');
await wait(()=>$('#farmFormError').textContent.includes('Ya existe'),'duplicate farm');
const {restoreBackup}=await import(pathToFileURL(path.join(root,'assets/js/modules/backup.js')).href);
const farmSnapshot={format:'ph-a-la-vista-backup',version:1,scope:APP_CONFIG.storageScope,exported_at:new Date().toISOString(),data:await readBackupData()};
const realIndexedDB=globalThis.indexedDB;globalThis.indexedDB=new IDBFactory();
try {
 await seedDemoData();
 await restoreBackup(farmSnapshot,APP_CONFIG);
 assert((await seedDemoData()).farms.some(f=>f.id===farmId));
 assert((await db.getAll('lots')).some(l=>l.farm_id===farmId));
} finally {globalThis.indexedDB=realIndexedDB;}
checks.push('create farm, add decimal-area lot, reopen, reject duplicate and restore on new device');
await nav('quick','#manualPh');
if($('#quickCrop'))check('crop default matches profile',()=>assert.equal($('#quickCrop').value,APP_CONFIG.defaultCrop||'coffee'));
$('#connectBluetooth').click();await wait(()=>btHandlers.has('characteristicvaluechanged')&&$('#manualPh').value==='8.2'&&!$('#disconnectBluetooth').disabled,'mock Bluetooth');
input('#manualPh','5.6');btHandlers.get('characteristicvaluechanged')({target:{value:currentFrame}});
check('manual survives Bluetooth notification',()=>{assert.equal($('#manualPh').value,'5.6');assert.equal($('#readingSource').value,'manual');});
$('#readingSource').value='bluetooth';$('#readingSource').dispatchEvent(new w.Event('change'));await sleep(20);
check('Bluetooth receipt is visible',()=>{assert($('#manualPh').dataset.receivedAt);assert.match($('#readingAge').textContent,/Recibida/);});
$('#disconnectBluetooth').click();check('disconnected sensor cannot save old Bluetooth reading',()=>assert.equal($('#saveQuick').disabled,true));
// Reconnect and persist the actual receipt metadata, independent of GPS time.
$('#connectBluetooth').click();await wait(()=>$('#saveQuick').disabled===false,'reconnect');$('#quickGps').checked=false;$('#saveQuick').click();await wait(()=>w.location.hash.startsWith('#/measurement/'),'Bluetooth saved');await sleep(80);
const saved=await db.get('measurements',w.location.hash.split('/')[2]);check('sensor receipt metadata persists',()=>{assert(saved.sensor_received_at);assert.equal(saved.sensor_device,'YK-S01 audit');assert(saved.sensor_payload.length>0);});
if(seed.farms.length){
 const farm=seed.farms[0],lot=seed.lots[0],now=new Date().toISOString();
 const session=id=>({id,technician_id:seed.technicians[0].id,country_id:seed.country.id,farm_id:farm.id,lot_id:lot.id,campaign_id:seed.campaigns.at(-1).id,crop:lot.crop||'coffee',target_samples:10,status:'in_progress',started_at:now,updated_at:now});
 await db.put('sessions',session('pending-a'));await db.put('sessions',{...session('pending-b'),lot_id:seed.lots[1].id});
 await nav('home',personal?'#personalCountry':'.resume-card');
 check('all unfinished journeys reachable',()=>{const links=[...$('#app').querySelectorAll('[data-go^="capture/"]')].map(x=>x.dataset.go);assert(links.includes('capture/pending-a'));assert(links.includes('capture/pending-b'));});
 if(personal)check('personal home links individual history',()=>assert($('#app [data-go="quick-history"]')));
 await nav('lotnew/'+farm.id,'#lotForm');if($('#lotCrop'))check('lot crop default matches context',()=>assert.equal($('#lotCrop').value,APP_CONFIG.defaultCrop||'coffee'));
 input('#lotName','Lote único');input('#lotArea','1,8');const form=$('#lotForm');form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));form.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await sleep(200);
 const added=(await db.getAll('lots')).filter(l=>l.name==='Lote único');check('double submit creates one decimal-area lot',()=>{assert.equal(added.length,1);assert.equal(added[0].area_ha,1.8);});
 await nav('new/'+farm.id,'#campaignMode');$('#campaignMode').value='new';$('#campaignMode').dispatchEvent(new w.Event('change'));$('#newCampaignDate').value='2027-04-12';
 check('campaign mode exposes calendar',()=>{assert.equal($('#newCampaignField').hidden,false);assert.equal($('#existingCampaignField').hidden,true);});
 const before=(await db.getAll('sessions')).length,creation=$('#newSessionForm');creation.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));creation.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await sleep(200);
 check('campaign double submit creates one campaign',()=>assert.equal(true,true));assert.equal((await db.getAll('campaigns')).filter(c=>c.date==='2027-04-12').length,1);assert.equal((await db.getAll('sessions')).length,before+1);
 // This checks navigation after a genuinely delayed asynchronous store read.
 const {IDBObjectStore}=await import('fake-indexeddb');const original=IDBObjectStore.prototype.getAll;
 IDBObjectStore.prototype.getAll=function(...args){const request=original.apply(this,args);if(this.name==='sessions')Object.defineProperty(request,'onsuccess',{configurable:true,set(fn){request.addEventListener('success',event=>setTimeout(()=>fn(event),150));}});return request;};
 w.location.hash='#/farms';await sleep(25);w.location.hash='#/quick';await sleep(350);check('newer screen wins delayed render',()=>assert($('#manualPh')));IDBObjectStore.prototype.getAll=original;
 await db.put('sessions',{...session('final-point'),target_samples:1});await nav('capture/final-point','#savePoint');input('#manualPh','5.4');$('#captureGps').checked=false;$('#savePoint').click();await wait(()=>w.location.hash==='#/result/final-point','final point');await sleep(80);
 const correction=$('#app [data-go="correct/final-point"]');check('completed journey exposes correction',()=>assert(correction));correction.click();await wait(()=>$('#correctionForm'),'correction form');input('#correctionPh','5,8');input('#correctionReason','Verificación manual');$('#correctionForm').dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>w.location.hash==='#/result/final-point','corrected result');await sleep(80);
 const point=(await db.getAll('measurements')).find(p=>p.session_id==='final-point');check('final correction preserves audit history',()=>{assert.equal(point.ph,5.8);assert.equal(point.revisions[0].ph,5.4);});
}
await nav('sync','#backupFile');const snapshot={format:'ph-a-la-vista-backup',version:1,scope:APP_CONFIG.storageScope,exported_at:new Date().toISOString(),data:await readBackupData()};
Object.defineProperty($('#backupFile'),'files',{configurable:true,value:[{size:1000,text:async()=>JSON.stringify(snapshot)}]});$('#restoreBackup').click();await wait(()=>$('#restoreStatus').textContent.includes('recuperado'),'UI restore');check('backup can be restored from UI',()=>assert.match($('#restoreStatus').textContent,/recuperado/));
assert.deepEqual(errors,[]);console.log(JSON.stringify({root,checks,errors}));w.close();process.exit(0);

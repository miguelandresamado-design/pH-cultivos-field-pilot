import { catalogCode } from "../../../profiles.js";
import { isLocalFarm } from "./farms.js";
import { openDB, getAll } from "../core/db.js";
const TABLES = ["technicians", "farms", "lots", "campaigns", "sessions", "measurements"];
import { summarize } from "./stats.js";
const ID = /^[a-zA-Z0-9_-]{1,240}$/;
export async function exportBackup(config) {
  const data = await readBackupData();
  const snapshot = { format: "ph-a-la-vista-backup", version: 1, scope: config.storageScope, exported_at: new Date().toISOString(), data };
  const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot)], {type:"application/json"}));
  const link = document.createElement("a"); link.href = url; link.download = `ph-respaldo-${config.storageScope}-${snapshot.exported_at.slice(0,10)}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function prepareSnapshot(snapshot, allowedScopes) {
  if (snapshot?.format !== "ph-a-la-vista-backup" || snapshot.version !== 1 || !allowedScopes.includes(snapshot.scope)) throw new Error("Archivo o perfil no reconocido.");
  if (!Number.isFinite(Date.parse(snapshot.exported_at))) throw new Error("Fecha de respaldo inválida.");
  const data = {};
  for (const table of TABLES) {
    if (!Array.isArray(snapshot.data?.[table]) || snapshot.data[table].length > 100000) throw new Error("Respaldo incompleto o demasiado grande.");
    const ids = new Set();
    data[table] = snapshot.data[table].map(row => {
      if (!row || !ID.test(row.id) || ids.has(row.id)) throw new Error("Identificadores inválidos o repetidos.");
      ids.add(row.id);
      const result = {...row, import_scope:snapshot.scope};
      for (const key of ["id","technician_id","farm_id","lot_id","campaign_id","session_id"]) {
        if (result[key] != null) {
          if (!ID.test(result[key])) throw new Error("Referencia inválida.");
          result[key] = `${snapshot.scope}--${result[key]}`;
        }
      }
      return result;
    });
  }
  const has = (table,id) => data[table].some(row=>row.id===id);
  for (const farm of data.farms) if (!has("technicians",farm.technician_id)) throw new Error("Finca sin técnico.");
  for (const lot of data.lots) if (!has("farms",lot.farm_id)) throw new Error("Lote sin finca.");
  for (const session of data.sessions) {
    if (!has("technicians",session.technician_id) || !has("farms",session.farm_id) || !has("lots",session.lot_id) || !has("campaigns",session.campaign_id)) throw new Error("Jornada incompleta.");
    if (data.lots.find(lot=>lot.id===session.lot_id).farm_id !== session.farm_id) throw new Error("Lote y finca no coinciden.");
  }
  for (const point of data.measurements) {
    if (typeof point.ph !== "number" || !Number.isFinite(point.ph) || point.ph < 0 || point.ph > 14) throw new Error("Medición fuera de rango.");
    if (point.session_id && !has("sessions",point.session_id)) throw new Error("Medición sin jornada.");
    if (!point.session_id && !has("technicians",point.technician_id)) throw new Error("Medición sin técnico.");
  }
  const sequences=new Set();
  for(const point of data.measurements){
    const session=point.session_id?data.sessions.find(s=>s.id===point.session_id):null;
    if(session){for(const key of ["farm_id","lot_id","campaign_id","technician_id"])if(point[key]!=null&&point[key]!==session[key])throw new Error("La medición no coincide con su jornada.");
      if(point.sample_number!=null){if(!Number.isInteger(point.sample_number)||point.sample_number<1)throw new Error("Número de punto inválido.");const key=`${session.id}:${point.sample_number}`;if(!point.voided_at&&sequences.has(key))throw new Error("El respaldo tiene puntos activos repetidos.");if(!point.voided_at)sequences.add(key);}}
    const hasLat=point.latitude!=null,hasLon=point.longitude!=null;
    if(hasLat!==hasLon||hasLat&&(!Number.isFinite(point.latitude)||Math.abs(point.latitude)>90||!Number.isFinite(point.longitude)||Math.abs(point.longitude)>180))throw new Error("Coordenadas GPS inválidas.");
    if(point.gps_accuracy_m!=null&&(!Number.isFinite(point.gps_accuracy_m)||point.gps_accuracy_m<0))throw new Error("Precisión GPS inválida.");
    if(point.temperature_c!=null&&(!Number.isFinite(point.temperature_c)||point.temperature_c < -20||point.temperature_c > 80))throw new Error("Temperatura inválida.");
    if(point.revisions!=null&&(!Array.isArray(point.revisions)||point.revisions.length>1000||point.revisions.some(r=>!r||!Number.isFinite(r.ph)||r.ph<0||r.ph>14)))throw new Error("Historial de correcciones inválido.");
  }
  for(const session of data.sessions){const n=data.measurements.filter(p=>p.session_id===session.id&&!p.voided_at).length;if(session.target_samples!=null&&(!Number.isInteger(session.target_samples)||session.target_samples<1||n>session.target_samples||session.status==="completed"&&n!==session.target_samples))throw new Error("Cantidad de puntos incompatible con la jornada.");}
  // Recalculate summaries from the measurements instead of trusting imported aggregates.
  for (const session of data.sessions) {
    const values = data.measurements.filter(p=>p.session_id===session.id&&!p.voided_at).map(p=>p.ph).sort((a,b)=>a-b);
    const n=values.length, average=n?values.reduce((a,b)=>a+b,0)/n:null, mid=Math.floor(n/2);
    session.summary=n?{count:n,median:n%2?values[mid]:(values[mid-1]+values[mid])/2,mean:average,stddev:Math.sqrt(values.reduce((a,b)=>a+(b-average)**2,0)/n),min:values[0],max:values.at(-1)}:null;
  }
  return {scope:snapshot.scope,exported_at:snapshot.exported_at,data};
}
export async function importSnapshot(snapshot, allowedScopes) {
  const prepared=prepareSnapshot(snapshot,allowedScopes), db=await openDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([...TABLES,"meta"],"readwrite"), meta=tx.objectStore("meta"), key="import-"+prepared.scope;
    let problem=null;
    const request=meta.get(key);
    request.onsuccess=()=>{
      if(request.result && Date.parse(request.result.value)>=Date.parse(prepared.exported_at)){problem=new Error("Este respaldo ya se importó o es anterior al último recibido.");tx.abort();return;}
      for(const table of TABLES){
        const store=tx.objectStore(table);
        const cursor=store.openCursor();
        cursor.onsuccess=()=>{const c=cursor.result;if(!c)return;if(c.value.import_scope===prepared.scope)c.delete();c.continue();};
        // Queue writes after the cursor has visited all existing rows.
        cursor.addEventListener("success",()=>{if(!cursor.result)for(const row of prepared.data[table])store.put(row);});
      }
      meta.put({id:key,value:prepared.exported_at});
    };
    tx.oncomplete=()=>{db.close();resolve(prepared);};
    tx.onabort=()=>{db.close();reject(problem||tx.error||new Error("Importación cancelada."));};
    tx.onerror=()=>{problem=tx.error;};
  });
}


export async function readBackupData() {
  const db=await openDB();return new Promise((resolve,reject)=>{const tx=db.transaction(TABLES,"readonly"),data={};for(const table of TABLES){const req=tx.objectStore(table).getAll();req.onsuccess=()=>data[table]=req.result;}tx.oncomplete=()=>{db.close();resolve(data);};tx.onabort=()=>{db.close();reject(tx.error||new Error("No se pudo leer el respaldo."));};});
}
export async function restoreBackup(snapshot, config) {
  if(snapshot?.scope!==config.storageScope)throw new Error("El respaldo pertenece a otro perfil.");
  // Full validation happens before opening the write transaction. Namespacing is
  // only for consolidation imports; recovery keeps the original IDs.
  prepareSnapshot(snapshot,[config.storageScope]);
  const db=await openDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction([...TABLES,"sync_operations"],"readwrite"),all={};const readTables=[...TABLES,"sync_operations"];let remaining=readTables.length,problem;
    const stamp=row=>Date.parse(row.updated_at||row.corrected_at||row.voided_at||row.captured_at||row.started_at||row.created_at)||0;
    for(const table of readTables){const req=tx.objectStore(table).getAll();req.onsuccess=()=>{all[table]=req.result;if(--remaining===0){try{
      if (snapshot.data.technicians.some(row => row.id !== config.technicianId || !all.technicians.some(local => local.id === row.id))) throw new Error("El respaldo no coincide con el catálogo de este perfil.");
      const farms = new Map(all.farms.map(row => [row.id, row]));
      for (const row of snapshot.data.farms) {
        if (row.technician_id !== config.technicianId || (!farms.has(row.id) && !isLocalFarm(row))) throw new Error("El respaldo contiene una finca ajena o inválida.");
        const current = farms.get(row.id), codeLabel = catalogCode(row.id);
        // Restore a previous local name over the default code, but keep a name already saved here.
        if (!current || (codeLabel && current.name === codeLabel && row.name !== codeLabel && isLocalFarm(row))) {
          const {id, code, name, municipality, region, technician_id, created_at} = row;
          farms.set(id, {id, code, name, municipality, region, technician_id, created_at});
        }
      }
      all.farms = [...farms.values()];
      for(const table of TABLES){if(["technicians","farms"].includes(table))continue;const merged=new Map(all[table].map(row=>[row.id,row]));for(const incoming of snapshot.data[table]){const local=merged.get(incoming.id);if(!local||stamp(incoming)>stamp(local))merged.set(incoming.id,incoming);}all[table]=[...merged.values()];}
      prepareSnapshot({...snapshot,data:all},[config.storageScope]);
      for(const session of all.sessions){const values=all.measurements.filter(p=>p.session_id===session.id&&!p.voided_at).map(p=>p.ph);session.summary=session.status==="completed"?summarize(values):null;}
      for(const operation of all.sync_operations)if(["measurements","sessions","lots"].includes(operation.entity)&&operation.status==="pending")tx.objectStore("sync_operations").delete(operation.id);
      for(const table of TABLES){if(table==="technicians")continue;for(const row of all[table]){tx.objectStore(table).put(row);if(["measurements","sessions","lots"].includes(table)&&row.sync_status!=="synced-demo"){const now=new Date().toISOString();tx.objectStore("sync_operations").put({id:`restore-${table}-${row.id}`,entity:table,record_id:row.id,payload:row,operation:"upsert",status:"pending",attempts:0,created_at:now,updated_at:now,last_error:null,next_retry_at:null});}}}
    }catch(error){problem=error;tx.abort();}}};}
    tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(problem||tx.error||new Error("No se restauró el archivo."));};tx.onerror=()=>{problem=problem||tx.error;};
  });
}

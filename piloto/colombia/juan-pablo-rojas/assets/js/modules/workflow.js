import { openDB } from "../core/db.js";
import { normalizeLotInput, validateLotInput } from "./lots.js";
import { summarize, decimal, validPh } from "./stats.js";

export function validDate(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date+"T12:00:00Z").toISOString().slice(0,10) === date;
}

// All reads are queued inside one read/write transaction, also serializing other tabs.
async function change(stores, work) {
  const db=await openDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(stores,"readwrite"), rows={};let pending=stores.length, result, problem;
    for(const name of stores){const request=tx.objectStore(name).getAll();request.onsuccess=()=>{rows[name]=request.result;if(--pending===0){try{result=work(rows,(table,row)=>tx.objectStore(table).put(row));}catch(error){problem=error;tx.abort();}}};}
    tx.oncomplete=()=>{db.close();resolve(result);};
    tx.onabort=()=>{db.close();reject(problem||tx.error||new Error("No se guardaron los cambios. Puedes reintentar."));};
    tx.onerror=()=>{problem=problem||tx.error;};
  });
}
function queue(ops,write,entity,payload) {
  const previous=ops.find(o=>o.entity===entity&&o.record_id===payload.id&&o.status==="pending");
  write("sync_operations",{...previous,id:previous?.id||crypto.randomUUID(),entity,record_id:payload.id,payload,operation:"upsert",status:"pending",attempts:previous?.attempts||0,created_at:previous?.created_at||payload.updated_at,updated_at:payload.updated_at,last_error:null,next_retry_at:null});
}
export async function saveLot(record) {
  return change(["lots","farms","sync_operations"],(rows,write)=>{
    if(!rows.farms.some(f=>f.id===record.farm_id))throw new Error("Finca no disponible.");
    const input=normalizeLotInput(record), error=validateLotInput(input,rows.lots,record.farm_id,record.id);
    if(error)throw new Error(error);
    if(!["coffee","banana"].includes(record.crop))throw new Error("Cultivo inválido.");
    const existing=rows.lots.find(l=>l.id===record.id);
    if(existing&&existing.farm_id!==record.farm_id)throw new Error("El lote pertenece a otra finca.");
    const saved={...record,...input};write("lots",saved);queue(rows.sync_operations,write,"lots",saved);return saved;
  });
}
export async function createSession(draft, date=null) {
  if(date&&!validDate(date))throw new Error("Elige una fecha válida para la campaña.");
  if(![10,15].includes(draft.target_samples))throw new Error("Elige 10 o 15 puntos.");
  return change(["lots","farms","campaigns","sessions","sync_operations"],(rows,write)=>{
    const existing=rows.sessions.find(s=>s.id===draft.id);if(existing)return {session:existing,campaign:rows.campaigns.find(c=>c.id===existing.campaign_id)};
    const lot=rows.lots.find(l=>l.id===draft.lot_id),farm=rows.farms.find(f=>f.id===draft.farm_id);
    if(!lot||lot.archived_at||lot.farm_id!==draft.farm_id||farm?.technician_id!==draft.technician_id)throw new Error("El lote no está disponible en esta finca.");
    let campaign=date?rows.campaigns.find(c=>c.date===date):rows.campaigns.find(c=>c.id===draft.campaign_id);
    if(date&&!campaign){campaign={id:crypto.randomUUID(),date,name:new Date(date+"T12:00:00").toLocaleDateString("es",{day:"numeric",month:"short",year:"numeric"})};write("campaigns",campaign);}
    if(!campaign)throw new Error("Selecciona una campaña existente o crea una nueva.");
    const session={...draft,campaign_id:campaign.id,crop:lot.crop||"coffee",status:"in_progress",summary:null};
    write("sessions",session);queue(rows.sync_operations,write,"sessions",session);return {session,campaign};
  });
}
export async function reviseLastPoint(sessionId, changes=null) {
  return change(["sessions","measurements","sync_operations"],(rows,write)=>{
    const session=rows.sessions.find(s=>s.id===sessionId);
    if(!session||session.demo||session.sync_status==="synced")throw new Error("Esta jornada no se puede corregir desde este dispositivo.");
    const points=rows.measurements.filter(p=>p.session_id===sessionId&&!p.voided_at).sort((a,b)=>a.sample_number-b.sample_number), last=points.at(-1);
    if(!last||last.sync_status==="synced")throw new Error("No hay un punto local disponible para corregir.");
    const now=new Date().toISOString();
    const revision={ph:last.ph,temperature_c:last.temperature_c??null,source:last.source,captured_at:last.captured_at,changed_at:now,reason:changes?.reason||"Volver a medir el último punto"};
    if(changes){
      const ph=decimal(changes.ph),temperature=changes.temperature===""?null:decimal(changes.temperature);
      if(!validPh(ph)||temperature!==null&&(!Number.isFinite(temperature)||temperature < -20||temperature > 80))throw new Error("Revisa el pH y la temperatura.");
      if(!String(changes.reason||"").trim()||changes.reason.length>500)throw new Error("Indica el motivo de la corrección (máximo 500 caracteres).");
      Object.assign(last,{ph,temperature_c:temperature,source:"manual-correction",corrected_at:now});
    }else{last.voided_at=now;session.status="in_progress";session.completed_at=null;}
    last.revisions=[...(last.revisions||[]),revision];last.updated_at=now;last.sync_status="pending";
    write("measurements",last);queue(rows.sync_operations,write,"measurements",last);
    session.updated_at=now;session.sync_status="pending";
    session.summary=session.status==="completed"?summarize(points.map(p=>p.ph)):null;
    write("sessions",session);queue(rows.sync_operations,write,"sessions",session);return session;
  });
}

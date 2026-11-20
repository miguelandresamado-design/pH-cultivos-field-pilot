import { decimal, validPh, summarize } from "./stats.js";
import { openDB } from "../core/db.js";

export function snapshotReading(input, temperature, crop) {
  const ph=decimal(input.value);
  if (!validPh(ph)) throw new Error("Ingresa un pH válido entre 0 y 14, con coma o punto decimal.");
  const raw=temperature ? temperature.value : input.dataset.temperature;
  const temp=raw==null || raw.trim()==="" ? null : decimal(raw);
  if (temp!==null && (!Number.isFinite(temp)||temp < -20||temp > 80)) throw new Error("La temperatura debe estar entre −20 y 80 °C.");
  return Object.freeze({ph,temperature_c:temp,source:input.dataset.source||"manual",sensor_received_at:input.dataset.receivedAt||null,sensor_device:input.dataset.deviceName||null,sensor_payload:input.dataset.rawPayload||null,crop,captured_at:new Date().toISOString()});
}

// Measurement, summary and outbound operations commit together. Read/write transactions
// also serialize simultaneous tabs so sample numbers cannot collide.
export async function commitMeasurement(record, sessionId=null) {
  const db=await openDB();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(["measurements","sessions","sync_operations"],"readwrite");
    let output, problem;
    const pointsStore=tx.objectStore("measurements"), sessions=tx.objectStore("sessions"), ops=tx.objectStore("sync_operations");
    const fail=message=>{problem=new Error(message);tx.abort();};
    const addOperation=(entity,payload,existing)=>{
      const match=existing.find(o=>o.entity===entity&&o.record_id===payload.id&&o.status==="pending");
      ops.put({...match,id:match?.id||crypto.randomUUID(),entity,record_id:payload.id,operation:"upsert",payload,status:"pending",attempts:match?.attempts||0,created_at:match?.created_at||record.updated_at,updated_at:record.updated_at,last_error:null,next_retry_at:null});
    };
    const request=ops.getAll();
    request.onsuccess=()=>{
      const operations=request.result;
      const duplicate=pointsStore.get(record.id);
      duplicate.onsuccess=()=>{
        if(duplicate.result){output={record:duplicate.result};return;}
        if(!validPh(record.ph)){fail("Lectura inválida.");return;}
        if(!sessionId){pointsStore.add(record);addOperation("measurements",record,operations);output={record};return;}
        const lookup=sessions.get(sessionId);
        lookup.onsuccess=()=>{
          const session=lookup.result;
          if(!session || session.status!=="in_progress"){fail("La jornada ya terminó o no está disponible.");return;}
          const all=pointsStore.getAll();
          all.onsuccess=()=>{
            const points=all.result.filter(p=>p.session_id===sessionId&&!p.voided_at);
            if(points.length>=session.target_samples){fail("La jornada ya tiene todos sus puntos.");return;}
            Object.assign(record,{session_id:session.id,technician_id:session.technician_id,country_id:session.country_id,farm_id:session.farm_id,lot_id:session.lot_id,campaign_id:session.campaign_id,sample_number:points.length+1,crop:session.crop||record.crop});
            pointsStore.add(record);addOperation("measurements",record,operations);
            session.updated_at=record.updated_at;
            if(points.length+1>=session.target_samples){session.status="completed";session.completed_at=record.updated_at;session.summary=summarize([...points,record].map(p=>p.ph));}
            sessions.put(session);addOperation("sessions",session,operations);output={record,session};
          };
        };
      };
    };
    tx.oncomplete=()=>{db.close();resolve(output);};
    tx.onabort=()=>{db.close();reject(problem||tx.error||new Error("No se guardó. Reintenta o descarga un respaldo."));};
    tx.onerror=()=>{problem=tx.error;};
  });
}

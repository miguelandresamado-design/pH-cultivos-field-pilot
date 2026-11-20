import { openDB } from "../core/db.js";

export function isLocalFarm(farm) {
  return /^local-farm-[a-f0-9-]{36}$/.test(farm.id) &&
    typeof farm.name === "string" && farm.name.trim().length > 0 && farm.name.length <= 80 &&
    typeof farm.municipality === "string" && farm.municipality.length <= 80 &&
    /^LOCAL-[A-F0-9]{8}$/.test(farm.code) && farm.region === "" &&
    Number.isFinite(Date.parse(farm.created_at));
}

export async function createLocalFarm({name, municipality, technicianId}) {
  const uuid = crypto.randomUUID();
  const record = {id: `local-farm-${uuid}`, code: `LOCAL-${uuid.slice(0,8).toUpperCase()}`,
    name, municipality, region: "", technician_id: technicianId, created_at: new Date().toISOString()};
  if (!isLocalFarm(record)) throw new Error("Los datos de la finca no son válidos.");
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("farms", "readwrite"), store = tx.objectStore("farms");
    let message;
    const request = store.getAll();
    request.onsuccess = () => {
      const key = value => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("es");
      if (request.result.some(farm => farm.technician_id === technicianId && key(farm.name) === key(name))) {
        message = "Ya existe una finca con ese nombre.";
        tx.abort();
      } else store.add(record);
    };
    tx.oncomplete = () => { db.close(); resolve(record); };
    tx.onabort = () => { db.close(); reject(new Error(message || tx.error?.message || "No se pudo guardar la finca.")); };
  });
}

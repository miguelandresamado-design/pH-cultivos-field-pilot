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

export async function importFarmCatalog(payload, config) {
  if (payload?.format !== "ph-a-la-vista-catalog" || payload.version !== 1 ||
      payload.scope !== config.storageScope || !Array.isArray(payload.farms) ||
      !payload.farms.length || payload.farms.length > 100) {
    throw new Error("El catálogo no corresponde a este perfil o no es válido.");
  }
  const tidy = value => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  const key = value => tidy(value).normalize("NFC").toLocaleLowerCase("es");
  const seenIds = new Set(), seenNames = new Set(), now = new Date().toISOString();
  const farms = payload.farms.map(farm => {
    if (!farm || typeof farm.id !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(farm.id))
      throw new Error("El catálogo tiene identificadores inválidos.");
    const record = {id: `local-farm-${farm.id}`, code: `LOCAL-${farm.id.slice(0,8).toUpperCase()}`,
      name: tidy(farm.name), municipality: tidy(farm.municipality), region: "",
      technician_id: config.technicianId, created_at: now};
    if (!isLocalFarm(record) || seenIds.has(record.id) || seenNames.has(key(record.name)))
      throw new Error("El catálogo tiene fincas inválidas o repetidas.");
    seenIds.add(record.id); seenNames.add(key(record.name));
    return record;
  });
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("farms", "readwrite"), store = tx.objectStore("farms");
    let added = 0;
    const request = store.getAll();
    request.onsuccess = () => {
      const ids = new Set(request.result.map(farm => farm.id));
      const names = new Set(request.result.filter(farm => farm.technician_id === config.technicianId).map(farm => key(farm.name)));
      for (const farm of farms) if (!ids.has(farm.id) && !names.has(key(farm.name))) {
        store.add(farm);
        added++;
      }
    };
    tx.oncomplete = () => { db.close(); resolve(added); };
    tx.onabort = () => { db.close(); reject(new Error(tx.error?.message || "No se pudo cargar el catálogo.")); };
  });
}

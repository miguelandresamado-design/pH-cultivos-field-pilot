import { getAll, putMany } from "./db.js";

export async function seedDemoData() {
  const response = await fetch(new URL("../../../config/demo-data.json", import.meta.url));
  if (!response.ok) throw new Error("No fue posible cargar el perfil");
  const data = await response.json();
  await putMany("technicians", data.technicians);
  const [farms, lots, campaigns] = await Promise.all(["farms", "lots", "campaigns"].map(getAll));
  return {...data, farms, lots, campaigns: campaigns.sort((a,b) => a.date.localeCompare(b.date))};
}

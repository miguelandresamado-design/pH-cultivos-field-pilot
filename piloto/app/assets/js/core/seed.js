import { APP_CONFIG } from "../../../config.js";
import { importFarmCatalog } from "../modules/farms.js";
import { profileFile, profileCatalog, selectedProfile } from "../../../profiles.js";
import { get, getAll, put, putMany } from "./db.js";
import { summarize } from "../modules/stats.js";

const SEED_VERSION = "complete-training-v2-all-farms";
const patterns = [
  [5.0, 5.2, 5.3, 5.4],
  [5.8, 5.9, 5.8, 5.85],
  [5.5, 5.4, 5.2, 5.1]
];
const deltas = [-0.22, -0.12, -0.08, -0.03, 0, 0.02, 0.05, 0.09, 0.14, 0.21];

function historicalRecords(data) {
  const sessions = [];
  const measurements = [];
  data.farms.forEach((farm, farmIndex) => {
    const farmLots = data.lots.filter(lot => lot.farm_id === farm.id).slice(0, 3);
    farmLots.forEach((lot, lotIndex) => {
      data.campaigns.forEach((campaign, campaignIndex) => {
        const medianBase = patterns[lotIndex][campaignIndex] + farmIndex * 0.03;
        const sessionId = `hist-${lot.id}-${campaign.id}`;
        const date = `${campaign.date}T14:00:00.000Z`;
        const points = deltas.map((delta, pointIndex) => ({
          id: `${sessionId}-m${pointIndex + 1}`,
          session_id: sessionId,
          sample_number: pointIndex + 1,
          ph: Number((medianBase + delta).toFixed(2)),
          temperature_c: Number((20.5 + pointIndex * 0.25).toFixed(1)),
          latitude: 1.8002 + farmIndex * 0.012 + lotIndex * 0.004 + pointIndex * 0.00019,
          longitude: -76.0504 - farmIndex * 0.011 - lotIndex * 0.004 - ((pointIndex * 3) % 10) * 0.00016,
          gps_accuracy_m: 7 + (pointIndex % 4),
          source: "demo",
          captured_at: new Date(Date.parse(date) + pointIndex * 60000).toISOString(),
          sync_status: "synced-demo"
        }));
        const stats = summarize(points.map(point => point.ph));
        sessions.push({
          id: sessionId,
          technician_id: farm.technician_id,
          country_id: data.country.id,
          farm_id: farm.id,
          lot_id: lot.id,
          campaign_id: campaign.id,
          crop: "coffee",
          target_samples: 10,
          status: "completed",
          started_at: date,
          completed_at: new Date(Date.parse(date) + 10 * 60000).toISOString(),
          updated_at: date,
          sync_status: "synced-demo",
          summary: stats,
          demo: true
        });
        measurements.push(...points);
      });
    });
  });
  return { sessions, measurements };
}

export async function seedDemoData() {
  const seeded = await get("meta", "seed-version");
  let data;
  if (selectedProfile.north) {
    data = {mode:"local", country:{id:selectedProfile.countryId,name:selectedProfile.fieldCountry || selectedProfile.country},
      technicians:[{id:APP_CONFIG.technicianId,name:selectedProfile.name,country_id:selectedProfile.countryId}]};
  } else {
    const response = await fetch(profileFile("demo-data.json"));
    if (!response.ok) throw new Error("No fue posible cargar el perfil");
    data = await response.json();
  }
  if (data.mode === "local") {
    await putMany("technicians", data.technicians);
    if (profileCatalog?.length) await importFarmCatalog({
      format:"ph-a-la-vista-catalog", version:1, scope:APP_CONFIG.storageScope, farms:profileCatalog
    }, APP_CONFIG);
    const [farms, lots, campaigns] = await Promise.all(["farms", "lots", "campaigns"].map(getAll));
    return {...data, farms, lots, campaigns: campaigns.sort((a,b) => a.date.localeCompare(b.date))};
  }
  const storedCampaigns = await getAll("campaigns");
  if(storedCampaigns.length) data.campaigns=storedCampaigns.sort((a,b)=>new Date(a.date)-new Date(b.date));
  const storedLots = await getAll("lots");
  const lots = (storedLots.length ? storedLots : data.lots).map(lot => ({ ...lot, archived_at: lot.archived_at ?? null }));
  data.lots = lots;
  const storedFarms = await getAll("farms");
  const catalog = new Map(data.farms.map(farm => [farm.id, farm]));
  const technicianIds = new Set(data.technicians.map(tech => tech.id));
  for (const farm of storedFarms) if (!catalog.has(farm.id) && technicianIds.has(farm.technician_id)) catalog.set(farm.id, farm);
  data.farms = [...catalog.values()];
  if (seeded?.value === SEED_VERSION) return data;
  await putMany("technicians", data.technicians);
  await putMany("farms", data.farms);
  await putMany("lots", lots);
  await putMany("campaigns", data.campaigns);
  if (!(await getAll("sessions")).length) {
    const history = historicalRecords(data);
    await putMany("sessions", history.sessions);
    await putMany("measurements", history.measurements);
  }
  await put("meta", { id: "seed-version", value: SEED_VERSION, seeded_at: new Date().toISOString() });
  return data;
}

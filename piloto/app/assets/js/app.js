import { createSession, saveLot, reviseLastPoint } from "./modules/workflow.js";
import { snapshotReading, commitMeasurement } from "./modules/capture.js";
import { exportBackup, restoreBackup } from "./modules/backup.js";
import { get, getAll, put, remove, setStorageScope } from "./core/db.js";
import { createLocalFarm, importFarmCatalog } from "./modules/farms.js";
import { seedDemoData } from "./core/seed.js";
import { summarize, validPh, decimal } from "./modules/stats.js";
import { loadAgronomy, interpretValue } from "./modules/agronomy.js";
import { enqueue, pendingOperations, discardPendingForRecord } from "./modules/sync.js";
import { requestPosition } from "./modules/geolocation.js";
import { YKS01Adapter } from "./modules/bluetooth.js?v=0.9.0";
import { lineChart, seriesColor, trendText, heatPlot } from "./modules/charts.js";
import { downloadCSV } from "./modules/csv.js";
import { activeLots, normalizeLotInput, validateLotInput } from "./modules/lots.js";
import { profileFile } from "../../profiles.js";
const { APP_CONFIG } = await import(profileFile("app.js?v=0.9.0"));
import { PilotAuth } from "./modules/auth.js";
import { PilotRemote } from "./modules/remote.js";

const app = document.querySelector("#app");
const backButton = document.querySelector("#backButton");
const bottomNav = document.querySelector("#bottomNav");
const networkButton = document.querySelector("#networkButton");
const networkLabel = document.querySelector("#networkLabel");
const toastElement = document.querySelector("#toast");
const sensor = new YKS01Adapter(APP_CONFIG.bluetooth);
const pilotMode = APP_CONFIG.mode === "pilot";
const auth = new PilotAuth(APP_CONFIG);
const remote = new PilotRemote(APP_CONFIG, auth);

const STATE_KEY = `ph-fase1-state-${APP_CONFIG.storageScope || "demo"}`;
const defaultState = { activated: true, technicianId: APP_CONFIG.technicianId || "tech-cr-01", currentSessionId: null, compareLots: [], mapLots: [], mapCampaignId: null, quickCrop: "coffee" };
let state = loadState();
let demoData;
let agronomy;
let pendingLocation = null;
let savingReading = false;
let renderVersion=0;
let readingMode="manual";
let lastSensorReading=null;
let readingCrop = allowedCrops().includes(state.quickCrop)?state.quickCrop:defaultCrop(); state.quickCrop=readingCrop;
let sensorStatus = sensor.supportsWebBluetooth()
  ? "Enciende el YK-S01 y pulsa conectar. En iPhone, abre esta página dentro de Bluefy."
  : "Bluetooth no está disponible en este navegador. Puedes ingresar el pH manualmente.";

function loadState() {
  try { return { ...defaultState, ...JSON.parse(localStorage.getItem(STATE_KEY) || "{}") }; }
  catch { try { localStorage.removeItem(STATE_KEY); } catch {} return { ...defaultState }; }
}
function saveState() { try { localStorage.setItem(STATE_KEY, JSON.stringify(state)); } catch { toast("No se pudieron conservar las preferencias de pantalla. Revisa el almacenamiento del navegador."); } }
function escapeHTML(value) { return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]); }
function toast(message) { toastElement.textContent = message; toastElement.classList.add("show"); setTimeout(() => toastElement.classList.remove("show"), 2400); }
function go(path) { location.hash = `#/${path}`; }
function route() { const raw = location.hash.replace(/^#\//, "") || (state.activated ? "home" : "activate"); const [name, id] = raw.split("?")[0].split("/"); return { name, id }; }
function activeTechnician() { return demoData?.technicians?.find(item => item.id === state.technicianId) || demoData?.technicians?.[0]; }
function farmsForTechnician() { return demoData.farms.filter(item => item.technician_id === activeTechnician().id); }
function lotsForFarm(farmId, includeArchived = false) { const lots = demoData.lots.filter(item => item.farm_id === farmId); return includeArchived ? lots : activeLots(lots); }
function currentFarm(farmId) { return demoData.farms.find(item => item.id === farmId); }
function currentLot(lotId) { return demoData.lots.find(item => item.id === lotId); }
function currentCampaign(campaignId) { return demoData.campaigns.find(item => item.id === campaignId); }
function formatDate(value) { return new Intl.DateTimeFormat("es-CR", { day: "numeric", month: "short", year: "numeric" }).format(new Date(value)); }
function formatNumber(value) { return Number.isFinite(value) ? value.toFixed(2) : "—"; }
function cropName(crop) { return agronomy?.crops?.[crop]?.name || (crop === "banana" ? "Banano" : "Café"); }
function allowedCrops() { return APP_CONFIG.allowedCrops || (state.selectedCountry==="co"?["coffee"]:["coffee","banana"]); }
function defaultCrop(farmId=null) { const crops=farmId?[...new Set(lotsForFarm(farmId,true).map(l=>l.crop))]:[]; return allowedCrops().includes(state.selectedCrop)?state.selectedCrop:crops.length===1?crops[0]:APP_CONFIG.defaultCrop||allowedCrops()[0]; }
function pendingList(sessions) { return sessions.filter(s=>s.technician_id===activeTechnician().id&&s.status==="in_progress").map(s=>`<div class="resume-card"><div><strong>Muestreo sin finalizar</strong><span>${escapeHTML(currentFarm(s.farm_id)?.name)} · ${escapeHTML(currentLot(s.lot_id)?.name)}</span></div><button class="text-link" data-go="capture/${s.id}">Continuar</button></div>`).join(""); }
async function correctionView(sessionId) { const session=await get("sessions",sessionId), points=await measurementsForSession(sessionId), last=points.at(-1); if(!session||session.technician_id!==activeTechnician().id||session.demo||!last)return notFoundView();return `${heading("Corrección con historial","Corregir último punto",`Punto ${last.sample_number} · ${currentLot(session.lot_id)?.name}`)}<form id="correctionForm"><label class="field"><span>pH</span><input class="input" id="correctionPh" inputmode="decimal" value="${last.ph}" required></label><label class="field"><span>Temperatura opcional</span><input class="input" id="correctionTemperature" inputmode="decimal" value="${last.temperature_c??""}"></label><label class="field"><span>Motivo de la corrección</span><textarea class="input" id="correctionReason" required maxlength="500"></textarea></label><p class="meta">Se conservarán el valor anterior, la fecha y el motivo. La corrección actualiza el resumen del lote.</p><p id="correctionError" role="alert"></p><button class="button primary">Guardar corrección</button></form>`; }

function heading(eyebrow, title, lead = "") { return `<div class="eyebrow">${escapeHTML(eyebrow)}</div><h1>${escapeHTML(title)}</h1>${lead ? `<p class="lead">${escapeHTML(lead)}</p>` : ""}`; }
function statusBadge(text, tone = "") { return `<span class="status-badge ${tone}">${escapeHTML(text)}</span>`; }
function scale(value = null) { const position = Number.isFinite(value) ? Math.max(2, Math.min(98, value / 14 * 100)) : 0; return `<div class="scale"><span class="scale-marker" style="left:${position}%"></span></div><div class="scale-labels"><span>Bajo</span><span>Adecuado</span><span>Alto</span></div>`; }
function interpretation(value, crop = readingCrop) { return interpretValue(value, crop, agronomy); }

function updateChrome() {
  const { name } = route();
  const hiddenBack = ["activate", "set-password", "home"].includes(name);
  backButton.classList.toggle("is-hidden", hiddenBack);
  bottomNav.classList.toggle("is-hidden", ["activate", "set-password"].includes(name));
  bottomNav.querySelectorAll("a").forEach(link => link.classList.toggle("active", link.dataset.nav === name || (["farm", "farmnew", "lots", "lotnew", "lotedit", "new", "history", "compare", "maps"].includes(name) && link.dataset.nav === "farms")));
  networkLabel.textContent = navigator.onLine ? "En línea" : "Offline";
  networkButton.classList.toggle("offline", !navigator.onLine);
}

async function activationView() {
  if (pilotMode) return `<section class="activation"><div class="activation-mark">pH</div>${heading("Acceso al piloto", "Inicia sesión", "Usa únicamente la cuenta personal que fue invitada al piloto.")}<div class="notice">${statusBadge("Acceso controlado", "good")}<p style="margin:10px 0 0">No está habilitado el registro público. Tus fincas se cargarán de acuerdo con la asignación de tu cuenta.</p></div><form id="loginForm"><label class="field"><span>Correo electrónico</span><input class="input" id="loginEmail" type="email" autocomplete="username" required></label><label class="field"><span>Contraseña</span><input class="input" id="loginPassword" type="password" minlength="8" autocomplete="current-password" required></label><p id="loginError" class="form-error" role="alert"></p><button class="button primary" id="loginButton" type="submit">Ingresar</button><button class="button secondary" id="sendRecovery" type="button">Crear o recuperar contraseña</button></form><p class="meta" style="text-align:center">Solo las cuentas previamente invitadas pueden solicitar este enlace.</p></section>`;
  return `<section class="activation"><div class="activation-mark">pH</div>${heading("Bienvenido", "Activa tu acceso", "Selecciona un perfil ficticio para explorar la Fase 1. No se utilizan cuentas ni contraseñas reales.")}<div class="notice">${statusBadge("Modo demostración", "good")}<p style="margin:10px 0 0">Los datos permanecen en este dispositivo. Supabase todavía no está conectado.</p></div><form id="activationForm"><label class="field"><span>Técnico</span><select id="technicianSelect" class="select">${demoData.technicians.map(item => `<option value="${item.id}" ${item.id === state.technicianId ? "selected" : ""}>${item.code} · ${item.name}</option>`).join("")}</select></label><button class="button primary" type="submit">Entrar en modo demostración</button></form></section>`;
}

async function setPasswordView() {
  return `<section class="activation"><div class="activation-mark">pH</div>${heading("Invitación verificada", "Crea tu contraseña", "Debe tener al menos 10 caracteres y ser exclusiva para este piloto.")}<form id="setPasswordForm"><label class="field"><span>Nueva contraseña</span><input class="input" id="newPassword" type="password" minlength="10" autocomplete="new-password" required></label><label class="field"><span>Confirmar contraseña</span><input class="input" id="confirmPassword" type="password" minlength="10" autocomplete="new-password" required></label><p id="passwordError" class="form-error" role="alert"></p><button class="button primary" id="passwordButton" type="submit">Guardar contraseña</button></form></section>`;
}

async function homeView() {
  const farms = farmsForTechnician();
  const pending = await pendingOperations();
  const sessions = await getAll("sessions");
  const activeSession = sessions.find(item => item.technician_id === activeTechnician().id && item.status === "in_progress");
  return `${heading(`Hola, ${activeTechnician().name}`, "¿Qué vas a hacer?", "Elige una medición rápida o un muestreo organizado por finca y lote.")}${pendingList(sessions)}<button class="card action-card" type="button" data-go="quick"><span class="icon-tile">pH</span><span><h2>Medición individual</h2><p>Lectura rápida de pH con geolocalización opcional.</p></span><span class="chevron">›</span></button><button class="button secondary" data-go="quick-history">Historial individual y ubicaciones</button><button class="card action-card" type="button" data-go="farms"><span class="icon-tile">⌑</span><span><h2>Fincas</h2><p>Muestreo por lotes, historial y geolocalización.</p></span><span class="chevron">›</span></button><div class="stats-grid"><div class="stat"><strong>${farms.length}</strong><span>fincas disponibles</span></div><div class="stat"><strong>${pending.length}</strong><span>operaciones locales</span></div></div><p class="meta" style="text-align:center;margin-top:18px">Los registros se conservan localmente aunque cierres la aplicación.</p>`;
}

function readingCard(value = null, mode = "Sin lectura") {
  const result = Number.isFinite(value) ? interpretation(value) : { label: "Esperando lectura" };
  return `<div class="reading-card"><div class="reading-head"><strong>Lectura actual</strong>${statusBadge(mode)}</div><div class="ph-value" id="phValue">${Number.isFinite(value) ? `pH ${value.toFixed(2)}` : "—"}</div><div class="interpretation" id="phInterpretation">${escapeHTML(result.label)}</div><div class="reading-temperature" id="readingTemperature">Temperatura no disponible</div>${scale(value)}</div>`;
}

function bluetoothPanel() {
  const connected = sensor.isConnected();
  const unavailable = !sensor.supportsWebBluetooth();
  return `<section class="bluetooth-panel" aria-label="Conexión con medidor de pH"><div class="row"><div><strong>Medidor YK-S01</strong><span class="bluetooth-device-copy">Conexión Bluetooth directa</span></div>${statusBadge(connected ? "Conectado" : "No conectado", connected ? "good" : "")}</div><p class="bluetooth-status" id="bluetoothStatus" aria-live="polite">${escapeHTML(sensorStatus)}</p><div class="button-row"><button class="button secondary" id="connectBluetooth" type="button" ${connected || unavailable ? "disabled" : ""}>Conectar YK-S01</button><button class="button ghost" id="disconnectBluetooth" type="button" ${connected ? "" : "disabled"}>Desconectar</button></div></section>`;
}

async function quickView() {
  readingCrop = allowedCrops().includes(state.quickCrop)?state.quickCrop:defaultCrop(); state.quickCrop=readingCrop;
  return `${heading("Lectura rápida", "Medición individual", "Lectura de pH con el rango de tu país y cultivo.")}<label class="field"><span>Cultivo</span><select id="quickCrop" class="select">${allowedCrops().map(c=>`<option value="${c}" ${readingCrop===c?"selected":""}>${cropName(c)}</option>`).join("")}</select></label><div class="notice"><strong>Rangos por cultivo</strong><br>La lectura se clasifica con el rango de tu perfil.</div>${readingCard()}<label class="field"><span>Origen de la lectura</span><select id="readingSource" class="select"><option value="manual">Ingreso manual</option><option value="bluetooth">Medidor Bluetooth</option></select></label><p class="meta" id="readingAge" aria-live="polite"></p>${bluetoothPanel()}<label class="field"><span>Lectura manual</span><div class="manual-row"><input class="input" id="manualPh" inputmode="decimal" type="text" autocomplete="off" placeholder="Ej. 5,3"><button class="button secondary" id="useManual" type="button">Usar</button></div></label><label class="check-row"><input id="quickGps" type="checkbox">Solicitar ubicación al guardar</label><div class="gps-state" id="gpsState">La medición puede guardarse sin GPS.</div><button class="button primary" id="saveQuick" type="button" disabled>Guardar medición</button><button class="button secondary" data-go="quick-history">Ver mediciones guardadas</button>`;
}

async function farmsView() {
  const farms = farmsForTechnician();
  const sessions = await getAll("sessions");
  const activeSession = sessions.find(item => item.technician_id === activeTechnician().id && item.status === "in_progress");
  return `${heading("Trabajo de campo", "Fincas", "Selecciona una finca o agrega una nueva.")}${pendingList(sessions)}<button class="button primary" type="button" data-go="farmnew">Agregar finca</button><details><summary>Cargar catálogo de fincas</summary><form id="catalogForm"><label class="field"><span>Archivo de este perfil</span><input name="catalog" type="file" accept=".json,application/json" required><small>El archivo se procesa en este dispositivo.</small></label><button class="button secondary" type="submit">Cargar fincas</button><p role="status"></p></form></details>${farms.length ? `<div class="list">${farms.map(farm => { const crops = [...new Set(lotsForFarm(farm.id).map(lot => cropName(lot.crop)))]; return `<button class="list-item" type="button" data-go="farm/${farm.id}"><span><strong>${escapeHTML(farm.code)} · ${escapeHTML(farm.name)}</strong><span>${lotsForFarm(farm.id).length} lotes · ${escapeHTML(crops.join(" y ") || cropName(defaultCrop()))} · ${escapeHTML(farm.municipality || farm.region || "Ubicación pendiente")}</span></span><b>›</b></button>`; }).join("")}</div>` : `<div class="empty-state">Carga el catálogo asignado o agrega una finca para empezar.</div>`}`;
}

function farmFormView() {
  return `${heading("Fincas", "Agregar finca", "Guarda la finca y luego agrega sus lotes.")}<form id="farmForm">
    <label class="field"><span>Nombre de la finca</span><input class="input" name="name" maxlength="80" required placeholder="Ej. El Mirador"></label>
    <label class="field"><span>Municipio o zona <small>(opcional)</small></span><input class="input" name="municipality" maxlength="80"></label>
    <div class="readonly-field"><span>País y cultivo del perfil</span><strong>${escapeHTML(demoData.country.name)} · ${escapeHTML(allowedCrops().map(crop => crop === "banana" ? "Banano" : "Café").join(" / "))}</strong></div>
    <p id="farmFormError" class="form-error" role="alert"></p>
    <button class="button primary" type="submit">Guardar finca</button>
    <button class="button secondary" type="button" data-go="farms">Cancelar</button>
  </form>`;
}

async function farmView(farmId) {
  const farm = currentFarm(farmId);
  if (!farm || farm.technician_id !== activeTechnician().id) return notFoundView();
  const lots = lotsForFarm(farmId);
  const location = [farm.region, farm.municipality, farm.village].filter(Boolean).join(" · ");
  return `${heading("Finca", farm.name, `${farm.code} · ${location || "Ubicación pendiente"} · ${lots.length} lotes activos`)}<div class="section-title"><h2>Lotes</h2><button class="text-link" type="button" data-go="lots/${farmId}">Administrar</button></div>${lots.length ? lots.map(lot => `<article class="card lot-card"><div class="row"><div><h3>${escapeHTML(lot.name)}</h3><p class="meta">${escapeHTML(cropName(lot.crop))} · ${lot.area_ha ? `${formatNumber(Number(lot.area_ha))} ha` : "Área pendiente"}${lot.planting_year ? ` · siembra ${lot.planting_year}` : " · año pendiente"}</p></div><button class="icon-action" type="button" data-go="history/${lot.id}">Historial</button></div></article>`).join("") : `<div class="empty-state">Esta finca todavía no tiene lotes activos.<br>Agrega el primero para iniciar una jornada.</div><button class="button secondary" type="button" data-go="lotnew/${farmId}">Agregar lote</button>`}${lots.length >= 2 ? `<button class="button secondary" type="button" data-go="compare/${farmId}">Comparar evolución de lotes</button><button class="button secondary" type="button" data-go="maps/${farmId}">Comparar distribución espacial</button>` : ""}<button class="button primary" type="button" data-go="new/${farmId}" ${lots.length ? "" : "disabled"}>Nueva jornada de muestreo</button>`;
}

async function lotsView(farmId) {
  const farm = currentFarm(farmId);
  if (!farm || farm.technician_id !== activeTechnician().id) return notFoundView();
  const lots = lotsForFarm(farmId, true), active = activeLots(lots), archived = lots.filter(lot => lot.archived_at);
  const card = lot => `<article class="card lot-admin-card ${lot.archived_at ? "archived" : ""}"><div class="row"><div><h3>${escapeHTML(lot.name)}</h3><p class="meta">${escapeHTML(cropName(lot.crop))} · ${lot.area_ha ? `${formatNumber(Number(lot.area_ha))} ha` : "Área pendiente"}${lot.planting_year ? ` · siembra ${lot.planting_year}` : " · año pendiente"}</p></div>${lot.archived_at ? statusBadge("Archivado") : statusBadge("Activo", "good")}</div><button class="button secondary compact" type="button" data-go="lotedit/${lot.id}">${lot.archived_at ? "Ver o reactivar" : "Editar lote"}</button></article>`;
  return `${heading("Administración de lotes", farm.name, "Puedes crear, editar o archivar lotes. Los datos de la finca no se modifican desde esta pantalla.")}<button class="button primary" type="button" data-go="lotnew/${farm.id}">Agregar lote</button><div class="section-title"><h2>Activos (${active.length})</h2></div>${active.length ? active.map(card).join("") : `<div class="empty-state">No hay lotes activos.</div>`}${archived.length ? `<div class="section-title"><h2>Archivados (${archived.length})</h2></div>${archived.map(card).join("")}` : ""}`;
}

async function lotFormView(id, isNew = false) {
  const lot = isNew ? null : currentLot(id);
  const farm = currentFarm(isNew ? id : lot?.farm_id);
  if (!farm || farm.technician_id !== activeTechnician().id || (!isNew && !lot)) return notFoundView();
  const title = isNew ? "Agregar lote" : "Editar lote";
  return `${heading("Lotes", title, `${farm.name} · la finca permanece en modo de solo lectura`)}<form id="lotForm" data-farm-id="${farm.id}" data-lot-id="${lot?.id || ""}"><label class="field"><span>Nombre del lote</span><input class="input" id="lotName" maxlength="80" required value="${escapeHTML(lot?.name || "")}" placeholder="Ej. Lote Norte"></label><label class="field"><span>Cultivo</span><select id="lotCrop" class="select" required>${allowedCrops().map(c=>`<option value="${c}" ${(lot?.crop||defaultCrop(farm.id))===c?"selected":""}>${cropName(c)}</option>`).join("")}</select></label><label class="field"><span>Área en hectáreas <small>(opcional)</small></span><input class="input" id="lotArea" inputmode="decimal" type="text" value="${lot?.area_ha ?? ""}" placeholder="Ej. 1,80"></label><label class="field"><span>Año de siembra <small>(opcional)</small></span><input class="input" id="lotYear" inputmode="numeric" type="number" min="1900" max="${new Date().getFullYear() + 1}" step="1" value="${lot?.planting_year ?? ""}" placeholder="Ej. 2021"></label><p id="lotFormError" class="form-error" role="alert"></p><button class="button primary" type="submit">${isNew ? "Guardar lote" : "Guardar cambios"}</button></form>${lot ? `<button class="button secondary" id="archiveLot" type="button">${lot.archived_at ? "Reactivar lote" : "Archivar lote"}</button><p class="meta">Archivar conserva todas las jornadas y mediciones históricas. El lote deja de aparecer al iniciar nuevos muestreos.</p>` : ""}`;
}

async function newSessionView(farmId) {
  const farm = currentFarm(farmId);
  if (!farm || farm.technician_id !== activeTechnician().id) return notFoundView();
  const lots = lotsForFarm(farmId);
  if (!lots.length) return `${heading("Preparación", "Nueva jornada", farm.name)}<div class="empty-state">Primero debes agregar al menos un lote activo.</div><button class="button primary" type="button" data-go="lotnew/${farm.id}">Agregar lote</button>`;
  return `${heading("Preparación", "Nueva jornada", "Define el lote, la campaña y el número de puntos.")}<form id="newSessionForm"><label class="field"><span>Finca asignada</span><div class="readonly-field"><strong>${escapeHTML(farm.code)} · ${escapeHTML(farm.name)}</strong><small>Solo lectura</small></div></label><label class="field"><span>Lote y cultivo</span><select id="lotSelect" class="select">${lots.map(item => `<option value="${item.id}">${escapeHTML(item.name)} · ${escapeHTML(cropName(item.crop))}${item.area_ha ? ` · ${formatNumber(Number(item.area_ha))} ha` : ""}</option>`).join("")}</select></label><label class="field"><span>Campaña de muestreo</span><select id="campaignMode" class="select"><option value="existing" ${demoData.campaigns.length ? "" : "disabled"}>Usar campaña existente</option><option value="new" ${demoData.campaigns.length ? "" : "selected"}>Crear nueva campaña</option></select></label><label class="field" id="existingCampaignField" ${demoData.campaigns.length ? "" : "hidden"}><span>Campaña existente</span><select id="campaignSelect" class="select">${demoData.campaigns.map(item => `<option value="${item.id}" ${item.id === state.mapCampaignId ? "selected" : ""}>${escapeHTML(item.name)}</option>`).join("")}</select></label><label class="field" id="newCampaignField" ${demoData.campaigns.length ? "hidden" : ""}><span>Fecha de nueva campaña</span><input class="input" id="newCampaignDate" type="date"><small>Podrás usar esta campaña para muestrear otros lotes.</small></label><p id="newSessionError" role="alert"></p><label class="field"><span>Protocolo</span><select id="targetSelect" class="select"><option value="10">10 puntos</option><option value="15">15 puntos</option></select></label><div class="protocol-card"><span class="icon-tile">⌁</span><span><strong>Recorrido en zigzag</strong><span>GPS y temperatura se guardan cuando estén disponibles.</span></span></div><button class="button primary" type="submit">Iniciar submuestreo</button></form>`;
}

async function measurementsForSession(sessionId) { return (await getAll("measurements")).filter(item => item.session_id === sessionId && !item.voided_at).sort((a, b) => a.sample_number - b.sample_number); }

async function captureView(sessionId) {
  const session = await get("sessions", sessionId);
  if (!session || session.technician_id !== activeTechnician().id) return notFoundView();
  const points = await measurementsForSession(session.id);
  const farm = currentFarm(session.farm_id), lot = currentLot(session.lot_id), next = points.length + 1;
  readingCrop = session.crop || lot?.crop || "coffee";
  const canUndo = !session.demo && points.length && points.at(-1).sync_status !== "synced";
  return `${heading("Captura", `Punto ${Math.min(next, session.target_samples)} de ${session.target_samples}`, `${farm.name} · ${lot.name}`)}<div class="progress-meta"><span>Recorrido</span><span>${points.length}/${session.target_samples}</span></div><div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${session.target_samples}" aria-valuenow="${points.length}"><span style="width:${points.length / session.target_samples * 100}%"></span></div>${readingCard()}<label class="field"><span>Origen de la lectura</span><select id="readingSource" class="select"><option value="manual">Ingreso manual</option><option value="bluetooth">Medidor Bluetooth</option></select></label><p class="meta" id="readingAge" aria-live="polite"></p>${bluetoothPanel()}<label class="field"><span>Lectura manual</span><div class="manual-row"><input class="input" id="manualPh" inputmode="decimal" type="text" autocomplete="off" placeholder="Ej. 5,3"><button class="button secondary" id="useManual" type="button">Usar</button></div></label><label class="field"><span>Temperatura opcional</span><input class="input" id="temperature" inputmode="decimal" type="text" autocomplete="off" placeholder="Ej. 21,5"></label><label class="check-row"><input id="captureGps" type="checkbox" checked>Solicitar GPS al guardar</label><div class="gps-state" id="gpsState">La ubicación se solicitará al guardar este punto.</div><button class="button primary" id="savePoint" type="button" disabled>Guardar punto</button>${canUndo ? `<button class="button secondary" id="undoPoint" type="button">Corregir último punto</button>` : points.length ? `<p class="meta">El último punto ya fue sincronizado y no puede eliminarse desde el teléfono.</p>` : ""}`;
}

async function resultView(sessionId) {
  const session = await get("sessions", sessionId);
  if (!session) return notFoundView();
  const points = await measurementsForSession(session.id);
  const stats = session.summary || summarize(points.map(item => item.ph));
  const lot = currentLot(session.lot_id), farm = currentFarm(session.farm_id);
  const crop = session.crop || lot?.crop || "coffee";
  const result = interpretation(stats.median, crop);
  return `${heading("Jornada completada", "Resultado del lote", `${farm.name} · ${lot.name} · ${cropName(crop)} · ${stats.count} puntos`)}<div class="result-hero"><div class="meta">pH representativo · mediana</div><div class="ph-value">${formatNumber(stats.median)}</div>${statusBadge(result.label, "good")}</div><article class="card interpret-card"><h3>Interpretación</h3><p>El lote se encuentra en el nivel <strong>${escapeHTML(result.label.toLowerCase())}</strong> según los rangos definidos para ${escapeHTML(cropName(crop).toLowerCase())} en Costa Rica.</p></article><div class="metric-grid" style="margin-top:15px"><div class="metric"><strong>${formatNumber(stats.median)}</strong><span>mediana</span></div><div class="metric"><strong>${formatNumber(stats.mean)}</strong><span>promedio</span></div><div class="metric"><strong>${formatNumber(stats.stddev)}</strong><span>desv. estándar (n)</span></div></div>${stats.stddev > .5 ? `<div class="notice warning" style="margin-top:14px">Alta dispersión: revisa las mediciones antes de interpretar el lote.</div>` : ""}<div class="notice" style="margin-top:14px">Jornada guardada en este dispositivo. Descarga un respaldo para conservar una copia.</div>${!session.demo&&session.sync_status!=="synced"?`<button class="button secondary" data-go="correct/${session.id}">Corregir último punto con historial</button>`:""}<button class="button secondary" type="button" data-go="history/${lot.id}">Ver historial del lote</button><button class="button secondary" type="button" data-go="maps/${farm.id}?session=${encodeURIComponent(session.id)}">Ver distribución espacial</button><button class="button primary" type="button" data-go="farm/${farm.id}">Volver a la finca</button>`;
}

async function completedSessionsForLot(lotId) { return (await getAll("sessions")).filter(item => item.lot_id === lotId && item.status === "completed").sort((a, b) => new Date(b.completed_at || b.started_at) - new Date(a.completed_at || a.started_at)); }

async function historyView(lotId) {
  const lot = currentLot(lotId); if (!lot) return notFoundView();
  const farm = currentFarm(lot.farm_id); const sessions = await completedSessionsForLot(lot.id);
  return `${heading("Monitoreo", lot.name, `${farm.name} · ${cropName(lot.crop)} · historial del lote`)}${sessions.length ? `<div class="list">${sessions.map(session => { const stats = session.summary || {}; const campaign = currentCampaign(session.campaign_id); const result = interpretation(stats.median, session.crop || lot.crop); return `<article class="card history-card"><div class="row"><strong>${escapeHTML(campaign?.name || formatDate(session.started_at))}</strong>${statusBadge(demoSession(session) ? "Ejemplo ficticio" : "Guardado local", demoSession(session) ? "warning" : "good")}</div><div class="metric-grid"><div class="metric"><span>Mediana</span><strong>${formatNumber(stats.median)}</strong></div><div class="metric"><span>Promedio</span><strong>${formatNumber(stats.mean)}</strong></div><div class="metric"><span>Desviación</span><strong>${formatNumber(stats.stddev)}</strong></div><div class="metric"><span>Puntos</span><strong>${stats.count ?? "—"}</strong></div></div><p class="meta" style="margin:12px 0 0">${escapeHTML(result.label)} · ${formatDate(session.completed_at || session.started_at)}</p><div class="history-actions"><a href="#/result/${session.id}">Ver detalle</a><a href="#/maps/${farm.id}?session=${encodeURIComponent(session.id)}">Distribución espacial</a></div></article>`; }).join("")}</div>` : `<div class="empty-state">Este lote todavía no tiene jornadas finalizadas.</div>`}<button class="button secondary" type="button" id="exportHistory" ${sessions.length ? "" : "disabled"}>Exportar historial CSV</button><button class="button primary" type="button" data-go="compare/${farm.id}">Comparar lotes</button>`;
}

async function compareView(farmId) {
  const farm = currentFarm(farmId); if (!farm) return notFoundView();
  const lots = lotsForFarm(farmId); let selected = state.compareLots.filter(id => lots.some(lot => lot.id === id)).slice(0, 3);
  if (lots.length < 2) return `${heading("Monitoreo de finca", "Comparar lotes", farm.name)}<div class="empty-state">Necesitas al menos dos lotes activos para comparar su evolución.</div><button class="button primary" type="button" data-go="lots/${farm.id}">Administrar lotes</button>`;
  if (!selected.length) selected = lots.slice(0, 3).map(lot => lot.id);
  state.compareLots = selected; saveState();
  const sessions = sourceFilter((await getAll("sessions")).filter(item => item.farm_id === farmId && item.status === "completed"));
  const times=[...new Set(sessions.filter(s=>selected.includes(s.lot_id)).map(s=>s.completed_at||s.started_at))].sort();
  const timeline=times.map(date=>({date,name:new Date(date).toLocaleDateString("es",{day:"numeric",month:"short"})}));
  const series=selected.map(lotId=>({id:lotId,name:currentLot(lotId).name,values:times.map(date=>{const session=sessions.find(s=>s.lot_id===lotId&&(s.completed_at||s.started_at)===date);return {value:session?.summary?.median??null};})}));
  return `${heading("Monitoreo de finca", "Comparar lotes", `${farm.name} · mediana de pH en el tiempo`)}${sourceControl()}<p class="meta">Selecciona máximo 3 lotes.</p><div class="lot-chips">${lots.map(lot => `<button class="lot-chip" type="button" data-compare-lot="${lot.id}" aria-pressed="${selected.includes(lot.id)}">${escapeHTML(lot.name)}</button>`).join("")}</div><p id="compareError" class="meta" role="alert"></p><article class="card chart-card"><div class="chart-legend">${series.map((item, index) => `<span class="legend-item"><i class="legend-dot" style="background:${seriesColor(index)}"></i>${escapeHTML(item.name)}</span>`).join("")}</div>${sessions.length?lineChart(series, timeline):'<div class="empty-state">No hay jornadas de este origen. Puedes registrar una jornada o elegir ejemplos ficticios.</div>'}</article>${series.map(item => `<div class="insight"><strong>${escapeHTML(item.name)}:</strong> ${escapeHTML(trendText(item.values))}</div>`).join("")}<p class="meta" style="margin-top:14px">Las conclusiones se derivan únicamente de las jornadas almacenadas. Los espacios indican ausencia de datos.</p><button class="button secondary" type="button" data-go="maps/${farm.id}">Comparar distribución espacial</button>`;
}

function pointDetails(point) {
  const located=Number.isFinite(point.latitude)&&Math.abs(point.latitude)<=90&&Number.isFinite(point.longitude)&&Math.abs(point.longitude)<=180;
  const gps=located ? `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)} · precisión ${Number.isFinite(point.gps_accuracy_m)?`±${point.gps_accuracy_m} m`:"no disponible"}` : "Sin ubicación";
  const url=located?`https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=18/${point.latitude}/${point.longitude}`:null;
  return `<p>pH <strong>${formatNumber(point.ph)}</strong> · ${escapeHTML(point.source||"Sin origen")}</p><p>${escapeHTML(new Date(point.captured_at).toLocaleString("es"))}</p><p>${escapeHTML(gps)}</p><p>${escapeHTML(point.gps_message||(!located?"No hay un motivo GPS registrado para esta medición antigua.":""))}</p>${point.gps_captured_at?`<p>Posición tomada: ${escapeHTML(new Date(point.gps_captured_at).toLocaleString("es"))}</p>`:""}${url?`<a class="button secondary" href="${url}" target="_blank" rel="noopener noreferrer">Abrir ubicación en mapa</a><p class="meta">Al abrir el enlace, compartirás estas coordenadas con OpenStreetMap. Requiere internet.</p>`:""}`;
}
async function quickHistoryView() {
  const points=(await getAll("measurements")).filter(p=>!p.session_id&&p.technician_id===activeTechnician().id).sort((a,b)=>new Date(b.captured_at)-new Date(a.captured_at));
  return `${heading("Mediciones guardadas","Historial individual")}${points.map(p=>`<article class="card"><a href="#/measurement/${encodeURIComponent(p.id)}">pH ${formatNumber(p.ph)} · ${escapeHTML(formatDate(p.captured_at))}</a><p>${Number.isFinite(p.latitude)?"Con ubicación":"Sin GPS"}</p></article>`).join("")||'<div class="empty-state">Aún no hay mediciones individuales.</div>'}<button class="button secondary" id="exportIndividuals">Exportar puntos CSV</button>`;
}
async function measurementView(id) { const p=await get("measurements",id); if(!p||p.technician_id!==activeTechnician().id)return notFoundView(); return `${heading("Medición guardada","Detalle individual")}${pointDetails(p)}<button class="button primary" data-go="quick-history">Ver historial individual</button>`; }
function demoSession(s) { return s.demo===true || s.sync_status==="synced-demo"; }
function sourceFilter(sessions) {
  return sessions.filter(s=>demoSession(s)===(APP_CONFIG.mode==="demo" && state.dataSource==="demo"));
}
function sourceControl() {
  if (APP_CONFIG.mode!=="demo") return "";
  return `<label class="field"><span>Origen de las jornadas</span><select id="dataSource" class="select"><option value="real">Mediciones registradas</option><option value="demo" ${state.dataSource==="demo"?"selected":""}>Ejemplos de entrenamiento</option></select></label>`;
}
async function mapsView(farmId) {
  const farm=currentFarm(farmId);if(!farm)return notFoundView();
  const requested=new URLSearchParams(location.hash.split("?")[1]||"").get("session");
  const allSessions=(await getAll("sessions")).filter(s=>s.farm_id===farmId&&s.status==="completed");
  const exact=requested?allSessions.find(s=>s.id===requested):null;
  const lots=lotsForFarm(farmId,true).filter(l=>!l.archived_at||l.id===exact?.lot_id);
  if(exact){state.mapRequested=requested;state.mapCampaignId=exact.campaign_id;state.dataSource=demoSession(exact)?"demo":"real";state.mapSessionIds={...state.mapSessionIds,[exact.lot_id]:exact.id};state.mapLots=[exact.lot_id,...lots.filter(l=>l.id!==exact.lot_id).slice(0,1).map(l=>l.id)];history.replaceState(null,"",`#/maps/${encodeURIComponent(farmId)}`);}
  const selected=[...new Set((state.mapLots||[]).filter(id=>lots.some(l=>l.id===id)))].slice(0,2);
  for(const lot of lots)if(selected.length<2&&!selected.includes(lot.id))selected.push(lot.id);
  state.mapLots=selected;saveState();
  const sessions=sourceFilter(allSessions), measurements=await getAll("measurements");
  if (!demoData.campaigns.some(c => c.id === state.mapCampaignId)) state.mapCampaignId = demoData.campaigns.at(-1)?.id ?? null;
  const cards=selected.map(lotId=>{
    const lot=currentLot(lotId), candidates=sessions.filter(s=>s.lot_id===lotId&&s.campaign_id===state.mapCampaignId).sort((a,b)=>new Date(b.completed_at||b.started_at)-new Date(a.completed_at||a.started_at));
    const session=candidates.find(s=>s.id===state.mapSessionIds?.[lotId])||candidates[0];
    const points=session?measurements.filter(p=>p.session_id===session.id&&!p.voided_at):[];
    return `<article class="card map-card"><h2>${escapeHTML(lot.name)}</h2><label class="field"><span>Jornada exacta</span><select class="select" data-map-session="${lotId}">${candidates.map(s=>`<option value="${s.id}" ${s.id===session?.id?"selected":""}>${escapeHTML(new Date(s.completed_at||s.started_at).toLocaleString("es"))}</option>`).join("")||'<option>Sin jornada</option>'}</select></label>${session?`<p>Mediana ${formatNumber(session.summary?.median)} · ${points.length} puntos</p>`:""}${heatPlot(points)}${points.map(p=>`<details class="point-detail" id="point-${escapeHTML(p.id)}"><summary>Punto ${p.sample_number} · pH ${formatNumber(p.ph)} · ${escapeHTML(interpretValue(p.ph,session?.crop||lot.crop||"coffee",agronomy).label)}</summary>${pointDetails(p)}</details>`).join("")}</article>`;
  }).join("");
  return `${heading("Comparación espacial","Distribución espacial de las mediciones",`${farm.name} · hasta 2 lotes`)}${sourceControl()}<label class="field"><span>Campaña</span><select id="mapCampaign" class="select">${demoData.campaigns.map(c=>`<option value="${c.id}" ${c.id===state.mapCampaignId?"selected":""}>${escapeHTML(c.name)}</option>`).join("")}</select></label><div class="lot-chips">${lots.map(l=>`<button class="lot-chip" data-map-lot="${l.id}" aria-pressed="${selected.includes(l.id)}">${escapeHTML(l.name)}</button>`).join("")}</div><p id="mapError" role="alert"></p><div class="map-grid two">${cards||'<div class="empty-state">Agrega lotes para ver sus mediciones.</div>'}</div><div class="ph-map-scale" aria-label="Escala visual de pH absoluto"><span><i style="background:#c74635"></i>pH &lt;5</span><span><i style="background:#e3bd48"></i>5 a &lt;5,5</span><span><i style="background:#4d965f"></i>5,5 a 6,5</span><span><i style="background:#397eb7"></i>&gt;6,5</span></div><p class="meta">Paleta visual de pH absoluto, independiente de los rangos del cultivo. La categoría de cada cultivo se consulta en el detalle.</p><div class="notice">Puntos medidos con proporciones geográficas, norte arriba y escala local. Manchas difuminadas ilustrativas. No se estima el pH entre puntos ni se representan hectáreas afectadas. Ubicaciones repetidas o imprecisas se conservan en los detalles, pero no generan manchas adicionales.</div>`;
}


async function syncView() {
  if (!pilotMode) return `${heading("Respaldo de datos", "Guardar una copia", "Descarga tus registros para conservar un respaldo.")}<div class="notice">El archivo incluye fincas, lotes, jornadas y mediciones de este perfil, con su GPS cuando esté disponible.</div><button id="exportBackup" class="button primary" type="button">Descargar respaldo</button><label class="field"><span>Recuperar un respaldo de este perfil</span><input id="backupFile" type="file" accept=".json,application/json"><small>Se combinan los registros sin borrar los datos más recientes de este dispositivo.</small></label><button id="restoreBackup" class="button secondary">Restaurar respaldo</button><p id="restoreStatus" role="status"></p><p class="meta">Los datos siguen guardados en este dispositivo.</p>`;
  const operations = await pendingOperations();
  const groups = operations.reduce((acc, item) => { acc[item.entity] = (acc[item.entity] || 0) + 1; return acc; }, {});
  const labels = { sessions: "Jornadas", measurements: "Mediciones", lots: "Cambios en lotes" };
  if (!pilotMode) return `${heading("Datos locales", "Sincronización", "El trabajo queda almacenado en este teléfono hasta conectar el backend.")}<div class="notice warning"><strong>Supabase no conectado</strong><br>Esta versión no finge una escritura remota. Todos los estados pendientes son reales y locales.</div><article class="card" style="margin-top:16px"><div class="row"><h2 style="margin:0">${operations.length} pendientes</h2>${statusBadge(navigator.onLine ? "En línea" : "Offline", navigator.onLine ? "good" : "warning")}</div>${Object.entries(groups).map(([entity, count]) => `<div class="sync-row"><span>${labels[entity] || escapeHTML(entity)}</span><strong>${count}</strong></div>`).join("") || `<p class="meta" style="margin:16px 0 0">No hay operaciones pendientes.</p>`}</article><button class="button primary" type="button" disabled>Conectar Supabase para sincronizar</button>`;
  return `${heading("Datos del piloto", "Sincronización segura", "Los cambios se guardan primero en este dispositivo y se envían únicamente con tu sesión.")}<article class="card" style="margin-top:16px"><div class="row"><h2 style="margin:0">${operations.length} pendientes</h2>${statusBadge(navigator.onLine ? "En línea" : "Offline", navigator.onLine ? "good" : "warning")}</div>${Object.entries(groups).map(([entity, count]) => `<div class="sync-row"><span>${labels[entity] || escapeHTML(entity)}</span><strong>${count}</strong></div>`).join("") || `<p class="meta" style="margin:16px 0 0">Todos los registros locales están sincronizados.</p>`}</article><p id="syncError" class="form-error" role="alert"></p><button class="button primary" id="syncNow" type="button" ${!navigator.onLine || !operations.length ? "disabled" : ""}>Sincronizar ahora</button><button class="button secondary" id="signOut" type="button">Cerrar sesión</button><p class="meta">Al cerrar sesión, los datos locales permanecen separados y protegidos bajo este usuario en el dispositivo.</p>`;
}

function notFoundView() { return `${heading("No disponible", "No encontramos este registro", "Vuelve al inicio e inténtalo nuevamente.")}<button class="button primary" type="button" data-go="home">Ir al inicio</button>`; }

async function render() {
  const version=++renderVersion;
  updateChrome();
  const { name, id } = route();
  if (["quick", "capture"].includes(name)) sensor.startPolling(); else sensor.stopPolling();
  if (!state.activated && !["activate", "set-password"].includes(name)) { go("activate"); return; }
  const views = { activate: activationView, "set-password": setPasswordView, home: homeView, quick: quickView, "quick-history": quickHistoryView, measurement: () => measurementView(id), farms: farmsView, farmnew: farmFormView, farm: () => farmView(id), lots: () => lotsView(id), lotnew: () => lotFormView(id, true), lotedit: () => lotFormView(id), new: () => newSessionView(id), capture: () => captureView(id), result: () => resultView(id), correct: () => correctionView(id), history: () => historyView(id), compare: () => compareView(id), maps: () => mapsView(id), sync: syncView };
  try { const html=await (views[name] || notFoundView)(); if(version!==renderVersion||route().name!==name||route().id!==id)return; app.innerHTML=html; bind(name, id); app.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: "instant" }); }
  catch (error) { if(version!==renderVersion)return; console.error(error); app.innerHTML = `${heading("Error", "No pudimos abrir esta pantalla", error.message)}<button class="button primary" type="button" data-go="home">Volver al inicio</button>`; bind(name, id); }
}

function updateReading(value, source, temperatureC = null) {
  const phValue = document.querySelector("#phValue"), label = document.querySelector("#phInterpretation"), temperatureLabel = document.querySelector("#readingTemperature"), input = document.querySelector("#manualPh"), temperatureInput = document.querySelector("#temperature"), save = document.querySelector("#saveQuick") || document.querySelector("#savePoint"), badge = document.querySelector(".reading-card .status-badge"), marker = document.querySelector(".scale-marker");
  if (input) {
    if (source !== "manual") input.value = value;
    input.dataset.source = source;
    if (source === "bluetooth" && Number.isFinite(temperatureC)) input.dataset.temperature = String(temperatureC);
    else delete input.dataset.temperature;
  }
  if (temperatureInput && source === "bluetooth" && Number.isFinite(temperatureC)) {
    temperatureInput.value = temperatureC;
    temperatureInput.dataset.sensorFilled = "true";
  } else if (temperatureInput?.dataset.sensorFilled) {
    temperatureInput.value = "";
    delete temperatureInput.dataset.sensorFilled;
  }
  const valid = validPh(value); if (phValue) phValue.textContent = valid ? `pH ${decimal(value).toFixed(2)}` : "—";
  if (label) label.textContent = valid ? interpretation(decimal(value)).label : "Esperando lectura";
  if (badge) badge.textContent = source === "bluetooth" ? "Bluetooth YK-S01" : source === "manual" ? "Lectura manual" : "Sin lectura";
  if (temperatureLabel) temperatureLabel.textContent = Number.isFinite(temperatureC) ? `Temperatura ${Number(temperatureC).toFixed(1)} °C` : "Temperatura no disponible";
  if (marker) marker.style.left = `${valid ? Math.max(2, Math.min(98, decimal(value) / 14 * 100)) : 0}%`;
  if(input){if(source==="bluetooth"&&lastSensorReading){input.dataset.receivedAt=lastSensorReading.receivedAt;input.dataset.deviceName=lastSensorReading.device?.name||"YK-S01";input.dataset.rawPayload=lastSensorReading.rawPayload||"";}else {delete input.dataset.receivedAt;delete input.dataset.deviceName;delete input.dataset.rawPayload;}}
  const age=document.querySelector("#readingAge");if(age)age.textContent=source==="bluetooth"&&input?.dataset.receivedAt?`Recibida ${new Date(input.dataset.receivedAt).toLocaleTimeString("es")}. Se requiere una lectura de los últimos 2 minutos.`:"La lectura manual se mantiene hasta que cambies el origen.";
  if (save) save.disabled = savingReading || !valid || source==="bluetooth"&&!sensor.isConnected();
}

function updateBluetoothControls() {
  const connected = sensor.isConnected();
  const status = document.querySelector("#bluetoothStatus");
  const badge = document.querySelector(".bluetooth-panel .status-badge");
  const connect = document.querySelector("#connectBluetooth");
  const disconnect = document.querySelector("#disconnectBluetooth");
  if (status) status.textContent = sensorStatus;
  if (badge) { badge.textContent = connected ? "Conectado" : "No conectado"; badge.classList.toggle("good", connected); }
  if (connect) connect.disabled = connected || sensor.isConnecting() || !sensor.supportsWebBluetooth();
  if (disconnect) disconnect.disabled = !connected;
  const input=document.querySelector("#manualPh"),save=document.querySelector("#saveQuick")||document.querySelector("#savePoint");
  if(input?.dataset.source==="bluetooth"&&!connected){if(save)save.disabled=true;const age=document.querySelector("#readingAge");if(age)age.textContent="Medidor desconectado. Recibe una nueva lectura o selecciona ingreso manual.";}
}

sensor.setHandlers({
  onReading: reading => {
    lastSensorReading={...reading,receivedAt:new Date().toISOString()};
    if (savingReading || readingMode!=="bluetooth" || !["quick", "capture"].includes(route().name)) return;
    updateReading(reading.ph, "bluetooth", reading.temperatureC);
  },
  onStatus: message => { sensorStatus = message; updateBluetoothControls(); },
  onConnectionChange: () => updateBluetoothControls()
});

async function captureLocation(enabled, targetId) {
  const target=document.querySelector(targetId);
  if(!enabled)return {status:"not-requested",message:"Ubicación no solicitada al guardar."};
  if(target)target.textContent="Solicitando ubicación…";
  try { const p=await requestPosition();return {...p,status:"captured",message:"Ubicación capturada."}; }
  catch(error) { return {status:"unavailable",message:error.message}; }
}

async function saveReading(sessionId=null) {
  if(savingReading)return;
  const input=document.querySelector("#manualPh"), button=document.querySelector(sessionId?"#savePoint":"#saveQuick");
  let snapshot;try{if(input.dataset.source==="bluetooth"&&(!sensor.isConnected()||!input.dataset.receivedAt||Date.now()-Date.parse(input.dataset.receivedAt)>120000))throw new Error("Recibe una lectura reciente del medidor antes de guardar.");snapshot=snapshotReading(input,document.querySelector("#temperature"),typeof readingCrop!=="undefined"?readingCrop:"coffee");}catch(error){toast(error.message);return;}
  const gpsEnabled=document.querySelector(sessionId?"#captureGps":"#quickGps").checked;
  const technician=activeTechnician(), recordId=crypto.randomUUID(), startHash=location.hash;
  savingReading=true;button.disabled=true;button.textContent="Guardando…";
  try{
    const gps=await captureLocation(gpsEnabled,"#gpsState"), now=new Date().toISOString();
    const record={id:recordId,session_id:null,technician_id:technician.id,country_id:technician.country_id,sample_number:null,...snapshot,latitude:gps?.latitude??null,longitude:gps?.longitude??null,gps_accuracy_m:gps?.accuracy??null,gps_captured_at:gps?.capturedAt??null,gps_status:gps?.status||"unavailable",gps_message:gps?.message||"",updated_at:now,sync_status:"pending"};
    const saved=await commitMeasurement(record,sessionId);
    if(saved.session?.status==="completed"){state.currentSessionId=null;saveState();}
    toast(record.latitude==null?"Guardado sin GPS. Consulta el motivo en el detalle.":"Medición y ubicación guardadas");
    if(location.hash===startHash){if(!sessionId)go(`measurement/${record.id}`);else if(saved.session.status==="completed")go(`result/${sessionId}`);else await render();}
  }catch(error){toast(`No se guardó: ${error.message}`);const status=document.querySelector("#gpsState");if(status)status.textContent=`No se guardó: ${error.message}`;}
  finally{savingReading=false;if(button.isConnected){button.textContent=sessionId?"Guardar punto":"Guardar medición";button.disabled=!validPh(input.value);}const current=document.querySelector("#manualPh");if(current)updateReading(current.value,current.dataset.source||"manual",decimal(current.dataset.temperature));}
}

function bind(name, id) {
  const catalogForm = app.querySelector("#catalogForm");
  catalogForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = catalogForm.querySelector("button");
    if (button.disabled) return;
    const status = catalogForm.querySelector("[role=status]");
    const file = catalogForm.elements.namedItem("catalog").files[0];
    if (!file || file.size > 65536) { status.textContent = "Selecciona el catálogo JSON de tu perfil (hasta 64 KB)."; return; }
    button.disabled = true;
    try {
      let payload;
      try { payload = JSON.parse(await file.text()); }
      catch { throw new Error("No se pudo leer el catálogo JSON."); }
      const added = await importFarmCatalog(payload, APP_CONFIG);
      demoData.farms = await getAll("farms");
      const message = added ? `${added} finca(s) agregada(s).` : "Estas fincas ya están en el dispositivo.";
      if (catalogForm.isConnected) await render();
      toast(message);
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  });

  const farmForm = app.querySelector("#farmForm");
  farmForm?.addEventListener("submit", async event => {
    event.preventDefault();
    const button = farmForm.querySelector('[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    const error = farmForm.querySelector("#farmFormError");
    error.textContent = "";
    const normalize = value => value.trim().replace(/\s+/g, " ");
    const name = normalize(farmForm.elements.namedItem("name").value);
    const municipality = normalize(farmForm.elements.namedItem("municipality").value);
    const technicianId = activeTechnician().id;
    try {
      if (!name || name.length > 80 || municipality.length > 80) throw new Error("Escribe un nombre válido de hasta 80 caracteres.");
      const record = await createLocalFarm({name, municipality, technicianId});
      if (!currentFarm(record.id)) demoData.farms.push(record);
      toast("Finca guardada");
      if (farmForm.isConnected) go(`farm/${record.id}`);
    } catch (problem) { error.textContent = problem.message; }
    finally { button.disabled = false; }
  });

  const correction=document.querySelector("#correctionForm");if(correction){let busy=false;correction.addEventListener("submit",async e=>{e.preventDefault();if(busy)return;busy=true;const button=correction.querySelector("button");button.disabled=true;const changes={ph:document.querySelector("#correctionPh").value,temperature:document.querySelector("#correctionTemperature").value,reason:document.querySelector("#correctionReason").value};try{await reviseLastPoint(id,changes);toast("Corrección guardada con historial");go(`result/${id}`);}catch(error){document.querySelector("#correctionError").textContent=error.message;}finally{busy=false;button.disabled=false;}});}
  document.querySelector("#restoreBackup")?.addEventListener("click",async e=>{const button=e.currentTarget,file=document.querySelector("#backupFile").files[0],status=document.querySelector("#restoreStatus");if(!file){status.textContent="Selecciona el archivo JSON de este perfil.";return;}button.disabled=true;try{if(file.size>10000000)throw new Error("El archivo supera 10 MB.");await restoreBackup(JSON.parse(await file.text()),APP_CONFIG);demoData=await seedDemoData();status.textContent="Respaldo recuperado. Los registros más recientes se conservaron.";}catch(error){status.textContent=error.message;}finally{button.disabled=false;}});

  document.querySelector("#dataSource")?.addEventListener("change",e=>{state.dataSource=e.target.value;state.mapSessionIds={};saveState();render();});
  app.querySelectorAll("[data-map-session]").forEach(select=>select.addEventListener("change",()=>{state.mapSessionIds={...state.mapSessionIds,[select.dataset.mapSession]:select.value};saveState();render();}));
  app.querySelectorAll("[data-point-id]").forEach(button=>button.addEventListener("click",()=>{const detail=document.getElementById(`point-${button.dataset.pointId}`);if(detail){detail.open=true;detail.scrollIntoView?.({block:"nearest"});}}));
  document.querySelector("#exportIndividuals")?.addEventListener("click",async()=>downloadCSV("mediciones-individuales.csv",(await getAll("measurements")).filter(p=>!p.session_id&&p.technician_id===activeTechnician().id)));

  document.querySelector("#exportBackup")?.addEventListener("click", () => exportBackup(APP_CONFIG).catch(error => toast(error.message)));
  app.querySelectorAll("[data-go]").forEach(element => element.addEventListener("click", () => go(element.dataset.go)));
  if (name === "activate" && !pilotMode) document.querySelector("#activationForm").addEventListener("submit", event => { event.preventDefault(); state.technicianId = document.querySelector("#technicianSelect").value; state.activated = true; saveState(); go("home"); });
  if (name === "activate" && pilotMode) document.querySelector("#loginForm").addEventListener("submit", async event => {
    event.preventDefault(); const button = document.querySelector("#loginButton"), error = document.querySelector("#loginError");
    button.disabled = true; error.textContent = "";
    try { await auth.signIn(document.querySelector("#loginEmail").value.trim(), document.querySelector("#loginPassword").value); await startPilot(); go("home"); }
    catch (failure) { error.textContent = failure.message === "Invalid login credentials" ? "Correo o contraseña incorrectos." : failure.message; button.disabled = false; }
  });
  if (name === "activate" && pilotMode) document.querySelector("#sendRecovery").addEventListener("click", async () => {
    const email = document.querySelector("#loginEmail"), error = document.querySelector("#loginError"), button = document.querySelector("#sendRecovery");
    if (!email.reportValidity()) return;
    button.disabled = true; error.textContent = "";
    const redirectTo = `${new URL("./", location.href).href.split("#")[0].split("?")[0]}#/set-password`;
    try { await auth.requestPasswordReset(email.value.trim(), redirectTo); error.textContent = "Revisa tu correo. Si la cuenta está habilitada, recibirás un enlace para crear la contraseña."; }
    catch (failure) { error.textContent = failure.message; button.disabled = false; }
  });
  if (name === "set-password") document.querySelector("#setPasswordForm").addEventListener("submit", async event => {
    event.preventDefault(); const password = document.querySelector("#newPassword").value, confirm = document.querySelector("#confirmPassword").value, error = document.querySelector("#passwordError"), button = document.querySelector("#passwordButton");
    if (password !== confirm) { error.textContent = "Las contraseñas no coinciden."; return; }
    button.disabled = true; error.textContent = "";
    try { await auth.updatePassword(password); await startPilot(); go("home"); } catch (failure) { error.textContent = failure.message; button.disabled = false; }
  });
  if (["quick", "capture"].includes(name)) {
    const input = document.querySelector("#manualPh");
    const choose=document.querySelector("#readingSource");choose.value=readingMode;
    if(readingMode==="bluetooth"){updateReading("","bluetooth");sensor.readNow();}
    choose.addEventListener("change",()=>{readingMode=choose.value;input.value="";if(readingMode==="bluetooth"&&lastSensorReading&&sensor.isConnected()&&Date.now()-Date.parse(lastSensorReading.receivedAt)<=120000)updateReading(lastSensorReading.ph,"bluetooth",lastSensorReading.temperatureC);else updateReading("",readingMode);});
    input.addEventListener("input", () => {readingMode="manual";choose.value="manual";updateReading(input.value,"manual");});
    document.querySelector("#useManual").addEventListener("click", () => {readingMode="manual";choose.value="manual";updateReading(input.value, "manual");});
    document.querySelector("#connectBluetooth")?.addEventListener("click", async event => {
      event.currentTarget.disabled = true;
      try { readingMode="bluetooth";choose.value="bluetooth";input.value="";updateReading("","bluetooth"); await sensor.connect(); }
      catch (failure) { sensorStatus = failure.message || "No fue posible conectar el YK-S01."; updateBluetoothControls(); }
    });
    document.querySelector("#disconnectBluetooth")?.addEventListener("click", () => sensor.disconnect());
    updateBluetoothControls();
  }
  if (name === "quick") document.querySelector("#quickCrop")?.addEventListener("change", event => { state.quickCrop = event.target.value; readingCrop = state.quickCrop; saveState(); const input = document.querySelector("#manualPh"); if (input?.value) updateReading(input.value, input.dataset.source || "manual", Number(input.dataset.temperature)); });
  if (name === "quick") document.querySelector("#saveQuick").addEventListener("click", () => saveReading());
  if (["lotnew", "lotedit"].includes(name)) {
    const form = document.querySelector("#lotForm");
    let lotBusy=false;const lotRequestId=form.dataset.lotId||crypto.randomUUID();
    form.addEventListener("submit", async event=>{
      event.preventDefault();if(lotBusy)return;lotBusy=true;const button=form.querySelector('button[type="submit"]');button.disabled=true;
      const farmId=form.dataset.farmId, existing=currentLot(form.dataset.lotId),now=new Date().toISOString();
      const record={...existing,id:lotRequestId,farm_id:farmId,name:document.querySelector("#lotName").value,area_ha:document.querySelector("#lotArea").value,planting_year:document.querySelector("#lotYear").value,crop:document.querySelector("#lotCrop")?.value||"coffee",archived_at:existing?.archived_at||null,created_at:existing?.created_at||now,updated_at:now,sync_status:"pending"};
      try{if(!allowedCrops().includes(record.crop))throw new Error("Cultivo no habilitado para este perfil.");const saved=await saveLot(record);if(existing)Object.assign(existing,saved);else demoData.lots.push(saved);toast("Lote guardado");go(`lots/${farmId}`);}catch(error){form.querySelector("#lotFormError").textContent=error.message;}finally{lotBusy=false;button.disabled=false;}
    });
    document.querySelector("#archiveLot")?.addEventListener("click", async () => {
      const lot = currentLot(form.dataset.lotId); if (!lot) return;
      const now = new Date().toISOString();
      lot.archived_at = lot.archived_at ? null : now; lot.updated_at = now; lot.sync_status = "pending";
      await put("lots", lot); await enqueue("lots", lot);
      state.compareLots = state.compareLots.filter(item => item !== lot.id); state.mapLots = state.mapLots.filter(item => item !== lot.id); saveState();
      toast(lot.archived_at ? "Lote archivado; su historial se conserva" : "Lote reactivado"); go(`lots/${lot.farm_id}`);
    });
  }
  if(name==="new"){
    const form=document.querySelector("#newSessionForm");if(form){
      const mode=document.querySelector("#campaignMode"),date=document.querySelector("#newCampaignDate");
      const updateCampaignFields=()=>{document.querySelector("#existingCampaignField").hidden=mode.value==="new";document.querySelector("#newCampaignField").hidden=mode.value!=="new";date.required=mode.value==="new";};
      mode.addEventListener("change",updateCampaignFields);
      updateCampaignFields();
      let busy=false;const requestId=crypto.randomUUID();
      form.addEventListener("submit",async event=>{event.preventDefault();if(busy)return;busy=true;const button=form.querySelector('button[type="submit"]');button.disabled=true;
        const technician=activeTechnician(),now=new Date().toISOString(),chosenDate=mode.value==="new"?date.value:null;
        const draft={id:requestId,technician_id:technician.id,country_id:technician.country_id,farm_id:id,lot_id:document.querySelector("#lotSelect").value,campaign_id:document.querySelector("#campaignSelect").value,target_samples:Number(document.querySelector("#targetSelect").value),started_at:now,completed_at:null,updated_at:now,sync_status:"pending"};
        try{if(mode.value==="new"&&!chosenDate)throw new Error("Selecciona la fecha de la nueva campaña.");const result=await createSession(draft,chosenDate);if(!demoData.campaigns.some(c=>c.id===result.campaign.id))demoData.campaigns.push(result.campaign);demoData.campaigns.sort((a,b)=>a.date.localeCompare(b.date));state.currentSessionId=result.session.id;state.mapCampaignId=result.campaign.id;saveState();go(`capture/${result.session.id}`);}catch(error){form.querySelector("#newSessionError").textContent=error.message;}finally{busy=false;button.disabled=false;}
      });
    }
  }
  if (name === "capture") {
    document.querySelector("#savePoint").addEventListener("click", () => saveReading(id));
    document.querySelector("#undoPoint")?.addEventListener("click",async()=>{if(savingReading)return;savingReading=true;try{await reviseLastPoint(id);toast("Punto anterior conservado en el historial. Puedes volver a medir.");await render();}catch(error){toast(error.message);}finally{savingReading=false;}});
  }
  if (name === "history") document.querySelector("#exportHistory")?.addEventListener("click", async () => { const sessions=await completedSessionsForLot(id), points=await getAll("measurements");downloadCSV(`puntos-${id}.csv`,sessions.flatMap(session=>points.filter(p=>p.session_id===session.id).map(p=>({...p,lote:currentLot(id).name,campana:currentCampaign(session.campaign_id)?.name,dato_ficticio:demoSession(session)})))); });
  if (name === "compare") app.querySelectorAll("[data-compare-lot]").forEach(button => button.addEventListener("click", () => { const lotId = button.dataset.compareLot, selected = [...state.compareLots]; if (selected.includes(lotId)) state.compareLots = selected.filter(item => item !== lotId); else if (selected.length < 3) state.compareLots = [...selected, lotId]; else { document.querySelector("#compareError").textContent = "Máximo 3 lotes. Desactiva uno antes de seleccionar otro."; return; } saveState(); render(); }));
  if (name === "maps") {
    document.querySelector("#mapCampaign").addEventListener("change", event => { state.mapCampaignId = event.target.value; state.mapSessionIds={}; saveState(); render(); });
    app.querySelectorAll("[data-map-lot]").forEach(button => button.addEventListener("click", () => { const lotId = button.dataset.mapLot, selected = [...state.mapLots]; if (selected.includes(lotId)) { document.querySelector("#mapError").textContent = "La comparación requiere exactamente 2 lotes."; return; } state.mapLots = [selected.at(-1), lotId].filter(Boolean); saveState(); render(); }));
  }
  if (name === "sync" && pilotMode) {
    document.querySelector("#syncNow")?.addEventListener("click", async event => { const button = event.currentTarget, error = document.querySelector("#syncError"); button.disabled = true; error.textContent = ""; try { const count = await remote.syncPending(); toast(`${count} cambios sincronizados`); await startPilot(); render(); } catch (failure) { error.textContent = failure.message; button.disabled = false; } });
    document.querySelector("#signOut")?.addEventListener("click", async () => { sensor.disconnect(); await auth.signOut(); state.activated = false; state.technicianId = null; state.currentSessionId = null; saveState(); demoData = null; go("activate"); });
  }
}

backButton.addEventListener("click", () => history.back());
networkButton.addEventListener("click", () => go("sync"));
window.addEventListener("hashchange", render);
window.addEventListener("online", () => { updateChrome(); toast("Conexión recuperada"); });
window.addEventListener("offline", () => { updateChrome(); toast("Modo offline: los datos seguirán guardándose localmente"); });

async function startPilot() {
  const session = await auth.validSession();
  const userId = session?.user?.id || auth.userId();
  if (!userId) throw new Error("Inicia sesión para abrir el piloto");
  setStorageScope(userId);
  demoData = navigator.onLine ? await remote.load(userId) : await remote.loadCached(userId);
  state.technicianId = userId;
  state.activated = true;
  saveState();
  return demoData;
}

try {
  agronomy = await loadAgronomy();
  if (pilotMode) {
    const redirectSession = auth.captureRedirectSession();
    if (redirectSession) render();
    else if (await auth.validSession()) {
      try { await startPilot(); if (!location.hash || route().name === "activate") go("home"); else render(); }
      catch (failure) { console.error(failure); state.activated = false; saveState(); auth.clearSession(); go("activate"); toast(failure.message); }
    } else { state.activated = false; saveState(); if (!location.hash || route().name !== "activate") go("activate"); else render(); }
  } else {
    setStorageScope(APP_CONFIG.storageScope || APP_CONFIG.technicianId || "demo");
    demoData = await seedDemoData();
    state.technicianId = APP_CONFIG.technicianId || demoData.technicians[0].id;
    state.activated = true;
    saveState();
    if (!location.hash || route().name === "activate") go("home"); else render();
  }
} catch (error) {
  console.error(error); app.innerHTML = `<div class="notice error"><strong>No fue posible iniciar la aplicación.</strong><br>${escapeHTML(error.message)}</div>`;
}

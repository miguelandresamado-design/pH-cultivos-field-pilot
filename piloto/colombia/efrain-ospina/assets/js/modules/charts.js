const SERIES = ["#17663a", "#397eb7", "#a9783f"];

function escapeXML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[character]);
}

export function lineChart(series, campaigns) {
  const width = 360, height = 245, left = 42, right = 342, top = 24, bottom = 190;
  const all = series.flatMap(item => item.values.map(point => point.value)).filter(Number.isFinite);
  const min = Math.min(4.5, ...all) - 0.1;
  const max = Math.max(6.5, ...all) + 0.1;
  const times=campaigns.map((c,i)=>Number.isFinite(Date.parse(c.date))?Date.parse(c.date):i);
  const first=Math.min(...times), last=Math.max(...times);
  const x = index => left + (times[index]-first)/Math.max(1,last-first)*(right-left);
  const y = value => bottom - ((value - min) / (max - min)) * (bottom - top);
  const ticks = [min, min + (max - min) / 3, min + 2 * (max - min) / 3, max];
  const grid = ticks.map(value => `<line class="chart-grid" x1="${left}" y1="${y(value).toFixed(1)}" x2="${right}" y2="${y(value).toFixed(1)}"/><text class="chart-axis" x="5" y="${(y(value) + 4).toFixed(1)}">${value.toFixed(1)}</text>`).join("");
  const xLabels = campaigns.map((campaign, index) => index!==campaigns.length-1 && index%Math.max(1,Math.ceil(campaigns.length/4))!==0 ? "" : `<text class="chart-axis" text-anchor="middle" x="${x(index)}" y="218">${escapeXML(campaign.name)}</text>`).join("");
  const paths = series.map((item, seriesIndex) => {
    let path = "", active = false;
    item.values.forEach((point, index) => {
      if (!Number.isFinite(point.value)) return;
      path += `${active ? " L" : " M"}${x(index).toFixed(1)} ${y(point.value).toFixed(1)}`;
      active = true;
    });
    const color = SERIES[seriesIndex];
    const points = item.values.map((point, index) => Number.isFinite(point.value) ? `<circle cx="${x(index)}" cy="${y(point.value).toFixed(1)}" r="5" fill="var(--surface)" stroke="${color}" stroke-width="3"><title>${escapeXML(item.name)}: ${point.value.toFixed(2)} pH · ${escapeXML(campaigns[index].name)}</title></circle>` : "").join("");
    return `<path d="${path.trim()}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>${points}`;
  }).join("");
  return `<svg class="trend-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Comparación temporal de pH por lote">${grid}${xLabels}${paths}</svg>`;
}

export { escapeXML };

export function seriesColor(index) { return SERIES[index % SERIES.length]; }

export function trendText(values) {
  const valid = values.map(item => item.value).filter(Number.isFinite);
  if (valid.length < 2) return "No hay suficientes jornadas para establecer una tendencia.";
  const change = valid.at(-1) - valid[0];
  if (change >= 0.25) return `Cambio observado al alza: aumentó ${change.toFixed(2)} unidades en el periodo observado.`;
  if (change <= -0.25) return `Cambio observado a la baja: disminuyó ${Math.abs(change).toFixed(2)} unidades en el periodo observado.`;
  return `Cambio observado entre primera y última jornada: variación de ${Math.abs(change).toFixed(2)} unidades.`;
}

export function validLocation(point) {
  return Number.isFinite(point.latitude)&&Math.abs(point.latitude)<=90&&Number.isFinite(point.longitude)&&Math.abs(point.longitude)<=180;
}
export function phColor(value) {
  if(!Number.isFinite(value)||value<0||value>14)return "#777777";
  // Original visual palette. Absolute pH intervals, not crop adequacy categories.
  return value < 5 ? "#c74635" : value < 5.5 ? "#e3bd48" : value <= 6.5 ? "#4d965f" : "#397eb7";
}
export function projectPoints(points) {
  const valid=points.filter(p=>validLocation(p)&&Number.isFinite(p.ph)&&p.ph>=0&&p.ph<=14);
  if(!valid.length)return {points:[],widthM:0,heightM:0};
  const lat=valid.reduce((s,p)=>s+p.latitude,0)/valid.length, lon=valid[0].longitude;
  const projected=valid.map(p=>({...p,east:((p.longitude-lon+540)%360-180)*111320*Math.cos(lat*Math.PI/180),north:(p.latitude-lat)*111320}));
  const minX=Math.min(...projected.map(p=>p.east)),maxX=Math.max(...projected.map(p=>p.east));
  const minY=Math.min(...projected.map(p=>p.north)),maxY=Math.max(...projected.map(p=>p.north));
  const widthM=maxX-minX,heightM=maxY-minY, scale=Math.max(widthM,heightM,10), factor=150/scale;
  return {widthM,heightM,scale,points:projected.map(p=>({...p,x:160+(p.east-(minX+maxX)/2)*factor,y:110-(p.north-(minY+maxY)/2)*factor}))};
}
export function heatPlot(points) {
  const geometry=projectPoints(points), rejected=points.length-geometry.points.length;
  if(!geometry.points.length)return `<div class="empty-state">No hay coordenadas GPS válidas para esta jornada.</div>`;
  const duplicates=geometry.points.length-new Set(geometry.points.map(p=>`${p.latitude},${p.longitude}`)).size;
  const lowQuality=geometry.points.filter(p=>!Number.isFinite(p.gps_accuracy_m)||p.gps_accuracy_m>20).length;
  const marker=geometry.points.map(p=>`<button type="button" class="map-point" data-point-id="${escapeXML(p.id)}" style="left:${p.x/3.2}%;top:${p.y/2.2}%" aria-label="Ver punto ${p.sample_number}, pH ${p.ph.toFixed(2)}"><span>${p.sample_number??"•"}</span></button>`).join("");
  const seen=new Set();
  const spots=geometry.points.filter(p=>{const key=`${p.latitude},${p.longitude}`;if(!Number.isFinite(p.gps_accuracy_m)||p.gps_accuracy_m>20||seen.has(key))return false;seen.add(key);return true;}).map(p=>`<i class="heat-spot" aria-hidden="true" style="pointer-events:none;left:${p.x/3.2}%;top:${p.y/2.2}%;background:${phColor(p.ph)}"></i>`).join("");
  const scaleM=geometry.scale/3, width=(150/3);
  return `<div class="point-map" style="position:relative;overflow:hidden;aspect-ratio:320/220;background:var(--soft);border-radius:18px">${spots}<svg viewBox="0 0 320 220" style="display:block;width:100%" role="img" aria-label="Puntos medidos con escala geográfica"><text x="292" y="22">N ↑</text><path d="M16 193v7h${width}v-7" fill="none" stroke="currentColor"/><text x="16" y="216" font-size="10">${scaleM.toFixed(1)} m · escala local</text></svg>${marker}</div><p class="meta">Extensión observada ${geometry.widthM.toFixed(1)} × ${geometry.heightM.toFixed(1)} m. ${rejected?`${rejected} coordenadas inválidas excluidas. `:""}${duplicates?`${duplicates} ubicaciones repetidas; consulta sus detalles. `:""}${lowQuality?`${lowQuality} puntos con precisión desconocida o superior a 20 m. `:""}Manchas ilustrativas alrededor de las ubicaciones; sin interpolación validada. Las posiciones con GPS desconocido o superior a 20 m no generan manchas.</p>`;
}

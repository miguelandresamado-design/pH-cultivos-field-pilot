export function requestPosition(options={}) {
  return new Promise((resolve,reject)=>{
    if(!navigator.geolocation)return reject(new Error("GPS no disponible en este dispositivo"));
    navigator.geolocation.getCurrentPosition(p=>{
      const {latitude,longitude,accuracy}=p.coords;
      if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isFinite(accuracy)||accuracy<0)return reject(new Error("El dispositivo devolvió una ubicación inválida"));
      resolve({latitude,longitude,accuracy,capturedAt:new Date(p.timestamp).toISOString()});
    },e=>reject(new Error(e.code===1?"Ubicación no autorizada":e.code===3?"Se agotó el tiempo para obtener GPS":"No fue posible obtener la ubicación")),{enableHighAccuracy:true,timeout:10000,maximumAge:0,...options});
  });
}

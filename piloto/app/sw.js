const CACHE_PREFIX = "ph-a-la-vista-unificada-";
const CACHE = `${CACHE_PREFIX}v10-cac-precargado`;
const ASSETS = [
  "./", "./index.html", "./manifest.webmanifest", "./assets/css/app.css?v=1.0.0",
  "./assets/js/app.js?v=1.0.0", "./assets/js/core/db.js", "./assets/js/core/seed.js",
  "./assets/js/modules/workflow.js", "./assets/js/modules/capture.js", "./assets/js/modules/stats.js", "./assets/js/modules/agronomy.js", "./assets/js/modules/sync.js",
  "./assets/js/modules/geolocation.js", "./assets/js/modules/bluetooth.js?v=1.0.0", "./assets/js/modules/charts.js",
  "./assets/js/modules/csv.js", "./assets/js/modules/auth.js", "./assets/js/modules/remote.js",
  "./launch.js?v=1.0.0", "./profiles.js", "./config.js", "./catalogs.js", "./norte-agronomy.json",
  ...["colombia/juan-pablo-rojas","colombia/juan-buitrago","colombia/efrain-ospina","costa-rica/jeudy-mora","costa-rica/robert-arrieta"]
    .flatMap(profile => ["app.js?v=1.0.0","demo-data.json","agronomy.json"].map(file => `../${profile}/config/${file}`)),
  "./assets/js/modules/lots.js", "./assets/js/modules/farms.js", "./assets/js/modules/backup.js",
  "./icons/icon.svg", "./icons/icon-192.png", "./icons/icon-512.png"
];
const allowed = new Set(ASSETS.map(path => new URL(path, self.registration.scope).href));

self.addEventListener("install", event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS.map(p=>new Request(new URL(p,self.registration.scope),{cache:"reload"})))).then(()=>self.skipWaiting())));
self.addEventListener("activate",event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith(CACHE_PREFIX)&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=="GET"||url.origin!==self.location.origin)return;
  if(request.mode==="navigate" && url.href.startsWith(self.registration.scope)){
    event.respondWith((async()=>{const cache=await caches.open(CACHE);try{const response=await fetch(request);if(response.ok){await cache.put(new URL("./index.html",self.registration.scope).href,response.clone());return response;}return await cache.match(new URL("./index.html",self.registration.scope).href)||response;}catch{return await cache.match(new URL("./index.html",self.registration.scope).href)||new Response("Abre la aplicación con conexión una primera vez.",{status:503});}})());return;
  }
  if(allowed.has(url.href))event.respondWith((async()=>{const cache=await caches.open(CACHE),cached=await cache.match(request);if(cached)return cached;const response=await fetch(request);if(response.ok)await cache.put(request,response.clone());return response;})());
});

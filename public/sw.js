// DAYFLOW service worker: offline app shell (cache-first for same-origin GET, network fallback).
// Paths are relative to the worker's scope so the app works at "/" or under a sub-path like "/dayflow/".
const V='dayflow-v4';
const ROOT=new URL('./',self.location).href;
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll([ROOT,ROOT+'icon.svg',ROOT+'icon-192.png',ROOT+'apple-touch-icon.png',ROOT+'manifest.webmanifest'])).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET'||new URL(r.url).origin!==location.origin||!r.url.startsWith(ROOT)) return;
  // Static pages (privacy.html, terms.html) load normally and must never replace the cached app shell.
  if(r.mode==='navigate'&&/\.html$/.test(new URL(r.url).pathname)&&!/\/index\.html$/.test(new URL(r.url).pathname)) return;
  if(r.mode==='navigate'){e.respondWith(fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(ROOT,cp))}return res}).catch(()=>caches.match(ROOT)));return}
  e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res})));
});
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.matchAll({type:'window'}).then(l=>l[0]?l[0].focus():clients.openWindow(ROOT)))});

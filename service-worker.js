const CACHE_PREFIX = 'kyushu-travel-';
const CACHE_VERSION = 'kyushu-travel-v14';
const CORE = ['./','./index.html','./manifest.webmanifest','./offline.html','./assets/icon.svg','./assets/icon-192.png','./assets/icon-512.png','./assets/vendor/tailwindcss.js','./assets/css/styles.css?v=14','./assets/js/sync.js?v=14','./assets/js/app.js?v=14'];
self.addEventListener('install', event => {
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE_VERSION);
    await cache.addAll(CORE);
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', event => {
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>k.startsWith(CACHE_PREFIX)&&k!==CACHE_VERSION).map(k=>caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const req=event.request;
  if(req.method!=='GET') return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin) return;
  if(req.mode==='navigate'){
    event.respondWith((async()=>{
      try {
        const fresh=await fetch(req);
        const cache=await caches.open(CACHE_VERSION);
        cache.put('./index.html',fresh.clone());
        return fresh;
      } catch {
        return (await caches.match(req)) || (await caches.match('./index.html')) || (await caches.match('./offline.html'));
      }
    })());
    return;
  }
  // JS / CSS 採網路優先，避免 LINE 內建瀏覽器或手機載到舊版程式造成功能失效
  if(/\.(js|css)$/i.test(url.pathname)){
    event.respondWith((async()=>{
      try {
        const fresh=await fetch(req);
        if(fresh.ok){ const cache=await caches.open(CACHE_VERSION); cache.put(req,fresh.clone()); }
        return fresh;
      } catch {
        return (await caches.match(req)) || Response.error();
      }
    })());
    return;
  }
  event.respondWith((async()=>{
    const cached=await caches.match(req);
    if(cached) return cached;
    try {
      const fresh=await fetch(req);
      if(fresh.ok && (url.pathname.includes('/assets/') || /\.(css|js|webp|jpe?g|svg|png|woff2?)$/i.test(url.pathname))){
        const cache=await caches.open(CACHE_VERSION); cache.put(req,fresh.clone());
      }
      return fresh;
    } catch {
      return (await caches.match(req)) || Response.error();
    }
  })());
});

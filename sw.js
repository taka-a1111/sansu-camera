// さんすうカメラ：アプリとして入れたときの画面の保存（オフラインでも開けるように）
// 画面（HTML）はいつも最新を取りに行き、取れないときだけ保存したものを使う。/api/ は保存しない
const CACHE="sc-shell-v1";
const SHELL=["/","/manifest.webmanifest","/icon-192.png","/icon-512.png","/icon-maskable-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).catch(()=>{}));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener("fetch",e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=="GET"||u.origin!==location.origin||u.pathname.startsWith("/api/"))return;
  if(e.request.mode==="navigate"){
    e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(CACHE).then(x=>x.put("/",c));return r}).catch(()=>caches.match("/")));
    return;
  }
  e.respondWith(caches.match(e.request).then(m=>m||fetch(e.request)));
});

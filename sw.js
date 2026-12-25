const prefix="vyaj-cases-pro-";
const version=prefix+"__RELEASE__";
const assets=/*ASSETS*/[];
const sdk=/*SDK*/[];
const allowed=new Set(assets.map(path=>new URL(path,self.location.href).href));
self.addEventListener("install",event=>event.waitUntil((async()=>{
  const cache=await caches.open(version);
  await cache.addAll(assets.map(path=>new Request(path,{cache:"reload"})));
  await Promise.allSettled(sdk.map(url=>cache.add(new Request(url,{mode:"cors",credentials:"omit"}))));
})()));
self.addEventListener("activate",event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==version)await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch",event=>{
  if(event.request.method!=="GET")return;
  const url=new URL(event.request.url);
  if(url.origin===self.location.origin){
    if(url.pathname==="/")url.pathname="/index.html";
    url.search="";
    if(!allowed.has(url.href))return;
  }else if(!sdk.includes(url.href))return;
  event.respondWith((async()=>{
    const cache=await caches.open(version);
    return (await cache.match(url.href))||fetch(event.request);
  })());
});
self.addEventListener("notificationclick",event=>{
  event.notification.close();
  event.waitUntil(self.clients.openWindow("./"));
});

'use strict';
const ROOT=self.registration.scope;
const FAMILY='list-pdf-static:'+new URL(ROOT).pathname+':';
const VERSION=FAMILY+'0329cf9199191192ec50';
const APP=["app.js", "bold.js", "fontkit.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "lib.js", "manifest.webmanifest", "mask-512.png", "regular.js", "view.js", "worker.js"];
const allowed=new Set(APP.map(path=>new URL(path,ROOT).href));
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(VERSION);
 try{
  await cache.addAll([...allowed].map(url=>new Request(url,{cache:'reload',credentials:'omit',redirect:'error'})))
 }catch(e){await caches.delete(VERSION);throw e}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const names=await caches.keys();
 await Promise.all(names.filter(k=>k.startsWith(FAMILY)&&k!==VERSION).map(k=>caches.delete(k)));
 await self.clients.claim()
})()));
self.addEventListener('fetch',event=>{
 const r=event.request;
 if(r.method!=='GET'||!r.url.startsWith(ROOT))return;
 const u=new URL(r.url);u.search='';u.hash='';
 const url=u.href===ROOT?ROOT+'index.html':u.href;
 if(!allowed.has(url))return;
 event.respondWith(caches.open(VERSION).then(cache=>cache.match(url)).then(hit=>hit||fetch(r)))
});

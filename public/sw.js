const CACHE='caipiria-app-v20';
self.addEventListener('install',e=>{e.waitUntil((async()=>{
 const c=await caches.open(CACHE);
 await c.add('./index.html');
 // Optional assets may be unavailable during deploy; they must not block a new release.
 await Promise.allSettled(['./manifest.webmanifest','./icon-192.png','./icon-512.png'].map(x=>c.add(x)));
 await self.skipWaiting();
})());});
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 // Remove only older CaipirIA application caches, never conversations or account data.
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith('caipiria-app-')&&k!==CACHE).map(k=>caches.delete(k)));
 await self.clients.claim();
})()));
self.addEventListener('fetch',e=>{
 const r=e.request;if(r.method!=='GET'||new URL(r.url).origin!==self.location.origin)return;
 if(r.mode==='navigate'){
 e.respondWith((async()=>{try{const res=await fetch(r,{cache:'no-store'});if(res.ok){
 const c=await caches.open(CACHE);await c.put('./index.html',res.clone()).catch(()=>{});
 }return res}catch{return (await caches.match('./index.html'))||new Response('Sem conexão. Abra novamente quando estiver online.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}})}})());return;
 }
 if(['manifest','image'].includes(r.destination))e.respondWith(fetch(r).catch(async()=>await caches.match(r)||new Response('',{status:503})));
});

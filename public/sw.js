const CACHE='caipiria-app-v220-debug-bridge';
const SHELL=['./index.html','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(async c=>{await c.add('./index.html');await Promise.allSettled(SHELL.slice(1).map(x=>c.add(x)))}).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('caipiria-app-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
 const r=e.request,u=new URL(r.url);if(r.method!=='GET'||u.origin!==self.location.origin||['/debug-bridge','/github-agent'].includes(u.pathname)||u.pathname==='/api'||u.pathname.startsWith('/api/'))return;
 if(r.mode==='navigate'){
 // Never cache or replay confirmation URLs carrying credentials or errors.
 if(u.search||u.hash){e.respondWith(fetch(r,{cache:'no-store'}));return;}
 e.respondWith(fetch(r,{cache:'no-store'}).then(async res=>{if(res.ok&&res.headers.get('content-type')?.includes('text/html')){const copy=res.clone();try{await (await caches.open(CACHE)).put('./index.html',copy)}catch{}}return res;}).catch(async()=>await caches.match('./index.html')||new Response('Sem conexão. Tente novamente.',{status:503})));return;
 }
 if(['manifest','image'].includes(r.destination))e.respondWith(fetch(r).catch(()=>caches.match(r)));
});

const C='dental-v10',SHELL=['./','index.html','manifest.webmanifest','icon-2-192.png','icon-2-512.png','favicon-2.svg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(SHELL)).catch(()=>{}));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!=C).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{const r=e.request;if(r.method!='GET'||new URL(r.url).origin!=location.origin)return;
e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{const cp=res.clone();caches.open(C).then(c=>c.put(r,cp));return res}).catch(()=>caches.match(r).then(m=>m||caches.match('index.html'))))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){}
const n=d.notification||{},v=d.data||{},title=n.title||v.title||'قسم طب وجراحة الفم والأسنان',body=n.body||v.body||'';
e.waitUntil(self.registration.showNotification(title,{body,icon:v.icon||'icon-2-192.png',badge:'badge-96.png',dir:'rtl',lang:'ar',data:{url:v.url||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();
e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(l=>{for(const c of l){if('focus' in c)return c.focus()}return clients.openWindow('./')}))});

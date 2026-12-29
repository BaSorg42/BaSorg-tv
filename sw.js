var CACHE='basorg-tv-v6';
var FILES=['./','index.html','manifest.webmanifest','icon-192-v6.png','icon-512-v6.png','apple-touch-icon-v6.png'];
self.addEventListener('install',function(e){e.waitUntil(caches.open(CACHE).then(function(c){return c.addAll(FILES);}).then(function(){return self.skipWaiting();}));});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(keys){return Promise.all(keys.filter(function(k){return k.indexOf('basorg-tv-')===0&&k!==CACHE;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener('fetch',function(e){if(e.request.method!=='GET')return;if(e.request.url.indexOf('__basorg_store__')>=0)return;e.respondWith(caches.match(e.request).then(function(hit){return hit||fetch(e.request);}));});

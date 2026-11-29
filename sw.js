// Deixa o app abrir mesmo sem internet (os dados vêm da cópia do Firebase no aparelho).
// Ao publicar uma versão nova, aumente o número abaixo para os celulares atualizarem.
const CACHE = 'treino-v17';
const FILES = ['./', './index.html', './cloud.js', './firebase-config.js', './manifest.webmanifest', './templates.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/badge-96.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Firebase e fontes passam direto
  // rede primeiro (pega a versão nova), cópia guardada se estiver sem internet
  e.respondWith(
    fetch(e.request).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});

// ---------- lembrete de água (notificação vinda da conta) ----------
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) { p = {}; }
  const d = p.data || p;
  const title = d.title || '💧 Hora da água';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || 'Beba um copo de água.',
    tag: 'agua', renotify: true, requireInteraction: true,
    icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
    vibrate: [200, 100, 200],
    data: { url: './#saude' },
    actions: [{ action: 'drink', title: d.action || 'Bebi um copo' }],
  }));
});
self.addEventListener('notificationclick', e => {
  // não fecha: a notificação fica na barra e o app atualiza o texto depois de registrar o copo
  const drink = e.action === 'drink';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find(x => x.url.startsWith(self.registration.scope));
    if (c) {
      c.postMessage({ type: drink ? 'drink' : 'open-health' });
      return c.focus().catch(() => {});
    }
    return self.clients.openWindow(drink ? './?beber=1#saude' : './#saude');
  })());
});

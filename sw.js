// Deixa o app abrir mesmo sem internet (os dados vêm da cópia do Firebase no aparelho).
// Ao publicar uma versão nova, aumente o número abaixo para os celulares atualizarem.
const CACHE = 'treino-v20';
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

// ---------- lembrete de água (notificação fixa na barra) ----------
const today = () => new Date().toLocaleDateString('sv');
// mostra (ou atualiza) a notificação; "silent" só troca o texto, sem tocar de novo
function showWater(d, silent) {
  const data = { url: './#saude', title: d.title || '💧 Hora da água', body: d.body || 'Beba um copo de água.',
    action: d.action || 'Bebi um copo', start: +d.start || 0, end: +d.end || 24, day: d.day || today() };
  return self.registration.showNotification(data.title, {
    body: data.body, tag: 'agua', renotify: !silent, silent: !!silent, requireInteraction: true,
    icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
    vibrate: silent ? undefined : [200, 100, 200],
    data, actions: [{ action: 'drink', title: data.action }],
  });
}
// pode voltar para a barra? só no mesmo dia (o texto é de hoje) e dentro do horário do lembrete
function canKeep(d) {
  if (!d || d.day !== today()) return false;
  const h = new Date().getHours();
  return h >= (+d.start || 0) && h < (+d.end || 24);
}
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (_) { p = {}; }
  e.waitUntil(showWater(p.data || p, false));
});
// "Limpar tudo" ou arrastar para o lado: volta para a barra 10 segundos depois (até bater a meta)
const BACK_MS = 10000;
self.addEventListener('notificationclose', e => {
  const d = e.notification.data;
  if (e.notification.tag !== 'agua' || !canKeep(d)) return;
  e.waitUntil((async () => {
    await new Promise(r => setTimeout(r, BACK_MS));
    if (!canKeep(d)) return;
    const open = await self.registration.getNotifications({ tag: 'agua' });
    if (!open.length) await showWater(d, true);   // se já chegou um aviso novo, não repete
  })());
});
self.addEventListener('notificationclick', e => {
  const n = e.notification, d = n.data, drink = e.action === 'drink';
  e.waitUntil((async () => {
    // o Android pode recolher a notificação ao tocar: coloca de volta (o app atualiza o texto em seguida)
    if (n.tag === 'agua' && canKeep(d)) {
      await new Promise(r => setTimeout(r, 400));
      const open = await self.registration.getNotifications({ tag: 'agua' });
      if (!open.length) await showWater(d, true);
    }
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find(x => x.url.startsWith(self.registration.scope));
    if (c) {
      c.postMessage({ type: drink ? 'drink' : 'open-health' });
      return c.focus().catch(() => {});
    }
    return self.clients.openWindow(drink ? './?beber=1#saude' : './#saude');
  })());
});

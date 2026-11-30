// Deixa o app abrir mesmo sem internet (os dados vêm da cópia do Firebase no aparelho).
// Ao publicar uma versão nova, aumente o número abaixo para os celulares atualizarem.
const CACHE = 'treino-v23';
const FILES = ['./', './index.html', './cloud.js', './firebase-config.js', './manifest.webmanifest', './templates.json',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png', './icons/badge-96.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== 'diag').map(k => caches.delete(k))))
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
// registro do que aconteceu com a notificação (aparece no app, em Lembrete de água → Diagnóstico)
async function diag(msg) {
  try {
    const c = await caches.open('diag'), r = await c.match('log');
    const list = r ? await r.json() : [];
    list.push(new Date().toLocaleTimeString('pt-BR') + ' ' + msg);
    await c.put('log', new Response(JSON.stringify(list.slice(-25))));
  } catch (_) {}
}
// mostra (ou atualiza) a notificação; "silent" só troca o texto, sem tocar de novo
function showWater(d, silent) {
  const data = { url: './#saude', title: d.title || '💧 Hora da água', body: d.body || 'Beba um copo de água.',
    action: d.action || 'Bebi um copo', start: +d.start || 0, end: +d.end || 24, day: d.day || today(), ts: Date.now() };
  return self.registration.showNotification(data.title, {
    body: data.body, tag: 'agua', renotify: !silent, silent: !!silent, requireInteraction: true,
    icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
    vibrate: silent ? undefined : [600, 250, 600, 250, 600, 250, 1000],   // vibração de alarme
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
  e.waitUntil(showWater(p.data || p, false).then(async () => {
    await diag(CACHE + ': aviso recebido e mostrado');
    // com o app aberto na tela, ele toca o alarme também
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    all.forEach(c => c.postMessage({ type: 'water-alarm' }));
  }, err => diag('erro ao mostrar aviso: ' + err)));
});
// "Limpar tudo" ou arrastar para o lado: volta para a barra 10 segundos depois (até bater a meta)
const BACK_MS = 10000;
self.addEventListener('notificationclose', e => {
  const d = e.notification.data;
  if (e.notification.tag !== 'agua') return;
  e.waitUntil((async () => {
    if (!canKeep(d)) return diag(CACHE + ': apagada, não volta (' + (!d ? 'sem dados' : d.day !== today() ? 'é de outro dia' : 'fora do horário ' + d.start + 'h–' + d.end + 'h') + ')');
    await diag(CACHE + ': apagada, volta em ' + BACK_MS / 1000 + ' s');
    await new Promise(r => setTimeout(r, BACK_MS));
    // se já chegou um aviso mais novo, não repete
    const open = await self.registration.getNotifications({ tag: 'agua' });
    if (open.some(n => n.data && n.data.ts !== d.ts)) return diag('já tem um aviso novo na barra');
    try { await showWater(d, true); await diag('notificação recolocada'); }
    catch (err) { await diag('erro ao recolocar: ' + err); }
  })());
});
self.addEventListener('notificationclick', e => {
  const n = e.notification, d = n.data, drink = e.action === 'drink';
  e.waitUntil((async () => {
    await diag(CACHE + ': tocou ' + (drink ? '"Bebi um copo"' : 'na notificação'));
    // o Android pode recolher a notificação ao tocar: coloca de volta (o app atualiza o texto em seguida)
    if (n.tag === 'agua' && canKeep(d)) {
      await new Promise(r => setTimeout(r, 400));
      const open = await self.registration.getNotifications({ tag: 'agua' });
      if (!open.some(x => x.data && x.data.ts !== d.ts)) await showWater(d, true);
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

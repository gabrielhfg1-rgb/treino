// "Despertador" do lembrete de água: roda no GitHub Actions a cada 15 minutos.
// Para cada conta com o lembrete ligado, manda a notificação em horários fixos:
// no início do horário (ex.: 8h) e depois a cada intervalo, até bater a meta do dia.
import admin from 'firebase-admin';

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.log('Falta o segredo FIREBASE_SERVICE_ACCOUNT no GitHub. Nada a fazer.'); process.exit(0); }
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
const db = admin.firestore(), fcm = admin.messaging();
const DRY = process.env.DRY_RUN === '1';

const fmtL = ml => (ml / 1000).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 }) + ' L';
function localNow(tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false,
  }).formatToParts(new Date()).map(p => [p.type, p.value]));
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  return { date: `${parts.year}-${parts.month}-${parts.day}`, mins: (+parts.hour % 24) * 60 + +parts.minute, wd };
}

const snap = await db.collectionGroup('reminders').get();
console.log(`${snap.docs.filter(d => d.id === 'water').length} conta(s) com lembrete configurado`);
let sent = 0;
for (const doc of snap.docs) {
  if (doc.id !== 'water') continue;
  const r = doc.data(), uid = doc.ref.parent.parent.id;
  const tokens = (r.tokens || []).filter(Boolean);
  const tag = `conta ${uid.slice(0, 6)}…:`;
  if (!r.on) { console.log(tag, 'lembrete desligado'); continue; }
  if (!tokens.length) { console.log(tag, 'nenhum celular cadastrado'); continue; }
  let now;
  try { now = localNow(r.tz || 'America/Sao_Paulo'); } catch { now = localNow('America/Sao_Paulo'); }
  const start = (+r.start || 8) * 60, end = (+r.end || 22) * 60;
  if (now.mins < start || now.mins >= end) { console.log(tag, `fora do horário (${r.start}h–${r.end}h)`); continue; }
  // horários fixos: o primeiro no início (ex.: 8h) e depois um a cada intervalo (9h, 10h...)
  const everyMin = +r.every || 60, every = everyMin * 60000, t = Date.now();
  const slot = `${now.date}#${Math.floor((now.mins - start) / everyMin)}`;
  const at = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  if (r.lastSlot === slot) { console.log(tag, `aviso das ${at(start + Math.floor((now.mins - start) / everyMin) * everyMin)} já enviado`); continue; }
  const w = await db.doc(`users/${uid}/water/${now.date}`).get();
  const wd = w.exists ? w.data() : {};
  const got = +wd.ml || (wd.drinks || []).reduce((s, x) => s + (+x || 0), 0);
  const goal = (r.trainWds || []).includes(now.wd) ? (+r.goalTrain || 3000) : (+r.goalRest || 2500);
  if (got >= goal) { console.log(tag, 'meta batida'); continue; }
  const cup = +r.cup || 250, left = goal - got, n = Math.ceil(left / cup);
  // próximo despertar, para a pessoa acompanhar
  const nextM = start + (Math.floor((now.mins - start) / everyMin) + 1) * everyMin;
  const everyTxt = everyMin === 30 ? '30 min' : everyMin === 60 ? '1 hora' : everyMin === 90 ? '1h30' : everyMin === 120 ? '2 horas' : everyMin + ' min';
  const next = `⏰ Próximo: ${nextM < end ? at(nextM) : 'amanhã às ' + at(start)} · a cada ${everyTxt}`;
  const data = {
    kind: 'water', title: '💧 Hora da água',
    body: `Você bebeu ${fmtL(got)} de ${fmtL(goal)} hoje. Faltam ${fmtL(left)} (${n} copo${n === 1 ? '' : 's'} de ${cup} ml).
${next}`,
    action: `Bebi um copo (${cup} ml)`,
    // horário do lembrete: fora dele o celular deixa limpar a notificação
    start: String(r.start ?? 8), end: String(r.end ?? 22),
  };
  const keep = [];
  for (const token of tokens) {
    if (DRY) { keep.push(token); continue; }
    try {
      await fcm.send({ token, data, webpush: { headers: { Urgency: 'high', TTL: String(Math.round(every / 1000)) } } });
      keep.push(token); sent++;
    } catch (e) {
      const c = (e && (e.code || e.errorInfo?.code)) || '';
      if (!/registration-token-not-registered|invalid-registration-token|invalid-argument/.test(c)) keep.push(token);
      console.log('falhou um aparelho:', c);
    }
  }
  if (!DRY) await doc.ref.update({ lastSent: t, lastSlot: slot, tokens: keep });
  console.log(`${tag} ${DRY ? 'enviaria' : 'enviado'} (${got}/${goal} ml)`);
}
console.log(`pronto: ${sent} notificação(ões).`);
process.exit(0);

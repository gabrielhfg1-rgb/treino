// "Despertador" do lembrete de água: roda no GitHub Actions a cada 15 minutos.
// Para cada conta com o lembrete ligado, vê se está no horário, se já passou o
// intervalo e se a meta do dia ainda não foi batida; aí manda a notificação.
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
  const every = (+r.every || 60) * 60000, t = Date.now(), slack = 7 * 60000;   // o GitHub pode atrasar alguns minutos
  if (r.lastSent && t - r.lastSent < every - slack) { console.log(tag, `último aviso há ${Math.round((t - r.lastSent) / 60000)} min`); continue; }
  const w = await db.doc(`users/${uid}/water/${now.date}`).get();
  const wd = w.exists ? w.data() : {};
  const got = +wd.ml || (wd.drinks || []).reduce((s, x) => s + (+x || 0), 0);
  if (wd.at && t - wd.at < every - slack) { console.log(tag, `bebeu há ${Math.round((t - wd.at) / 60000)} min, espera o intervalo`); continue; }
  const goal = (r.trainWds || []).includes(now.wd) ? (+r.goalTrain || 3000) : (+r.goalRest || 2500);
  if (got >= goal) { console.log(tag, 'meta batida'); continue; }
  const cup = +r.cup || 250, left = goal - got, n = Math.ceil(left / cup);
  const data = {
    kind: 'water', title: '💧 Hora da água',
    body: `Você bebeu ${fmtL(got)} de ${fmtL(goal)} hoje. Faltam ${fmtL(left)} (${n} copo${n === 1 ? '' : 's'} de ${cup} ml).`,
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
  if (!DRY) await doc.ref.update({ lastSent: t, tokens: keep });
  console.log(`${tag} ${DRY ? 'enviaria' : 'enviado'} (${got}/${goal} ml)`);
}
console.log(`pronto: ${sent} notificação(ões).`);
process.exit(0);

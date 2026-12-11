// AL-MADAD – instant-style push alerts (Google Apps Script).
// Reads Firebase Realtime Database with a "bot" account and sends push notifications through OneSignal.
// Script Properties: FB_API_KEY, FB_DB_URL, BOT_USER, BOT_PASS, ONESIGNAL_APP_ID, ONESIGNAL_API_KEY, APP_URL
const P = () => PropertiesService.getScriptProperties();
const day_ = x => { const a = x.split('-').map(Number); return Date.UTC(a[0], a[1] - 1, a[2]) / 864e5; };
const AR = d => d < 0 ? 'منتهي من ' + (-d) + ' يوم' : d === 0 ? 'بينتهي النهاردة' : 'فاضل ' + d + ' يوم';
const EN = d => d < 0 ? 'expired ' + (-d) + ' d ago' : d === 0 ? 'expires today' : d + ' d left';

function token_() {
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + P().getProperty('FB_API_KEY'), {
    method: 'post', contentType: 'application/json',
    payload: JSON.stringify({ email: P().getProperty('BOT_USER') + '@almadd.app', password: P().getProperty('BOT_PASS'), returnSecureToken: true })
  });
  return JSON.parse(r.getContentText()).idToken;
}
const url_ = (path, t) => P().getProperty('FB_DB_URL') + '/' + path + '.json?auth=' + t;
const get_ = (path, t) => JSON.parse(UrlFetchApp.fetch(url_(path, t)).getContentText());
const patch_ = (path, t, o) => UrlFetchApp.fetch(url_(path, t), { method: 'patch', contentType: 'application/json', payload: JSON.stringify(o) });

function push_(hAr, hEn, bAr, bEn) {
  const r = UrlFetchApp.fetch('https://api.onesignal.com/notifications', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: 'Key ' + P().getProperty('ONESIGNAL_API_KEY') },
    payload: JSON.stringify({
      app_id: P().getProperty('ONESIGNAL_APP_ID'), target_channel: 'push', included_segments: ['Subscribed Users'],
      headings: { ar: hAr, en: hEn }, contents: { ar: bAr, en: bEn }, url: P().getProperty('APP_URL')
    })
  });
  Logger.log(r.getResponseCode() + ' ' + r.getContentText());
  return r.getResponseCode() === 200;
}

// Runs every hour (08:00–22:00). Each batch is notified once per stage, so nothing repeats.
function checkAlerts() {
  const tz = Session.getScriptTimeZone(), now = new Date(), date = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  const hour = +Utilities.formatDate(now, tz, 'H'); if (hour < 8 || hour >= 22) return;
  const t = token_(), pr = get_('products', t) || {}, bt = get_('batches', t) || {}, st = get_('settings', t) || {}, sent = get_('alertsSent', t) || {};
  const rem = st.rem ? Object.values(st.rem) : [7, 3, 1], warn = rem[0], today = day_(date);
  const G = { exp: [], d0: [], soon: [], low: [] }, mark = {};
  const mk = (id, k) => { (mark[id] = mark[id] || {})[k] = true; };
  Object.keys(pr).forEach(pid => {
    const p = pr[pid], bs = bt[pid] || {}, u = p.unit || ''; let stock = 0;
    Object.keys(bs).forEach(bid => {
      const b = bs[bid]; stock += +b.rem || 0;
      if (!b.exp || !(+b.rem > 0)) return;
      const d = day_(b.exp) - today, done = sent[bid] || {}; let key = null, g = null;
      if (d < 0) { key = 'exp-' + date; g = 'exp'; }
      else if (d === 0) { key = 'd0'; g = 'd0'; }
      else if (rem.indexOf(d) >= 0) { key = 'd' + d; g = 'soon'; }
      else if (d <= warn && !Object.keys(done).length) { key = 'first'; g = 'soon'; }
      if (!key || done[key]) return;
      const pre = '• ' + p.name + ' (' + (b.no || '-') + ') — ' + b.rem + ' ' + u + ' — ';
      G[g].push({ ar: pre + AR(d), en: pre + EN(d) }); mk(bid, key);
    });
    if (stock <= (+p.min || 0) && !((sent[pid] || {})['low-' + date])) {
      const l = '• ' + p.name + ': ' + stock + ' ' + u; G.low.push({ ar: l, en: l }); mk(pid, 'low-' + date);
    }
  });
  const T = { exp: ['🔴 منتهي الصلاحية', '🔴 Expired'], d0: ['🟠 بينتهي النهاردة', '🟠 Expires today'], soon: ['🟡 قرب ينتهي', '🟡 Expiring soon'], low: ['📉 المخزون قرب يخلص', '📉 Running low'] };
  let ok = true, any = false;
  Object.keys(G).forEach(k => {
    const l = G[k]; if (!l.length) return; any = true;
    const body = x => l.slice(0, 5).map(i => i[x]).join('\n') + (l.length > 5 ? '\n+' + (l.length - 5) : '');
    ok = push_(T[k][0] + ' (' + l.length + ')', T[k][1] + ' (' + l.length + ')', body('ar'), body('en')) && ok;
  });
  if (any && ok) Object.keys(mark).forEach(id => patch_('alertsSent/' + id, t, mark[id]));
}
function testPush() { push_('تجربة إشعار', 'Test notification', 'الإشعارات شغالة تمام ✅', 'Notifications are working ✅'); }
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkAlerts').timeBased().everyHours(1).create();
}

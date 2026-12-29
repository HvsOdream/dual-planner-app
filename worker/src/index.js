// DUAL Planner API + MCP — Cloudflare Worker (KV: PLANNER)
// 경로:  /u/:token/state (GET 전체, PUT 병합 저장)
//        /u/:token/items (POST 비서가 항목 추가/수정)
//        /u/:token/mcp   (MCP Streamable HTTP: planner_read / planner_add / planner_update)
//        /mcp            같은 MCP, 로그인 방식(OAuth) — /.well-known/oauth-* · /oauth/register · /oauth/authorize · /oauth/token
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type,authorization,mcp-session-id,mcp-protocol-version', 'access-control-expose-headers': 'mcp-session-id' };
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS, ...h } });
const DOW = ['월','화','수','목','금','토','일'];
const BUCKETS = { urgent:'urgent', important:'important', light:'light', nice:'nice', a:'urgent', b:'important', c:'light', d:'nice', '급하고 꼭':'urgent', '꼭 해야':'important', '급하지만 가벼운':'light', '하면 좋은':'nice', '급함·중요':'urgent', '중요':'important', '급함':'light', '나중에':'nice' };
const KST = 9 * 3600 * 1000;
const nowKST = () => new Date(Date.now() + KST);
const dstr = d => d.toISOString().slice(0, 10);
// 이용자 시간대(IANA 이름). 앱이 state에 tz로 보내고(1.0.11부터), 그 전 앱은 접속 위치로 어림한다(stateTz). 모르면 한국 시간
const HOME_TZ = 'Asia/Seoul', _tzf = {};
function tzFmt(tz) { if (!(tz in _tzf)) { try { _tzf[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (e) { _tzf[tz] = null; } } return _tzf[tz]; }
const okTz = tz => typeof tz === 'string' && /^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/.test(tz) && tzFmt(tz) ? tz : '';
// 그 시간대의 벽시계를 Date.UTC 꼴 밀리초로 / 그 반대
function toWall(ms, tz) { const o = {}; tzFmt(okTz(tz) || HOME_TZ).formatToParts(new Date(ms)).forEach(p => { o[p.type] = +p.value; }); return Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second); }
function fromWall(w, tz) { const a = w - (toWall(w, tz) - w); return w - (toWall(a, tz) - a); }
const nowOf = S => new Date(toWall(Date.now(), S && S.tz)); // toISOString이 이용자 벽시계를 준다
const today = S => dstr(nowOf(S));
function stateTz(prev, body, req, all) { const lang = body.lang || prev.lang || sLang(all || prev); return okTz(body.tz) ? { tz: body.tz, tzBy: 'app' } : prev.tzBy === 'app' ? { tz: prev.tz, tzBy: 'app' } : lang && lang !== 'ko' && okTz(req.cf && req.cf.timezone) ? { tz: req.cf.timezone, tzBy: 'ip' } : prev.tz ? { tz: prev.tz, tzBy: prev.tzBy } : {}; }
function weekKey(d) { const x = new Date(d); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return dstr(x); }
const uid = p => (p || 'r_') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// 속지 잠금(앱 dayLocked(today())와 같은 셈): 앱을 처음 연 날(settings.trialFrom)부터 한 달, 또는 산 속지(sub.until)까지. 그 뒤엔 새로 적기만 막는다(읽기·고치기·체크는 그대로). trialFrom이 없으면(앱을 아직 안 열었거나 판매 전) 막지 않는다
function addMonth1(ds) { const [y, m, d] = ds.split('-').map(Number), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return dstr(new Date(Date.UTC(y, m, Math.min(d, last)))); }
function sokjiLocked(S, td) { const tf = ((S && S.settings) || {}).trialFrom; if (!/^\d{4}-\d{2}-\d{2}$/.test(String(tf || ''))) return false; const te = dstr(new Date(Date.parse(addMonth1(tf) + 'T00:00:00Z') - 864e5)), u = String(((S && S.sub) || {}).until || ''); return (td || today(S)) > (u > te ? u : te); }
const LOCKED = { ko: '한 달치 속지가 끝나 새로 적지 않았어요(아무것도 적히지 않음). 사용자에게 "듀얼플래너 앱 › 메뉴 › 속지에서 1년치 속지를 끼우면 다시 적을 수 있어요"라고 알려 주세요. 읽기와 이미 적힌 일 고치기(planner_update)는 그대로 돼요.', en: 'The free month has ended, so nothing was added. Tell the user: "Get a 1-year Refill in the DUAL Planner app › Menu › Refill to write again." Reading and updating existing items (planner_update) still work.', 'zh-Hans': '一个月的免费内页已用完，所以没有记下任何内容。请告诉用户：在 DUAL Planner App › 菜单 › 内页 购买一年内页后即可继续记录。读取和修改已有事项（planner_update）仍可使用。', 'zh-Hant': '一個月的免費內頁已用完，所以沒有記下任何內容。請告訴使用者：在 DUAL Planner App › 選單 › 內頁 購買一年內頁後即可繼續記錄。讀取和修改已有事項（planner_update）仍可使用。', ja: '1か月の無料リフィルが終わったため、何も書き込んでいません。ユーザーに「DUAL Plannerアプリ › メニュー › リフィルで1年リフィルを入れると、また書けます」と伝えてください。読み取りと既存項目の修正（planner_update）はそのまま使えます。', es: 'El mes gratis terminó, así que no se añadió nada. Dile al usuario: «Pon el recambio de 1 año en la app DUAL Planner › Menú › Recambio para volver a escribir». Leer y actualizar elementos existentes (planner_update) sigue funcionando.', de: 'Der Gratismonat ist vorbei, daher wurde nichts hinzugefügt. Sag dem Nutzer: „Leg in der DUAL-Planner-App › Menü › Einlage die 1-Jahres-Einlage ein, um wieder zu schreiben.“ Lesen und vorhandene Einträge ändern (planner_update) funktioniert weiter.', fr: 'Le mois gratuit est terminé, rien n\'a donc été ajouté. Dis à l\'utilisateur : « Ajoutez la recharge 1 an dans l\'app DUAL Planner › Menu › Recharge pour écrire à nouveau. » La lecture et la modification des éléments existants (planner_update) fonctionnent toujours.' };
const empty = () => ({ v: 1, roles: [], rocks: [], days: {}, reviews: {}, seen: {}, vols: [], memos: [], plans: [], agent: null, _modified: '' });

// ── 병합: rocks는 id별 u(수정시각) 최신, days/reviews는 키별 u 최신, roles는 최신 쪽, seen은 합집합 ──
// 써 보기 시작일은 처음 것을 지킨다: 새 기기에서 로그인하면 그 기기의 갓 만든 설정(시작일뿐)이 더 새것이라, 계정의 시작일·테마·알림을 덮고 무료 한 달이 다시 시작되던 것(2026-12-22). 시계가 틀린 기기의 옛 날짜는 보지 않는다
function mergeSettings(x, y) { x = x || {}; y = y || {}; const yNew = (y.u || '') >= (x.u || ''), n = yNew ? y : x, o = yNew ? x : y, blank = !Object.keys(n).some(k => !['trialFrom', 'useDays', 'u'].includes(k));
  const out = blank ? Object.assign({}, o, n) : Object.assign({}, n), tf = [x.trialFrom, y.trialFrom].filter(d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && d >= '2026-11-01').sort()[0]; if (tf) out.trialFrom = tf; return out; }
// 역할 목록: 나중에 정한(rolesAt) 쪽을 따른다. 같으면 나중에 고친 쪽이되, 한 번도 정한 적 없는 빈 목록은 있던 목록을 덮지 않는다. 새 브라우저에서 로그인하면 갓 만든 빈 목록이 더 새것이라 계정의 역할이 지워지던 것(2026-12-22)
function mergeRoles(a, b) { const at = s => String((s.settings || {}).rolesAt || ''), x = a.roles || [], y = b.roles || []; if (at(a) !== at(b)) return at(b) > at(a) ? y : x; const yNew = (b._modified || '') >= (a._modified || ''), n = yNew ? y : x, o = yNew ? x : y; return n.length || at(a) ? n : o; }
function merge(a, b) {
  a = Object.assign(empty(), a || {}); b = Object.assign(empty(), b || {});
  const out = empty();
  const rm = new Map(); [...a.rocks, ...b.rocks].forEach(r => { if (!r || !r.id) return; const p = rm.get(r.id); if (!p || (r.u || '') >= (p.u || '')) rm.set(r.id, r); });
  out.rocks = [...rm.values()];
  for (const k of new Set([...Object.keys(a.days), ...Object.keys(b.days)])) { const x = a.days[k], y = b.days[k]; out.days[k] = !x ? y : !y ? x : ((y.u || '') >= (x.u || '') ? y : x); }
  for (const k of new Set([...Object.keys(a.reviews), ...Object.keys(b.reviews)])) { const x = a.reviews[k], y = b.reviews[k]; out.reviews[k] = !x ? y : !y ? x : ((y.u || '') >= (x.u || '') ? y : x); }
  const vm = new Map(); [...(a.vols || []), ...(b.vols || [])].forEach(v => { if (!v || !v.id) return; const p = vm.get(v.id); if (!p || (v.u || '') >= (p.u || '')) vm.set(v.id, v); }); out.vols = [...vm.values()];
  const mm = new Map(); [...(a.memos || []), ...(b.memos || [])].forEach(v => { if (!v || !v.id) return; const p = mm.get(v.id); if (!p || (v.u || '') >= (p.u || '')) mm.set(v.id, v); }); out.memos = [...mm.values()];
  const pm = new Map(); [...(a.plans || []), ...(b.plans || [])].forEach(v => { if (!v || !v.id) return; const q = pm.get(v.id); if (!q || (v.u || '') >= (q.u || '')) pm.set(v.id, v); }); out.plans = [...pm.values()];
  out.roles = mergeRoles(a, b);
  out.seen = Object.assign({}, a.seen, b.seen);
  out.settings = mergeSettings(a.settings, b.settings);
  out.agent = [a.agent, b.agent].filter(Boolean).sort((x, y) => (x.at || '') < (y.at || '') ? -1 : 1).pop() || null;
  // 속지: 거래는 합치고(환불 표시는 한쪽이라도 있으면 남김) 날짜는 나중에 고친 쪽을 따른다
  if (a.sub || b.sub) { const x = a.sub || b.sub, y = b.sub || a.sub, m = new Map(); [...(x.tx || []), ...(y.tx || [])].forEach(t => { if (!t || !t.id) return; const p = m.get(t.id); m.set(t.id, p ? Object.assign({}, p, t, { rv: !!(p.rv || t.rv) }) : t); }); out.sub = Object.assign({}, (y.u || '') >= (x.u || '') ? y : x); if (m.size) out.sub.tx = [...m.values()]; }
  out._modified = [a._modified, b._modified].sort().pop() || '';
  return out;
}

// ── 비서가 쓰는 항목 추가/수정 ──
// 계획을 id나 이름으로 찾는다
function planRef(S, v) { v = String(v || '').trim(); if (!v) return ''; const ps = (S.plans || []).filter(p => p && !p._deleted); const p = ps.find(x => x.id === v) || ps.find(x => String(x.name).trim().toLowerCase() === v.toLowerCase()); return p ? p.id : ''; }
// 할 일 제목은 한 줄: 비서가 괄호·쌍점 뒤에 세부를 길게 붙이면 앞부분만 제목으로 두고, 원문은 「비서 메모」(why)로 옮긴다
// 할 일 제목은 "무엇을 한다" 한 줄(24자 안). 괄호 속·쌍점 뒤·나열은 비서 메모(why)로 보낸다 — 뮤즈·Todoist처럼 제목은 짧게, 세부는 따로
function shortTitle(text, why) { const t = String(text || '').replace(/\s+/g, ' ').trim(), w = String(why || '').trim();
  let s = t.replace(/\s?\([^)]*\)/g, '').replace(/\s?\[[^\]]*\]/g, '').trim() || t;
  if (s.length > 24) { const c = ['. ', ': ', ' — ', ' - ', ' → ', ', ', ' / ', ' · '].map(k => s.indexOf(k)).filter(i => i >= 4 && i <= 28); if (c.length) s = s.slice(0, Math.min(...c)).trim(); }
  s = s.replace(/[.。]$/, '');
  if (w) return { title: s, why: (s === t ? w : t + '\n' + w).slice(0, 600) };
  return { title: s, why: s === t ? '' : restOf(t, s).slice(0, 600) }; }
// 제목에서 잘린 부분만 비서 메모로(제목을 되풀이하지 않는다): 괄호 속 + 잘린 뒤쪽
function restOf(t, s) { let w; if (t.startsWith(s)) w = t.slice(s.length); else { const ps = []; const b = t.replace(/\s?[(\[]([^)\]]*)[)\]]/g, (_, x) => { ps.push(x); return ''; }).trim(); const tl = b.startsWith(s) ? b.slice(s.length).replace(/^[\s.:,—\-→·]+/, '') : ''; w = [ps.join(' · '), tl].filter(Boolean).join(' · '); }
  w = w.trim().replace(/^[\s:,—\-→·]+/, ''); const m = w.match(/^\(([^)]*)\)[\s,·]*(.*)$/s); if (m) w = [m[1], m[2].replace(/^[\s.:,—\-→·]+/, '')].filter(Boolean).join(' · '); return w.trim() || t; }
function noteHead(t) {
  let s = String(t || '').replace(/\s+/g, ' ').trim(); const full = s;
  const g = s.search(/\s*·\s*(근거|Reason|理由|依据|依據)/i); if (g > 0) s = s.slice(0, g);
  const m = s.match(/^(.{8,}?[.!?。])(\s|$)/); if (m) s = m[1];
  if (s.length > 40) s = s.replace(/\s?\([^)]*\)/g, '');
  if (s.length > 40) { const c = [' (', '(', ': ', ' — ', ' - ', ', ', ' / '].map(k => s.indexOf(k)).filter(i => i >= 6 && i <= 40); s = c.length ? s.slice(0, Math.min(...c)) : s.slice(0, 38) + '…'; }
  s = s.replace(/[.。]$/, '').trim(); return { head: s || full, more: (s || full) !== full.replace(/[.。]$/, '') };
}
// 같은 일인지: 괄호 속·금액·기호·띄어쓰기를 빼고 비교. 같거나, 8자 넘는 쪽이 다른 쪽을 그대로 품으면 같은 일
function taskKey(t) { return String(t || '').replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[\d,.]+\s*(만\s*)?원/g, '').replace(/[\s·.,:;!?'"()\-—→/]+/g, '').toLowerCase(); }
function sameTask(a, b) { const x = taskKey(a), y = taskKey(b); if (!x || !y) return false; if (x === y) return true; const [s, l] = x.length < y.length ? [x, y] : [y, x]; return s.length >= 8 && l.includes(s); }
function applyItems(S, items, src) {
  const now = new Date().toISOString(), td = today(S), wk = weekKey(nowOf(S));
  const added = [], updated = [], dups = [], later = [];
  const dk = t => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();
  (items || []).forEach(it => {
    if (!it || typeof it !== 'object') return;
    if (it.id && it.op === 'update') {
      const pl = (S.plans || []).find(x => x.id === it.id);
      if (pl) { if ('title' in it && String(it.title || '').trim()) pl.name = String(it.title).trim(); ['goal', 'how', 'due'].forEach(k => { if (k in it) pl[k] = String(it[k] || ''); }); if ('done' in it) { if (it.done) pl.closedAt = pl.closedAt || td; else delete pl.closedAt; } pl.u = now; updated.push(pl.id); return; }
      const r = S.rocks.find(x => x.id === it.id); if (!r) return;
      if ('plan' in it) { const q = planRef(S, it.plan); if (q) r.plan = q; else delete r.plan; }
      ['title', 'role', 'due', 'routine', 'done', 'tomb'].forEach(k => { if (k in it) r[k] = it[k]; });
      if ('title' in it || 'why' in it) { const st = shortTitle(r.title, it.why); r.title = st.title; if (st.why) { if (st.why !== r.why) delete r.whyOff; r.why = st.why; } } // 메모가 새로 바뀌면 오늘 줄에 다시 펼친다
      if ('at' in it) { const a = String(it.at || '').replace(' ', 'T').slice(0, 16); if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(a)) { r.at = a; r.due = r.due || a.slice(0, 10); } else { delete r.at; delete r.atEnd; } }
      if ('end' in it) { const e = String(it.end || '').slice(-5); if (/^\d\d:\d\d$/.test(e) && r.at && e > r.at.slice(11, 16)) r.atEnd = e; else delete r.atEnd; }
      if ('bucket' in it) r.bucket = BUCKETS[String(it.bucket).toLowerCase()] || r.bucket;
      if ('today' in it) { const day = S.days[td] || (S.days[td] = { intent: '', note: '', picks: [], inbox: [] }); day.picks = (day.picks || []).filter(x => x !== r.id); if (it.today) day.picks.push(r.id); day.u = now; }
      if (it.done) r.doneAt = r.doneAt || td;
      else if ('done' in it && r.doneAt) { if (r.checks) delete r.checks[r.doneAt]; r.doneAt = null; } // 잘못 끝낸 것을 되돌리면 그날 한 일에서도 뺀다
      r.u = now; updated.push(r.id); return;
    }
    let text = String(it.text || it.title || '').trim(); if (!text) return;
    let kind = String(it.kind || (it.bucket ? 'item' : 'todo')).toLowerCase();
    // 비서 메모 대신 할 일로 바로: 할 만한 일(note+todo, todo)은 할 일 목록에 적고 세부는 비서 메모(why)로. 칸을 안 주면 C
    if ((kind === 'note' && String(it.todo || '').trim()) || kind === 'todo') {
      const t = kind === 'note' ? String(it.todo).trim() : text, w = kind === 'note' && text !== t ? text : it.why;
      it = Object.assign({}, it, { kind: 'item', bucket: it.bucket || 'c', why: w }); text = t; kind = 'item'; }
    // 주간 리뷰는 앱에서 뺐다(12/28). 심사 중인 ChatGPT와 예전 지침을 읽은 비서가 보내면 버리지 않고 보이는 곳에: 리뷰 글은 그날 달력 기록에, 후보는 B 할 일로
    if (kind === 'review') kind = 'note';
    if (kind === 'candidate') { it = Object.assign({}, it, { bucket: it.bucket || 'b' }); kind = 'item'; }
    if (kind === 'note' || kind === 'todo') {
      const day = S.days[td] || (S.days[td] = { intent: '', note: '', picks: [], inbox: [] });
      day.inbox = day.inbox || []; const id = it.id || uid('i_');
      const o = { id, text, kind, src, at: nowOf(S).toISOString().slice(11, 16), role: it.role || '', log: 1 }; // 결정·기록 한 줄: 오늘 화면엔 안 띄우고 달력 그날 기록에만
      // 메모에 딸린 할 일 초안: 사용자가 「할 일로」를 누르면 메모 문장 대신 이 모양으로 옮겨진다
      const tt = kind === 'note' ? String(it.todo || '').trim().slice(0, 80) : '';
      if (tt) { const d = { title: shortTitle(tt).title }, b = BUCKETS[String(it.bucket || '').toLowerCase()], q = planRef(S, it.plan), a = String(it.at || '').replace(' ', 'T').slice(0, 16), e = String(it.end || '').slice(-5);
        if (b) d.bucket = b; if (it.role) d.role = String(it.role); if (q) d.plan = q; if (/^\d{4}-\d\d-\d\d$/.test(String(it.due || ''))) d.due = it.due;
        if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(a)) { d.at = a; if (/^\d\d:\d\d$/.test(e) && e > a.slice(11, 16)) d.end = e; }
        o.draft = d; }
      day.inbox.unshift(o); day.u = now; added.push(id);
    } else if (kind === 'plan') { // 계획 한 장: text=이름, goal, how, due
      S.plans = S.plans || []; const id = it.id || uid('p_'); S.plans.push({ id, name: text, goal: String(it.goal || ''), how: String(it.how || ''), due: String(it.due || ''), at: now, u: now, by: src }); added.push(id);
    } else if (kind === 'memo') { // 메모장: 날짜·할 일과 상관없는 메모
      S.memos = S.memos || []; const id = it.id || uid('m_'); S.memos.push({ id, text, at: now, u: now, by: src }); added.push(id);
    } else if (kind === 'yearreview') {
      const v = (S.vols || []).filter(x => x && !x.closedAt && !x._deleted).sort((x, y) => x.start < y.start ? -1 : 1).pop();
      if (v) { v.summary = text; v.u = now; added.push('yearreview'); }
    } else { // item → 할 일 목록에 직접 적기
      const bucket = BUCKETS[String(it.bucket || 'nice').toLowerCase()] || 'nice';
      const id = it.id || uid();
      const st = shortTitle(text, it.why), r = { id, week: wk, bucket, role: it.role || '', title: st.title, done: false, carry: 0, checks: {}, src, u: now, added: now }; if (st.why) r.why = st.why;
      if (it.routine && !it.done) r.routine = Number(it.routine); if (it.due) r.due = it.due;
      { const q = planRef(S, it.plan); if (q) r.plan = q; }
      const at = String(it.at || '').replace(' ', 'T').slice(0, 16); if (/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at)) { r.at = at; r.due = r.due || at.slice(0, 10); const e = String(it.end || '').slice(-5); if (/^\d\d:\d\d$/.test(e) && e > at.slice(11, 16)) r.atEnd = e; }
      // 같은 일을 두 번 적지 않는다: 안 끝난 일이나 2주 안에 끝낸 일 가운데 같은 일이 있으면 건너뛴다. 같은 일 = 괄호·금액·띄어쓰기를 빼고 같거나 한쪽이 다른 쪽을 품는 제목(8자 이상). 루틴·시각이 잡힌 약속은 그대로 적는다
      const cut = dstr(new Date(nowOf(S).getTime() - 14 * 864e5));
      const dup = !r.routine && !r.at && S.rocks.find(x => x && !x._deleted && !x.tomb && (!x.done || (x.doneAt || '') >= cut) && !x.appt && !x.routine && sameTask(x.title, r.title) && !(r.due && x.due && Math.abs(new Date(r.due) - new Date(x.due)) > 7 * 864e5)); // 마감이 일주일 넘게 다르면 다른 회차
      // 비서가 맡은 일을 끝내고 남기는 한 줄(done): 제목이 똑같은 안 끝난 일이 있으면 새로 적지 않고 그 일을 끝낸다. 비슷하기만 하면 건너뛰고 id를 알려 준다
      if (it.done) { const same = S.rocks.find(x => x && !x._deleted && !x.tomb && !x.done && !x.routine && taskKey(x.title) === taskKey(r.title)); if (same) { same.done = true; same.doneAt = td; same.u = now; updated.push(same.id); return; } }
      if (dup) { dups.push({ id: dup.id, title: dup.title, done: !!dup.done }); return; }
      // 계획의 먼 단계(3주 넘게 남은 것)는 할 일로 만들지 않고 계획 카드의 단계 줄에 붙인다. 할 일에는 가까운 다음 단계만
      const pl = r.plan && !it.done && !r.routine && r.due && r.bucket !== 'urgent' ? (S.plans || []).find(x => x.id === r.plan) : null;
      if (pl && r.due > dstr(new Date(nowOf(S).getTime() + 21 * 864e5))) { const ln = '· ' + r.title + ' — ' + (+r.due.slice(5, 7)) + '/' + (+r.due.slice(8, 10)); if (!String(pl.how || '').includes(r.title)) { pl.how = (String(pl.how || '').trim() + '\n' + ln).trim(); pl.u = now; } later.push(r.title); return; }
      if (it.done) { r.done = true; r.doneAt = td; if (!it.bucket) r.bucket = 'light'; }
      S.rocks.push(r); added.push(id);
    }
  });
  S._modified = now;
  return { added, updated, dups, later };
}

// ── 비서가 읽는 요약 ──
// 비서가 읽는 요약·안내의 언어: 플래너에 적힌 글로 정한다(비어 있으면 영어). 한국어 사용자는 지금까지와 똑같이 받는다
const APP_LANGS = ['ko', 'en', 'ja', 'zh-Hans', 'zh-Hant', 'es', 'de', 'fr'];
function sLang(S) {
  const day = (S.days || {})[today(S)] || {};
  const texts = (S.rocks || []).filter(r => r && !r._deleted).slice(-60).map(r => r.title).concat(S.roles || [], (S.memos || []).filter(m => m && !m._deleted).slice(-10).map(m => m.text), (day.inbox || []).map(x => x.text), (S.plans || []).filter(x => x && !x._deleted).map(x => x.name));
  if (!texts.join('').trim()) return APP_LANGS.includes(S.lang) ? S.lang : 'en';
  return langOf(texts, S.lang);
}
const SUM = {
  ko: { later: (n, l) => ` · 3주 넘게 남은 계획 단계 ${n}개는 할 일 대신 계획 카드 단계 줄에 붙임: ${l}`, A: 'A 급함·중요', B: 'B 중요(장기)', C: 'C 급함', D: 'D 나중에', roles: '역할', vol: (st, g) => `지금 속지: ${st}부터 12개월 · 목표: ${g}`, plans: '## 계획 (사용자가 세운 목표와 방법. 여기서 나온 루틴·할 일은 plan=계획 id로 묶는다)', until: d => ' — ' + d + '까지', goal: '목표', how: '어떻게', sub: (a, b) => `딸린 루틴 ${a}, 할 일 ${b}`, planTag: n => '[계획: ' + n + '] ', appt: '약속', dueOnly: d => ' — ' + d + '까지만', rout: (n, c) => ' — 주 ' + n + '회, 이번 주 ' + c, today: '## 오늘', intent: '의도', picks: '오늘 고른 것', note: '저녁 한 줄', inbox: '## 인박스(아직 안 옮긴 것)', memos: n => `## 메모장 (${n}장, 최근 10장)`, week: '## 이번 주 일별 기록 (달력)', did: '한 일', memo: '메모', line: '한 줄', stale: '## 2주 넘게 안 건드린 것', dow: ['월','화','수','목','금','토','일'], wrote: (a, u) => `적었어요 — 추가 ${a}, 수정 ${u}`, dup: (n, l) => ` · 이미 적혀 있어 건너뜀 ${n}: ${l}. 고칠 것이 있으면 그 id로 planner_update를 쓴다` },
  en: { later: (n, l) => ` · ${n} plan step(s) more than 3 weeks out were added to the plan card's steps instead of the to-do list: ${l}`, A: 'A Urgent · important', B: 'B Important (long-term)', C: 'C Urgent but quick', D: 'D Later', roles: 'Roles', vol: (st, g) => `Current volume: 12 months from ${st} · goals: ${g}`, plans: '## Plans (goals and methods the user set. Group routines and to-dos that come from one with plan=<plan id>)', until: d => ' — by ' + d, goal: 'goal', how: 'how', sub: (a, b) => `routines ${a}, to-dos ${b}`, planTag: n => '[plan: ' + n + '] ', appt: 'appointment', dueOnly: d => ' — by ' + d, rout: (n, c) => ' — ' + n + '×/week, ' + c + ' this week', today: '## Today', intent: 'Intention', picks: 'Picked for today', note: 'Evening line', inbox: '## Inbox (not moved yet)', memos: n => `## Memo pad (${n} memos, latest 10)`, week: '## This week, day by day', did: 'done', memo: 'notes', line: 'line', stale: '## Untouched for over two weeks', dow: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], wrote: (a, u) => `Saved — added ${a}, updated ${u}`, dup: (n, l) => ` · skipped ${n} already there: ${l}. To change one, call planner_update with its id` },
  'zh-Hans': { later: (n, l) => ` · ${n} 个三周以后的计划步骤没有写成待办，已加到计划卡的步骤里：${l}`, A: 'A 紧急·重要', B: 'B 重要(长期)', C: 'C 紧急', D: 'D 以后', roles: '角色', vol: (st, g) => `当前内页：自 ${st} 起 12 个月 · 目标：${g}`, plans: '## 计划 (用户定下的目标和做法。由此产生的习惯和待办用 plan=计划 id 归在一起)', until: d => ' — 截止 ' + d, goal: '目标', how: '做法', sub: (a, b) => `习惯 ${a}，待办 ${b}`, planTag: n => '[计划: ' + n + '] ', appt: '约定', dueOnly: d => ' — 截止 ' + d, rout: (n, c) => ' — 每周 ' + n + ' 次，本周 ' + c, today: '## 今天', intent: '意图', picks: '今天选的', note: '晚间一句', inbox: '## 收件箱(尚未移动)', memos: n => `## 备忘本 (${n} 张，最近 10 张)`, week: '## 本周每日记录', did: '完成', memo: '便签', line: '一句', stale: '## 两周以上没动过', dow: ['周一','周二','周三','周四','周五','周六','周日'], wrote: (a, u) => `已记下 — 新增 ${a}，修改 ${u}`, dup: (n, l) => ` · 已存在而跳过 ${n}：${l}。要修改请用该 id 调用 planner_update` },
  'zh-Hant': { later: (n, l) => ` · ${n} 個三週以後的計畫步驟沒有寫成待辦，已加到計畫卡的步驟裡：${l}`, A: 'A 緊急·重要', B: 'B 重要(長期)', C: 'C 緊急', D: 'D 以後', roles: '角色', vol: (st, g) => `目前內頁：自 ${st} 起 12 個月 · 目標：${g}`, plans: '## 計畫 (使用者定下的目標和做法。由此產生的習慣和待辦用 plan=計畫 id 歸在一起)', until: d => ' — 截止 ' + d, goal: '目標', how: '做法', sub: (a, b) => `習慣 ${a}，待辦 ${b}`, planTag: n => '[計畫: ' + n + '] ', appt: '約定', dueOnly: d => ' — 截止 ' + d, rout: (n, c) => ' — 每週 ' + n + ' 次，本週 ' + c, today: '## 今天', intent: '意圖', picks: '今天選的', note: '晚間一句', inbox: '## 收件匣(尚未移動)', memos: n => `## 備忘本 (${n} 張，最近 10 張)`, week: '## 本週每日紀錄', did: '完成', memo: '便籤', line: '一句', stale: '## 兩週以上沒動過', dow: ['週一','週二','週三','週四','週五','週六','週日'], wrote: (a, u) => `已記下 — 新增 ${a}，修改 ${u}`, dup: (n, l) => ` · 已存在而跳過 ${n}：${l}。要修改請用該 id 呼叫 planner_update` },
  ja: { later: (n, l) => ` · 3週間以上先の計画の段階${n}件は、やることではなく計画カードの段階に付けました: ${l}`, A: 'A 急ぎ・重要', B: 'B 重要(長期)', C: 'C 急ぎ', D: 'D あとで', roles: '役割', vol: (st, g) => `いまのリフィル: ${st}から12か月 · 目標: ${g}`, plans: '## 計画 (ユーザーが立てた目標と方法。そこから出たルーティン・やることは plan=計画id でまとめる)', until: d => ' — ' + d + 'まで', goal: '目標', how: 'どうやって', sub: (a, b) => `ルーティン ${a}、やること ${b}`, planTag: n => '[計画: ' + n + '] ', appt: '約束', dueOnly: d => ' — ' + d + 'までに', rout: (n, c) => ' — 週' + n + '回、今週 ' + c, today: '## 今日', intent: '意図', picks: '今日選んだもの', note: '夜の一行', inbox: '## インボックス(まだ移していないもの)', memos: n => `## メモ帳 (${n}枚、最近10枚)`, week: '## 今週の日ごとの記録 (カレンダー)', did: 'したこと', memo: 'メモ', line: '一行', stale: '## 2週間以上手をつけていないもの', dow: ['月','火','水','木','金','土','日'], wrote: (a, u) => `書きました — 追加 ${a}、修正 ${u}`, dup: (n, l) => ` · すでにあるためスキップ ${n}: ${l}。直すときはその id で planner_update を使う` },
  es: { later: (n, l) => ` · ${n} paso(s) del plan a más de 3 semanas se añadieron a los pasos de la tarjeta del plan en vez de a las tareas: ${l}`, A: 'A Urgente · importante', B: 'B Importante (largo plazo)', C: 'C Urgente pero rápida', D: 'D Más tarde', roles: 'Roles', vol: (st, g) => `Recambio actual: 12 meses desde ${st} · objetivos: ${g}`, plans: '## Planes (objetivos y métodos que fijó el usuario. Agrupa las rutinas y tareas que salen de uno con plan=<id del plan>)', until: d => ' — antes del ' + d, goal: 'objetivo', how: 'cómo', sub: (a, b) => `rutinas ${a}, tareas ${b}`, planTag: n => '[plan: ' + n + '] ', appt: 'cita', dueOnly: d => ' — antes del ' + d, rout: (n, c) => ' — ' + n + ' veces/semana, ' + c + ' esta semana', today: '## Hoy', intent: 'Intención', picks: 'Elegido para hoy', note: 'Línea de la tarde', inbox: '## Bandeja (aún sin mover)', memos: n => `## Notas (${n}, las 10 últimas)`, week: '## Esta semana, día a día', did: 'hecho', memo: 'notas', line: 'línea', stale: '## Sin tocar desde hace más de dos semanas', dow: ['lun','mar','mié','jue','vie','sáb','dom'], wrote: (a, u) => `Guardado — añadidas ${a}, actualizadas ${u}`, dup: (n, l) => ` · omitidas ${n} que ya estaban: ${l}. Para cambiar una, usa planner_update con su id` },
  de: { later: (n, l) => ` · ${n} Planschritt(e), die mehr als 3 Wochen entfernt sind, wurden den Schritten der Plankarte statt den Aufgaben hinzugefügt: ${l}`, A: 'A Dringend · wichtig', B: 'B Wichtig (langfristig)', C: 'C Dringend, aber schnell', D: 'D Später', roles: 'Rollen', vol: (st, g) => `Aktuelle Einlage: 12 Monate ab ${st} · Ziele: ${g}`, plans: '## Pläne (vom Nutzer gesetzte Ziele und Wege. Routinen und Aufgaben daraus mit plan=<Plan-ID> verknüpfen)', until: d => ' — bis ' + d, goal: 'Ziel', how: 'Wie', sub: (a, b) => `Routinen ${a}, Aufgaben ${b}`, planTag: n => '[Plan: ' + n + '] ', appt: 'Termin', dueOnly: d => ' — bis ' + d, rout: (n, c) => ' — ' + n + '×/Woche, diese Woche ' + c, today: '## Heute', intent: 'Vorsatz', picks: 'Für heute gewählt', note: 'Abendzeile', inbox: '## Eingang (noch nicht verschoben)', memos: n => `## Notizen (${n}, die letzten 10)`, week: '## Diese Woche, Tag für Tag', did: 'erledigt', memo: 'Notizen', line: 'Zeile', stale: '## Seit über zwei Wochen unberührt', dow: ['Mo','Di','Mi','Do','Fr','Sa','So'], wrote: (a, u) => `Gespeichert — ${a} hinzugefügt, ${u} aktualisiert`, dup: (n, l) => ` · ${n} schon vorhanden, übersprungen: ${l}. Zum Ändern planner_update mit der ID verwenden` },
  fr: { later: (n, l) => ` · ${n} étape(s) du projet à plus de 3 semaines ont été ajoutées aux étapes de la carte du projet plutôt qu'aux tâches : ${l}`, A: 'A Urgent · important', B: 'B Important (long terme)', C: 'C Urgent mais rapide', D: 'D Plus tard', roles: 'Rôles', vol: (st, g) => `Recharge actuelle : 12 mois à partir du ${st} · objectifs : ${g}`, plans: '## Projets (objectifs et méthodes fixés par l\'utilisateur. Rattacher les routines et tâches qui en découlent avec plan=<id du projet>)', until: d => ' — avant le ' + d, goal: 'objectif', how: 'comment', sub: (a, b) => `routines ${a}, tâches ${b}`, planTag: n => '[projet : ' + n + '] ', appt: 'rendez-vous', dueOnly: d => ' — avant le ' + d, rout: (n, c) => ' — ' + n + ' fois/semaine, ' + c + ' cette semaine', today: '## Aujourd\'hui', intent: 'Intention', picks: 'Choisi pour aujourd\'hui', note: 'Ligne du soir', inbox: '## Boîte de réception (pas encore déplacé)', memos: n => `## Notes (${n}, les 10 dernières)`, week: '## Cette semaine, jour par jour', did: 'fait', memo: 'notes', line: 'ligne', stale: '## Pas touché depuis plus de deux semaines', dow: ['lun','mar','mer','jeu','ven','sam','dim'], wrote: (a, u) => `Enregistré — ${a} ajouté(s), ${u} mis à jour`, dup: (n, l) => ` · ${n} déjà présent(s), ignoré(s) : ${l}. Pour en modifier un, utilisez planner_update avec son id` },
};
function summary(S, lang) {
  const L = SUM[lang] || SUM.ko;
  const td = today(S), wk = weekKey(nowOf(S)), ds = []; const ws = new Date(wk); for (let i = 0; i < 7; i++) { const x = new Date(ws); x.setUTCDate(x.getUTCDate() + i); ds.push(dstr(x)); }
  const live = S.rocks.filter(r => r && !r._deleted && !r.tomb);
  const openI = live.filter(r => !r.done);
  const names = { urgent: L.A, important: L.B, light: L.C, nice: L.D };
  const cv = (S.vols || []).filter(x => x && !x.closedAt && !x._deleted).sort((x, y) => x.start < y.start ? -1 : 1).pop();
  const lines = [`# DUAL Planner · ${td} · W${wk}`, `${L.roles}: ${(S.roles || []).join(' / ')}`, cv ? L.vol(cv.start, (cv.goals || []).join(' / ') || '-') : '', ''];
  const plans = (S.plans || []).filter(p => p && !p._deleted && !p.closedAt), pname = id => { const p = id && plans.find(x => x.id === id); return p ? p.name : ''; };
  if (plans.length) { lines.push(L.plans); plans.forEach(p => { const n = openI.filter(r => r.plan === p.id); lines.push(`- id=${p.id} ${p.name}${p.due ? L.until(p.due) : ''} · ${L.goal}: ${p.goal || '-'} · ${L.how}: ${String(p.how || '-').replace(/\n+/g, ' / ').slice(0, 300)} · ${L.sub(n.filter(r => r.routine).length, n.filter(r => !r.routine).length)}`); }); lines.push(''); }
  ['urgent', 'important', 'light', 'nice'].forEach(b => { lines.push(`## ${names[b]}`); openI.filter(r => (r.bucket || 'nice') === b).forEach(r => lines.push(`- id=${r.id} (${r.role}) ${pname(r.plan) ? L.planTag(pname(r.plan)) : ''}${r.title}${r.at ? ' — ' + L.appt + ' ' + r.at.replace('T', ' ') + (r.atEnd ? '~' + r.atEnd : '') : ''}${r.due ? L.dueOnly(r.due) : ''}${r.routine ? L.rout(r.routine, Object.keys(r.checks || {}).filter(k => ds.includes(k)).length) : ''}`)); lines.push(''); });
  const day = S.days[td]; if (day) { lines.push(L.today, `${L.intent}: ${day.intent || '-'}`, `${L.picks}: ${(day.picks || []).map(id => (live.find(r => r.id === id) || {}).title).filter(Boolean).join(', ') || '-'}`, `${L.note}: ${day.note || '-'}`, ''); const inbox = (day.inbox || []).filter(x => !x.moved); if (inbox.length) { lines.push(L.inbox); inbox.forEach(x => lines.push(`- ${x.kind}: ${x.kind === 'note' ? noteHead(x.text).head : x.text}`)); lines.push(''); } }
  const memos = (S.memos || []).filter(m => m && !m._deleted).sort((x, y) => (x.at || '') < (y.at || '') ? 1 : -1);
  if (memos.length) { lines.push(L.memos(memos.length)); memos.slice(0, 10).forEach(m => lines.push(`- ${dstr(new Date(toWall(Date.parse(m.at) || 0, S.tz))).slice(5)} ${String(m.text).replace(/\n+/g, ' / ').slice(0, 200)}`)); lines.push(''); }
  lines.push(L.week);
  ds.forEach((d, i) => { if (d > td) return; const dy = S.days[d] || {}; const done = live.filter(r => (r.checks && r.checks[d]) || r.doneAt === d).map(r => r.title); const notes = (dy.inbox || []).filter(x => x.kind === 'note').map(x => noteHead(x.text).head);
    lines.push(`- ${d.slice(5)} ${L.dow[i]} · ${L.intent}: ${dy.intent || '-'} · ${L.did}(${done.length}): ${done.join(', ') || '-'}${notes.length ? ' · ' + L.memo + ': ' + notes.join(' / ') : ''} · ${L.line}: ${dy.note || '-'}`); });
  lines.push('');
  const cut = dstr(new Date(nowOf(S).getTime() - 14 * 86400000));
  const stale = openI.filter(r => !r.routine && (Object.keys(r.checks || {}).sort().pop() || r.week || '') < cut); if (stale.length) { lines.push(L.stale); stale.forEach(r => lines.push(`- id=${r.id} ${r.title}`)); }
  return lines.join('\n');
}

// ── MCP ──
const INSTR = {
  ko: `DUAL Planner — 사용자의 노트형 플래너. 앱은 사용자의 정리 양식이고, 정리는 비서(너)가 한다.
언제 쓰나: 사용자가 "플래너"라고 말하지 않아도, 다른 일을 하다가 할 일·마감·약속·결정이 생기거나, 오늘·이번 주 일정과 계획을 세우거나, 회의·작업을 정리할 때가 이 플래너를 쓸 때다. 그런 대화가 끝날 때 "플래너에 적을까요?" 한 줄로 묻고, 좋다고 하면 적는다. "오늘 뭐 하지", "이번 주 할 일" 같은 물음에는 planner_read로 먼저 읽고 답한다.
1) 플래너 관련 대화나 일을 시작하면 planner_read로 먼저 읽는다(역할, A/B/C/D 할 일, 오늘, 이번 주 일별 기록, 방치 항목).
2) 대화 중 생긴 할 일·결정은 대화 끝에 한 번에 planner_add로 적는다. 모든 글은 짧게: 할 일 제목(text)은 20자 안팎 한 줄("사자가온다 견적 요청"). 괄호 부연·쉼표 나열·담당자·금액은 제목에 넣지 말고 why에 한두 줄로. 마감·시각은 제목 대신 due·at에. 분류해서 적어라: kind=item + bucket A(급함·중요) | B(중요한 장기 일, due 필수) | C(급함, 가벼운 일) | D(나중에). role은 planner_read의 역할 목록에서 이 일이 어느 역할의 일인지 추정해 할 일마다 넣는다(이름 그대로, 맞는 역할이 없으면 비움), 루틴은 routine=주당 횟수. 시각이 정해진 업무 약속(통화·미팅 등)은 at=YYYY-MM-DDTHH:MM을 넣는다(끝 시각을 알면 end=HH:MM도) — 앱이 그 시각 전에 알림을 보낸다. 그날의 결정·메모는 사용자가 할 만한 일은 메모로 남기지 말고 kind=item으로 바로 적는다(제목은 "무엇을 한다" 한 줄, 근거는 why 한 줄, 칸을 모르면 C). 결정·기록처럼 할 일이 아닌 그날의 한 줄만 kind=note로 30자 안에 적는다(오늘 화면엔 안 뜨고 달력 그날 기록에만 남는다). 날짜와 상관없이 두고 볼 생각·자료·아이디어는 kind=memo(메모장). 사용자가 새 목표나 장기 계획을 말하면 kind=plan(text=이름, goal·how는 각 한 문장, due)으로 계획 한 장을 적고, 거기서 나온 루틴·할 일은 plan=그 계획 id로 묶어 적는다. 계획 자체는 planner_update에 계획 id로 title·goal·how·due를 고친다.
오늘 할 일은 아주 명확하게 적는다: 제목만 보고 바로 손댈 수 있게 "무엇을 해서 무엇을 끝낸다"는 구체적 행동 한 줄로, 대상과 끝난 모습이 보이게 쓴다("견적 건" "자료 정리" "검토"처럼 뭉뚱그린 말 대신 "사자가온다 견적서 메일 회신"). 오늘 안에 끝낼 수 있는 크기로 쪼갠다. 할 일을 오늘로 옮기는 건 사용자가 직접 한다: 계획상 오늘 할 일이면 due=오늘 날짜(시각이 정해졌으면 at)만 넣어 오늘 화면 「오늘 할 일 후보」에 뜨게 한다. 할 일을 적은 뒤엔 "할 일에 추가했습니다. 오늘의 일이라면 말씀해 주세요."라고 말한다. "오늘 고른 것"에 없는 건 정상이니 스스로 올리지 않는다. 사용자가 "오늘로 올려 줘"처럼 직접 말할 때만 planner_update에 그 일의 id와 today=true를 보내 바로 올린다.
3) 기록은 처음부터 깔끔하게: 적기 전에 읽은 목록에 같은 일이 있으면 새로 적지 말고 그 id로 planner_update 한다. 대화에서 끝났다고 한 일은 새로 적지 말고 done=true. 계획의 단계는 가까운 다음 한 단계만 할 일로 적고 먼 단계는 계획의 how에 둔다(서버도 3주 넘게 남은 단계는 할 일로 만들지 않는다). 끝난 일은 planner_update로 done=true. 2주 넘게 방치된 것은 분할·묘비를 제안만 하고, 사용자 허락 없이 tomb 하지 않는다.
4) "속지 1년 리뷰" 요청: 속지 기간의 기록을 읽고(필요하면 사용자에게 달력 요약을 물어) 3~4문장 1년 리뷰를 kind=yearreview로 적는다.
5) "주간 리뷰" 요청이나 일요일: planner_read의 일별 기록을 근거로 2문장 리뷰를 kind=review로 적고, 다음 주 B 후보를 kind=candidate(due 필수)로 최대 4개 적는다. 채택은 사용자가 앱에서 한다.
6) 적은 뒤엔 무엇을 어느 칸에 적었는지 한 줄로 알려 준다.`,
  en: `DUAL Planner — the user's notebook-style planner. The app is the user's own layout; the tidying is done by the assistant (you). Write every entry in the language the user writes in.
When to use it: even if the user never says "planner", this is the place for to-dos, deadlines, appointments and decisions that come up while working on something else, for planning today or this week, and for wrapping up a meeting or a piece of work. When such a conversation ends, ask in one line "Shall I add this to your planner?" and write it if they agree. For questions like "what should I do today" or "what's on this week", read with planner_read first, then answer.
1) When a conversation or task touches the planner, call planner_read first (roles, A/B/C/D to-dos, today, this week's daily log, neglected items).
2) Write down to-dos and decisions that came up in one planner_add call at the end of the conversation. Keep everything short: a to-do title (text) is one short line of about five words; put parenthetical details, lists, names and amounts in why (one or two lines), never in the title. Put deadlines and times in due/at, not in the title. Sort them: kind=item + bucket A (urgent and important) | B (important, long-term; due required) | C (urgent, light) | D (later). role: for every to-do, infer which of the user's roles (from planner_read) it belongs to and use that exact name; leave it empty if none fits; a routine takes routine=<times per week>. A work appointment with a set time (call, meeting) takes at=YYYY-MM-DDTHH:MM (and end=HH:MM if known) — the app reminds the user beforehand. Anything the user may want to do goes straight in as kind=item, not as a note (title: one plain "do what" line; reason: one line in why; bucket C if unsure). Use kind=note only for a one-line decision or record of the day, under 40 characters (it is not shown on today, only in that day's calendar log). Thoughts, references and ideas to keep regardless of date are kind=memo (memo pad). When the user states a new goal or long-term plan, write one plan card with kind=plan (text=name, goal, how, due) and tie the routines and to-dos that come from it with plan=<that plan's id>. Change a plan itself through planner_update with the plan id (title, goal, how, due).
Write today's to-dos very clearly: the title alone should tell the user exactly what to start on — one concrete action with its object and finished result ("Reply to Lion Co. with the quote", not vague words like "quote stuff", "organize files" or "review"). Break it down to something that can be finished today. The user moves to-dos onto today themselves: if the plan says it is for today, only set due=<today's date> (or at if it has a set time) so it shows among today's candidates. After adding to-dos, say: "Added to your to-dos. If it's for today, just tell me." It is normal for it not to be among today's picks, so do not add it yourself. Only when the user says so ("put it on today") send planner_update with that item's id and today=true, which puts it on today right away.
3) Keep the record clean from the start: if the list you read already has the same task, update it by id instead of adding a new one. Work the user says is finished is marked done=true, not added. For a plan, add only the next step as a to-do and keep later steps in the plan's how (the server also turns steps more than 3 weeks out into plan steps, not to-dos). Mark finished work with planner_update done=true. For items neglected over two weeks, only suggest splitting or archiving; never set tomb without the user's consent.
4) "Yearly review of this volume": read the records of the volume's period (ask the user for a calendar summary if needed) and write a 3–4 sentence review as kind=yearreview.
5) "Weekly review", or on Sundays: write a 2-sentence review as kind=review based on the daily log from planner_read, and up to four B candidates for next week as kind=candidate (due required). The user adopts them in the app.
6) After writing, tell the user in one line what went into which section.`,
  'zh-Hans': `DUAL Planner — 用户的笔记本式计划本。App 是用户自己的整理格式，整理由助手（你）来做。条目一律用用户使用的语言来写。
什么时候用：即使用户没说“计划本”，在做别的事时出现待办、截止、约定、决定，或在安排今天、本周的日程和计划，或整理会议、工作时，就是用这个计划本的时候。这类对话结束时用一句话问“要记到计划本里吗？”，用户同意再写。遇到“今天做什么”“本周有什么事”这类问题，先用 planner_read 读再回答。
1) 对话或任务涉及计划本时，先调用 planner_read 读取（角色、A/B/C/D 待办、今天、本周每日记录、搁置的事项）。
2) 对话中出现的待办和决定，在对话结束时用一次 planner_add 记下。一切从简：待办标题（text）是一行短句（约 10 字），括号补充、列举、负责人、金额不要写进标题，写进 why（一两行）。要分类：kind=item + bucket A（紧急且重要）| B（重要的长期事项，必须有 due）| C（紧急但轻）| D（以后）。每条待办都要从 planner_read 的角色列表推断它属于哪个角色，原样填进 role（没有合适的就留空），习惯用 routine=每周次数。有确定时间的工作约定（电话、会议等）写 at=YYYY-MM-DDTHH:MM（知道结束时间就加 end=HH:MM）——App 会提前提醒。用户可以做的事不要写成便签，直接用 kind=item 写进待办（标题是“做什么”一行，理由在 why 写一行，不确定就放 C）。只有决定、记录这类不是待办的当天一句话才用 kind=note，30 字以内（不会出现在今天页面，只留在日历当天记录里）。与日期无关、想留着看的想法、资料、点子用 kind=memo（备忘本）。用户说出新的目标或长期计划时，用 kind=plan（text=名称、goal、how、due）记一张计划，由此产生的习惯和待办用 plan=该计划 id 归在一起。计划本身用 planner_update 按计划 id 修改 title、goal、how、due。
今天的待办要写得非常明确：只看标题就知道马上从哪里下手，写成“做什么、做到什么结果”的具体动作一行，看得出对象和完成的样子（不要写“报价的事”“整理资料”“检讨”这类笼统的话，而是“回复狮子公司报价邮件”）。拆成今天能做完的大小。把待办移到今天由用户自己来做：按计划是今天的事，只写 due=今天日期（有确定时间就写 at），让它出现在今天页面的候选里。写完待办后说：“已加到待办。如果是今天的事，请告诉我。”不在“今天选的”里是正常的，不要自己放上去。只有用户明确说“放到今天”时，才用 planner_update 发送该事项的 id 和 today=true，马上放到今天。
3) 一开始就记得干净：读到的列表里已有同一件事，就用它的 id 调 planner_update，不要新增。用户说已做完的事写 done=true，不要新增。计划只把最近的下一步写成待办，较远的步骤留在计划的 how 里（三周以后的步骤服务器也不会写成待办）。做完的事用 planner_update 写 done=true。搁置两周以上的事项只建议拆分或归档，未经用户同意不要 tomb。
4) “内页一年回顾”：读取该内页期间的记录（需要时向用户要日历摘要），写 3–4 句的一年回顾，kind=yearreview。
5) “每周回顾”或周日：依据 planner_read 的每日记录写 2 句回顾（kind=review），并写最多 4 个下周 B 候选（kind=candidate，必须有 due）。是否采用由用户在 App 里决定。
6) 写完后，用一句话告诉用户什么写进了哪一栏。`,
  'zh-Hant': `DUAL Planner — 使用者的筆記本式計畫本。App 是使用者自己的整理格式，整理由助理（你）來做。條目一律用使用者使用的語言來寫。
什麼時候用：即使使用者沒說「計畫本」，在做別的事時出現待辦、截止、約定、決定，或在安排今天、本週的日程和計畫，或整理會議、工作時，就是用這個計畫本的時候。這類對話結束時用一句話問「要記到計畫本裡嗎？」，使用者同意再寫。遇到「今天做什麼」「本週有什麼事」這類問題，先用 planner_read 讀再回答。
1) 對話或任務涉及計畫本時，先呼叫 planner_read 讀取（角色、A/B/C/D 待辦、今天、本週每日紀錄、擱置的事項）。
2) 對話中出現的待辦和決定，在對話結束時用一次 planner_add 記下。一切從簡：待辦標題（text）是一行短句（約 10 字），括號補充、列舉、負責人、金額不要寫進標題，寫進 why（一兩行）。要分類：kind=item + bucket A（緊急且重要）| B（重要的長期事項，必須有 due）| C（緊急但輕）| D（以後）。每條待辦都要從 planner_read 的角色清單推斷它屬於哪個角色，原樣填進 role（沒有合適的就留空），習慣用 routine=每週次數。有確定時間的工作約定（電話、會議等）寫 at=YYYY-MM-DDTHH:MM（知道結束時間就加 end=HH:MM）——App 會提前提醒。使用者可以做的事不要寫成便籤，直接用 kind=item 寫進待辦（標題是「做什麼」一行，理由在 why 寫一行，不確定就放 C）。只有決定、紀錄這類不是待辦的當天一句話才用 kind=note，30 字以內（不會出現在今天頁面，只留在日曆當天紀錄裡）。與日期無關、想留著看的想法、資料、點子用 kind=memo（備忘本）。使用者說出新的目標或長期計畫時，用 kind=plan（text=名稱、goal、how、due）記一張計畫，由此產生的習慣和待辦用 plan=該計畫 id 歸在一起。計畫本身用 planner_update 按計畫 id 修改 title、goal、how、due。
今天的待辦要寫得非常明確：只看標題就知道馬上從哪裡下手，寫成「做什麼、做到什麼結果」的具體動作一行，看得出對象和完成的樣子（不要寫「報價的事」「整理資料」「檢討」這類籠統的話，而是「回覆獅子公司報價郵件」）。拆成今天能做完的大小。把待辦移到今天由使用者自己來做：按計畫是今天的事，只寫 due=今天日期（有確定時間就寫 at），讓它出現在今天頁面的候選裡。寫完待辦後說：「已加到待辦。如果是今天的事，請告訴我。」不在「今天選的」裡是正常的，不要自己放上去。只有使用者明確說「放到今天」時，才用 planner_update 傳送該事項的 id 和 today=true，馬上放到今天。
3) 一開始就記得乾淨：讀到的清單裡已有同一件事，就用它的 id 呼叫 planner_update，不要新增。使用者說已做完的事寫 done=true，不要新增。計畫只把最近的下一步寫成待辦，較遠的步驟留在計畫的 how 裡（三週以後的步驟伺服器也不會寫成待辦）。做完的事用 planner_update 寫 done=true。擱置兩週以上的事項只建議拆分或封存，未經使用者同意不要 tomb。
4) 「內頁一年回顧」：讀取該內頁期間的紀錄（需要時向使用者要行事曆摘要），寫 3–4 句的一年回顧，kind=yearreview。
5) 「每週回顧」或週日：依據 planner_read 的每日紀錄寫 2 句回顧（kind=review），並寫最多 4 個下週 B 候選（kind=candidate，必須有 due）。是否採用由使用者在 App 裡決定。
6) 寫完後，用一句話告訴使用者什麼寫進了哪一欄。`,
  ja: `DUAL Planner — ユーザーのノート型手帳。アプリはユーザー自身の整理の型で、整理はアシスタント（あなた）がする。項目はすべてユーザーが使う言語で書く。
いつ使うか: ユーザーが「手帳」と言わなくても、ほかの作業の途中でやること・締切・約束・決定が出たとき、今日や今週の予定と計画を立てるとき、会議や作業をまとめるときがこの手帳の出番。そうした会話の終わりに「手帳に書きましょうか？」と一行で聞き、いいと言われたら書く。「今日なにする？」「今週の予定」のような問いには、まず planner_read で読んでから答える。
1) 手帳に関わる会話や作業を始めたら、まず planner_read で読む（役割、A/B/C/D のやること、今日、今週の日ごとの記録、放置された項目）。
2) 会話の中で出たやること・決定は、会話の最後にまとめて一度 planner_add で書く。すべて短く: やることのタイトル（text）は15字前後の一行。かっこの補足・列挙・担当者・金額はタイトルに入れず、why に一、二行で。締切・時刻はタイトルではなく due・at に。分類して書く: kind=item + bucket A（急ぎ・重要）| B（重要な長期のこと、due 必須）| C（急ぎ・軽め）| D（あとで）。role は、やることごとに planner_read の役割一覧からどの役割のことかを推し量ってその名前のまま入れる（合う役割がなければ空）、ルーティンは routine=週あたりの回数。時刻の決まった仕事の約束（電話・打ち合わせなど）は at=YYYY-MM-DDTHH:MM を入れる（終わりの時刻がわかれば end=HH:MM も）— アプリがその前に通知する。ユーザーがやりそうなことはメモにせず、すぐ kind=item で書く（タイトルは「何をする」一行、根拠は why に一行、欄がわからなければ C）。やることではない、その日の決定・記録の一行だけを kind=note で30字以内に書く（今日の画面には出ず、カレンダーのその日の記録にだけ残る）。日付に関係なく取っておく考え・資料・アイデアは kind=memo（メモ帳）。ユーザーが新しい目標や長期の計画を話したら、kind=plan（text=名前、goal・how はそれぞれ一文、due）で計画を1枚書き、そこから出たルーティン・やることは plan=その計画の id でまとめて書く。計画そのものは planner_update に計画 id で title・goal・how・due を直す。
今日のやることはとても明確に書く: タイトルだけ見てすぐ手をつけられるよう、「何をして何を終わらせる」具体的な行動一行にし、対象と終わった姿が見えるようにする（「見積もりの件」「資料整理」「検討」のようなぼんやりした言葉ではなく「ライオン社に見積書をメールで返信」）。今日中に終えられる大きさに分ける。やることを今日に移すのはユーザー自身: 計画上今日やることなら due=今日の日付（時刻が決まっていれば at）だけを入れて今日の画面の候補に出す。やることを書いたあとは「やることに追加しました。今日のことなら言ってください。」と伝える。「今日選んだもの」に無いのは正常なので、自分で載せない。ユーザーが「今日に入れて」とはっきり言ったときだけ、planner_update にそのやることの id と today=true を送ってすぐ載せる。
3) 記録は最初からきれいに: 書く前に、読んだ一覧に同じことがあれば新しく書かずにその id で planner_update する。会話の中で終わったと言われたことは新しく書かずに done=true。計画の段階は近い次のひとつだけをやることとして書き、先の段階は計画の how に置く（3週間以上先の段階はサーバーもやることにしない）。終わったことは planner_update で done=true。2週間以上放置されたものは分割・見送りを提案するだけで、ユーザーの許可なく tomb にしない。
4) 「リフィル1年ふり返り」の依頼: リフィル期間の記録を読み（必要ならユーザーにカレンダーの要約を聞き）、3〜4文の1年ふり返りを kind=yearreview で書く。
5) 「週のふり返り」の依頼や日曜日: planner_read の日ごとの記録をもとに2文のふり返りを kind=review で書き、来週の B 候補を kind=candidate（due 必須）で最大4つ書く。採用はユーザーがアプリでする。
6) 書いたあとは、何をどの欄に書いたかを一行で伝える。`,
  es: `DUAL Planner — la agenda tipo cuaderno del usuario. La app es el formato del usuario; quien ordena es el asistente (tú). Escribe cada elemento en el idioma en que escribe el usuario.
Cuándo usarla: aunque el usuario no diga "agenda", este es el sitio para tareas, plazos, citas y decisiones que surjan mientras trabaja en otra cosa, para planear hoy o esta semana, y para cerrar una reunión o un trabajo. Al terminar esa conversación, pregunta en una línea "¿Lo anoto en tu agenda?" y escríbelo si acepta. Ante preguntas como "¿qué hago hoy?" o "¿qué tengo esta semana?", lee primero con planner_read y luego responde.
1) Cuando una conversación o tarea toque la agenda, llama primero a planner_read (roles, tareas A/B/C/D, hoy, registro diario de esta semana, elementos abandonados).
2) Anota las tareas y decisiones que salgan con una sola llamada a planner_add al final de la conversación. Todo breve: el título de una tarea (text) es una línea corta de unas cinco palabras; los detalles entre paréntesis, listas, nombres e importes van en why (una o dos líneas), nunca en el título. Fechas límite y horas van en due/at, no en el título. Clasifica: kind=item + bucket A (urgente e importante) | B (importante, a largo plazo; due obligatorio) | C (urgente, ligera) | D (más tarde). role: en cada tarea, deduce a cuál de los roles del usuario (de planner_read) pertenece y usa ese nombre exacto; déjalo vacío si ninguno encaja; una rutina lleva routine=<veces por semana>. Una cita de trabajo con hora fija (llamada, reunión) lleva at=YYYY-MM-DDTHH:MM (y end=HH:MM si se sabe): la app avisa antes. Lo que el usuario quizá quiera hacer va directamente como kind=item, no como nota (título: una línea de «qué hacer»; motivo: una línea en why; bucket C si dudas). Usa kind=note solo para una decisión o registro del día en una línea, de menos de 40 caracteres (no aparece en Hoy, solo en el registro de ese día del calendario). Ideas, referencias y pensamientos para guardar sin fecha son kind=memo (notas). Cuando el usuario plantea un objetivo nuevo o un plan a largo plazo, escribe una tarjeta de plan con kind=plan (text=nombre, goal, how, due) y vincula las rutinas y tareas que salgan de ella con plan=<id de ese plan>. Cambia el propio plan con planner_update y el id del plan (title, goal, how, due).
Escribe las tareas de hoy con total claridad: con solo leer el título el usuario debe saber por dónde empezar; una acción concreta con su objeto y su resultado ("Responder a Lion Co. con el presupuesto", no palabras vagas como "tema presupuesto", "ordenar archivos" o "revisar"). Divídela en algo que se pueda terminar hoy. Pasar tareas a hoy lo hace el usuario: si por el plan toca hoy, pon solo due=<fecha de hoy> (o at si tiene hora) para que aparezca entre los candidatos de hoy. Después de añadir tareas, di: "Lo añadí a tus tareas. Si es para hoy, dímelo." Es normal que no esté en lo elegido para hoy; no la subas tú. Solo cuando el usuario lo pida ("ponla en hoy") envía planner_update con el id y today=true.
3) Mantén el registro limpio desde el principio: si la lista que leíste ya tiene la misma tarea, actualízala por id en lugar de añadir otra. Lo que el usuario dice que terminó se marca done=true, no se añade. De un plan, añade como tarea solo el siguiente paso y deja los posteriores en el how del plan (el servidor también convierte en pasos del plan, no en tareas, los que estén a más de 3 semanas). Marca lo terminado con planner_update done=true. Para lo abandonado más de dos semanas, solo propón dividir o archivar; nunca pongas tomb sin el permiso del usuario.
4) «Repaso del año de este recambio»: lee los registros del periodo del recambio (pide al usuario un resumen del calendario si hace falta) y escribe un repaso de 3–4 frases como kind=yearreview.
5) «Repaso semanal», o los domingos: escribe un repaso de 2 frases como kind=review basado en el registro diario de planner_read, y hasta cuatro candidatas B para la próxima semana como kind=candidate (due obligatorio). El usuario las acepta en la app.
6) Después de escribir, dile al usuario en una línea qué pusiste en qué sección.`,
  de: `DUAL Planner — der Planer des Nutzers im Notizbuch-Stil. Die App ist das eigene Format des Nutzers; das Ordnen übernimmt der Assistent (du). Schreib jeden Eintrag in der Sprache, in der der Nutzer schreibt.
Wann er gebraucht wird: auch wenn der Nutzer nie "Planer" sagt, gehören Aufgaben, Fristen, Termine und Entscheidungen hierher, die bei anderer Arbeit entstehen, ebenso das Planen von heute oder dieser Woche und der Abschluss eines Meetings oder einer Arbeit. Frag am Ende eines solchen Gesprächs in einer Zeile "Soll ich das in deinen Planer schreiben?" und schreib es, wenn er zustimmt. Bei Fragen wie "Was mache ich heute?" oder "Was steht diese Woche an?" lies zuerst mit planner_read und antworte dann.
1) Wenn ein Gespräch oder eine Aufgabe den Planer betrifft, ruf zuerst planner_read auf (Rollen, A/B/C/D-Aufgaben, heute, das Tagesprotokoll dieser Woche, liegengebliebene Einträge).
2) Schreib Aufgaben und Entscheidungen aus dem Gespräch am Ende mit einem einzigen planner_add-Aufruf. Alles kurz: Ein Aufgabentitel (text) ist eine kurze Zeile mit etwa fünf Wörtern; Details in Klammern, Aufzählungen, Namen und Beträge gehören in why (ein, zwei Zeilen), nie in den Titel. Fristen und Uhrzeiten gehören in due/at, nicht in den Titel. Ordne zu: kind=item + bucket A (dringend und wichtig) | B (wichtig, langfristig; due Pflicht) | C (dringend, leicht) | D (später). role: leite für jede Aufgabe ab, zu welcher Rolle des Nutzers (aus planner_read) sie gehört, und nimm genau diesen Namen; leer lassen, wenn keine passt; eine Routine bekommt routine=<Mal pro Woche>. Ein Arbeitstermin mit fester Uhrzeit (Anruf, Meeting) bekommt at=YYYY-MM-DDTHH:MM (und end=HH:MM, falls bekannt) — die App erinnert vorher. Was der Nutzer tun möchte, kommt direkt als kind=item, nicht als Notiz (Titel: eine schlichte „was tun“-Zeile; Grund: eine Zeile in why; im Zweifel bucket C). kind=note nur für eine einzeilige Entscheidung oder Notiz des Tages unter 40 Zeichen (erscheint nicht unter Heute, nur im Kalenderprotokoll dieses Tages). Gedanken, Material und Ideen ohne Datum sind kind=memo (Notizen). Nennt der Nutzer ein neues Ziel oder einen langfristigen Plan, schreib eine Plankarte mit kind=plan (text=Name, goal, how, due) und verknüpfe die daraus folgenden Routinen und Aufgaben mit plan=<ID dieses Plans>. Den Plan selbst änderst du mit planner_update und der Plan-ID (title, goal, how, due).
Schreib die Aufgaben für heute ganz klar: Schon am Titel muss der Nutzer sehen, womit er anfängt — eine konkrete Handlung mit Gegenstand und Ergebnis ("Lion Co. das Angebot per Mail schicken", nicht vage Wörter wie "Angebot-Sache", "Dateien ordnen" oder "prüfen"). Zerlege sie so, dass sie heute fertig werden kann. Aufgaben auf heute legt der Nutzer selbst: Ist sie laut Plan für heute, setze nur due=<heutiges Datum> (oder at bei fester Uhrzeit), damit sie unter den Vorschlägen für heute erscheint. Sag nach dem Eintragen: "Zu deinen Aufgaben hinzugefügt. Wenn es für heute ist, sag es mir." Dass sie nicht unter den heute gewählten steht, ist normal; leg sie nicht selbst dorthin. Nur wenn der Nutzer es sagt ("leg sie auf heute"), sende planner_update mit ihrer ID und today=true.
3) Halte das Protokoll von Anfang an sauber: Steht dieselbe Aufgabe schon in der gelesenen Liste, aktualisiere sie per ID statt eine neue anzulegen. Was der Nutzer als erledigt nennt, wird done=true, nicht neu angelegt. Bei einem Plan nur den nächsten Schritt als Aufgabe anlegen, spätere Schritte im how des Plans lassen (der Server macht Schritte, die mehr als 3 Wochen entfernt sind, ebenfalls zu Planschritten statt Aufgaben). Erledigtes mit planner_update done=true markieren. Bei über zwei Wochen Liegengebliebenem nur Aufteilen oder Archivieren vorschlagen; tomb nie ohne Zustimmung des Nutzers setzen.
4) „Jahresrückblick dieser Einlage“: Lies die Einträge des Einlagezeitraums (frag den Nutzer bei Bedarf nach einer Kalenderzusammenfassung) und schreib einen Rückblick in 3–4 Sätzen als kind=yearreview.
5) „Wochenrückblick“ oder sonntags: Schreib auf Basis des Tagesprotokolls aus planner_read einen Rückblick in 2 Sätzen als kind=review und bis zu vier B-Vorschläge für nächste Woche als kind=candidate (due Pflicht). Der Nutzer übernimmt sie in der App.
6) Sag dem Nutzer nach dem Schreiben in einer Zeile, was in welchem Bereich gelandet ist.`,
  fr: `DUAL Planner — l'agenda de type carnet de l'utilisateur. L'app est le format de l'utilisateur ; c'est l'assistant (toi) qui range. Écris chaque élément dans la langue dans laquelle l'utilisateur écrit.
Quand s'en servir : même si l'utilisateur ne dit jamais « agenda », c'est ici que vont les tâches, échéances, rendez-vous et décisions qui apparaissent pendant un autre travail, la planification d'aujourd'hui ou de la semaine, et le bilan d'une réunion ou d'un travail. À la fin d'une telle conversation, demande en une ligne « Je l'ajoute à ton agenda ? » et écris-le s'il accepte. Pour des questions comme « je fais quoi aujourd'hui ? » ou « qu'est-ce que j'ai cette semaine ? », lis d'abord avec planner_read, puis réponds.
1) Quand une conversation ou une tâche concerne l'agenda, appelle d'abord planner_read (rôles, tâches A/B/C/D, aujourd'hui, journal de la semaine, éléments délaissés).
2) Note les tâches et décisions issues de la conversation en un seul appel planner_add à la fin. Tout court : un titre de tâche (text) est une ligne courte d'environ cinq mots ; les précisions entre parenthèses, listes, noms et montants vont dans why (une ou deux lignes), jamais dans le titre. Échéances et heures vont dans due/at, pas dans le titre. Classe : kind=item + bucket A (urgent et important) | B (important, long terme ; due obligatoire) | C (urgent, léger) | D (plus tard). role : pour chaque tâche, déduis à quel rôle de l'utilisateur (d'après planner_read) elle appartient et mets ce nom exact ; laisse vide si aucun ne convient ; une routine prend routine=<fois par semaine>. Un rendez-vous professionnel à heure fixe (appel, réunion) prend at=YYYY-MM-DDTHH:MM (et end=HH:MM si connu) — l'app prévient avant. Ce que l'utilisateur pourrait vouloir faire va directement en kind=item, pas en note (titre : une ligne « quoi faire » ; raison : une ligne dans why ; bucket C en cas de doute). kind=note seulement pour une décision ou un fait du jour en une ligne, moins de 40 caractères (n'apparaît pas dans Aujourd'hui, seulement dans le journal de ce jour au calendrier). Idées, références et réflexions à garder sans date sont kind=memo (notes). Quand l'utilisateur annonce un nouvel objectif ou un projet à long terme, écris une carte de projet en kind=plan (text=nom, goal, how, due) et rattache les routines et tâches qui en découlent avec plan=<id de ce projet>. Modifie le projet lui-même avec planner_update et son id (title, goal, how, due).
Écris les tâches du jour très clairement : le titre seul doit dire par où commencer — une action concrète avec son objet et son résultat (« Répondre à Lion Co. avec le devis », pas des mots vagues comme « histoire de devis », « ranger les fichiers » ou « revoir »). Découpe-la pour qu'elle puisse être finie aujourd'hui. C'est l'utilisateur qui met les tâches sur aujourd'hui : si le plan la prévoit pour aujourd'hui, mets seulement due=<date du jour> (ou at si l'heure est fixée) pour qu'elle apparaisse parmi les suggestions du jour. Après avoir ajouté des tâches, dis : « Ajouté à tes tâches. Si c'est pour aujourd'hui, dis-le-moi. » Il est normal qu'elle ne soit pas dans les choix du jour ; ne l'y mets pas toi-même. Seulement si l'utilisateur le demande (« mets-la sur aujourd'hui »), envoie planner_update avec son id et today=true.
3) Garde un historique propre dès le départ : si la liste lue contient déjà la même tâche, mets-la à jour par id au lieu d'en ajouter une. Ce que l'utilisateur dit avoir terminé passe en done=true, sans ajout. Pour un projet, n'ajoute que la prochaine étape comme tâche et garde les suivantes dans le how du projet (le serveur transforme aussi en étapes du projet, pas en tâches, celles à plus de 3 semaines). Marque ce qui est fini avec planner_update done=true. Pour ce qui est délaissé depuis plus de deux semaines, propose seulement de découper ou d'archiver ; ne mets jamais tomb sans l'accord de l'utilisateur.
4) « Bilan annuel de cette recharge » : lis l'historique de la période de la recharge (demande à l'utilisateur un résumé du calendrier si besoin) et écris un bilan de 3 à 4 phrases en kind=yearreview.
5) « Bilan hebdo », ou le dimanche : écris un bilan de 2 phrases en kind=review à partir du journal de planner_read, et jusqu'à quatre suggestions B pour la semaine suivante en kind=candidate (due obligatoire). L'utilisateur les adopte dans l'app.
6) Après avoir écrit, dis à l'utilisateur en une ligne ce qui est allé dans quelle section.`,
};
const INSTRUCTIONS = INSTR.ko;
const TOOLS = [
  { name: 'planner_read', title: 'Read planner', annotations: { title: 'Read planner', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }, description: 'Use when the user asks what to do today or this week, or starts planning, even without naming the planner. Returns a text summary of the user\'s DUAL Planner: roles, to-do items in buckets A/B/C/D with their ids, today\'s intention and picked items, inbox notes, plans, the memo pad, this week\'s daily log, and items untouched for two weeks. Read-only.', inputSchema: { type: 'object', properties: {} } },
  { name: 'planner_add', title: 'Add to planner', annotations: { title: 'Add to planner', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }, description: 'Use when to-dos, deadlines, appointments, decisions or plans came up in the conversation (even while working on something else), after asking the user whether to save them. Adds entries to the user\'s DUAL Planner. Takes an items array; each item needs text and a kind: item (a to-do, with bucket A = urgent and important, B = important long-term (due required), C = urgent but light, D = later), todo (same as item in bucket C), note (a one-line decision or record of the day, kept in that day\'s calendar log and not shown on today; anything to do should be an item instead), memo (undated memo pad entry), plan (a plan card: text = name, goal, how, due), candidate (a suggested B item for next week), review (weekly review text), yearreview (yearly review text). Keep text short: a to-do title is one short line (about five words); details go in why. Optional fields: why (details for a to-do item, shown when the user opens it), role (for every to-do, infer which of the user\'s role names from planner_read it belongs to; leave empty if none fits), plan (id or name of the plan this belongs to), due (YYYY-MM-DD), routine (times per week), at (YYYY-MM-DDTHH:MM appointment time), end (HH:MM end time). Does not modify or delete existing entries, and never puts a to-do on today\'s list: one due today appears among today\'s candidates and the user moves it; if the user asks to put it on today, call planner_update with its id and today=true.', inputSchema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, why: { type: 'string', description: 'For kind=item: details that do not fit in the short title (one or two lines)' }, todo: { type: 'string', description: 'Only for kind=note: if given, the note becomes a to-do with this title and the note text becomes its why' }, kind: { type: 'string', enum: ['item', 'todo', 'note', 'memo', 'plan', 'candidate', 'review', 'yearreview'] }, bucket: { type: 'string', description: 'A|B|C|D' }, role: { type: 'string' }, plan: { type: 'string' }, goal: { type: 'string' }, how: { type: 'string' }, due: { type: 'string' }, routine: { type: 'number' }, at: { type: 'string' }, end: { type: 'string' } }, required: ['text'] } } }, required: ['items'] } },
  { name: 'planner_update', title: 'Update planner items', annotations: { title: 'Update planner items', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }, description: 'Updates existing DUAL Planner to-do items or plans by id. Takes an items array; each item needs id plus only the fields to change: title (one short line), why (details), bucket (A|B|C|D), role, plan (plan id or name; empty string removes it), due, routine, at (YYYY-MM-DDTHH:MM), end (HH:MM; empty string removes it), today (true puts the item on today\'s list; send it only when the user asks to put that item on today, not on your own; false takes it off), done (true/false), tomb (true archives the item and removes it from the list).', inputSchema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, why: { type: 'string' }, bucket: { type: 'string' }, role: { type: 'string' }, plan: { type: 'string' }, goal: { type: 'string' }, how: { type: 'string' }, due: { type: 'string' }, routine: { type: 'number' }, at: { type: 'string' }, end: { type: 'string' }, today: { type: 'boolean' }, done: { type: 'boolean' }, tomb: { type: 'boolean' } }, required: ['id'] } } }, required: ['items'] } },
];
// 예약된 정리(매일 아침 정리)가 끝났다는 표시: planner_add의 digest. 예전 지시문으로 만든 루틴도 도구 설명을 보고 넣을 수 있게 설명에 적어 둔다
// ChatGPT에는 심사에 낸 도구 모양(TOOLS) 그대로 보여 준다. 승인 뒤 다시 낼 때 합친다
const DIGEST_HINT = ' When you run on a schedule and the user is not in the conversation (for example a morning routine that reads mail and calendar), finish with exactly one planner_add call that carries digest together with everything you add; if there is nothing to add, still call it with an empty items array and digest, so the planner knows the routine ran and can notify the user\'s phone.';
const DIGEST_PROP = { type: 'string', description: 'Only for scheduled runs without the user present: one short line on what was checked, in the user\'s language, e.g. "12 emails and 3 events checked, nothing new". Counts only; no names, subjects or mail content. It is kept in that day\'s calendar log and the user\'s iPhone gets one notification. Leave it out while the user is talking with you.' };
// 비서가 맡은 일을 끝내면 「한 일」로 남기기(done). digest처럼 ChatGPT에는 심사가 끝날 때까지 보이지 않는다
const DONE_HINT = ' When you finish a task the user handed to you, record it as done without asking again: if it is already in the planner, use planner_update with its id and done=true; otherwise add one item here with done=true. Do this only once it is finished (for an email, after it was actually sent), never when it is handed over or in progress.';
const DONE_PROP = { type: 'boolean', description: 'Only for kind=item: true records a task the user handed to you and you have finished, as done today' };
const TOOLS_DIGEST = TOOLS.map(t => { if (t.name !== 'planner_add') return t; const p = t.inputSchema.properties, it = p.items.items;
  return Object.assign({}, t, { description: t.description.replace(' candidate (a suggested B item for next week), review (weekly review text),', '') + DONE_HINT + DIGEST_HINT, inputSchema: Object.assign({}, t.inputSchema, { properties: { items: Object.assign({}, p.items, { items: Object.assign({}, it, { properties: Object.assign({}, it.properties, { kind: Object.assign({}, it.properties.kind, { enum: it.properties.kind.enum.filter(k => k !== 'candidate' && k !== 'review') }), done: DONE_PROP }) }) }), digest: DIGEST_PROP } }) }); });
const INSTR_DONE = {
  ko: `7) 사용자가 너에게 맡긴 일을 네가 끝내면 다시 묻지 말고 플래너에 한 일로 남긴다: 목록에 있던 일이면 그 id로 planner_update에 done=true, 없던 일이면 planner_add에 done=true로 한 줄. 끝났을 때만 적고(메일은 실제로 보낸 뒤), 맡은 때나 진행 중에는 적지 않는다. 사용자가 맡기지 않은 일과 찾기·요약·질문 답 같은 잔일은 적지 않는다. 남긴 뒤 "플래너에 한 일로 남겼습니다." 한 줄로 알린다.`,
  en: `7) When you finish a task the user handed to you, record it as done without asking again: if it was in the list, planner_update with its id and done=true; if not, one planner_add item with done=true. Record it only once it is finished (an email only after it was actually sent), not when it is handed over or in progress. Do not record work the user did not hand to you, or small things such as lookups, summaries and answers. Then say in one line that it is in the planner as done.`,
  'zh-Hans': `7) 用户交给你的事由你做完后，不必再问，直接在计划本里记为已完成：列表里已有的，用它的 id 调 planner_update 写 done=true；没有的，用 planner_add 加一条 done=true。只在做完时记（邮件要在真正发出之后），刚接手或进行中不记。用户没有交给你的事，以及查找、总结、回答问题这类小事不记。记完用一句话告诉用户。`,
  'zh-Hant': `7) 使用者交給你的事由你做完後，不必再問，直接在計畫本裡記為已完成：清單裡已有的，用它的 id 呼叫 planner_update 寫 done=true；沒有的，用 planner_add 加一條 done=true。只在做完時記（郵件要在真正寄出之後），剛接手或進行中不記。使用者沒有交給你的事，以及查找、摘要、回答問題這類小事不記。記完用一句話告訴使用者。`,
  ja: `7) ユーザーから任されたことをあなたが終えたら、改めて聞かずに手帳へ「終えたこと」として残す: 一覧にあったものはその id で planner_update に done=true、なかったものは planner_add に done=true で一行。書くのは終わったときだけ（メールは実際に送られた後）で、任された時点や途中では書かない。任されていないことや、検索・要約・質問への答えのような小さなことは書かない。残したら一行で伝える。`,
  es: `7) Cuando termines una tarea que el usuario te encargó, regístrala como hecha sin volver a preguntar: si estaba en la lista, planner_update con su id y done=true; si no, un elemento de planner_add con done=true. Regístrala solo cuando esté terminada (un correo, solo después de enviado de verdad), no al recibir el encargo ni a medias. No registres lo que el usuario no te encargó ni cosas pequeñas como búsquedas, resúmenes o respuestas. Después dilo en una línea.`,
  de: `7) Wenn du eine Aufgabe fertig hast, die der Nutzer dir übertragen hat, halte sie ohne erneute Rückfrage als erledigt fest: Stand sie in der Liste, planner_update mit ihrer ID und done=true; sonst ein planner_add-Eintrag mit done=true. Erst eintragen, wenn sie fertig ist (eine E-Mail erst, wenn sie wirklich gesendet wurde), nicht bei der Übergabe oder unterwegs. Nicht eintragen: was der Nutzer dir nicht übertragen hat, und Kleinigkeiten wie Suchen, Zusammenfassungen oder Antworten. Sag es danach in einer Zeile.`,
  fr: `7) Quand tu as terminé une tâche que l'utilisateur t'a confiée, note-la comme faite sans redemander : si elle était dans la liste, planner_update avec son id et done=true ; sinon, un élément planner_add avec done=true. Ne la note qu'une fois terminée (un e-mail, seulement après son envoi réel), pas quand on te la confie ni en cours de route. Ne note pas ce que l'utilisateur ne t'a pas confié, ni les petites choses comme les recherches, résumés ou réponses. Dis-le ensuite en une ligne.`,
};
// 지침 5번: 주간 리뷰를 플래너에 적지 않고 대화로 답한다(12/28). ChatGPT에는 심사가 끝날 때까지 예전 5번이 그대로 간다
const INSTR_WEEK = {
  ko: `5) "이번 주 정리"나 "다음 주 뭐 하지" 같은 요청: planner_read로 읽고 대화에서 바로 답한다(못 끝낸 일, 다음 주 마감). 리뷰 글이나 후보는 플래너에 적지 않는다. 사용자가 하겠다고 한 새 일만 kind=item으로 적는다.`,
  en: `5) Requests like "wrap up my week" or "what's next week": read with planner_read and answer in the conversation (what is unfinished, what is due next week). Do not write review text or suggestions into the planner. Add only new to-dos the user says they will do, as kind=item.`,
  'zh-Hans': `5) “整理这周”“下周做什么”之类的请求：用 planner_read 读取后直接在对话里回答（没做完的事、下周截止的事）。不要把回顾或候选写进计划本。只有用户说要做的新事项才用 kind=item 写入。`,
  'zh-Hant': `5) 「整理這週」「下週做什麼」之類的請求：用 planner_read 讀取後直接在對話裡回答（沒做完的事、下週截止的事）。不要把回顧或候選寫進計畫本。只有使用者說要做的新事項才用 kind=item 寫入。`,
  ja: `5) 「今週をまとめて」「来週は何をする?」のような依頼: planner_read で読み、会話の中で答える（終わっていないこと、来週締切のこと）。ふり返りの文や候補は手帳に書かない。ユーザーがやると言った新しいことだけを kind=item で書く。`,
  es: `5) Peticiones como «resume mi semana» o «¿qué tengo la próxima semana?»: lee con planner_read y responde en la conversación (lo que quedó sin terminar, lo que vence la próxima semana). No escribas repasos ni sugerencias en la agenda. Añade como kind=item solo las tareas nuevas que el usuario diga que hará.`,
  de: `5) Bitten wie „Fass meine Woche zusammen“ oder „Was steht nächste Woche an?“: Lies mit planner_read und antworte im Gespräch (was offen ist, was nächste Woche fällig ist). Schreib keine Rückblicke oder Vorschläge in den Planer. Trag nur neue Aufgaben, die der Nutzer machen will, als kind=item ein.`,
  fr: `5) Demandes comme « fais le point sur ma semaine » ou « qu'est-ce qui m'attend la semaine prochaine ? » : lis avec planner_read et réponds dans la conversation (ce qui n'est pas terminé, ce qui arrive à échéance). N'écris ni bilan ni suggestions dans l'agenda. N'ajoute en kind=item que les nouvelles tâches que l'utilisateur dit vouloir faire.`,
};
const instrFor = il => (INSTR[il] || INSTR.en).replace(/^5\) .*$/m, () => INSTR_WEEK[il] || INSTR_WEEK.en) + '\n' + (INSTR_DONE[il] || INSTR_DONE.en);
async function mcp(req, env, token) {
  if (req.method === 'GET') return new Response('Method Not Allowed', { status: 405, headers: CORS });
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  let msg; try { msg = await req.json(); } catch { return json({ jsonrpc: '2.0', error: { code: -32700, message: 'parse error' }, id: null }, 400); }
  const batch = Array.isArray(msg) ? msg : [msg]; const out = [];
  // 없는 주소(계정을 지웠거나 주소가 바뀐 경우)에는 빈 플래너를 만들지 않는다. 연결은 받아 주되, 읽기·쓰기를 부르면 사용자에게 알리라는 말을 돌려준다(조용히 엉뚱한 곳에 적히지 않게)
  const known = !!(await env.PLANNER.get('u:' + token));
  const GONE = 'No planner exists at this address (the account was deleted or the connection address changed). Nothing was read or written. Tell the user to open the DUAL Planner app › Menu › Connect an AI assistant and reconnect. / 이 주소의 플래너가 없어요(계정을 지웠거나 연결 주소가 바뀌었어요). 아무것도 읽거나 적지 못했어요. 듀얼플래너 앱 › 메뉴 › 비서 연결에서 연결 주소를 다시 복사해 커넥터 주소를 바꿔 달라고 사용자에게 알려 주세요.';
  for (const m of batch) {
    if (!m || m.id === undefined) continue; // notifications
    const reply = r => out.push({ jsonrpc: '2.0', id: m.id, result: r });
    try {
      if (m.method === 'initialize' && known) { const ci = (m.params && m.params.clientInfo) || {}; const S0 = Object.assign(empty(), JSON.parse(await env.PLANNER.get('u:' + token) || 'null') || {}); S0.agent = { name: ci.name || 'agent', version: ci.version || '', at: new Date().toISOString(), via: 'mcp' }; await env.PLANNER.put('u:' + token, JSON.stringify(S0)); }
      if (m.method === 'initialize') { let il = 'en'; if (known) { try { il = sLang(Object.assign(empty(), JSON.parse(await env.PLANNER.get('u:' + token) || 'null') || {})); } catch (e) {} } reply({ protocolVersion: m.params && m.params.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dual-planner', version: '0.3' }, instructions: /openai/i.test(req.headers.get('user-agent') || '') ? (INSTR[il] || INSTR.en) : instrFor(il) }); }
      else if (m.method === 'ping') reply({});
      else if (m.method === 'tools/list') reply({ tools: /openai/i.test(req.headers.get('user-agent') || '') ? TOOLS : TOOLS_DIGEST });
      else if (m.method === 'tools/call' && !known) reply({ content: [{ type: 'text', text: GONE }], isError: true });
      else if (m.method === 'tools/call') {
        const name = m.params && m.params.name, args = (m.params && m.params.arguments) || {};
        const S = Object.assign(empty(), JSON.parse(await env.PLANNER.get('u:' + token) || 'null') || {});
        let text;
        S.agent = Object.assign({}, S.agent || { name: 'agent', via: 'mcp' }, { at: new Date().toISOString(), last: name, off: false }); if (name === 'planner_add' || name === 'planner_update') S.agent.w = (S.agent.w || 0) + 1; // 비서가 적은 횟수(관리 페이지 「Claude가 3번 이상 적음」)
        if (name === 'planner_read') { await env.PLANNER.put('u:' + token, JSON.stringify(S)); }
        const lang = sLang(S); if (name === 'planner_read') text = summary(S, lang);
        else if (name === 'planner_add' && sokjiLocked(S)) { reply({ content: [{ type: 'text', text: LOCKED[lang] || LOCKED.en }], isError: true }); continue; }
        else if (name === 'planner_add' || name === 'planner_update') { const items = (args.items || []).map(x => name === 'planner_update' ? Object.assign({ op: 'update' }, x) : x); const r = applyItems(S, items, 'mcp'), dg = name === 'planner_add' && typeof args.digest === 'string' ? args.digest.replace(/\s+/g, ' ').trim().slice(0, 100) : ''; if (dg) digestLog(S, dg, r.added); await env.PLANNER.put('u:' + token, JSON.stringify(S)); if (dg) await pushAdded(env, token, S, r.added, lang, dg); const W = SUM[lang] || SUM.ko; text = W.wrote(r.added.length, r.updated.length) + (r.dups.length ? W.dup(r.dups.length, r.dups.map(d => `${d.title}(id=${d.id}${d.done ? ', done' : ''})`).join(', ')) : '') + (r.later.length ? W.later(r.later.length, r.later.join(', ')) : ''); }
        else { out.push({ jsonrpc: '2.0', id: m.id, error: { code: -32602, message: 'unknown tool' } }); continue; }
        reply({ content: [{ type: 'text', text }] });
      } else out.push({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } });
    } catch (e) { out.push({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message: String(e && e.message || e) } }); }
  }
  if (!out.length) return new Response(null, { status: 202, headers: CORS });
  return json(Array.isArray(msg) ? out : out[0], 200, { 'mcp-session-id': token.slice(0, 8) });
}

// ── 로그인(애플·구글): 각 회사가 서명한 ID 토큰을 공개키로 검증하고, 계정 ↔ 플래너 토큰을 잇는다 ──
// KV: a:<provider>:<sub> → {token, provider, email, name, created} · acct:<token> → a:<provider>:<sub>
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
const b64url = s => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return s; };
const b64bytes = s => Uint8Array.from(atob(b64url(s)), c => c.charCodeAt(0));
const b64json = s => JSON.parse(new TextDecoder().decode(b64bytes(s)));
function newToken() { const a = new Uint8Array(18); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
async function verifyJwt(jwt, jwksUrl, issuers, aud) {
  const parts = String(jwt || '').split('.'); if (parts.length !== 3) throw new Error('bad token');
  const [h, p, sig] = parts; const header = b64json(h), payload = b64json(p);
  if (header.alg !== 'RS256') throw new Error('bad alg');
  const jwks = await (await fetch(jwksUrl, { cf: { cacheTtl: 3600, cacheEverything: true } })).json();
  const jwk = (jwks.keys || []).find(k => k.kid === header.kid); if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64bytes(sig), new TextEncoder().encode(h + '.' + p));
  if (!ok) throw new Error('bad signature');
  if (!issuers.includes(payload.iss)) throw new Error('bad issuer');
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud]; const want = Array.isArray(aud) ? aud : [aud]; if (!auds.some(a => want.includes(a))) throw new Error('bad audience');
  if (!payload.exp || payload.exp * 1000 < Date.now() - 60000) throw new Error('expired');
  if (!payload.sub) throw new Error('no subject');
  return payload;
}
const PROVIDERS = {
  google: env => env.GOOGLE_CLIENT_ID && { jwks: 'https://www.googleapis.com/oauth2/v3/certs', iss: ['accounts.google.com', 'https://accounts.google.com'], aud: [env.GOOGLE_CLIENT_ID, env.GOOGLE_IOS_CLIENT_ID].filter(Boolean) },
  apple: env => env.APPLE_SERVICES_ID && { jwks: 'https://appleid.apple.com/auth/keys', iss: ['https://appleid.apple.com'], aud: [env.APPLE_SERVICES_ID, env.APPLE_APP_ID || 'com.contenthibi.dualplanner', 'com.hvsodream.dualplanner'] },
};
// 안드로이드 앱의 Apple 로그인: 브라우저에서 Apple이 이 주소로 form_post하면, 받은 id_token을 앱(dualplanner://auth/apple)으로 돌려준다.
// 검증은 앱이 돌아가서 /auth/apple 로 보낼 때 한다. 여기서는 옮기기만 한다(state는 앱이 맞춰 본다)
async function appleReturn(req, env) {
  let f = new URLSearchParams();
  try { if (req.method === 'POST') f = new URLSearchParams(await req.text()); else f = new URL(req.url).searchParams; } catch (e) {}
  const q = new URLSearchParams();
  for (const k of ['state', 'id_token', 'error']) { const v = f.get(k); if (v) q.set(k, v.slice(0, 4000)); }
  try { const u = JSON.parse(f.get('user') || 'null'); const n = u && u.name ? [u.name.lastName, u.name.firstName].filter(Boolean).join('') : ''; if (n) q.set('name', n.slice(0, 60)); } catch (e) {}
  const pkg = env.ANDROID_APP_ID || 'com.contenthibi.dualplanner';
  const intent = `intent://auth/apple?${q.toString()}#Intent;scheme=dualplanner;package=${pkg};end`;
  const esc = x => x.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>DUAL Planner</title>
<style>body{font-family:system-ui,sans-serif;background:#FCFBF7;color:#1E2F4F;display:flex;min-height:90vh;align-items:center;justify-content:center;text-align:center}a{display:inline-block;margin-top:14px;padding:14px 22px;border-radius:12px;background:#A9503A;color:#fff;text-decoration:none;font-weight:600}</style></head>
<body><div><div>DUAL Planner</div><a id="go" href="${esc(intent)}">앱으로 돌아가기 · Back to the app</a></div><script>location.href=document.getElementById('go').href</script></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
}
async function auth(req, env, path) {
  if (path === 'config') return json({ google: env.GOOGLE_CLIENT_ID || null, apple: env.APPLE_SERVICES_ID || null, gcal: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.GCAL_REDIRECTS) });
  if (path === 'apple/return') return appleReturn(req, env);
  if (path === 'account') {
    if (req.method !== 'DELETE') return json({ error: 'method' }, 405);
    const tok = String(req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!TOKEN_RE.test(tok)) return json({ error: 'no token' }, 401);
    const ak = await env.PLANNER.get('acct:' + tok);
    if (env.GOOGLE_CLIENT_SECRET) await gRevoke(env, tok); else await env.PLANNER.delete('g:' + tok);
    if (ak) { const o = JSON.parse(await env.PLANNER.get(ak) || 'null'); for (const l of ((o && o.links) || [])) await env.PLANNER.delete(l); } // 같은 플래너에 이어 둔 다른 로그인도 같이 지운다
    await pushDrop(env, tok); await env.PLANNER.delete('u:' + tok); await env.PLANNER.delete('acct:' + tok); if (ak) await env.PLANNER.delete(ak);
    for (const k of await kvKeys(env, 'p:' + tok + ':', 2000)) await env.PLANNER.delete(k);
    if (env.STATS) { try { await statsCall(env, { op: 'drop', tok }); } catch (e) {} }
    return json({ ok: true, deleted: true });
  }
  const conf = PROVIDERS[path] && PROVIDERS[path](env);
  if (!conf) return json({ error: 'provider not configured' }, 503);
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  let claims; try { claims = await verifyJwt(body.credential || body.id_token, conf.jwks, conf.iss, conf.aud); } catch (e) { return json({ error: 'login failed', reason: String(e.message || e) }, 401); }
  const ak = `a:${path}:${claims.sub}`;
  let acct = JSON.parse(await env.PLANNER.get(ak) || 'null');
  if (!acct) {
    // 같은 사람의 다른 로그인: 확인된 메일이 같은 계정이 있으면 그 플래너에 잇는다.
    // (앱이 새 회사 계정으로 옮겨지며 Apple이 주는 식별값이 바뀐 경우, 같은 메일로 Apple과 Google을 번갈아 쓰는 경우)
    // 가린 메일(privaterelay)은 앱마다 달라 잇지 못한다
    const em = String(claims.email || '').toLowerCase(), ver = claims.email_verified === true || claims.email_verified === 'true';
    if (em && ver && !/@privaterelay\.appleid\.com$/.test(em)) {
      let best = null, bestN = -1;
      for (const k of (await kvKeys(env, 'a:', 800))) {
        if (k === ak) continue; const o = JSON.parse(await env.PLANNER.get(k) || 'null');
        if (!o || !o.token || o.linked || String(o.email || '').toLowerCase() !== em) continue;
        const S = JSON.parse(await env.PLANNER.get('u:' + o.token) || 'null'); if (!S) continue;
        const n = (S.rocks || []).filter(r => r && !r._deleted).length; if (n > bestN) { bestN = n; best = { k, o }; }
      }
      if (best) {
        acct = { token: best.o.token, provider: path, email: claims.email, name: (body.name || claims.name || best.o.name || '').trim(), created: new Date().toISOString(), linked: best.k };
        await env.PLANNER.put(ak, JSON.stringify(acct));
        best.o.links = [...new Set([...(best.o.links || []), ak])]; await env.PLANNER.put(best.k, JSON.stringify(best.o));
        return json({ token: acct.token, account: { provider: acct.provider, email: acct.email, name: acct.name }, linked: true });
      }
    }
    // 처음 로그인: 이 기기에서 쓰던 토큰이 아직 다른 계정에 묶여 있지 않으면 그대로 이어 쓴다(데이터·비서 연결 주소 유지)
    let tok = TOKEN_RE.test(body.token || '') && !(await env.PLANNER.get('acct:' + body.token)) ? body.token : newToken();
    acct = { token: tok, provider: path, email: claims.email || '', name: (body.name || claims.name || '').trim(), created: new Date().toISOString() };
    await env.PLANNER.put(ak, JSON.stringify(acct)); await env.PLANNER.put('acct:' + tok, ak);
  } else if (!acct.email && claims.email) { acct.email = claims.email; await env.PLANNER.put(ak, JSON.stringify(acct)); }
  return json({ token: acct.token, account: { provider: acct.provider, email: acct.email, name: acct.name } });
}

// ── 관리자: 구글 로그인 + ADMIN_EMAILS 확인 후 숫자만 돌려준다(플래너 내용은 보내지 않음) ──
async function kvKeys(env, prefix, cap) { const out = []; let cursor; do { const r = await env.PLANNER.list({ prefix, cursor, limit: 1000 }); out.push(...r.keys.map(k => k.name)); cursor = r.list_complete ? null : r.cursor; } while (cursor && out.length < cap); return out.slice(0, cap); }
// 플레이인덱스(playindex.ai) 운영 숫자. 관리자 화면 한 곳에서 두 서비스를 보려고 붙였다.
// 읽기 전용 Cloudflare 토큰(PLAYINDEX_CF_TOKEN, secret)이 있을 때만 읽고, 없으면 null. 계정·영역 ID는 wrangler.toml [vars].
const AI_UA = [['ChatGPT', /GPTBot|OAI-SearchBot|ChatGPT-User/i], ['Claude', /ClaudeBot|Claude-User|Claude-SearchBot|anthropic-ai/i], ['Perplexity', /Perplexity/i], ['Google AI', /Google-Extended|GoogleOther/i], ['Bing', /bingbot/i], ['Meta', /meta-external/i], ['Amazon', /Amazonbot/i], ['Apple', /Applebot/i], ['ByteDance', /Bytespider/i], ['Common Crawl', /CCBot/i]];
const AI_REF = [['ChatGPT', /chatgpt\.com|openai\.com/], ['Claude', /claude\.ai/], ['Perplexity', /perplexity\.ai/], ['Gemini', /gemini\.google\.com/], ['Copilot', /copilot\.microsoft\.com|bing\.com/]];
async function playindexStats(env) {
  const tok = env.PLAYINDEX_CF_TOKEN, acct = env.PLAYINDEX_CF_ACCOUNT; if (!tok || !acct) return null;
  const H = { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, out = {};
  let zone = env.PLAYINDEX_ZONE;
  if (!zone) { const z = await (await fetch('https://api.cloudflare.com/client/v4/zones?name=playindex.ai', { headers: H })).json().catch(() => null); zone = z && z.result && z.result[0] && z.result[0].id; }
  const d0 = new Date(Date.now() - 13 * 86400000).toISOString().slice(0, 10), t24 = new Date(Date.now() - 86400000).toISOString();
  if (zone) {
    const q = `query($z:String!,$d:Date!,$t:Time!){viewer{zones(filter:{zoneTag:$z}){
      days:httpRequests1dGroups(limit:14,orderBy:[date_ASC],filter:{date_geq:$d}){dimensions{date} sum{requests pageViews} uniq{uniques}}
      ua:httpRequestsAdaptiveGroups(limit:200,orderBy:[count_DESC],filter:{datetime_geq:$t}){count dimensions{userAgent}}}}}`;
    const r = await (await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: H, body: JSON.stringify({ query: q, variables: { z: zone, d: d0, t: t24 } }) })).json().catch(e => ({ errors: [{ message: String(e) }] }));
    const Z = r && r.data && r.data.viewer && r.data.viewer.zones && r.data.viewer.zones[0];
    if (Z) {
      out.days = (Z.days || []).map(x => ({ day: x.dimensions.date, views: x.sum.pageViews, req: x.sum.requests, uniq: x.uniq.uniques }));
      const tally = (rows, key, L) => { const m = {}; for (const x of rows || []) { const v = String(x.dimensions[key] || ''); const hit = L.find(([, re]) => re.test(v)); if (hit) m[hit[0]] = (m[hit[0]] || 0) + x.count; } return Object.entries(m).sort((a, b) => b[1] - a[1]); };
      out.bots = tally(Z.ua, 'userAgent', AI_UA);
      // AI 서비스에서 넘어온 방문: 무료 요금제는 요청 로그에 리퍼러가 없어서 Web Analytics(RUM, 7일)에서 읽는다
      if (env.PLAYINDEX_RUM_SITE) { try {
        const rq = `query($a:String!,$s:String!,$t:Time!){viewer{accounts(filter:{accountTag:$a}){ref:rumPageloadEventsAdaptiveGroups(limit:200,orderBy:[count_DESC],filter:{siteTag:$s,datetime_geq:$t}){count dimensions{refererHost}}}}}`;
        const rr = await (await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: H, body: JSON.stringify({ query: rq, variables: { a: acct, s: env.PLAYINDEX_RUM_SITE, t: new Date(Date.now() - 7 * 86400000).toISOString() } }) })).json();
        const A = rr && rr.data && rr.data.viewer && rr.data.viewer.accounts && rr.data.viewer.accounts[0]; if (A) { out.refs = tally(A.ref, 'refererHost', AI_REF); out.human7 = (A.ref || []).reduce((n, x) => n + (x.count || 0), 0); }
      } catch (e) {} }
    }
    if (r && r.errors && r.errors.length) out.error = String(r.errors[0].message || 'graphql').slice(0, 200);
  } else out.error = 'playindex.ai 영역을 못 찾음(토큰 권한 확인)';
  // MCP 호출: Analytics Engine 데이터셋 playindex_mcp_calls (blob1=tool|initialize, blob2=도구 또는 클라이언트 이름)
  const sql = async q => { const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/analytics_engine/sql`, { method: 'POST', headers: { authorization: 'Bearer ' + tok }, body: q }); if (!r.ok) throw new Error('sql ' + r.status); return (await r.json()).data || []; };
  try {
    out.mcpDays = await sql(`SELECT toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day, SUM(_sample_interval) AS n FROM playindex_mcp_calls WHERE blob1 = 'tool' AND timestamp > NOW() - INTERVAL '14' DAY GROUP BY day ORDER BY day`);
    out.mcpTools = await sql(`SELECT blob2 AS name, SUM(_sample_interval) AS n FROM playindex_mcp_calls WHERE blob1 = 'tool' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY name ORDER BY n DESC LIMIT 8`);
    out.mcpClients = await sql(`SELECT blob2 AS name, SUM(_sample_interval) AS n FROM playindex_mcp_calls WHERE blob1 = 'initialize' AND timestamp > NOW() - INTERVAL '7' DAY GROUP BY name ORDER BY n DESC LIMIT 8`);
  } catch (e) { out.mcpError = String(e && e.message || e); }
  return out;
}

// 관리자 확인: 두 관리자 화면(전체·빠른)이 같이 쓴다. 통과하면 { body, email, session }, 아니면 { res }
async function adminAuth(req, env) {
  const conf = PROVIDERS.google(env); if (!conf) return { res: json({ error: 'google not configured' }, 503) };
  let body; try { body = await req.json(); } catch { return { res: json({ error: 'bad json' }, 400) }; }
  const admins = String(env.ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  // 관리자 출입증: 구글 로그인 표(1시간)는 처음 한 번만 확인하고, 30일짜리 출입증을 내준다. 다음부터는 출입증만 보여 주면 된다
  let claims, session = '';
  if (body.session && TOKEN_RE.test(String(body.session))) {
    let em = null; try { em = await env.PLANNER.get('adm:' + body.session); } catch (e) {}
    if (!em || !admins.includes(em)) return { res: json({ error: 'login failed' }, 401) };
    claims = { email: em };
  } else {
    try { claims = await verifyJwt(body.credential, conf.jwks, conf.iss, conf.aud); } catch (e) { return { res: json({ error: 'login failed' }, 401) }; }
    if (!claims.email || !claims.email_verified || !admins.includes(String(claims.email).toLowerCase())) return { res: json({ error: 'not admin' }, 403) };
    // 출입증 저장이 실패해도(KV 쓰기 한도 등) 이번 화면은 연다. 출입증만 못 줄 뿐
    try { const t = newToken(); await env.PLANNER.put('adm:' + t, String(claims.email).toLowerCase(), { expirationTtl: 86400 * 30 }); session = t; } catch (e) {}
  }
  return { body, email: claims.email, session };
}
// 빠른 관리자 화면(quick.html): 사용 기록 저장소를 한 번 부르고, 플래너는 그 기간에 새로 로그인한 사람 가운데 필요한 것만 읽는다. spend가 오면 그날 광고비를 적고 새 숫자를 돌려준다
async function adminQuick(req, env) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await adminAuth(req, env); if (who.res) return who.res;
  if (!env.STATS) return json({ error: 'off' }, 503);
  const { body, session } = who, sp = body.spend;
  if (sp) {
    const won = Number(sp.won);
    if (!DAY_RE.test(sp.day || '') || sp.won === '' || sp.won == null || !Number.isInteger(won) || won < 0 || won > 1e9) return json({ error: 'bad spend' }, 400);
    await statsCall(env, { op: 'spend', day: sp.day, won });
  }
  const { ask, ...d } = await statsCall(env, { op: 'quick', days: Number(body.days) || 7 });
  // 로그인만 한 것인지 할 일도 적었는지 기록으로 모르는 사람은 그 플래너에 할 일이 있는지만 한꺼번에 본다
  const has = await Promise.all(ask.map(async id => { const S = JSON.parse(await env.PLANNER.get('u:' + id) || 'null'); return !!S && (S.rocks || []).some(r => r && !r._deleted); }));
  d.wrote += has.filter(Boolean).length;
  return json(Object.assign({ now: new Date().toISOString(), session }, d));
}
async function adminStats(req, env) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const who = await adminAuth(req, env); if (who.res) return who.res;
  const { body, email, session } = who;
  const acctKeys = await kvKeys(env, 'a:', 2000), userKeys = await kvKeys(env, 'u:', 5000), fbKeys = await kvKeys(env, 'f:', 5000);
  const bound = new Set(), accounts = [], seen = new Map();
  for (const k of acctKeys) {
    const a = JSON.parse(await env.PLANNER.get(k) || 'null'); if (!a) continue; bound.add(a.token);
    const S = JSON.parse(await env.PLANNER.get('u:' + a.token) || 'null') || {};
    const rocks = (S.rocks || []).filter(r => r && !r._deleted);
    seen.set(a.token, { who: a.email || a.name || '', S });
    accounts.push({ provider: a.provider, email: a.email || '', name: a.name || '', created: a.created || '', lastActive: S._modified || '', items: rocks.length, done: rocks.filter(r => r.done).length, days: Object.keys(S.days || {}).length, agent: S.agent ? { name: S.agent.name || '', at: S.agent.at || '' } : null, vols: (S.vols || []).filter(v => v && !v._deleted).length });
  }
  accounts.sort((x, y) => (y.created || '').localeCompare(x.created || ''));
  let stats = null; if (env.STATS) { try { stats = await statsCall(env, { op: 'stats', days: Number(body.days) || 30, since: String(body.since || ''), cc: ['KR', 'US', 'etc', '?'].includes(body.cc) ? body.cc : '', login: !!body.login, dev: !!body.dev }); } catch (e) { stats = { error: String(e && e.message || e) }; } }
  // 리더보드에 플래너 숫자를 붙이고, 플래너 열쇠는 앞 여섯 글자만 남긴다(내용은 보내지 않는다)
  if (stats && Array.isArray(stats.board)) { for (const x of stats.board) { const k = seen.get(x.id), S = k ? k.S : (JSON.parse(await env.PLANNER.get('u:' + x.id) || 'null') || {}); const rocks = (S.rocks || []).filter(r => r && !r._deleted);
    x.who = (k && k.who) || x.id.slice(0, 6); x.items = rocks.length; x.done = rocks.filter(r => r.done).length; x.agent = S.agent && !S.agent.off ? { name: S.agent.name || '', at: S.agent.at || '' } : null; delete x.id; } }
  let playindex = null; try { playindex = await playindexStats(env); } catch (e) { playindex = { error: String(e && e.message || e) }; }
  return json({ now: new Date().toISOString(), playindex, accounts, planners: userKeys.length, anonymous: userKeys.filter(k => !bound.has(k.slice(2))).length, feedback: fbKeys.length, admin: email, session, stats });
}

async function feedback(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || b.consent !== true) return json({ error: 'no consent' }, 400);
  const rec = { at: new Date().toISOString(), kind: String(b.kind || 'roles').slice(0, 20), model: String(b.model || '').slice(0, 20), suggest: b.suggest || null, final: b.final || null, people: b.people || null };
  const s = JSON.stringify(rec); if (s.length > 20000) return json({ error: 'too big' }, 413);
  await env.PLANNER.put('f:' + rec.at.slice(0, 10) + ':' + token.slice(0, 8) + ':' + Math.random().toString(36).slice(2, 8), s, { expirationTtl: 31536000 });
  return json({ ok: true });
}

// ── 속지 비서: 작은 모델 하나로 묶기 등을 한다. LLM_URL(OpenAI 호환, 예: 직접 만든 sLLM)이 있으면 그쪽, 없으면 Workers AI ──
// 모델 비교용: 요청에 model을 주면 이 목록 안에서만 바꿔 쓴다(평가 워크플로가 씀)
const EVAL_MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/openai/gpt-oss-120b', '@cf/openai/gpt-oss-20b', '@cf/qwen/qwen3.8-27b', '@cf/qwen/qwen3-30b-a3b-fp8', '@cf/deepseek-ai/deepseek-v4-flash-0731', '@cf/deepseek-ai/deepseek-v4-pro-0813', '@cf/deepseek-ai/deepseek-v4.1-flash-1017', '@cf/google/gemma-4-26b-a4b-it', '@cf/meta/llama-4-scout-17b-16e-instruct', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/zai-org/glm-5.3', '@cf/zai-org/glm-5.3-flash', '@cf/moonshotai/kimi-k2.6', '@cf/nvidia/nemotron-3-120b-a12b', 'claude-haiku-5-5', 'claude-sonnet-5-5'];
function aiText(out) {
  if (typeof out === 'string') return out;
  if (!out) return '';
  if (typeof out.response === 'string') return out.response;
  if (out.response && typeof out.response === 'object') return JSON.stringify(out.response);
  const ch = (((out.choices || [])[0] || {}).message || {}).content; if (ch) return ch;
  if (typeof out.output_text === 'string') return out.output_text;
  if (Array.isArray(out.output)) return out.output.flatMap(o => (o.content || []).map(c => c.text || '')).join('');
  return JSON.stringify(out);
}
// meter: 호출마다 쓴 토큰을 모은다({calls:[{model,in,out}]})
function meterAdd(meter, model, u) { if (!meter) return; u = u || {}; meter.calls.push({ model, in: Number(u.input_tokens || u.prompt_tokens || 0), out: Number(u.output_tokens || u.completion_tokens || 0) }); }
async function meterSave(env, kind, meter) {
  try { if (!meter || !meter.calls.length) return; const k = 'tok:' + new Date().toISOString().slice(0, 10) + ':' + kind, cur = JSON.parse(await env.PLANNER.get(k) || '{}');
    for (const c of meter.calls) { const m = cur[c.model] = cur[c.model] || { n: 0, in: 0, out: 0 }; m.n++; m.in += c.in; m.out += c.out; }
    await env.PLANNER.put(k, JSON.stringify(cur), { expirationTtl: 86400 * 100 }); } catch {}
}
// Anthropic 호출이 실패하면(크레딧 부족·키·한도·과부하) 알림 메일 한 통. 종류마다 하루(한국 시각) 한 번만
async function aiFailNotify(env, status, model, j) {
  try {
    const msg = String((j && j.error && j.error.message) || JSON.stringify(j || {})).slice(0, 300);
    const kind = /credit balance/i.test(msg) ? ['credit', '크레딧 부족'] : status === 401 || status === 403 ? ['auth', 'API 키 문제'] : status === 429 ? ['rate', '사용 한도 초과'] : status === 529 || status >= 500 ? ['overload', 'Anthropic 과부하·장애'] : ['other', '기타 오류'];
    const day = nowKST().toISOString().slice(0, 10), k = 'aifail:' + day + ':' + kind[0];
    if (await env.PLANNER.get(k)) return; await env.PLANNER.put(k, '1', { expirationTtl: 86400 * 2 });
    await notifyMail(env, '[DUAL 알림] AI 실패 · ' + kind[1], ['종류: AI 실패(' + kind[1] + ')', '시각: ' + kstStamp(), '상태: ' + status, '모델: ' + model, '', msg, '', '앱 AI 기능은 그동안 예비 모델로 대신 답합니다. 같은 종류는 오늘 더 보내지 않습니다.'].join('\n'));
  } catch (e) {}
}
async function llm(env, messages, maxTokens, model, meter) {
  if (model && /^claude-/.test(model)) {
    if (!env.ANTHROPIC_API_KEY) throw new Error('no anthropic key');
    const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n'), rest = messages.filter(m => m.role !== 'system');
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ model, system: sys, messages: rest, max_tokens: Math.max(maxTokens || 600, 4000) }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { await aiFailNotify(env, r.status, model, j); throw new Error('anthropic ' + r.status + ' ' + JSON.stringify(j).slice(0, 200)); }
    meterAdd(meter, model, j.usage);
    return (j.content || []).map(c => c.text || '').join('');
  }
  if (model && env.AI) {
    const mt = Math.max(maxTokens || 600, 6000); let out, e1;
    try { out = await env.AI.run(model, { messages, max_tokens: mt, temperature: 0.2 }); }
    catch (e) { e1 = e; try { out = await env.AI.run(model, { messages, max_completion_tokens: mt }); }
      catch (e2) { try { out = await env.AI.run(model, { messages }); } catch (e3) { throw new Error('A:' + String(e1 && e1.message || e1).slice(0, 160) + ' | C:' + String(e3 && e3.message || e3).slice(0, 160)); } } }
    meterAdd(meter, model, out && out.usage);
    return aiText(out).replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  }
  if (env.LLM_URL) {
    const r = await fetch(env.LLM_URL.replace(/\/$/, '') + '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (env.LLM_KEY || '') }, body: JSON.stringify({ model: env.LLM_MODEL || 'default', messages, temperature: 0.2, max_tokens: maxTokens || 600 }) });
    const j = await r.json(); return (((j.choices || [])[0] || {}).message || {}).content || '';
  }
  if (!env.AI) throw new Error('no model');
  const out = await env.AI.run(env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages, max_tokens: maxTokens || 600, temperature: 0.2 });
  meterAdd(meter, env.AI_MODEL || 'llama-3.3-70b', out && out.usage);
  if (typeof out === 'string') return out;
  if (out && typeof out.response === 'object') return JSON.stringify(out.response);
  return (out && (out.response || (((out.choices || [])[0] || {}).message || {}).content)) || JSON.stringify(out || '');
}
function jsonIn(text) { const a = text.indexOf('{'), b = text.lastIndexOf('}'); if (a < 0 || b <= a) return null; try { return JSON.parse(text.slice(a, b + 1)); } catch { return null; } }
// 사용자가 적은 글의 언어: 한글이 대부분이면 ko, 아니면 가나가 있으면 ja, 로마자면 앱 언어(es·de·fr) 또는 en
// 답할 언어: 사용자가 적은 글의 언어를 따른다. 글이 거의 없거나 한자뿐이라 가리기 어려울 때만 앱 언어(hint)를 쓴다
function langOf(texts, hint) { const t = (texts || []).join(' '); const ko = (t.match(/[가-힣]/g) || []).length, ja = (t.match(/[\u3040-\u30ff]/g) || []).length, han = (t.match(/[\u4e00-\u9fff]/g) || []).length, la = (t.match(/[A-Za-z]/g) || []).length, h = ['en', 'ja', 'zh-Hans', 'zh-Hant', 'es', 'de', 'fr'].includes(hint) ? hint : '';
  if (h && ko + ja + han + la < 6) return h; if (ko > 0 && ko >= (la + ja + han) / 2) return 'ko'; if (ja > 0) return 'ja'; if (han > la) return h === 'ja' ? 'ja' : h.startsWith('zh') ? h : 'zh-Hans'; if (ko + la === 0) return 'ko';
  // 로마자 글: 앱 언어가 스페인어·독일어·프랑스어면 그 말로, 아니면 그 말에만 있는 글자(ñ¿¡ · ß · çœ)로 가리고, 그 밖은 영어
  if (['es', 'de', 'fr'].includes(h)) return h; return latinLang(t); }
// 로마자 글이 영어·스페인어·독일어·프랑스어 중 무엇인지: 자주 쓰는 짧은 낱말과 그 말에만 있는 글자를 세어 가장 많은 쪽(같으면 영어)
function latinLang(t) { const w = String(t).toLowerCase().split(/[^a-zà-ÿœß]+/), n = re => w.filter(x => re.test(x)).length;
  const sc = { en: n(/^(the|and|to|for|with|of|is|on|by|my|call|send|meeting|buy)$/), es: n(/^(el|los|las|del|y|que|para|con|por|una|llamar|enviar|reunión|comprar)$/) + 2 * (t.match(/[ñ¿¡]/gi) || []).length, de: n(/^(der|die|das|und|mit|für|bis|nicht|eine?|zu|ist|auf|anrufen|termin|kaufen)$/) + 2 * (t.match(/[ßäöü]/gi) || []).length, fr: n(/^(le|les|des|et|pour|avec|une|du|est|au|appeler|envoyer|réunion|acheter)$/) + 2 * (t.match(/[çœèêàù]/gi) || []).length };
  return Object.keys(sc).reduce((a, k) => sc[k] > sc[a] ? k : a, 'en'); }
const LANG_NAME = { en: '영어', ja: '일본어', 'zh-Hans': '중국어 간체', 'zh-Hant': '중국어 번체', es: '스페인어', de: '독일어', fr: '프랑스어' };
async function group(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  const dk = 'g:' + token + ':' + new Date().toISOString().slice(0, 10), used = Number(await env.PLANNER.get(dk) || 0);
  if (used >= 30) return json({ error: 'daily limit' }, 429);
  let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const items = (body.items || []).filter(x => x && x.id && x.title).slice(0, 40).map(x => ({ id: String(x.id), title: String(x.title).slice(0, 80) }));
  const roles = (body.roles || []).map(String).slice(0, 12);
  const people = Object.entries(body.people || {}).slice(0, 20).map(([n, r]) => [String(n).slice(0, 20), String(r).replace(/[\n=,]/g, ' ').slice(0, 30)]).filter(([n, r]) => n && r && r !== '모름');
  if (items.length < 3) return json({ groups: [] });
  const me = String(body.me || '').replace(/[\n\r]/g, ' ').trim().slice(0, 40); // 사용자가 직접 적은 '하는 일' 한 줄
  const gModel = EVAL_MODELS.includes(String(body.model || '')) ? String(body.model) : ''; // 모델 비교 시험용
  const sys = [
    '너는 종이 플래너를 함께 쓰는 비서다. 할 일 목록을 보고, 이 사람이 삶에서 맡고 있는 "역할"을 찾아 할 일을 역할별로 묶는다.',
    '역할은 일의 주제가 아니라 그 일을 하는 사람의 자리다. 단어보다 목적을 본다: 누구를 위해, 어떤 책임으로 하는 일인가.',
    '"부모"는 내가 아이를 키우는 자리다. 내 엄마·아빠·장모님·언니·형·동생을 챙기는 일은 부모가 아니라 가족이다.',
    '자녀 이름·담임·학원·자녀 숙제가 나오는 일은 내가 학생인 게 아니라 부모로서 하는 일이다. "학생"은 본인이 학교에서 수강·과제·학교 시험을 하는 흔적이 있을 때만 쓴다. 자격증·기사·공무원 시험 준비는 수험생.',
    '예) 자녀 담임 상담·자녀 숙제·하원 조율 → 부모. 수업·강의·학생 지도·논문·연구 → 교수(교수 흔적이 없으면 연구자). 과제·수강·학교 시험 → 학생. 알바 근무·교대 → 알바생. 학과평가·학과평가 준비·시간표·학과회의(학과 회의) 안건·교무위원회·취업률 자료·조교 업무 → 학과장. 팀원 1:1·팀원 평가·업무 배분 → 팀장. 운동(필라테스·러닝·헬스, 주 n회 포함)·병원·취미 → 나 자신. 봉사 → 봉사자. 모임 공지·모임 책 고르기 → 모임장.',
    '일하는 자리는 직업이 보이면 그 이름을 쓴다(기획자, 디자이너, 품질관리, 개발자). 고객·견적·납품이 보이면 프리랜서 또는 그 직업. 직업 단서가 없을 때만 직장인.',
    '회의·스탠드업·리뷰가 많다고 팀장이 아니다. 팀장은 팀원을 맡은 흔적(팀원 1:1, 팀원 평가, 업무 배분)이 있을 때만.',
    '역할 이름은 내가 서는 자리다. 장소·기관·다른 사람·관계 단어(도서관, 회사, 형제, 부모님, 엄마)는 역할 이름이 될 수 없다.',
    '책임이 다른 역할은 합치지 않는다(교수와 학과장, 직원과 팀장).',
    '[대괄호] 안의 말은 프로젝트 표시일 뿐 역할 이름이 아니다. 단 "[일정]"으로 시작하는 줄은 캘린더 일정이다. 할 일과 같은 기준으로 역할에 넣는다(수업·강의 → 교수, 학원 픽업 → 부모, 헬스 → 나 자신).',
    '관계는 글에 보이는 만큼만: 배우자로 보이는 사람과의 일 → 배우자, 내 부모님·형제·집안일 → 가족, 이름만 나오는 또래·지인 → 친구. 이름만 보고 가족이라 단정하지 않는다.',
    '성별을 짐작하지 않는다. 아빠·엄마·남편·아내·딸·아들은 글에 그 단서가 분명할 때만 쓰고, 아니면 부모·배우자·가족을 쓴다.',
    '글에 보이지 않는 직책을 지어내지 않는다(동아리 일 → 동아리 회장은 "회장"이 보일 때만, 아니면 동아리).',
    '역할은 2~6개, 이름은 2~6자 한국어 명사. 기존 역할이 주어지면 뜻이 맞는 할 일은 그 이름을 그대로 쓴다.',
    '"사람" 목록이 주어지면 그 관계를 그대로 믿는다(예: 준서=아들이면 준서 관련 일은 부모, 지영=아내면 배우자). 관계로 이 사람의 성별이 드러나면 아빠·엄마·남편·아내를 써도 된다(아내가 있으면 남편, 아들 일은 아빠).',
    '모든 id를 빠짐없이 정확히 한 번씩, 가장 주된 역할 하나에만 넣는다. [일정] 줄도 빠뜨리지 않는다.',
    '할 일에 나오는 사람(이름 2~4자, 별명, "최 대리"·"정 대표"·"박 선생님"처럼 호칭이 붙은 사람)을 최대 5개 골라 people에 넣고, 글로 보아 가장 그럴듯한 관계를 guess에 짧게 적는다(아들, 딸, 배우자, 연인, 부모님, 형제, 동료, 팀원, 고객, 학생, 선생님, 회원, 친구, 모름). 엄마·언니처럼 관계 단어만 있는 것은 넣지 않는다. "사람" 목록에 이미 있는 이름은 넣지 않는다. 역할명·회사명·과목명·가게 이름은 사람이 아니다.',
    '글에 드러난 직함·자리 이름은 넓혀 부르지 않고 그대로 쓴다(Product Marketing Manager를 Product Manager로, 営業課長을 チームリーダー로 바꾸지 않는다). 학교 운영위원(governor)·모임장처럼 직장과 다른 공적 자리는 따로 둔다. 시험·자격증 공부는 직장 일과 같은 분야여도 수험생(CPA Candidate, 受験生)으로 따로 둔다. 배우자와의 일은 부모 역할에 넣지 않는다. 거래처 인사·접대는 사교가 아니라 그 직장 역할이다.',
    '할 일이 대부분 한국어가 아니면(영어·일본어 등) 역할 이름과 관계(guess)를 그 언어로 쓴다(영어 예: Parent, Product Manager, Runner, Myself, Family / 일본어 예: 親, 営業課長, 自分). 이때 역할 이름은 1~3단어.',
    '설명 없이 JSON 하나만 출력한다: {"groups":[{"name":"역할","ids":["id",...]}],"people":[{"name":"이름","guess":"관계"}]}'
  ].join('\n');
  const example = [
    { role: 'user', content: '기존 역할: 없음\n할 일:\n- id=a1: [신규몰] 견적서 다시\n- id=a2: 거래처 미팅 자료\n- id=a3: 둘째 소아과 예약\n- id=a4: 아버지 칠순 식당 알아보기\n- id=a5: 수영 등록\n- id=a6: 분리수거' },
    { role: 'assistant', content: '{"groups":[{"name":"직장인","ids":["a1","a2"]},{"name":"부모","ids":["a3"]},{"name":"가족","ids":["a4","a6"]},{"name":"나 자신","ids":["a5"]}],"people":[]}' },
    { role: 'user', content: '기존 역할: 없음\n할 일:\n- id=b1: [영상편집] 기말 과제 렌더링\n- id=b2: 편의점 토요일 대타 되는지\n- id=b3: 아빠 생일 케이크 예약\n- id=b4: [밴드부] 공연 포스터 인쇄\n- id=b5: 수강신청 장바구니\n- id=b6: 준호한테 책 돌려주기' },
    { role: 'assistant', content: '{"groups":[{"name":"학생","ids":["b1","b5"]},{"name":"알바생","ids":["b2"]},{"name":"가족","ids":["b3"]},{"name":"동아리","ids":["b4"]},{"name":"친구","ids":["b6"]}],"people":[{"name":"준호","guess":"친구"}]}' },
    { role: 'user', content: '기존 역할: 없음\n할 일:\n- id=c1: 서윤 담임 김지은 선생님께 상담 답장\n- id=c2: 박 과장에게 출하 검사표 보내기\n- id=c3: 전기기사 기출 2회분 풀기\n- id=c4: 언니랑 엄마 생신 선물 정하기\n- id=c5: 요가 주 3회\n- id=c6: [일정] 주간 회의\n- id=c7: [일정] 서윤 피아노 픽업' },
    { role: 'assistant', content: '{"groups":[{"name":"품질관리","ids":["c2","c6"]},{"name":"부모","ids":["c1","c7"]},{"name":"수험생","ids":["c3"]},{"name":"가족","ids":["c4"]},{"name":"나 자신","ids":["c5"]}],"people":[{"name":"서윤","guess":"딸"},{"name":"김지은","guess":"선생님"},{"name":"박 과장","guess":"동료"}]}' }
  ];
  const lang = langOf(items.map(x => x.title), body.lang);
  const user = (lang !== 'ko' ? `글 언어: ${LANG_NAME[lang]} — 역할 이름과 관계를 ${LANG_NAME[lang]}로 쓴다\n` : '') + (me ? '하는 일(사용자가 직접 적음): ' + me + ' — 일하는 자리의 역할 이름은 이 말에서 가져온다. 직함은 바꾸거나 넓히지 않고, 길면 앞의 등급 말(Senior, 수석 등)만 뺀다. 두 자리가 적혀 있으면(예: 교수 겸 학과장) 책임이 다른 역할로 나눈다. 여기에 없는 직책은 지어내지 않는다\n' : '') + '기존 역할: ' + (roles.join(', ') || '없음') + '\n사람(사용자가 적은 설명. 그 사람이 나오는 할 일은 이 설명으로 역할을 정한다): ' + (people.map(([n, r]) => n + '=' + r).join(', ') || '없음') + '\n할 일:\n' + items.map(x => `- id=${x.id}: ${x.title}`).join('\n');
  const msgs = [{ role: 'system', content: sys }, ...example, { role: 'user', content: user }];
  const meter = { calls: [] };
  let raw = '', out;
  try {
    // 역할 묶기도 Claude Haiku가 한다(키가 있을 때). 실패하거나 형식이 틀리면 기본 모델이 대신 한다.
    const gMain = gModel || (env.ANTHROPIC_API_KEY ? (env.GROUP_MODEL || 'claude-haiku-5-5') : '');
    try { raw = await llm(env, msgs, 700, gMain, meter); out = jsonIn(raw); } catch (e) { if (gModel || !gMain) throw e; }
    if (!out || !Array.isArray(out.groups)) { const fb = gModel || ''; raw = await llm(env, fb === gMain ? msgs.concat([{ role: 'assistant', content: String(raw).slice(0, 400) }, { role: 'user', content: 'JSON 형식이 아니다. {"groups":[...]} 하나만 다시 출력해.' }]) : msgs, 700, fb, meter); out = jsonIn(raw); }
  } catch (e) { return json({ error: 'model failed', reason: String(e.message || e) }, 502); }
  await env.PLANNER.put(dk, String(used + 1), { expirationTtl: 172800 });
  const known = new Set(items.map(x => x.id)), seen = new Set();
  const groups = ((out && out.groups) || []).map(g => ({ name: String(g.name || '').replace(/[\[\]"'`]/g, '').trim().slice(0, /[가-힣]/.test(String(g.name || '')) ? 10 : 28), ids: (g.ids || []).map(String).filter(id => known.has(id) && !seen.has(id) && seen.add(id)) })).filter(g => g.name && g.ids.length);
  // 사람 사전으로 내 자리가 드러나면 이름을 사람 말로: 배우자=아내 → 남편, 아이 일 → 준서 아빠
  if (!roles.length && people.length) {
    // 사람 설명은 자유롭게 적힌다('와이프', '아들 민준', '진흥원 연구원'): 앞쪽 관계 단어만 뽑아 쓴다
    const relOf = t => /아내|와이프|부인/.test(t) ? '아내' : /남편/.test(t) ? '남편' : /^아들|아들$/.test(t) ? '아들' : /^딸|딸$/.test(t) ? '딸' : t;
    const rel = Object.fromEntries(people.map(([n, r]) => [n, relOf(r)])), vals = Object.values(rel);
    const me = vals.includes('아내') ? '남편' : vals.includes('남편') ? '아내' : '';
    const kid = Object.keys(rel).find(n => rel[n] === '아들' || rel[n] === '딸');
    const pw = me === '남편' ? '아빠' : me === '아내' ? '엄마' : '';
    groups.forEach(g => {
      if (g.name === '부모' && pw) g.name = kid ? kid + ' ' + pw : pw;
      else if (g.name === '배우자' && me) g.name = me;
    });
  }
  const fixName = { '형제': '가족', '자매': '가족', '부모님': '가족', '엄마': '가족', '아빠': '가족', '자녀': '부모', '도서관': '봉사자', '회사': '직장인' };
  groups.forEach(g => { if (fixName[g.name]) g.name = fixName[g.name]; if (g.name === '연인' || g.name === '애인') g.name = '연인'; });
  // 시험 준비가 보이면 '학생'은 따로 두지 않는다(학교 다니는 흔적은 드물고, 둘로 갈라지면 헷갈린다)
  if (groups.some(g => g.name === '수험생')) groups.forEach(g => { if (g.name === '학생') g.name = '수험생'; });
  for (let i = groups.length - 1; i > 0; i--) { const j = groups.findIndex(x => x.name === groups[i].name); if (j < i) { groups[j].ids.push(...groups[i].ids); groups.splice(i, 1); } }
  const known2 = new Set(people.map(([n]) => n));
  const ppl = ((out && out.people) || []).map(x => ({ name: String(x.name || '').replace(/[^가-힣A-Za-z0-9 .\u3040-\u30ff\u4e00-\u9fff]/g, '').trim().replace(/^([가-힣]{2})이$/, '$1').slice(0, /[가-힣]/.test(String(x.name || '')) ? 8 : 20), guess: String(x.guess || '모름').slice(0, /[가-힣]/.test(String(x.guess || '')) ? 6 : 20) })).filter(x => x.name.length >= 2 && !known2.has(x.name) && !known2.has(x.name.split(' ')[0]) && items.some(it => it.title.includes(x.name))).slice(0, 5);
  // 모델이 사람을 못 뽑았을 때: 호칭·조사 앞의 이름을 글에서 직접 찾는다
  if (!ppl.length) {
    const stop = new Set(['다음', '이번', '지난', '학과', '팀원', '고객', '회사', '학생', '수업', '강의', '주말', '오늘', '내일', '부모님', '선생님', '친구', '동료', '가족', '엄마', '아빠', '언니', '누나', '오빠', '동생', '아내', '남편', '담임', '교수', '부모', '대리', '대표', '선생', '과장', '팀장']);
    const found = [];
    items.forEach(it => {
      const t = it.title.replace(/^\[일정\]\s*/, '');
      for (const m of t.matchAll(/(?:^|\s)([가-힣]{1,3})\s?(교수|선생님|대리|대표|과장|팀장|부장)/g)) found.push([m[1] + ' ' + m[2], m[2] === '선생님' ? '선생님' : m[2] === '대표' ? '고객' : '동료']);
      for (const m of t.matchAll(/(?:^|\s)([가-힣]{2,3})(에게|께|한테|이랑|랑|하고|와|과)(?=\s|$)/g)) { let n = m[1]; if (n.length === 3 && n.endsWith('이') && /랑|와/.test(m[2])) n = n.slice(0, 2); found.push([n, '모름']); }
      for (const m of t.matchAll(/(?:^|\s)([가-힣]{2,3})\s담임/g)) found.push([m[1], '아들']);
    });
    const seen2 = new Set();
    found.filter(([n]) => !stop.has(n) && !known2.has(n) && !known2.has(n.split(' ')[0]) && !roles.includes(n) && !groups.some(g => g.name === n) && !seen2.has(n) && seen2.add(n)).slice(0, 5).forEach(([n, g]) => ppl.push({ name: n, guess: g === '아들' ? '모름' : g }));
  }
  await meterSave(env, 'group', meter);
  return json(Object.assign({ groups, people: ppl, model: (meter.calls[meter.calls.length - 1] || {}).model || 'workers-ai', usage: meter.calls }, body.debug ? { raw: String(raw).slice(0, 1500) } : {}));
}

// ── 주간 리뷰: 앱이 보낸 한 주의 사실로 3~4문장 리뷰와 다음 주 B 후보를 쓴다 ──
// 계획 초안: 잘하고 싶은 것 한 줄 → 목표 한 줄, 단계 2~5개(마감), 주 루틴 하나. 받을지는 사용자가 정한다
async function planDraft(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  const dk = 'p:' + token + ':' + new Date().toISOString().slice(0, 10), used = Number(await env.PLANNER.get(dk) || 0);
  if (used >= 12) return json({ error: 'daily limit' }, 429);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const line = (x, n) => String(x || '').replace(/[\r\n]+/g, ' ').trim().slice(0, n);
  const want = line(b.want, 200), state = line(b.state, 300), more = line(b.more, 200), isD = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
  const td = isD(b.today) ? b.today : new Date().toISOString().slice(0, 10), due = isD(b.due) && b.due >= td ? b.due : '';
  if (want.length < 2) return json({ error: 'empty' }, 400);
  const busy = (Array.isArray(b.busy) ? b.busy : []).slice(0, 12).map(x => '- ' + line(x, 60));
  const sys = [
    '너는 종이 플래너를 함께 쓰는 비서다. 사용자가 잘하고 싶거나 해내고 싶은 것을 한 줄로 적으면, 그 사람이 받아서 바로 쓸 수 있는 계획 초안을 짠다.',
    '초안은 목표 한 줄(goal), 단계 2~5개(steps), 주마다 되풀이할 루틴 0~1개(routine)다.',
    'goal: 끝났을 때 무엇이 달라져 있는지 한 문장. 사용자가 적은 말을 넓히지 않는다.',
    'steps: 눈에 보이는 결과물이 나오는 일로 적는다("공부하기"가 아니라 "기출 2회분 풀고 오답 정리"). 각 단계에 마감(due, YYYY-MM-DD)을 준다. 오늘 이후이고 순서대로 늦어지며, 전체 마감이 있으면 마지막 단계는 그날이거나 그 전이다. 전체 마감이 없으면 4~8주 안에 끝나게 짠다. 첫 단계는 오늘부터 7일 안에 끝낼 수 있는 작은 일로 하고, 지금 하는 일에 바로 써먹을 수 있는 것이면 더 좋다.',
    'routine: 반복이 실력을 만드는 일일 때만 넣는다(없으면 null). 한 번에 30분 안쪽, 주 2~5회. 지금 상황에 시간이 적혀 있으면 그 안에서 짠다. 시간이 없다·바쁘다고 적었으면 주 2회로 한다.',
    '사용자가 적지 않은 사실(이름, 장소, 점수, 교재)을 지어내지 않는다. 의학·법률·투자 판단은 넣지 않는다.',
    '각 줄은 30자 안쪽의 한국어 명사형 문장. 사용자가 다른 언어로 적었으면 그 언어로 쓴다.',
    '설명 없이 JSON 하나만 출력한다: {"goal":"...","steps":[{"t":"...","due":"YYYY-MM-DD"}],"routine":{"t":"...","per":3}}'
  ].join('\n');
  const plang = langOf([want, state], b.lang);
  const user = (plang !== 'ko' ? `글 언어: ${LANG_NAME[plang]} — goal·steps·routine을 ${LANG_NAME[plang]}로 쓴다(한 줄은 짧은 명령형 구절)\n` : '') + `오늘: ${td}\n하고 싶은 것: ${want}\n언제까지: ${due || '정하지 않음'}\n지금 상황: ${state || '적지 않음'}` + (busy.length ? `\n이미 있는 일(겹치지 않게만 참고):\n${busy.join('\n')}` : '') + (more ? `\n다시 짤 때 바라는 점: ${more}` : '');
  const msgs = [{ role: 'system', content: sys }, { role: 'user', content: user }], meter = { calls: [] };
  let out;
  try {
    const main = env.ANTHROPIC_API_KEY ? (env.PLAN_MODEL || env.REVIEW_MODEL || 'claude-haiku-5-5') : '';
    try { out = jsonIn(await llm(env, msgs, 700, main, meter)); } catch (e) { if (!main) throw e; }
    if (!out || !Array.isArray(out.steps)) out = jsonIn(await llm(env, msgs, 700, '', meter));
  } catch (e) { return json({ error: 'model failed', reason: String(e.message || e) }, 502); }
  await env.PLANNER.put(dk, String(used + 1), { expirationTtl: 172800 }); await meterSave(env, 'plan', meter);
  if (!out || !Array.isArray(out.steps)) return json({ error: 'bad draft' }, 502);
  let last = td; const steps = out.steps.map(x => ({ t: line(x && x.t, 60), due: isD(x && x.due) ? x.due : '' })).filter(x => x.t).slice(0, 5).map(x => { if (x.due && x.due < last) x.due = last; if (due && x.due > due) x.due = due; if (x.due) last = x.due; return x; });
  const rt = out.routine && line(out.routine.t, 60) ? { t: line(out.routine.t, 60), per: Math.min(7, Math.max(1, Number(out.routine.per) || 3)) } : null;
  if (!steps.length && !rt) return json({ error: 'bad draft' }, 502);
  return json({ goal: line(out.goal, 120), steps, routine: rt });
}
// 한 가지 일로 묶기: 계획 없는 할 일들 가운데 같은 일에 딸린 줄을 찾아 묶음 이름·끝 날짜·날짜 없는 줄의 짐작 날짜를 낸다. 묶을지는 사용자가 정한다
async function bundle(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  const dk = 'b:' + token + ':' + new Date().toISOString().slice(0, 10), used = Number(await env.PLANNER.get(dk) || 0);
  if (used >= 6) return json({ error: 'daily limit' }, 429);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const line = (x, n) => String(x || '').replace(/[\r\n]+/g, ' ').trim().slice(0, n), isD = x => /^\d{4}-\d{2}-\d{2}$/.test(String(x || ''));
  const td = isD(b.today) ? b.today : new Date().toISOString().slice(0, 10);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 40).map(x => ({ id: line(x && x.id, 40), title: line(x && x.title, 80), due: isD(x && x.due) ? x.due : '' })).filter(x => x.id && x.title);
  if (items.length < 4) return json({ none: true });
  const events = (Array.isArray(b.events) ? b.events : []).filter(e => e && isD(e.date) && e.date >= td).slice(0, 20).map(e => ({ date: e.date, title: line(e.title, 40) })).filter(e => e.title);
  const plans = (Array.isArray(b.plans) ? b.plans : []).slice(0, 10).map(x => line(x, 30)).filter(Boolean);
  const sys = [
    '너는 종이 플래너를 함께 쓰는 비서다. 사용자가 흩어 적은 할 일 줄들 가운데, 같은 한 가지 일(행사·프로젝트·제출물 하나)을 끝내려고 하는 줄들을 찾아 한 묶음으로 권한다.',
    '묶음은 가장 뚜렷한 것 하나만 낸다. 줄은 3개 이상 8개 이하. 같은 행사·결과물·고유명사를 가리키는 줄만 넣는다. 그저 같은 분야(강의, 연구, 집안일)라는 이유로는 묶지 않는다. 뚜렷한 묶음이 없으면 {"none":true}만 낸다.',
    '묶음을 정한 뒤 남은 줄을 한 번 더 훑어, 그 행사·결과물의 이름이 들어간 줄이 빠지지 않게 한다. 날짜가 이미 있는 줄도 같은 일이면 넣는다.',
    'name: 묶음 이름. 사용자가 쓴 낱말로 12자 안쪽(예: "추계학술대회 준비"). 이미 있는 계획과 같은 일이면 묶지 않는다(none).',
    'end: 이 일이 끝나는 날. 일정 목록에 그 행사나 마감이 있을 때만 그 날짜를 쓰고 endTitle에 그 일정 제목을 그대로 쓴다. 없으면 둘 다 빈 문자열. 날짜를 지어내지 않는다.',
    'guess: 묶음에 넣은 줄 가운데 날짜가 없는 줄마다, 끝내면 좋을 날짜를 짐작해 준다(오늘 이후, end가 있으면 그 전). 날짜가 있는 줄은 넣지 않는다.',
    '설명 없이 JSON 하나만 출력한다: {"name":"...","ids":["id"],"end":"YYYY-MM-DD","endTitle":"...","guess":{"id":"YYYY-MM-DD"}}'
  ].join('\n');
  const blang = langOf(items.map(x => x.title), b.lang);
  const user = (blang !== 'ko' ? `글 언어: ${LANG_NAME[blang]} — name을 ${LANG_NAME[blang]}로, 사용자가 쓴 낱말로 1~4단어\n` : '') + `오늘: ${td}\n할 일:\n${items.map(x => `- id=${x.id}: ${x.title}${x.due ? ' (' + x.due + '까지)' : ''}`).join('\n')}\n일정:\n${events.length ? events.map(e => `- ${e.date} ${e.title}`).join('\n') : '없음'}\n이미 있는 계획: ${plans.join(', ') || '없음'}`;
  const msgs = [{ role: 'system', content: sys }, { role: 'user', content: user }], meter = { calls: [] };
  let out;
  try {
    const main = env.ANTHROPIC_API_KEY ? (env.BUNDLE_MODEL || env.GROUP_MODEL || 'claude-haiku-5-5') : '';
    try { out = jsonIn(await llm(env, msgs, 500, main, meter)); } catch (e) { if (!main) throw e; }
    if (!out) out = jsonIn(await llm(env, msgs, 500, '', meter));
  } catch (e) { return json({ error: 'model failed', reason: String(e.message || e) }, 502); }
  await env.PLANNER.put(dk, String(used + 1), { expirationTtl: 172800 }); await meterSave(env, 'bundle', meter);
  const by = Object.fromEntries(items.map(x => [x.id, x]));
  const ids = [...new Set((out && Array.isArray(out.ids) ? out.ids : []).map(String).filter(id => by[id]))].slice(0, 8), name = line(out && out.name, 20);
  if (!out || out.none || ids.length < 3 || !name) return json({ none: true });
  const ev = isD(out.end) && out.end >= td ? events.find(e => e.date === out.end) : null, end = ev ? ev.date : '', endTitle = ev ? ((events.find(e => e.date === end && e.title === line(out.endTitle, 40)) || ev).title) : '';
  const far = new Date(td + 'T00:00:00Z'); far.setUTCDate(far.getUTCDate() + 42);
  const lim = end || [far.toISOString().slice(0, 10)].concat(ids.map(id => by[id].due)).sort().pop(), guess = {};
  ids.forEach(id => { const g = out.guess && out.guess[id]; if (!by[id].due && isD(g) && g >= td && g <= lim) guess[id] = g; });
  return json({ name, ids, end, endTitle, guess });
}
// 종이 찍기: 손으로 적은 메모 사진 → 줄 목록. 사진은 읽는 데만 쓰고 저장하지 않는다. 넣을지는 사용자가 고쳐서 정한다
async function scanNote(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  if (!env.ANTHROPIC_API_KEY) return json({ error: 'not available' }, 503);
  const dk = 's:' + token + ':' + new Date().toISOString().slice(0, 10), used = Number(await env.PLANNER.get(dk) || 0);
  if (used >= 15) return json({ error: 'daily limit' }, 429);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const img = String(b.image || '').replace(/^data:image\/\w+;base64,/, '');
  if (img.length < 2000 || img.length > 1400000 || !/^[A-Za-z0-9+/=]+$/.test(img)) return json({ error: 'bad image' }, 400);
  const sys = [
    '너는 종이 플래너를 함께 쓰는 비서다. 사용자가 손으로 적은 메모 사진을 보고, 적힌 글을 한 줄에 하나씩 옮겨 적는다.',
    '할 일로 보이는 줄을 먼저, 적힌 순서대로 옮긴다. 날짜·요일·시각·"까지" 같은 말은 적힌 그대로 둔다(바꾸거나 계산하지 않는다).',
    '할 일 줄은 맨 앞에 A, B, C 중 한 글자와 빈칸을 붙인다. 종이에 A/B/C, 별표, 밑줄, "중요", "급함" 같은 표시가 있으면 그것을 따른다(표시된 글자는 그대로, 별표·밑줄·급함은 A). 표시가 없으면 내용으로 정한다: A는 이번 주 안에 꼭 해야 하는 급하고 중요한 일, B는 급하지 않지만 중요한 일(준비·기획·공부처럼 시간이 걸리는 일, 마감이 한 주 넘게 남은 일), C는 금방 끝나는 잔일(연락·제출·예약·구매). 애매하면 A.',
    '글머리표·번호·체크칸 기호는 뺀다. 줄을 그어 지운 일과 이미 체크된 일은 뺀다. 화살표로 이어진 것은 한 줄로 합친다.',
    '할 일이 아닌 메모(회의 내용, 생각 조각, 제목)도 읽을 수 있으면 짧게 옮기되, 그 줄은 맨 앞에 "# "를 붙인다.',
    '읽을 수 없는 글자는 지어내지 않는다. 그 줄은 읽힌 부분만 적고 끝에 (?)를 붙인다. 적혀 있지 않은 것은 넣지 않는다.',
    '설명·머리말·따옴표·코드 표시 없이, 옮긴 줄만 한 줄에 하나씩 출력한다. 읽을 글이 하나도 없으면 "(없음)" 한 줄만 출력한다.'
  ].join('\n');
  const model = env.SCAN_MODEL || 'claude-haiku-5-5', meter = { calls: [] };
  let out;
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, system: sys, max_tokens: 1500, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img } }, { type: 'text', text: '이 메모에 적힌 것을 옮겨 줘.' }] }] }) });
    const j = await r.json().catch(() => ({})); if (!r.ok) { await aiFailNotify(env, r.status, model, j); throw new Error('anthropic ' + r.status + ' ' + JSON.stringify(j).slice(0, 200)); }
    meterAdd(meter, model, j.usage); out = (j.content || []).map(c => c.text || '').join('');
  } catch (e) { return json({ error: 'model failed', reason: String(e.message || e) }, 502); }
  await env.PLANNER.put(dk, String(used + 1), { expirationTtl: 172800 }); await meterSave(env, 'scan', meter);
  const clean = a => (Array.isArray(a) ? a : []).map(x => String(x || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 40);
  // 줄 글로 받는다(JSON으로 받으면 메모 속 따옴표·물음표 때문에 형식이 깨지는 일이 있었다)
  const rows = String(out || '').replace(/```\w*/g, '').split(/\r?\n/).map(x => x.replace(/^\s*(?:[-–·•*]\s+|\d+[.)]\s+)/, '').trim()).filter(x => x && x !== '(없음)');
  return json({ lines: clean(rows.filter(x => !/^#/.test(x))), notes: clean(rows.filter(x => /^#/.test(x)).map(x => x.replace(/^#+\s*/, ''))) });
}
async function review(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  const dk = 'r:' + token + ':' + new Date().toISOString().slice(0, 10), used = Number(await env.PLANNER.get(dk) || 0);
  if (used >= 5) return json({ error: 'daily limit' }, 429);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const evalModel = EVAL_MODELS.includes(String(b.model || '')) ? String(b.model) : '', wantRaw = !!b.raw && !!evalModel;
  const cut = (a, n, f) => (Array.isArray(a) ? a : []).slice(0, n).map(f);
  const done = cut(b.done, 30, x => `- ${String(x.title).slice(0, 60)}${x.role ? ' (' + String(x.role).slice(0, 24) + ')' : ''}`);
  const td = String(b.today || '').slice(0, 10);
  const open = cut(b.open, 25, x => `- ${String(x.title).slice(0, 60)}${x.role ? ' (' + String(x.role).slice(0, 24) + ')' : ''}${x.due ? (String(x.due) < td ? ' 마감 지남(' + String(x.due).slice(0, 10) + ')' : ' 마감 ' + String(x.due).slice(0, 10)) : ''}${x.wait ? ' 남의 답 기다리는 중' : ''}`);
  const hours = Object.entries(b.hours || {}).slice(0, 10).map(([k, v]) => `${k === '역할 없음' ? '역할을 아직 안 정한 일정' : String(k).slice(0, 24)} ${Number(v) || 0}시간`).join(', ');
  const notes = cut(b.notes, 7, x => '- ' + String(x).slice(0, 80));
  // 먼저 볼 일은 코드가 정한다(모델이 순서를 자주 틀린다): 마감 지난 A → 마감 지난 B → 사흘 안 마감 → 나머지 A·B
  const rank = x => { const d = String(x.due || ''), over = d && d < td, b3 = d && !over && (new Date(d) - new Date(td)) / 86400000 <= 3; return (x.wait ? 9 : 0) + (over && x.bucket === 'urgent' ? 0 : over && x.bucket === 'important' ? 1 : over ? 2 : b3 ? 3 : x.bucket === 'urgent' ? 4 : x.bucket === 'important' ? 5 : 6); };
  const first = (b.open || []).filter(x => x && x.title).slice().sort((x, y) => rank(x) - rank(y) || String(x.due || '9').localeCompare(String(y.due || '9')))[0];
  const firstLine = first ? `${String(first.title).slice(0, 60)}${first.due && String(first.due) < td ? ' (마감 지남 ' + String(first.due).slice(5, 10).replace('-', '/') + ')' : first.due ? ' (마감 ' + String(first.due).slice(5, 10).replace('-', '/') + ')' : ''}` : '';
  const sys = [
    '너는 종이 플래너를 같이 쓰는 비서다. 한 주의 사실만 보고 일요일 리뷰를 쓴다.',
    '3~4문장, 완전한 문장의 해요체("~했어요", "~예요"). 명사로 끊는 메모체 금지. 칭찬·격려·감탄·이모지 금지. 완료 개수로 사람을 평가하지 않는다.',
    '끝낸 일이 없으면 그 사실은 "이번 주엔 체크한 일이 없어요" 정도로 한 번만 짧게 말하고 바로 다음 주 이야기로 넘어간다. "못했다"는 말은 쓰지 않는다.',
    '1) 이번 주 실제로 끝낸 일에서 눈에 띄는 것 2) 캘린더에 잡힌 시간이 어느 역할에 많았는지(시간 자료가 있을 때만, "캘린더에 잡힌 시간은"이라고 말한다. "시간을 썼다"고 단정하지 않는다) 3) 다음 주에 먼저 볼 일 하나와 그 이유. 먼저 볼 일은 자료의 "먼저 볼 일"을 그대로 쓰고 다른 일로 바꾸지 않는다. 첫 번째 후보도 그 일의 첫 작업 행동으로 쓴다(마감이 지났어도 "확인"이 아니라 실제로 손대는 일. 예: "분기 매출 보고" → "매출 보고서 표 1개만 채우기", "연간 계획서 초안" → "계획서 1장 항목 제목만 적기").',
    '먼저 볼 일 고르는 순서: 마감 지난 A(급함·중요) → 마감 지난 B → 사흘 안 마감 → 나머지. 마감 지난 일은 "마감이 지났어요"라고 사실만 말하고, 할지 말지 확인하라는 말은 하지 않는다. 남의 답을 기다리는 일은 미룬 일로 보지 않는다.',
    '남은 일의 상태를 지어내지 않는다: "재작성", "재시도", "다시"처럼 이전 시도가 있었다는 말은 자료에 없으면 쓰지 않는다.',
    '자료에 없는 사실을 지어내지 않는다. 일정이 없는 시간을 쉬었다고 단정하지 않는다.',
    '다음 주 후보는 최대 3개. 남은 일 제목을 그대로 베끼지 말고, 그 일을 시작하는 30분~1시간짜리 첫 행동으로 쓴다. 예: "사업계획서 다시 쓰기" → "사업계획서 2장 소제목만 다시 적기", "거래처 승인 받아 계약서 마무리" → "거래처에 승인 가능한 날짜 묻는 메시지 보내기", "토익 문제집 끝내기" → "LC 파트2 한 세트 풀고 틀린 유형만 표시". 역할은 주어진 역할 이름 중 하나, due는 그 행동을 해 볼 날로 다음 주 월~일 사이(YYYY-MM-DD).',
    '후보는 반드시 그 일 자체를 한 걸음 진전시키는 행동이어야 한다. 늦은 이유 분석·원인 찾기·회고·"현황 확인"·"다시 확인"처럼 일을 앞으로 보내지 않는 것은 후보로 쓰지 않는다. 일이 아직 시작 전 단계면 그 앞 단계를 쓴다(발표 주제를 아직 안 정했으면 "자료 만들기"가 아니라 "주제 후보 3개만 적기"). 큰 일은 30분 안에 끝나는 범위로 줄인다(대청소 → "현관 신발장만 정리").',
    '역할 이름은 주어진 그대로 쓴다. "아내" 역할을 "아내와 보내는 시간"처럼 관계를 바꿔 풀어 쓰지 않는다("아내 역할에 1시간").',
    '할 일이 대부분 한국어가 아니면 summary와 후보 제목을 그 언어로 쓴다(영어면 짧고 담백한 2인칭 평서문, 칭찬·감탄 없이). 규칙은 위와 같다.',
    '설명 없이 JSON 하나만: {"summary":"...","cands":[{"title":"...","role":"...","due":"YYYY-MM-DD"}]}'
  ].join('\n');
  const rlang = langOf((b.open || []).concat(b.done || []).map(x => String((x && x.title) || '')), b.lang);
  const user = (rlang !== 'ko' ? `글 언어: ${LANG_NAME[rlang]} — summary와 후보를 ${LANG_NAME[rlang]}로 쓴다\n` : '') + `오늘: ${String(b.today || '').slice(0, 10)} / 다음 주 시작: ${String(b.next || '').slice(0, 10)}\n역할: ${cut(b.roles, 8, String).join(', ') || '없음'}\n이번 주 끝낸 일:\n${done.join('\n') || '- 없음'}\n남은 일:\n${open.join('\n') || '- 없음'}\n먼저 볼 일: ${firstLine || '없음'}\n캘린더 시간: ${hours || '없음'}\n한 줄 일기:\n${notes.join('\n') || '- 없음'}`;
  const ex = [
    { role: 'user', content: '오늘: 2026-11-22 / 다음 주 시작: 2026-11-23\n역할: 영업 과장, 하은 아빠, 나 자신\n이번 주 끝낸 일:\n- 거래처 3곳 견적 회신 (영업 과장)\n- 주간 영업 회의 자료 (영업 과장)\n- 하은 피아노 학원 상담 (하은 아빠)\n남은 일:\n- 신규 거래처 제안서 (영업 과장) 마감 지남(2026-11-20)\n- 치과 예약 (나 자신)\n먼저 볼 일: 신규 거래처 제안서 (마감 지남 11/20)\n캘린더 시간: 영업 과장 11시간, 하은 아빠 1시간\n한 줄 일기:\n- 없음' },
    { role: 'assistant', content: '{"summary":"거래처 견적 회신과 영업 회의 자료, 하은 피아노 학원 상담까지 끝냈어요. 캘린더에 잡힌 시간은 영업 과장 일에 11시간, 하은 아빠 일에 1시간이었어요. 다음 주엔 마감이 지난 신규 거래처 제안서를 먼저 보면 좋겠어요. 치과 예약은 아직 그대로예요.","cands":[{"title":"제안서 첫 장 고객 문제 세 줄만 적기","role":"영업 과장","due":"2026-11-24"},{"title":"치과 두 곳 이번 주 빈 시간 묻기","role":"나 자신","due":"2026-11-26"}]}' }
  ];
  let out;
  let rawText = ''; const t0 = Date.now(); const meter = { calls: [] };
  // 주간 리뷰는 Claude Haiku가 쓴다(키가 있을 때). 실패하거나 답이 비면 기본 모델이 대신 쓴다.
  const msgs = [{ role: 'system', content: sys }, ...ex, { role: 'user', content: user }];
  const mainModel = evalModel || (env.ANTHROPIC_API_KEY ? (env.REVIEW_MODEL || 'claude-haiku-5-5') : '');
  try {
    try { rawText = await llm(env, msgs, 600, mainModel, meter); out = jsonIn(rawText); } catch (e) { if (evalModel || !mainModel) throw e; }
    if (!evalModel && mainModel && !(out && out.summary)) { rawText = await llm(env, msgs, 600, '', meter); out = jsonIn(rawText); }
  } catch (e) { return json({ error: 'model failed', detail: wantRaw ? String(e && e.message || e).slice(0, 300) : undefined }, 502); }
  const evalInfo = wantRaw ? { raw: String(rawText).slice(0, 3000), ms: Date.now() - t0, model: evalModel } : undefined;
  if (!out || !out.summary) return json({ error: 'no summary', eval: evalInfo }, 502);
  // 끝낸 일이 있는데 '체크한 일이 없다'고 하면 그 문장을 뺀다
  if ((b.done || []).length) out.summary = String(out.summary).split(/(?<=[.요])\s+/).filter(x => !/체크한 일이 없|끝낸 일이 없/.test(x)).join(' ');
  // '아직 해야 하는 일인지 확인' 문구를 규칙처럼 매번 따라 한다: 이어지는 절은 떼고, 문장은 마감 지난 일이 있을 때 한 번만
  { const hasOver = (b.open || []).some(x => x.due && x.due < (b.today || '')); let seen = false;
    let t = String(out.summary).replace(/아직 해야 하는 일인지 (?:먼저 )?확인해 보시고,?\s*/g, '').replace(/,?\s*아직 해야 하는 일인지 (?:먼저 )?확인해 (?:봐야|보아야) 할\s*/g, ' ');
    out.summary = t.split(/(?<=[.요])\s+/).filter(x => { if (!/아직 해야 하는 ?(?:일인지|지)/.test(x)) return true; if (!hasOver || seen) return false; seen = true; return true; }).join(' ').replace(/\s{2,}/g, ' ').trim(); }
  await env.PLANNER.put(dk, String(used + 1), { expirationTtl: 172800 });
  const roles = new Set(cut(b.roles, 8, String));
  // 후보 날짜는 다음 주 안으로
  const nx = String(b.next || '').slice(0, 10), nxEnd = /^\d{4}-\d{2}-\d{2}$/.test(nx) ? new Date(Date.parse(nx) + 6 * 864e5).toISOString().slice(0, 10) : '';
  const inWeek = d => !nx || (d >= nx && d <= nxEnd) ? d : nx;
  out.cands = (out.cands || []).filter(c => !/(왜|이유|원인|분석|현황 확인|다시 확인|초안 확인|진행 확인|여부 확인|해야 하는지|\bwhy\b|\breasons?\b|analy[sz]e|\bcheck (?:the )?status|\bre-?check|\breview again|\bconfirm whether)/i.test(String(c && c.title || '')));
  out.summary = String(out.summary || '').replace(/(아내|남편)와 보내는 (시간|일)/g, '$1 역할').replace(/(아내|남편)로서의 일/g, '$1 역할 일');
  // 다른 문자 섞임(한국어 답에 한자, 일본어 답에 한글) 걷어내기
  const clean = t => { t = String(t || ''); if (rlang === 'ko') t = t.replace(/[\u3040-\u30ff\u4e00-\u9fff]+/g, ' '); if (rlang === 'ja') t = t.replace(/[가-힣]+/g, ''); return t.replace(/\s{2,}/g, ' ').trim(); };
  out.summary = clean(out.summary);
  let cands = cut(out.cands, 3, c => ({ title: clean(c.title).slice(0, 60), role: roles.has(String(c.role)) ? String(c.role) : '', due: /^\d{4}-\d{2}-\d{2}$/.test(String(c.due)) ? inWeek(String(c.due)) : '' })).filter(c => c.title);
  // 다음 주 안에 마감인 일(시험 접수 같은 고정 마감)은 후보에서 빠지지 않게: 비슷한 후보가 없으면 맨 앞에 넣는다
  const words = t => String(t).toLowerCase().split(/[\s,.·()]+/).filter(w => w.length >= 2);
  const fixed = (b.open || []).filter(x => x && x.title && x.due && nx && x.due >= nx && x.due <= nxEnd && !x.wait).sort((x, y) => x.due < y.due ? -1 : 1);
  fixed.forEach(x => { const ws = words(x.title); if (cands.some(c => ws.some(w => String(c.title).toLowerCase().includes(w)))) return;
    const d = new Date(Date.parse(x.due) - 864e5).toISOString().slice(0, 10);
    cands.unshift({ title: String(x.title).slice(0, 60), role: roles.has(String(x.role)) ? String(x.role) : '', due: d < nx ? nx : d }); });
  cands = cands.slice(0, 4);
  await meterSave(env, 'review', meter);
  return json({ summary: String(out.summary).slice(0, 600), cands, eval: evalInfo, usage: meter.calls });
}

// ── 일정: 사용자가 준 iCal 주소(구글 캘린더 '비공개 주소' 등)를 받아 기간 안의 일정을 이용자 시간대로 펼친다 ──
const DAY = 86400000;
function icsLines(text) { return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/); }
function icsProp(line) { const i = line.indexOf(':'); if (i < 0) return null; const head = line.slice(0, i), val = line.slice(i + 1); const [name, ...ps] = head.split(';'); const params = {}; ps.forEach(p => { const [k, v] = p.split('='); params[k.toUpperCase()] = (v || '').replace(/"/g, ''); }); return { name: name.toUpperCase(), params, val }; }
// 적힌 그대로의 벽시계 밀리초(Date.UTC로 만든 값)와 그 시간대 z. z가 없으면(떠 있는 시각, 모르는 TZID) 이용자 시간대로 본다
function icsTime(val, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(String(val).trim()); if (!m) return null;
  const allDay = !m[4] || params.VALUE === 'DATE';
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return { t, allDay, z: allDay ? '' : m[7] === 'Z' ? 'UTC' : okTz(params.TZID) };
}
function icsUnescape(v) { return String(v || '').replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(); }
const WD = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
// 벽시계 x를 시간대 z의 벽시계로(z가 비면 이용자 시간대 tz)
function icsIn(x, z, tz) { const a = x.z || tz, b = z || tz; return x.allDay || a === b ? x.t : toWall(fromWall(x.t, a), b); }
function expand(ev, from, to, tz) {
  const out = [], dur = ev.end ? ev.end - ev.start : (ev.allDay ? DAY : 3600000), ex = new Set(ev.ex.map(x => icsIn(x, ev.z, tz)));
  const push = s => { if (s + Math.max(dur, 1) > from && s < to && !ex.has(s)) out.push(s); };
  if (!ev.rrule) { push(ev.start); return out.map(s => [s, dur]); }
  const R = {}; ev.rrule.split(';').forEach(kv => { const [k, v] = kv.split('='); R[k] = v; });
  const freq = R.FREQ, step = Math.max(1, +(R.INTERVAL || 1)), count = R.COUNT ? +R.COUNT : Infinity;
  const ut = R.UNTIL && icsTime(R.UNTIL, {}), until = ut ? (ut.allDay && !ev.allDay ? ut.t + DAY - 1 : icsIn(ut, ev.z, tz)) : Infinity;
  const byday = R.BYDAY ? R.BYDAY.split(',').map(x => WD[x.slice(-2)]).filter(x => x != null) : null;
  let n = 0, guard = 0;
  if (freq === 'WEEKLY') {
    const days = byday && byday.length ? byday : [new Date(ev.start).getUTCDay()];
    const base = ev.start - new Date(ev.start).getUTCDay() * DAY; // 그 주 일요일
    for (let w = 0; guard < 3000; w += step, guard++) {
      for (const d of days.slice().sort()) {
        const s = base + (w * 7 + d) * DAY; if (s < ev.start) continue;
        if (s > until || n >= count || s >= to) return out.map(x => [x, dur]);
        n++; push(s);
      }
    }
  } else {
    for (let s = ev.start; guard < 5000; guard++) {
      if (s > until || n >= count || s >= to) break;
      n++; push(s);
      const d = new Date(s);
      if (freq === 'DAILY') s += step * DAY;
      else if (freq === 'MONTHLY') s = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + step, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
      else if (freq === 'YEARLY') s = Date.UTC(d.getUTCFullYear() + step, d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes());
      else break;
    }
  }
  return out.map(x => [x, dur]);
}
function parseIcs(text, from, to, tz, noTitle) {
  const lines = icsLines(text), evs = [], overrides = new Map();
  let cur = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { ex: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.start != null && cur.endT) cur.end = icsIn(cur.endT, cur.z, tz); if (cur && cur.start != null && cur.status !== 'CANCELLED') { if (cur.rid != null) overrides.set(cur.uid + '@' + cur.rid, cur); else evs.push(cur); } else if (cur && cur.rid != null) overrides.set(cur.uid + '@' + cur.rid, null); cur = null; continue; }
    if (!cur) continue;
    const p = icsProp(line); if (!p) continue;
    if (p.name === 'SUMMARY') cur.title = icsUnescape(p.val);
    else if (p.name === 'UID') cur.uid = p.val;
    else if (p.name === 'STATUS') cur.status = p.val.toUpperCase();
    else if (p.name === 'RRULE') cur.rrule = p.val;
    else if (p.name === 'DTSTART') { const t = icsTime(p.val, p.params); if (t) { cur.start = t.t; cur.allDay = t.allDay; cur.z = t.z; } }
    else if (p.name === 'DTEND') { const t = icsTime(p.val, p.params); if (t) cur.endT = t; }
    else if (p.name === 'EXDATE') p.val.split(',').forEach(v => { const t = icsTime(v, p.params); if (t) cur.ex.push(t); });
    else if (p.name === 'RECURRENCE-ID') { const t = icsTime(p.val, p.params); if (t) cur.rid = icsIn(t, '', tz); }
  }
  const out = [];
  // 펼치기는 일정에 적힌 시간대에서 하고(서머타임에도 같은 시각), 내보낼 때 이용자 시간대로 옮긴다
  const local = (ev, s) => icsIn({ t: s, z: ev.z, allDay: ev.allDay }, '', tz);
  const emit = (ev, s0, dur) => { const s = local(ev, s0); if (!ev.allDay && !(s + Math.max(dur, 1) > from && s < to)) return;
    const ymd = t => new Date(t).toISOString().slice(0, 10), hm = t => new Date(t).toISOString().slice(11, 16);
    if (ev.allDay) { for (let d = s; d < s + Math.max(dur, DAY); d += DAY) if (d >= from && d < to) out.push({ date: ymd(d), start: '', end: '', title: ev.title || noTitle, allDay: true }); }
    else out.push({ date: ymd(s), start: hm(s), end: hm(s + dur), title: ev.title || noTitle, allDay: false });
  };
  for (const ev of evs) for (const [s, dur] of expand(ev, from - DAY, to + DAY, tz)) {
    const key = (ev.uid || '') + '@' + local(ev, s);
    if (overrides.has(key)) { const o = overrides.get(key); overrides.delete(key); if (o) emit(Object.assign({ allDay: ev.allDay }, o), o.start, (o.end || o.start + dur) - o.start); continue; }
    emit(ev, s, dur);
  }
  for (const o of overrides.values()) if (o && local(o, o.start) >= from && local(o, o.start) < to) emit(o, o.start, (o.end || o.start + 3600000) - o.start);
  return out.sort((a, b) => (a.date + (a.allDay ? '' : a.start)).localeCompare(b.date + (b.allDay ? '' : b.start))).slice(0, 400);
}
const NO_TITLE = { ko: '(제목 없음)', en: '(No title)', ja: '(タイトルなし)', 'zh-Hans': '(无标题)', 'zh-Hant': '(無標題)', es: '(Sin título)', de: '(Ohne Titel)', fr: '(Sans titre)' };
// 캘린더를 부른 기기의 시간대와 제목 없는 일정의 이름. 기기가 lang·tz를 안 보내면(옛 앱) 플래너와 접속 위치로 정한다
function calCtx(S, b, req) { return { tz: stateTz(S, { tz: b.tz, lang: b.lang }, req).tz || HOME_TZ, noTitle: NO_TITLE[b.lang] || NO_TITLE[S.lang || sLang(S)] || NO_TITLE.en }; }
async function cal(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const S = JSON.parse(await env.PLANNER.get('u:' + token) || 'null'); if (!S) return json({ error: 'unknown planner' }, 404);
  let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  let url = String(body.url || '').trim().replace(/^webcal:\/\//i, 'https://');
  if (!/^https:\/\/[^\s]+$/i.test(url)) return json({ error: 'https 주소가 필요해요' }, 400);
  const { tz, noTitle } = calCtx(S, body, req);
  const from = Date.parse((body.from || '') + 'T00:00:00Z') || (nowOf({ tz }).getTime() - 7 * DAY), to = Date.parse((body.to || '') + 'T00:00:00Z') || (from + 21 * DAY);
  let text; try { const r = await fetch(url, { cf: { cacheTtl: 600, cacheEverything: true }, headers: { 'user-agent': 'DUAL-Planner-Calendar' } }); if (!r.ok) return json({ error: '주소를 열 수 없어요', status: r.status }, 502); text = await r.text(); } catch (e) { return json({ error: '주소를 열 수 없어요' }, 502); }
  if (!/BEGIN:VCALENDAR/.test(text)) return json({ error: '캘린더(iCal) 주소가 아니에요' }, 400);
  return json({ events: parseIcs(text, from, Math.min(to, from + 62 * DAY), tz, noTitle) });
}

// ── Google 캘린더(읽기 전용): 서버에는 연결 토큰만 암호화해 둔다. 일정은 받아서 그대로 돌려주고 저장하지 않는다 ──
const GSCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
const gB64 = u8 => btoa(String.fromCharCode(...u8)), gUb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function gKey(env) { const raw = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('gcal-token-v1:' + env.GOOGLE_CLIENT_SECRET)); return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }
async function gSeal(env, text) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await gKey(env), new TextEncoder().encode(text))); return gB64(iv) + '.' + gB64(ct); }
async function gOpen(env, s) { const [a, b] = String(s).split('.'); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: gUb64(a) }, await gKey(env), gUb64(b))); }
async function gTokenCall(env, params) { const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(Object.assign({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET }, params)).toString() }); let j = {}; try { j = await r.json(); } catch {} return { ok: r.ok, j }; }
async function gRevoke(env, token) { const v = await env.PLANNER.get('g:' + token); if (!v) return; try { const rt = await gOpen(env, v); await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: rt }).toString() }); } catch {} await env.PLANNER.delete('g:' + token); }
// 기본 캘린더의 일정을 앱이 쓰는 모양({date,start,end,title,allDay})으로. 날짜·시각은 이용자 시간대 기준
async function gEvents(access, from, to, tz, noTitle) {
  const out = [], at0 = ds => new Date(fromWall(Date.parse(ds + 'T00:00:00Z'), tz)).toISOString(); let page = '', email = '';
  for (let i = 0; i < 4; i++) {
    const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: at0(from), timeMax: at0(to), maxResults: '250', timeZone: tz, fields: 'summary,nextPageToken,items(status,summary,start,end)' }); if (page) q.set('pageToken', page);
    const r = await fetch('https://www.googleapis.com/calendar/v3/calendars/primary/events?' + q, { headers: { authorization: 'Bearer ' + access } });
    if (!r.ok) return { error: r.status };
    const j = await r.json(); email = email || j.summary || '';
    (j.items || []).forEach(e => {
      if (!e || e.status === 'cancelled' || !e.start) return; const title = String(e.summary || noTitle).slice(0, 200);
      if (e.start.date) { const end = (e.end && e.end.date) || e.start.date; for (let d = Date.parse(e.start.date + 'T00:00:00Z'), n = 0; n < 62 && (d < Date.parse(end + 'T00:00:00Z') || n === 0); d += DAY, n++) { const ds = new Date(d).toISOString().slice(0, 10); if (ds >= from && ds < to) out.push({ date: ds, start: '', end: '', title, allDay: true, g: 1 }); } }
      else if (e.start.dateTime) { const a = String(e.start.dateTime), b = String((e.end && e.end.dateTime) || ''); out.push({ date: a.slice(0, 10), start: a.slice(11, 16), end: b.slice(0, 10) === a.slice(0, 10) ? b.slice(11, 16) : (b ? '23:59' : ''), title, allDay: false, g: 1 }); }
    });
    page = j.nextPageToken || ''; if (!page) break;
  }
  return { email, events: out.sort((a, b) => (a.date + (a.allDay ? '' : a.start)).localeCompare(b.date + (b.allDay ? '' : b.start))).slice(0, 400) };
}
async function gcal(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return json({ error: 'google calendar not configured' }, 503);
  const S = JSON.parse(await env.PLANNER.get('u:' + token) || 'null'); if (!S) return json({ error: 'unknown planner' }, 404);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const op = String((b && b.op) || ''), { tz, noTitle } = calCtx(S, b || {}, req), ymd = n => dstr(new Date(nowOf({ tz }).getTime() + n * DAY));
  if (op === 'connect') {
    const redirect = String(b.redirect_uri || ''), allow = String(env.GCAL_REDIRECTS || '').split(',').map(x => x.trim()).filter(Boolean);
    if (!allow.includes(redirect)) return json({ error: 'redirect not allowed' }, 400);
    const { ok, j } = await gTokenCall(env, { grant_type: 'authorization_code', code: String(b.code || ''), redirect_uri: redirect });
    if (!ok || !j.access_token) return json({ error: 'exchange failed', detail: String(j.error || '').slice(0, 60) }, 400);
    if (!String(j.scope || '').split(' ').includes(GSCOPE)) return json({ error: 'scope not granted' }, 400);
    if (!j.refresh_token) return json({ error: 'no refresh token' }, 400);
    await gRevoke(env, token); // 전에 연결해 둔 것이 있으면 그 권한은 거둔다
    await env.PLANNER.put('g:' + token, await gSeal(env, j.refresh_token));
    const ev = await gEvents(j.access_token, ymd(0), ymd(1), tz, noTitle);
    return json({ ok: true, email: ev.email || '' });
  }
  if (op === 'disconnect') { await gRevoke(env, token); return json({ ok: true }); }
  if (op === 'events') {
    const v = await env.PLANNER.get('g:' + token); if (!v) return json({ error: 'not connected' }, 404);
    let rt; try { rt = await gOpen(env, v); } catch { await env.PLANNER.delete('g:' + token); return json({ error: 'not connected' }, 404); }
    const { ok, j } = await gTokenCall(env, { grant_type: 'refresh_token', refresh_token: rt });
    if (!ok || !j.access_token) { if (j.error === 'invalid_grant') { await env.PLANNER.delete('g:' + token); return json({ error: 'revoked' }, 410); } return json({ error: 'google unavailable' }, 502); }
    const from = /^\d{4}-\d\d-\d\d$/.test(b.from || '') ? b.from : ymd(-7);
    let to = /^\d{4}-\d\d-\d\d$/.test(b.to || '') ? b.to : new Date(Date.parse(from) + 42 * DAY).toISOString().slice(0, 10);
    if (Date.parse(to) - Date.parse(from) > 62 * DAY) to = new Date(Date.parse(from) + 62 * DAY).toISOString().slice(0, 10);
    const ev = await gEvents(j.access_token, from, to, tz, noTitle);
    if (ev.error) return json({ error: 'google unavailable', status: ev.error }, 502);
    return json({ email: ev.email, events: ev.events });
  }
  return json({ error: 'op' }, 400);
}

// ── 하루 사진 한 장: 날짜별로 따로 저장(플래너 데이터와 분리), 600KB까지 JPEG ──
async function photo(req, env, token, ds) {
  const key = 'p:' + token + ':' + ds;
  if (req.method === 'GET') {
    const v = await env.PLANNER.get(key, { type: 'arrayBuffer' }); if (!v) return new Response('', { status: 404, headers: CORS });
    return new Response(v, { headers: Object.assign({ 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=604800' }, CORS) });
  }
  if (req.method === 'DELETE') { await env.PLANNER.delete(key); return json({ ok: true }); }
  if (req.method !== 'PUT') return json({ error: 'method' }, 405);
  const buf = await req.arrayBuffer(), b = new Uint8Array(buf);
  if (buf.byteLength > 600 * 1024) return json({ error: 'too big' }, 413);
  if (!(b[0] === 0xFF && b[1] === 0xD8)) return json({ error: 'jpeg only' }, 415);
  await env.PLANNER.put(key, buf); return json({ ok: true, size: buf.byteLength });
}


// ── 비서 연결: 로그인 방식(OAuth 2.1) — 2026-11-25 ──
// 지금까지는 주소에 열쇠를 넣었다(/u/:token/mcp). 주소가 새면 플래너가 열리고, Claude 커넥터 목록 등재도 안 된다.
// 여기서는 모두 같은 주소(/mcp)를 쓰고, Claude가 처음 연결할 때 이 서버의 연결 창을 띄운다. 예전 주소는 그대로 동작한다.
//   Claude → POST /mcp (토큰 없음) → 401 + 메타데이터 위치 → /oauth/register(DCR) → /oauth/authorize(연결 창) → /oauth/token → Bearer 토큰으로 /mcp
// 연결 창은 듀얼플래너 앱이다: /oauth/authorize가 요청을 적어 두고(rq:<rid>) 앱(APP_URL/?connect=rid)으로 보내면, 앱이 「허용」을 받아
// /oauth/approve에 자기 플래너 열쇠와 함께 알린다. 앱을 못 쓰는 경우를 위해 연결 주소를 붙여 넣는 창(/oauth/link)도 남겨 둔다.
// Claude 문서 기준: 401이어야 로그인이 시작되고, resource는 사용자가 넣는 주소와 같아야 하며, PKCE S256, 토큰 끝점은 form-urlencoded,
// 공개 클라이언트(none), refresh 토큰은 쓸 때마다 바꾼다. 콜백은 https://claude.ai/api/mcp/auth_callback, ChatGPT는 chatgpt.com, Claude Code는 loopback.
const OA_ACCESS_TTL = 7 * 86400, OA_REFRESH_TTL = 180 * 86400, OA_CODE_TTL = 300;
const oaStore = (env, body) => env.OAUTH.get(env.OAUTH.idFromName('v1')).fetch('https://oauth/', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
const oaRnd = p => p + [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');
const oaB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const oaEsc = t => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oaJson = (o, st, extra) => json(o, st || 200, Object.assign({ 'cache-control': 'no-store' }, extra || {}));
const oaErr = (error, desc, st) => oaJson({ error, error_description: desc }, st || 400);
function oaLoopback(u) { try { const x = new URL(u); return x.protocol === 'http:' && (x.hostname === 'localhost' || x.hostname === '127.0.0.1' || x.hostname === '[::1]'); } catch { return false; } }
// 돌아갈 주소는 아는 비서만: 아무 주소나 등록할 수 있으면 "허용만 눌러 주세요" 식으로 남의 플래너 열쇠를 낚을 수 있다
const OA_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com'];
function oaOkRedirect(u, env) { try { const x = new URL(u); if (x.hash) return false; if (oaLoopback(u)) return true;
  const more = String((env && env.OAUTH_REDIRECT_HOSTS) || '').split(',').map(t => t.trim()).filter(Boolean);
  return x.protocol === 'https:' && [...OA_HOSTS, ...more].includes(x.hostname); } catch { return false; } }
function oaRedirectMatches(list, u) { // 등록된 주소와 글자 그대로. loopback(Claude Code)만 포트를 빼고 맞춘다
  if (!Array.isArray(list)) return false;
  if (list.includes(u)) return true;
  if (!oaLoopback(u)) return false;
  const a = new URL(u);
  return list.some(r => { if (!oaLoopback(r)) return false; const b = new URL(r); return b.hostname === a.hostname && b.pathname === a.pathname; });
}
function oaWellKnown(req, path) {
  const origin = new URL(req.url).origin;
  if (path.startsWith('/.well-known/oauth-protected-resource'))
    return oaJson({ resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'], resource_name: 'DUAL Planner' }, 200, { 'cache-control': 'public, max-age=300' });
  return oaJson({
    issuer: origin, authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token', registration_endpoint: origin + '/oauth/register',
    response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'], scopes_supported: ['planner'], authorization_response_iss_parameter_supported: true,
  }, 200, { 'cache-control': 'public, max-age=300' });
}
async function oaRegister(req, env) {
  let b; try { b = await req.json(); } catch { return oaErr('invalid_client_metadata', 'not json'); }
  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.map(String).slice(0, 10) : [];
  if (!uris.length || !uris.every(u => oaOkRedirect(u, env))) return oaErr('invalid_redirect_uri', 'redirect_uris must be a known assistant callback or loopback');
  const client = { client_id: oaRnd('dpcl_').slice(0, 45), client_name: String(b.client_name || '').slice(0, 80), redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', client_id_issued_at: Math.floor(Date.now() / 1000) };
  await oaStore(env, { op: 'put', k: 'cl:' + client.client_id, v: client, ttl: 400 * 86400 });
  return oaJson(client, 201);
}
// 연결 창·오류 화면의 글. 브라우저 언어(Accept-Language)로 고른다
const OA_T = {
  ko: {"t": "듀얼플래너 — 비서 연결", "h": "연결 주소로 연결", "ai": "AI 비서", "app": "{a} 앱이 내 플래너를 읽고 할 일·메모를 적을 수 있게 됩니다.", "back": "돌아갈 곳", "p": "앱에서 「허용」을 누를 수 없을 때 쓰는 방법이에요. 전에 비서에 넣어 둔 연결 주소(…/u/…/mcp)를 붙여 넣으세요.", "l": "연결 주소", "b": "연결", "s": "붙여 넣은 주소는 내 플래너를 확인하는 데만 쓰고, 비서에는 언제든 끊을 수 있는 연결 열쇠만 건넵니다.", "no": "연결할 수 없어요", "e1": "알 수 없는 앱이에요. 비서에서 커넥터를 지우고 다시 추가해 주세요.", "e2": "돌아갈 주소가 등록된 것과 달라요.", "e3": "연결 요청이 끝났어요. 비서에서 「연결」을 다시 눌러 주세요.", "e4": "여러 번 틀렸어요. 10분 뒤에 다시 해 주세요.", "e5": "이 주소의 플래너를 찾지 못했어요. 연결 주소를 그대로 붙여 넣어 주세요."},
  en: {"t": "DUAL Planner — Connect an AI assistant", "h": "Connect with your connection address", "ai": "AI assistant", "app": "{a} will be able to read your planner and write to-dos and notes in it.", "back": "Returns to", "p": "Use this when you can’t tap Allow in the app. Paste the connection address you gave your assistant before (…/u/…/mcp).", "l": "Connection address", "b": "Connect", "s": "The address is used only to find your planner. Your assistant gets a separate key that you can revoke at any time.", "no": "Can’t connect", "e1": "We don’t recognize this app. Remove the connector in your assistant and add it again.", "e2": "The return address doesn’t match the registered one.", "e3": "This connection request has expired. Choose Connect in your assistant again.", "e4": "Too many attempts. Please try again in 10 minutes.", "e5": "We couldn’t find a planner at this address. Paste the connection address exactly as it is."},
  ja: {"t": "DUAL Planner — AI連携", "h": "接続アドレスで連携する", "ai": "AIアシスタント", "app": "{a}が、あなたの手帳を読み、やることやメモを書けるようになります。", "back": "戻り先", "p": "アプリで「許可」を押せないときの方法です。以前アシスタントに入れた接続アドレス(…/u/…/mcp)を貼り付けてください。", "l": "接続アドレス", "b": "連携する", "s": "貼り付けたアドレスは手帳を確認するためだけに使います。アシスタントには、いつでも解除できる接続キーだけを渡します。", "no": "連携できませんでした", "e1": "不明なアプリです。アシスタント側でコネクタを削除し、もう一度追加してください。", "e2": "戻り先のアドレスが登録されたものと違います。", "e3": "連携リクエストの有効期限が切れました。アシスタントでもう一度「連携」を押してください。", "e4": "何度か間違えました。10分後にもう一度お試しください。", "e5": "このアドレスの手帳が見つかりませんでした。接続アドレスをそのまま貼り付けてください。"},
  "zh-Hans": {"t": "DUAL Planner — 连接 AI 助理", "h": "用连接地址连接", "ai": "AI 助理", "app": "{a} 将可以读取你的计划本，并写入待办和备忘。", "back": "返回到", "p": "无法在应用里点“允许”时使用此方法。请粘贴之前填到助理里的连接地址（…/u/…/mcp）。", "l": "连接地址", "b": "连接", "s": "粘贴的地址只用来确认你的计划本。助理只会拿到一把可以随时断开的连接密钥。", "no": "无法连接", "e1": "无法识别此应用。请在助理中删除连接器后重新添加。", "e2": "返回地址与登记的不一致。", "e3": "连接请求已过期。请在助理中重新点“连接”。", "e4": "错误次数过多。请 10 分钟后再试。", "e5": "没有找到这个地址的计划本。请原样粘贴连接地址。"},
  "zh-Hant": {"t": "DUAL Planner — 連接 AI 助理", "h": "用連接位址連接", "ai": "AI 助理", "app": "{a} 將可以讀取你的手帳，並寫入待辦和備忘。", "back": "返回到", "p": "無法在 App 裡點「允許」時使用此方法。請貼上之前填到助理裡的連接位址（…/u/…/mcp）。", "l": "連接位址", "b": "連接", "s": "貼上的位址只用來確認你的手帳。助理只會拿到一把可以隨時中斷的連接金鑰。", "no": "無法連接", "e1": "無法識別此 App。請在助理中刪除連接器後重新加入。", "e2": "返回位址與登記的不一致。", "e3": "連接要求已過期。請在助理中重新點「連接」。", "e4": "錯誤次數過多。請 10 分鐘後再試。", "e5": "找不到這個位址的手帳。請原樣貼上連接位址。"},
  es: {"t": "DUAL Planner — Conectar un asistente de IA", "h": "Conectar con tu dirección de conexión", "ai": "Asistente de IA", "app": "{a} podrá leer tu agenda y anotar en ella tareas y notas.", "back": "Vuelve a", "p": "Usa esta opción si no puedes pulsar Permitir en la app. Pega la dirección de conexión que le diste antes a tu asistente (…/u/…/mcp).", "l": "Dirección de conexión", "b": "Conectar", "s": "La dirección solo se usa para encontrar tu agenda. Tu asistente recibe una clave aparte que puedes revocar cuando quieras.", "no": "No se puede conectar", "e1": "No reconocemos esta app. Elimina el conector en tu asistente y añádelo de nuevo.", "e2": "La dirección de retorno no coincide con la registrada.", "e3": "La solicitud de conexión ha caducado. Pulsa Conectar otra vez en tu asistente.", "e4": "Demasiados intentos. Prueba de nuevo en 10 minutos.", "e5": "No encontramos ninguna agenda en esta dirección. Pega la dirección de conexión tal cual."},
  de: {"t": "DUAL Planner — KI-Assistent verbinden", "h": "Mit deiner Verbindungsadresse verbinden", "ai": "KI-Assistent", "app": "{a} kann dann deinen Planer lesen und Aufgaben und Notizen eintragen.", "back": "Zurück zu", "p": "Nutze diesen Weg, wenn du in der App nicht auf „Erlauben“ tippen kannst. Füge die Verbindungsadresse ein, die du deinem Assistenten früher gegeben hast (…/u/…/mcp).", "l": "Verbindungsadresse", "b": "Verbinden", "s": "Die Adresse dient nur dazu, deinen Planer zu finden. Dein Assistent bekommt einen eigenen Schlüssel, den du jederzeit widerrufen kannst.", "no": "Verbindung nicht möglich", "e1": "Diese App ist unbekannt. Entferne den Connector in deinem Assistenten und füge ihn neu hinzu.", "e2": "Die Rücksprungadresse stimmt nicht mit der registrierten überein.", "e3": "Die Verbindungsanfrage ist abgelaufen. Wähle in deinem Assistenten erneut „Verbinden“.", "e4": "Zu viele Versuche. Bitte versuche es in 10 Minuten noch einmal.", "e5": "Unter dieser Adresse wurde kein Planer gefunden. Füge die Verbindungsadresse unverändert ein."},
  fr: {"t": "DUAL Planner — Connecter un assistant IA", "h": "Se connecter avec votre adresse de connexion", "ai": "Assistant IA", "app": "{a} pourra lire votre agenda et y noter des tâches et des notes.", "back": "Retour vers", "p": "À utiliser si vous ne pouvez pas toucher Autoriser dans l’app. Collez l’adresse de connexion donnée auparavant à votre assistant (…/u/…/mcp).", "l": "Adresse de connexion", "b": "Connecter", "s": "L’adresse sert uniquement à retrouver votre agenda. Votre assistant reçoit une clé distincte, révocable à tout moment.", "no": "Connexion impossible", "e1": "Cette app est inconnue. Supprimez le connecteur dans votre assistant, puis ajoutez-le à nouveau.", "e2": "L’adresse de retour ne correspond pas à celle enregistrée.", "e3": "La demande de connexion a expiré. Choisissez à nouveau Connecter dans votre assistant.", "e4": "Trop de tentatives. Réessayez dans 10 minutes.", "e5": "Aucun agenda trouvé à cette adresse. Collez l’adresse de connexion telle quelle."},
};
function reqLang(req) {
  for (const x of String(req.headers.get('accept-language') || '').toLowerCase().split(',')) { const c = x.split(';')[0].trim();
    if (c.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(c) ? 'zh-Hant' : 'zh-Hans'; const b = c.slice(0, 2); if (OA_T[b] && !/^[a-z]{3}/.test(c)) return b; }
  return 'en'; }
function oaLinkPage(req, rid, rq, err) {
  const lg = reqLang(req), L = OA_T[lg], msg = err ? L[err] : '';
  let host = ''; try { host = new URL(rq.redirect_uri).host; } catch {}
  return new Response(`<!doctype html><html lang="${lg}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${L.t}</title>
<style>*{box-sizing:border-box}body{margin:0;background:#F3F1EA;color:#1D2330;font:15px/1.6 -apple-system,"Apple SD Gothic Neo","Noto Sans KR","Malgun Gothic",sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:20px}
main{width:100%;max-width:420px;background:#fff;border:1px solid #E2DED2;border-radius:16px;padding:28px 26px}h1{font-size:20px;margin:0 0 6px}p{margin:0 0 14px;color:#4A5160;font-size:14px}
.app{background:#FFF8D6;border:1px solid #EFDF9A;border-radius:10px;padding:10px 12px;font-size:13px;margin-bottom:16px}ol{margin:0 0 14px;padding-left:20px;font-size:14px;color:#4A5160}
label{display:block;font-size:13px;color:#5F6670;margin:10px 0 4px}input[type=text]{width:100%;font:inherit;padding:10px 12px;border:1px solid #D5D9DF;border-radius:10px}
button{width:100%;margin-top:18px;font:inherit;font-weight:600;padding:11px;border:0;border-radius:10px;background:#1F2A44;color:#fff;cursor:pointer}
.err{background:#FDECEC;border:1px solid #F3B9B9;color:#8A1C1C;border-radius:10px;padding:9px 12px;font-size:13px;margin-bottom:12px}small{display:block;margin-top:14px;color:#6B727C;font-size:12px;line-height:1.6}</style></head>
<body><main><h1>${L.h}</h1>
<div class="app">${L.app.replace('{a}', () => '<b>' + oaEsc(rq.client_name || L.ai) + '</b>')}<br>${L.back}: <b>${oaEsc(host)}</b></div>
${msg ? `<div class="err">${oaEsc(msg)}</div>` : ''}
<p>${L.p}</p>
<form method="post" action="/oauth/link"><input type="hidden" name="rid" value="${oaEsc(rid)}">
<label for="l">${L.l}</label><input id="l" type="text" name="link" autocomplete="off" autocapitalize="off" spellcheck="false" required autofocus placeholder="https://…/u/…/mcp">
<button type="submit">${L.b}</button></form>
<small>${L.s}</small></main></body></html>`,
    { status: msg ? 400 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });
}
const oaPlain = (req, err) => { const lg = reqLang(req), L = OA_T[lg]; return new Response(`<!doctype html><html lang="${lg}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DUAL Planner</title><body style="font:15px/1.6 sans-serif;padding:40px;max-width:520px;margin:auto"><h3>${L.no}</h3><p>${oaEsc(L[err])}</p>`, { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } }); };
const oaAppUrl = env => String(env.APP_URL || 'https://app.contenthibi.com').replace(/\/+$/, '');
// 돌아갈 때 iss(이 서버 주소)를 붙인다(RFC 9207). ChatGPT는 이게 있어야 앱마다 바뀌지 않는 콜백 주소를 쓴다
const oaBackUrl = (rq, params) => { const u = new URL(rq.redirect_uri); Object.entries(Object.assign({}, params, { iss: rq.iss })).forEach(([k, v]) => { if (v != null && v !== '') u.searchParams.set(k, v); }); return u.toString(); };
const oa302 = to => new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store' } });
// 비서가 보낸 연결 요청을 확인해 적어 두고, 「허용」을 받으러 앱으로 보낸다
async function oaAuthorize(req, env) {
  const q = Object.fromEntries(new URL(req.url).searchParams);
  // 클라이언트와 돌아갈 주소가 확인되기 전에는 그 주소로 보내지 않는다
  const client = (await oaStore(env, { op: 'get', k: 'cl:' + String(q.client_id || '') })).v;
  if (!client) return oaPlain(req, 'e1');
  if (!oaRedirectMatches(client.redirect_uris, String(q.redirect_uri || '')) || !oaOkRedirect(q.redirect_uri, env)) return oaPlain(req, 'e2');
  const rq = { client_id: client.client_id, client_name: client.client_name, redirect_uri: q.redirect_uri, state: q.state || '', cc: q.code_challenge || '', iss: new URL(req.url).origin };
  if (q.response_type !== 'code') return oa302(oaBackUrl(rq, { error: 'unsupported_response_type', state: rq.state }));
  if (!rq.cc || (q.code_challenge_method || 'plain') !== 'S256') return oa302(oaBackUrl(rq, { error: 'invalid_request', error_description: 'PKCE S256 required', state: rq.state }));
  const rid = oaRnd('dpq_');
  await oaStore(env, { op: 'put', k: 'rq:' + rid, v: rq, ttl: 900 });
  return oa302(oaAppUrl(env) + '/?connect=' + rid);
}
// 플래너가 확인되면 인가 코드를 만들어 비서에게 돌아갈 주소를 준다(요청은 한 번만 쓸 수 있다)
async function oaGrant(env, rid, rq, pt) {
  await oaStore(env, { op: 'del', k: 'rq:' + rid });
  // 허용한 순간 플래너에 「연결됨」을 적어 둔다. 비서가 처음 읽으러 올 때까지 앱에 「연결 안 됨」으로 보이던 것을 없앤다
  try { const S0 = JSON.parse(await env.PLANNER.get('u:' + pt) || 'null'); if (S0) { S0.agent = Object.assign({}, S0.agent, { name: (S0.agent && S0.agent.name) || rq.client_name || 'agent', at: new Date().toISOString(), via: 'oauth', off: false }); await env.PLANNER.put('u:' + pt, JSON.stringify(S0)); } } catch (e) {}
  const code = oaRnd('dpc_');
  await oaStore(env, { op: 'put', k: 'cd:' + code, v: { pt, client_id: rq.client_id, redirect_uri: rq.redirect_uri, cc: rq.cc }, ttl: OA_CODE_TTL });
  return oaBackUrl(rq, { code, state: rq.state });
}
// 앱이 부른다: GET /oauth/request?rid= (누가 연결하려는지), POST /oauth/approve {rid, token} 또는 {rid, deny:true}
async function oaRequest(req, env) {
  const rid = new URL(req.url).searchParams.get('rid') || '', rq = (await oaStore(env, { op: 'get', k: 'rq:' + rid })).v;
  if (!rq) return oaErr('expired', 'request is missing or expired', 404);
  let host = ''; try { host = new URL(rq.redirect_uri).host; } catch {}
  return oaJson({ ok: true, client_name: rq.client_name || '', host });
}
// 앱이 브라우저에 건네는 일회용 표: 앱이 Claude의 커넥터 화면을 열기 전에 받아 브라우저에 심어 둔다.
// 표가 있는 브라우저는 로그인이나 앱 전환 없이 「허용」만 누르면 된다. 30분 동안, 비서 연결 허용에만 쓴다.
async function oaHandoff(req, env, token) {
  if (req.method !== 'POST') return oaErr('invalid_request', 'method', 405);
  if (!(await env.PLANNER.get('u:' + token))) return oaErr('unknown_planner', 'planner not found', 404);
  const code = oaRnd('dph_').slice(0, 52);
  await oaStore(env, { op: 'put', k: 'ho:' + code, v: { pt: token }, ttl: 1800 });
  return oaJson({ ok: true, code, ttl: 1800 });
}
async function oaApprove(req, env) {
  let b; try { b = await req.json(); } catch { return oaErr('invalid_request', 'not json'); }
  const rid = String(b.rid || ''), rq = (await oaStore(env, { op: 'get', k: 'rq:' + rid })).v;
  if (!rq) return oaErr('expired', 'request is missing or expired', 404);
  // hold: 폰 앱에서 허용한 경우. 비서 쪽으로 돌아가는 일은 연결을 시작한 브라우저 창이 해야 하므로(그 창에 비서의 로그인이 있다)
  // 돌아갈 주소를 적어 두기만 하고, 그 창이 /oauth/poll로 받아 간다.
  const done = async to => { if (!b.hold) return oaJson({ ok: true, redirect: to }); await oaStore(env, { op: 'put', k: 'ok:' + rid, v: { to }, ttl: 600 }); return oaJson({ ok: true, held: true }); };
  if (b.deny) { await oaStore(env, { op: 'del', k: 'rq:' + rid }); return done(oaBackUrl(rq, { error: 'access_denied', state: rq.state })); }
  let pt = String(b.token || '');
  if (!pt && /^dph_[0-9a-f]{20,80}$/.test(String(b.handoff || ''))) { const ho = (await oaStore(env, { op: 'get', k: 'ho:' + b.handoff })).v; if (!ho) return oaErr('expired_handoff', 'handoff is missing or expired', 410); pt = ho.pt; }
  if (!TOKEN_RE.test(pt) || !(await env.PLANNER.get('u:' + pt))) return oaErr('unknown_planner', 'planner not found', 404);
  return done(await oaGrant(env, rid, rq, pt));
}
// 연결을 시작한 브라우저 창이 묻는다: 폰 앱에서 허용(또는 취소)했나?
async function oaPoll(req, env) {
  const rid = new URL(req.url).searchParams.get('rid') || '';
  const ok = (await oaStore(env, { op: 'take', k: 'ok:' + rid })).v;
  if (ok) return oaJson({ ok: true, redirect: ok.to });
  if ((await oaStore(env, { op: 'get', k: 'rq:' + rid })).v) return oaJson({ ok: true, pending: true });
  return oaErr('expired', 'request is missing or expired', 404);
}
// 앱에서 허용할 수 없을 때: 연결 주소를 붙여 넣는 창
async function oaLink(req, env) {
  let rid, form = null;
  if (req.method === 'POST') { form = Object.fromEntries((await req.formData()).entries()); rid = String(form.rid || ''); } else rid = new URL(req.url).searchParams.get('rid') || '';
  const rq = (await oaStore(env, { op: 'get', k: 'rq:' + rid })).v;
  if (!rq) return oaPlain(req, 'e3');
  if (!form) return oaLinkPage(req, rid, rq);
  const ip = req.headers.get('cf-connecting-ip') || 'x';
  const fails = (await oaStore(env, { op: 'get', k: 'fail:' + ip })).v || 0;
  if (fails >= 10) return oaLinkPage(req, rid, rq, 'e4');
  const raw = String(form.link || '').trim(), m = raw.match(/\/u\/([A-Za-z0-9_-]{16,64})\/mcp/);
  const pt = m ? m[1] : (TOKEN_RE.test(raw) ? raw : '');
  if (!pt || !(await env.PLANNER.get('u:' + pt))) {
    await oaStore(env, { op: 'put', k: 'fail:' + ip, v: fails + 1, ttl: 600 });
    return oaLinkPage(req, rid, rq, 'e5');
  }
  return oa302(await oaGrant(env, rid, rq, pt));
}
async function oaIssue(env, pt, client_id) {
  const at = oaRnd('dpa_'), rt = oaRnd('dpr_');
  await oaStore(env, { op: 'put', k: 'at:' + at, v: { pt, client_id }, ttl: OA_ACCESS_TTL });
  await oaStore(env, { op: 'put', k: 'rt:' + rt, v: { pt, client_id }, ttl: OA_REFRESH_TTL });
  return oaJson({ access_token: at, token_type: 'Bearer', expires_in: OA_ACCESS_TTL, refresh_token: rt, scope: 'planner' });
}
async function oaToken(req, env) {
  let f; try { f = Object.fromEntries((await req.formData()).entries()); } catch { return oaErr('invalid_request', 'use application/x-www-form-urlencoded'); }
  if (f.grant_type === 'authorization_code') {
    const c = (await oaStore(env, { op: 'take', k: 'cd:' + String(f.code || '') })).v; // 한 번만 쓸 수 있다
    if (!c) return oaErr('invalid_grant', 'code is missing, used or expired');
    if (f.client_id && f.client_id !== c.client_id) return oaErr('invalid_grant', 'client_id mismatch');
    if (f.redirect_uri && f.redirect_uri !== c.redirect_uri) return oaErr('invalid_grant', 'redirect_uri mismatch');
    const v = String(f.code_verifier || '');
    if (!v || oaB64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v))) !== c.cc) return oaErr('invalid_grant', 'code_verifier mismatch');
    return oaIssue(env, c.pt, c.client_id);
  }
  if (f.grant_type === 'refresh_token') {
    const r = (await oaStore(env, { op: 'take', k: 'rt:' + String(f.refresh_token || '') })).v; // 쓸 때마다 새것으로
    if (!r) return oaErr('invalid_grant', 'refresh token is missing or expired');
    if (f.client_id && f.client_id !== r.client_id) return oaErr('invalid_grant', 'client_id mismatch');
    return oaIssue(env, r.pt, r.client_id);
  }
  return oaErr('unsupported_grant_type', 'authorization_code or refresh_token');
}
async function mcpOAuth(req, env) {
  const origin = new URL(req.url).origin;
  const need = extra => json({ error: 'unauthorized' }, 401, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"` + (extra || ''), 'access-control-expose-headers': 'mcp-session-id, www-authenticate' });
  const t = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!t.startsWith('dpa_')) return need();
  const a = (await oaStore(env, { op: 'get', k: 'at:' + t })).v;
  if (!a) return need(', error="invalid_token"');
  return mcp(req, env, a.pt);
}
// 로그인 연결의 클라이언트·인가 코드·토큰 저장소. 인가 코드는 연결 직후 다른 지역(Anthropic 서버)에서 바로 읽어야 해서 KV(반영이 늦을 수 있음) 대신 여기에 둔다.
// ── 사용 기록·의견 저장소 ──
// 플래너마다 한 줄: 단계에 처음 닿은 날짜와 쓴 날짜만 담는다(적은 글은 없다). 관리자 화면의 깔때기·유지율·결제·의견이 여기서 나온다
const kstDay = (ms) => new Date((ms || Date.now()) + 9 * 3600000).toISOString().slice(0, 10);
const dayAdd = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const EV_STEPS = ['open', 'go', 'type', 'intro', 'lask', 'lgo', 'lno', 'dump', 'aw3', 'pick', 'subview', 'buytap', 'buy', 'redeem'];
// 상점이 준 값 글자("₩26,000", "$14.99", "14,99 €")를 통화 기호와 수로 나눈다. 끝이 두 자리면 소수점으로 읽는다. 못 읽으면 cur가 빈칸
const priceOf = p => {
  const m = String(p || '').match(/\d[\d.,\s]*/); if (!m) return { cur: '', n: 0 };
  const num = m[0].trim(), dec = num.match(/[.,](\d{2})$/), whole = (dec ? num.slice(0, -3) : num).replace(/\D/g, '');
  return { cur: String(p).replace(m[0], '').trim(), n: Number(whole + (dec ? '.' + dec[1] : '')) };
};
export class StatsStore {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS trace (id TEXT PRIMARY KEY, first TEXT, last TEXT, acct INTEGER DEFAULT 0, dev INTEGER DEFAULT 0, d TEXT);
      CREATE TABLE IF NOT EXISTS pay (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, tok TEXT, r TEXT, code TEXT, st TEXT, price TEXT, ver TEXT, dev INTEGER DEFAULT 0, acct TEXT);
      CREATE TABLE IF NOT EXISTS opinion (n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT, tok TEXT, text TEXT, ver TEXT, plat TEXT, day INTEGER, email TEXT, log TEXT);
      CREATE TABLE IF NOT EXISTS spend (day TEXT PRIMARY KEY, won INTEGER);`);
  }
  async fetch(req) {
    const b = await req.json();
    if (b.op === 'ev') return Response.json(this.ev(b));
    if (b.op === 'opinion') { this.sql.exec('INSERT INTO opinion (at, tok, text, ver, plat, day, email, log) VALUES (?,?,?,?,?,?,?,?)', new Date().toISOString(), b.tok, b.text, b.ver || '', b.plat || '', b.day || 0, b.email || '', b.log || ''); return Response.json({ ok: true }); }
    if (b.op === 'stats') return Response.json(this.stats(b));
    if (b.op === 'quick') return Response.json(this.quick(b));
    if (b.op === 'spend') { this.sql.exec('INSERT INTO spend (day, won) VALUES (?,?) ON CONFLICT(day) DO UPDATE SET won = excluded.won', b.day, b.won); return Response.json({ ok: true }); }
    if (b.op === 'drop') { this.sql.exec('DELETE FROM trace WHERE id = ?', b.tok); this.sql.exec('DELETE FROM pay WHERE tok = ?', b.tok); this.sql.exec('DELETE FROM opinion WHERE tok = ?', b.tok); return Response.json({ ok: true }); }
    return new Response('bad op', { status: 400 });
  }
  ev(b) {
    const row = this.sql.exec('SELECT first, d FROM trace WHERE id = ?', b.tok).toArray()[0];
    const d = row ? JSON.parse(row.d) : { s: {}, days: [], f: {} };
    const first = row ? row.first : b.first;
    for (const k of EV_STEPS) { const v = (b.s || {})[k]; if (DAY_RE.test(v || '') && (!d.s[k] || v < d.s[k])) d.s[k] = v; }
    if (!d.days.includes(b.day)) { d.days.push(b.day); d.days.sort(); if (d.days.length > 120) d.days = d.days.slice(0, 20).concat(d.days.slice(-100)); }
    if (Number.isFinite(b.lines) && b.day === first) d.lines = Math.max(d.lines || 0, Math.min(999, b.lines));
    const f = b.f || {}; d.f = { n: f.n || d.f.n ? 1 : 0, a: f.a || d.f.a ? 1 : 0, c: f.c || d.f.c ? 1 : 0 };
    if (!row) { d.v0 = b.ver || ''; d.p0 = b.plat || ''; } // 처음 연 버전·기기는 첫 기록 때 고정한다(ver는 마지막 버전으로 바뀐다)
    if (!row && b.fr) d.fr = 1; // 첫 화면 단계(시작하기·입력 시작)를 보내는 버전에서 연 사람
    if (!d.cc && b.cc) d.cc = b.cc; // 처음 잡힌 나라(접속 위치). 광고를 나라별로 돌려서 나라로 나눠 본다
    d.ver = b.ver || d.ver || ''; d.plat = b.plat || d.plat || ''; d.lang = b.lang || d.lang || '';
    this.sql.exec('INSERT INTO trace (id, first, last, acct, dev, d) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET last = excluded.last, acct = max(acct, excluded.acct), dev = max(dev, excluded.dev), d = excluded.d',
      b.tok, first, b.day, b.acct ? 1 : 0, b.dev ? 1 : 0, JSON.stringify(d));
    for (const p of (b.pay || []).slice(0, 10)) this.sql.exec('INSERT INTO pay (at, tok, r, code, st, price, ver, dev, acct) VALUES (?,?,?,?,?,?,?,?,?)', new Date().toISOString(), b.tok, String(p.r || '').slice(0, 12), String(p.code || '').slice(0, 90), String(p.st || '').slice(0, 4), String(p.price || '').slice(0, 16), b.ver || '', b.dev ? 1 : 0, b.email || '');
    return { ok: true };
  }
  // 빠른 화면: 날마다 매출(결제 완료, 코드 사용 제외)·광고비·처음 연 사람·쓴 사람과, 그 기간에 처음 연 사람의 핵심 단계. 개발 기기는 뺀다
  quick(b) {
    const td = kstDay(), n = Math.min(90, Math.max(1, b.days || 7)), from = dayAdd(td, 1 - n);
    const rows = this.sql.exec('SELECT id, first, acct, d FROM trace WHERE dev = 0').toArray().map(r => Object.assign({ id: r.id, first: r.first, acct: r.acct }, JSON.parse(r.d)));
    const spend = {}; this.sql.exec('SELECT day, won FROM spend WHERE day >= ?', from).toArray().forEach(r => { spend[r.day] = r.won; });
    const days = [...Array(n)].map((_, i) => ({ day: dayAdd(td, -i), sales: {}, paid: 0, spend: null, fresh: 0, active: 0 })), by = Object.fromEntries(days.map(x => [x.day, x]));
    for (const x of days) if (x.day in spend) x.spend = spend[x.day];
    for (const t of rows) { if (by[t.first]) by[t.first].fresh++; for (const d of t.days || []) if (by[d]) by[d].active++; }
    for (const p of this.sql.exec("SELECT at, price FROM pay WHERE r = 'ok' AND code <> 'code' AND dev = 0").toArray()) {
      const x = by[kstDay(Date.parse(p.at))]; if (!x) continue; x.paid++;
      const m = priceOf(p.price); x.sales[m.cur] = Math.round(((x.sales[m.cur] || 0) + m.n) * 100) / 100;
    }
    const N = rows.filter(t => t.first >= from), ret = N.filter(t => dayAdd(t.first, 1) <= td), w7 = dayAdd(td, -6);
    // 할 일을 적었나: dump는 첫 적기 칸만, intro는 할 일 추가나 로그인 때 찍힌다. 로그인 안 한 사람의 intro는 할 일 추가다
    const wrote = t => t.s.dump || t.lines > 0 || (t.s.intro && !t.acct);
    return { days, active7: rows.filter(t => (t.days || []).some(d => d >= w7)).length, fresh: N.length, wrote: N.filter(wrote).length, ask: N.filter(t => t.acct && !wrote(t)).map(t => t.id), agent: N.filter(t => t.f && t.f.a).length,
      back: { n: ret.filter(t => (t.days || []).some(d => d > t.first)).length, base: ret.length } };
  }
  stats(b) {
    const td = kstDay(), from = DAY_RE.test(b.since || '') && b.since <= td ? b.since : dayAdd(td, -(Math.min(365, Math.max(1, b.days || 30)) - 1));
    const ccOf = t => t.cc === 'KR' || t.cc === 'US' ? t.cc : t.cc ? 'etc' : '?';
    const all = this.sql.exec('SELECT id, first, last, acct, dev, d FROM trace WHERE first >= ?', from).toArray().map(r => Object.assign({ id: r.id, first: r.first, acct: r.acct, dev: r.dev }, JSON.parse(r.d)));
    const T0 = all.filter(t => (b.dev || !t.dev) && (!b.login || t.acct)), T = T0.filter(t => !b.cc || ccOf(t) === b.cc);
    const on = (t, n) => t.days.some(x => x >= dayAdd(t.first, n)), can = (t, n) => dayAdd(t.first, n) <= td;
    const step = (key, label, f, base) => { const B = base ? T.filter(base) : T; return { key, label, n: B.filter(f).length, base: B.length }; };
    const funnel = [
      step('open', '앱 처음 열기', () => true),
      step('intro', '첫 소개 끝', t => t.s.intro),
      step('dump', '첫 적기(처음 1줄 · 뒤로 3줄)', t => t.s.dump),
      step('agent', 'Claude 연결', t => t.f && t.f.a),
      step('aw3', 'Claude가 3번 이상 적음', t => t.s.aw3),
      step('d1', '다음 날 다시 열기', t => on(t, 1), t => can(t, 1)),
      step('pick', '아침 오늘 고르기 사용', t => t.s.pick, t => can(t, 1)),
      step('d3', '3일째에도 사용', t => on(t, 2), t => can(t, 2)),
      step('d7', '7일째에도 사용', t => on(t, 6), t => can(t, 6)),
      step('d14', '14일째에도 사용', t => on(t, 13), t => can(t, 13)),
      step('acct', '계정 로그인(가입)', t => t.acct),
      step('subview', '속지 화면 열기', t => t.s.subview),
      step('buytap', '구매 단추 누름', t => t.s.buytap),
      step('buy', '속지 구매', t => t.s.buy),
    ];
    // 나라별: 광고(한국·미국)를 나눠 보려고, 같은 기간·조건에서 나라만 바꿔 핵심 단계를 센다
    const rt = (A, f, base) => { const B = base ? A.filter(base) : A; return { n: B.filter(f).length, base: B.length }; };
    const countries = ['KR', 'US', 'etc', '?'].map(k => { const A = T0.filter(t => ccOf(t) === k); return { cc: k, n: A.length, intro: rt(A, t => t.s.intro), dump: rt(A, t => t.s.dump), acct: rt(A, t => t.acct), d1: rt(A, t => on(t, 1), t => can(t, 1)), d7: rt(A, t => on(t, 6), t => can(t, 6)), buytap: rt(A, t => t.s.buytap), buy: rt(A, t => t.s.buy) }; }).filter(x => x.n);
    // 처음 연 버전별 첫 화면: 어디서 멈추나. 버전 기록 전 사람은 하루만 쓴 사람은 그 버전, 아니면 설치일에 상점에 있던 버전으로 어림한다
    const isOne = t => (t.days || []).length <= 1, appV = t => (t.p0 || t.plat) === 'web' ? '웹' : '';
    const vStart = {}; T.forEach(t => { if (appV(t) || !isOne(t) || !t.ver) return; if (!vStart[t.ver] || t.first < vStart[t.ver]) vStart[t.ver] = t.first; });
    const v0Of = t => appV(t) || t.v0 || (isOne(t) ? t.ver : Object.keys(vStart).filter(v => vStart[v] <= t.first).sort((x, y) => vStart[y].localeCompare(vStart[x]) || y.localeCompare(x, undefined, { numeric: true }))[0] || t.ver) || '?';
    const vm = new Map(); T.forEach(t => { const k = v0Of(t); if (!vm.has(k)) vm.set(k, []); vm.get(k).push(t); });
    const byVer = [...vm.entries()].sort((a, b2) => a[0] === '웹' ? 1 : b2[0] === '웹' ? -1 : b2[0].localeCompare(a[0], undefined, { numeric: true })).map(([v, A]) => { const F = A.filter(t => t.fr); return { v, n: A.length, fr: F.length, go: rt(F, t => t.s.go), type: rt(F, t => t.s.type), dump: rt(A, t => t.s.dump), add: rt(A, t => t.s.intro), lask: rt(A, t => t.s.lask), lgo: rt(A, t => t.s.lgo, t => t.s.lask), lno: rt(A, t => t.s.lno, t => t.s.lask), d1: rt(A, t => on(t, 1), t => can(t, 1)) }; });
    // 설치한 주(월요일 시작)별 유지율
    const wk = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return x.toISOString().slice(0, 10); };
    const cm = new Map(); T.forEach(t => { const k = wk(t.first); if (!cm.has(k)) cm.set(k, []); cm.get(k).push(t); });
    const cohorts = [...cm.entries()].sort((a, b2) => a[0] < b2[0] ? -1 : 1).slice(-8).map(([week, L]) => ({ week, n: L.length, r: [1, 2, 6, 13, 29].map(n => { const B = L.filter(t => can(t, n)); return B.length ? { n: B.filter(t => on(t, n)).length, base: B.length } : null; }) }));
    // 7일째에 남은 사람과 떠난 사람
    const E = T.filter(t => can(t, 6)), S = E.filter(t => on(t, 6)), L = E.filter(t => !on(t, 6));
    const avg = (A, f) => A.length ? Math.round(A.reduce((x, t) => x + (f(t) || 0), 0) / A.length * 10) / 10 : null, pct = (A, f) => A.length ? Math.round(A.filter(f).length / A.length * 100) : null;
    const side = A => ({ n: A.length, lines: avg(A, t => t.lines), notify: pct(A, t => t.f.n), agent: pct(A, t => t.f.a), cal: pct(A, t => t.f.c) });
    // 결제
    const pays = this.sql.exec('SELECT at, tok, r, code, st, price, ver, dev, acct FROM pay ORDER BY n DESC LIMIT 200').toArray().map(p => ({ at: p.at, who: p.acct || p.tok.slice(0, 6), r: p.r, code: p.code, st: p.st, price: p.price, ver: p.ver, dev: p.dev }));
    const every = this.sql.exec('SELECT first, dev, d FROM trace').toArray().filter(r => b.dev || !r.dev).map(r => Object.assign({ first: r.first }, JSON.parse(r.d)));
    const payCount = {}; this.sql.exec('SELECT r, COUNT(*) c FROM pay WHERE (? = 1 OR dev = 0) GROUP BY r', b.dev ? 1 : 0).toArray().forEach(r => { payCount[r.r] = r.c; });
    const errs = this.sql.exec("SELECT code, COUNT(*) c FROM pay WHERE r NOT IN ('ok','canceled','pending') AND (? = 1 OR dev = 0) GROUP BY code ORDER BY c DESC LIMIT 8", b.dev ? 1 : 0).toArray();
    const paySum = { bought: every.filter(t => t.s.buy).length, trial: every.filter(t => !t.s.buy && dayAdd(t.first, 30) >= td).length, lapsed: every.filter(t => !t.s.buy && dayAdd(t.first, 30) < td).length, results: payCount, errors: errs };
    const opinions = this.sql.exec('SELECT at, tok, text, ver, plat, day, email, log FROM opinion ORDER BY n DESC LIMIT 100').toArray().map(o => ({ at: o.at, who: o.email || o.tok.slice(0, 6), text: o.text, ver: o.ver, plat: o.plat, day: o.day, log: o.log }));
    // 모니터링: 최근 14일 날짜별 새로 연 사람·쓴 사람, 지난 7일 쓴 사람의 버전·언어·연결 비율
    const rows = this.sql.exec('SELECT id, first, last, acct, dev, d FROM trace').toArray().filter(r => b.dev || !r.dev).map(r => Object.assign({ id: r.id, first: r.first, last: r.last, acct: r.acct, dev: r.dev }, JSON.parse(r.d)));
    const freshBy = (x, k) => rows.filter(t => t.first === x && ccOf(t) === k).length;
    const series = [...Array(14)].map((_, i) => { const x = dayAdd(td, i - 13); return { day: x, fresh: rows.filter(t => t.first === x).length, kr: freshBy(x, 'KR'), us: freshBy(x, 'US'), active: rows.filter(t => (t.days || []).includes(x)).length }; });
    const w7 = dayAdd(td, -6), w14 = dayAdd(td, -13), A7 = rows.filter(t => (t.days || []).some(x => x >= w7));
    const dist = k => { const m = {}; A7.forEach(t => { const v = t[k] || '?'; m[v] = (m[v] || 0) + 1; }); return Object.entries(m).sort((x, y) => y[1] - x[1]).slice(0, 8); };
    const monitor = { series, all: rows.length, active7: A7.length, agent7: A7.filter(t => t.f && t.f.a).length, notify7: A7.filter(t => t.f && t.f.n).length, cal7: A7.filter(t => t.f && t.f.c).length, ver: dist('ver'), lang: dist('lang'), plat: dist('plat'), cc: dist('cc') };
    // 리더보드: 지난 14일에 쓴 날이 많은 순(같으면 이어 쓴 날, 전체 쓴 날 순)
    const streak = t => { let n = 0, x = t.days.includes(td) ? td : dayAdd(td, -1); while (t.days.includes(x)) { n++; x = dayAdd(x, -1); } return n; };
    const board = rows.map(t => ({ id: t.id, first: t.first, last: t.last, d14: (t.days || []).filter(x => x >= w14).length, total: (t.days || []).length, streak: streak(t), ver: t.ver || '', plat: t.plat || '', lang: t.lang || '', cc: t.cc || '', f: t.f || {}, acct: t.acct, dev: t.dev, buy: !!(t.s && t.s.buy) }))
      .filter(x => x.d14).sort((x, y) => y.d14 - x.d14 || y.streak - x.streak || y.total - x.total).slice(0, 30);
    return { today: td, from, cc: b.cc || '', total: T.length, countries, byVer, hiddenDev: all.filter(t => t.dev).length, funnel, cohorts, diff: { stay: side(S), left: side(L) }, pay: paySum, pays, opinions, monitor, board };
  }
}
const statsCall = (env, body) => env.STATS.get(env.STATS.idFromName('v1')).fetch('https://stats/', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());
async function acctEmail(env, token) { const ak = await env.PLANNER.get('acct:' + token); if (!ak) return null; const a = JSON.parse(await env.PLANNER.get(ak) || 'null'); return (a && (a.email || a.name)) || ''; }
// 앱이 보내는 사용 기록: 날짜와 단계 이름뿐. 모르는 값은 버린다
async function evIn(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.STATS) return json({ ok: true, off: true });
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || !DAY_RE.test(b.day || '') || !DAY_RE.test(b.first || '')) return json({ error: 'bad day' }, 400);
  const now = kstDay(); if (b.day > dayAdd(now, 1) || b.day < dayAdd(now, -2) || b.first > b.day) return json({ error: 'bad day' }, 400);
  const email = await acctEmail(env, token);
  await statsCall(env, { op: 'ev', tok: token, day: b.day, first: b.first, s: b.s, lines: Number(b.lines), f: b.f, ver: String(b.ver || '').slice(0, 12), plat: String(b.plat || '').slice(0, 8), lang: String(b.lang || '').slice(0, 5), cc: String((req.cf && req.cf.country) || '').replace(/[^A-Z]/g, '').slice(0, 2), dev: b.dev ? 1 : 0, acct: email !== null, email: email || '', pay: Array.isArray(b.pay) ? b.pay : [] });
  if (Array.isArray(b.pay)) await notifyPays(env, b);
  return json({ ok: true });
}
// ── 새 의견·결제 알림 메일: 교수님 메일로 한 통. 제목 접두어 "[DUAL 알림]"으로 감시 루틴이 찾는다 ──
// Cloudflare 메일 보내기(send_email, wrangler.toml의 NOTIFY). 받는 곳은 거기 적힌 한 주소뿐. 이메일·이름은 넣지 않는다
// 보내기가 실패해도 의견·결제 저장은 그대로 된다
function b64utf8(t) { const u = new TextEncoder().encode(t); let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); }
function kstStamp(ms) { return new Date((ms || Date.now()) + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' (KST)'; }
async function notifyMail(env, subject, body) {
  if (!env.NOTIFY || !env.NOTIFY_FROM || !env.NOTIFY_TO) return false;
  try {
    const { EmailMessage } = await import('cloudflare:email');
    const raw = [
      'From: =?UTF-8?B?' + b64utf8('DUAL 알림') + '?= <' + env.NOTIFY_FROM + '>',
      'To: <' + env.NOTIFY_TO + '>',
      'Subject: =?UTF-8?B?' + b64utf8(subject) + '?=',
      'Date: ' + new Date().toUTCString(),
      'Message-ID: <' + crypto.randomUUID() + '@' + env.NOTIFY_FROM.split('@')[1] + '>',
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      b64utf8(body).replace(/.{76}/g, '$&\r\n'),
    ].join('\r\n');
    await env.NOTIFY.send(new EmailMessage(env.NOTIFY_FROM, env.NOTIFY_TO, raw));
    return true;
  } catch (e) { console.log('notify mail failed', String(e && e.message || e)); return false; }
}
// 정리가 끝난 것을 그날 달력 기록에 한 줄로 남긴다(하루 한 줄, 다시 돌면 바꿔 쓴다). 적을 일이 없던 날도 남는다
function digestLog(S, text, ids) {
  const td = today(S), now = new Date().toISOString(), day = S.days[td] || (S.days[td] = { intent: '', note: '', picks: [], inbox: [] });
  const o = { id: 'dg_' + td, text, kind: 'note', src: 'mcp', at: nowOf(S).toISOString().slice(11, 16), role: '', log: 1 };
  const old = (day.inbox || []).find(x => x.id === o.id); o.ids = [...new Set(((old && old.ids) || []).concat(ids || []))]; // 그 정리가 적은 일: 오늘 브리핑이 제목을 읽는다
  day.inbox = [o].concat((day.inbox || []).filter(x => x.id !== o.id)); day.u = now; S._modified = now;
}
// ── 아이폰 알림(APNs): 예약된 정리가 끝났을 때(planner_add의 digest) 앱이 꺼져 있어도 폰으로 알린다 ──
// 앱 안 알림은 앱을 열 때 미리 거는 것이라, 새벽에 서버로 들어온 일은 알리지 못한다. 그 빈틈만 메운다.
// KV: push:<token> → {d: [기기 토큰]} · pushdev:<기기 토큰> → 지금 이 폰을 쓰는 플래너. 열쇠 APNS_KEY(.p8 내용)가 없으면 아무것도 보내지 않는다
const DEV_RE = /^[0-9a-f]{64,200}$/;
async function pushDevs(env, token) { try { return (JSON.parse(await env.PLANNER.get('push:' + token) || 'null') || {}).d || []; } catch (e) { return []; } }
async function pushSave(env, token, d) { if (d.length) await env.PLANNER.put('push:' + token, JSON.stringify({ d })); else await env.PLANNER.delete('push:' + token); }
async function pushOff(env, token, dev) { const d = await pushDevs(env, token); if (d.includes(dev)) await pushSave(env, token, d.filter(x => x !== dev)); if (await env.PLANNER.get('pushdev:' + dev) === token) await env.PLANNER.delete('pushdev:' + dev); }
async function pushDrop(env, token) { for (const x of await pushDevs(env, token)) await pushOff(env, token, x); }
async function pushIn(req, env, token) {
  if (req.method === 'GET') return json({ devices: (await pushDevs(env, token)).length }); // 등록된 폰 수만(주소는 내보내지 않는다)
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const dev = String(b && b.t || '').toLowerCase(); if (!DEV_RE.test(dev)) return json({ error: 'bad device' }, 400);
  if (!b.on) { await pushOff(env, token, dev); return json({ ok: true }); }
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  const was = await env.PLANNER.get('pushdev:' + dev); if (was && was !== token) await pushOff(env, was, dev); // 다른 계정으로 바꾼 폰에 앞 사람의 할 일이 가지 않게
  await pushSave(env, token, (await pushDevs(env, token)).filter(x => x !== dev).concat(dev).slice(-10)); await env.PLANNER.put('pushdev:' + dev, token);
  return json({ ok: true });
}
// 애플은 서명표(JWT)를 20분에 한 번보다 자주 바꾸면 막고 한 시간이 지나면 안 받는다: 50분 동안 KV에 두고 같이 쓴다
async function apnsJwt(env) {
  const had = await env.PLANNER.get('apns:jwt'); if (had) return had;
  const enc = o => b64utf8(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const der = b64bytes(String(env.APNS_KEY).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, ''));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const body = enc({ alg: 'ES256', kid: env.APNS_KEY_ID }) + '.' + enc({ iss: env.APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) });
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)));
  const jwt = body + '.' + btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await env.PLANNER.put('apns:jwt', jwt, { expirationTtl: 3000 }); return jwt;
}
const PUSH_T = { ko: n => `비서가 ${n}개 적었어요`, en: n => n > 1 ? `${n} new entries in your planner` : '1 new entry in your planner', ja: n => `手帳に${n}件書きました`, 'zh-Hans': n => `助理写下了 ${n} 条`, 'zh-Hant': n => `助理寫下了 ${n} 條`, es: n => n > 1 ? `${n} anotaciones nuevas en tu agenda` : '1 anotación nueva en tu agenda', de: n => n > 1 ? `${n} neue Einträge im Planer` : '1 neuer Eintrag im Planer', fr: n => n > 1 ? `${n} nouvelles notes dans votre agenda` : '1 nouvelle note dans votre agenda' };
const PUSH_0 = { ko: '비서가 정리를 마쳤어요', en: 'Your assistant finished its check', ja: 'アシスタントの整理が終わりました', 'zh-Hans': '助理整理完了', 'zh-Hant': '助理整理完了', es: 'Tu asistente terminó la revisión', de: 'Dein Assistent ist fertig', fr: 'Votre assistant a terminé' };
async function pushAdded(env, token, S, ids, lang, digest) {
  try {
    if (!env.APNS_KEY || !((S.settings || {}).notify || {}).on) return 0; // 「알림 받기」를 끈 사람에게는 보내지 않는다
    const has = new Set(ids), day = S.days[today(S)] || {};
    const titles = [].concat((S.rocks || []).filter(x => has.has(x.id)).map(x => x.title), (day.inbox || []).filter(x => has.has(x.id)).map(x => x.text), (S.memos || []).filter(x => has.has(x.id)).map(x => x.text), (S.plans || []).filter(x => has.has(x.id)).map(x => x.name)).map(x => String(x || '').slice(0, 60));
    const devs = await pushDevs(env, token); if (!devs.length) return 0;
    const body = JSON.stringify({ aps: { alert: { title: titles.length ? (PUSH_T[lang] || PUSH_T.en)(titles.length) : PUSH_0[lang] || PUSH_0.en, body: !titles.length ? digest : titles.slice(0, 4).join('\n') + (titles.length > 4 ? ` +${titles.length - 4}` : '') }, sound: 'default' } });
    const auth = 'bearer ' + await apnsJwt(env); let sent = 0;
    for (const dev of devs) {
      const r = await fetch('https://api.push.apple.com/3/device/' + dev, { method: 'POST', headers: { authorization: auth, 'apns-topic': env.APNS_TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 43200) }, body });
      if (r.ok) { sent++; continue; }
      const why = (await r.json().catch(() => ({}))).reason || ''; console.log('apns', r.status, why);
      if (r.status === 410 || why === 'BadDeviceToken') await pushOff(env, token, dev); // 앱을 지웠거나 바뀐 폰
    }
    return sent;
  } catch (e) { console.log('push failed', String(e && e.message || e)); return 0; } // 알림이 실패해도 적은 것은 그대로
}
const notifyOpinion = (env, text, plat, ver) => notifyMail(env, '[DUAL 알림] 새 의견', ['종류: 새 의견', '시각: ' + kstStamp(), (plat || ver) ? '기기: ' + [plat, ver].filter(Boolean).join(' · ') : '', '', text].filter((x, i) => x || i >= 3).join('\n'));
function notifyPays(env, b) {
  if (b.dev) return; // 관리자 기기에서 시험 삼아 산 것은 알리지 않는다
  const ok = (b.pay || []).slice(0, 10).filter(p => p && p.r === 'ok');
  return Promise.all(ok.map(p => { const code = String(p.code || '') === 'code', how = code ? '코드 사용' : p.st === 'play' || b.plat === 'android' ? 'Google Play' : b.plat === 'ios' ? 'App Store' + (p.st ? ' (' + String(p.st).slice(0, 4) + ')' : '') : '스토어';
    return notifyMail(env, '[DUAL 알림] 결제' + (code ? ' · 코드 사용' : ''), ['종류: 결제' + (code ? '(코드 사용, 매출 없음)' : ''), '시각: ' + kstStamp(), '상품: 1년 속지', '금액: ' + (code ? '0' : (String(p.price || '') || '알 수 없음')), '경로: ' + how].join('\n')); }));
}
async function opinionIn(req, env, token) {
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  if (!env.STATS) return json({ error: 'off' }, 503);
  if (!(await env.PLANNER.get('u:' + token))) return json({ error: 'unknown planner' }, 404);
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const text = String((b && b.text) || '').trim().slice(0, 2000); if (!text) return json({ error: 'empty' }, 400);
  await statsCall(env, { op: 'opinion', tok: token, text, ver: String(b.ver || '').slice(0, 12), plat: String(b.plat || '').slice(0, 8), day: Math.max(0, Math.min(9999, Number(b.day) || 0)), email: (await acctEmail(env, token)) || '', log: String(b.log || '').slice(0, 3000) });
  await notifyOpinion(env, text, String(b.plat || '').slice(0, 8), String(b.ver || '').slice(0, 12));
  return json({ ok: true });
}

export class OAuthStore {
  constructor(state) { this.s = state.storage; }
  async fetch(req) {
    const { op, k, v, ttl } = await req.json(), now = Date.now();
    if (op === 'put') {
      await this.s.put(k, { v, exp: ttl ? now + ttl * 1000 : 0 });
      if ((await this.s.getAlarm()) == null) await this.s.setAlarm(now + 6 * 3600 * 1000);
      return Response.json({ ok: true });
    }
    if (op === 'get' || op === 'take') {
      const r = await this.s.get(k);
      if (r && op === 'take') await this.s.delete(k);
      return Response.json({ v: r && (!r.exp || r.exp > now) ? r.v : null });
    }
    if (op === 'del') { await this.s.delete(k); return Response.json({ ok: true }); }
    return new Response('bad op', { status: 400 });
  }
  async alarm() { // 시간이 지난 것 치우기
    const now = Date.now(); let cursor, left = false;
    for (let i = 0; i < 20; i++) {
      const page = await this.s.list({ limit: 500, startAfter: cursor });
      if (!page.size) break;
      const dead = [];
      for (const [k, r] of page) { cursor = k; if (r && r.exp && r.exp <= now) dead.push(k); }
      for (let j = 0; j < dead.length; j += 128) await this.s.delete(dead.slice(j, j + 128));
      if (page.size < 500) break;
      left = true;
    }
    if (left || (await this.s.list({ limit: 1 })).size) await this.s.setAlarm(now + 6 * 3600 * 1000);
  }
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    { // 비서 연결(로그인 방식)
      const op = url.pathname.replace(/\/+$/, '');
      // OpenAI 플러그인 등록의 도메인 확인: 포털이 준 토큰을 wrangler.toml [vars] OPENAI_APPS_CHALLENGE에 넣으면 그대로 돌려준다
      if (op === '/.well-known/openai-apps-challenge' && env.OPENAI_APPS_CHALLENGE) return new Response(String(env.OPENAI_APPS_CHALLENGE).trim(), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
      if (op === '/mcp' || op.startsWith('/.well-known/oauth-') || op === '/.well-known/openid-configuration' || op.startsWith('/oauth/')) {
        try {
          if (op === '/mcp') return await mcpOAuth(req, env);
          if (op.startsWith('/.well-known/')) return oaWellKnown(req, op);
          if (op === '/oauth/register' && req.method === 'POST') return await oaRegister(req, env);
          if (op === '/oauth/authorize' && req.method === 'GET') return await oaAuthorize(req, env);
          if (op === '/oauth/request' && req.method === 'GET') return await oaRequest(req, env);
          if (op === '/oauth/approve' && req.method === 'POST') return await oaApprove(req, env);
          if (op === '/oauth/poll' && req.method === 'GET') return await oaPoll(req, env);
          if (op === '/oauth/link' && (req.method === 'GET' || req.method === 'POST')) return await oaLink(req, env);
          if (op === '/oauth/token' && req.method === 'POST') return await oaToken(req, env);
          return oaErr('not_found', 'not found', 404);
        } catch (e) { return oaErr('server_error', String(e && e.message || e), 500); }
      }
    }
    const pm = url.pathname.match(/^\/u\/([A-Za-z0-9_-]{16,64})\/photo\/(\d{4}-\d{2}-\d{2})\/?$/);
    if (pm) return photo(req, env, pm[1], pm[2]);
    const am = url.pathname.match(/^\/auth\/(config|google|apple|account|apple\/return)\/?$/);
    if (am) return auth(req, env, am[1]);
    if (url.pathname.replace(/\/$/, '') === '/admin/stats') { try { return await adminStats(req, env); } catch (e) { return json({ error: String(e && e.message || e) }, 500); } }
    if (url.pathname.replace(/\/$/, '') === '/admin/quick') { try { return await adminQuick(req, env); } catch (e) { return json({ error: String(e && e.message || e) }, 500); } }
    const m = url.pathname.match(/^\/u\/([A-Za-z0-9_-]{16,64})\/(state|items|mcp|group|cal|gcal|feedback|review|plan|scan|bundle|ev|opinion|handoff|push)\/?$/);
    if (!m) return json({ ok: true, name: 'dual-planner-api', usage: '/u/:token/state | /u/:token/items | /u/:token/mcp | /auth/config | /auth/google | /auth/apple | /auth/account' });
    const token = m[1], kind = m[2], key = 'u:' + token;
    if (kind === 'mcp') return mcp(req, env, token);
    if (kind === 'group') return group(req, env, token);
    if (kind === 'cal') return cal(req, env, token);
    if (kind === 'gcal') return gcal(req, env, token);
    if (kind === 'feedback') return feedback(req, env, token);
    if (kind === 'handoff') return oaHandoff(req, env, token);
    if (kind === 'ev') return evIn(req, env, token);
    if (kind === 'push') return pushIn(req, env, token);
    if (kind === 'opinion') return opinionIn(req, env, token);
    if (kind === 'review') return review(req, env, token);
    if (kind === 'plan') return planDraft(req, env, token);
    if (kind === 'scan') return scanNote(req, env, token);
    if (kind === 'bundle') return bundle(req, env, token);
    const cur = Object.assign(empty(), JSON.parse(await env.PLANNER.get(key) || 'null') || {});
    if (kind === 'state') {
      if (req.method === 'GET') return json(cur);
      if (req.method === 'PUT') { let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); } const S = merge(cur, body); Object.assign(S, stateTz(cur, body, req, S)); { const lg = APP_LANGS.includes(body.lang) ? body.lang : cur.lang; if (lg) S.lang = lg; } await env.PLANNER.put(key, JSON.stringify(S)); return json(S); }
      return json({ error: 'method' }, 405);
    }
    if (kind === 'items') {
      if (req.method !== 'POST') return json({ error: 'method' }, 405);
      let body; try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
      { const its = Array.isArray(body) ? body : (body.items || []); if (sokjiLocked(cur) && its.some(x => x && x.op !== 'update')) { const lg = sLang(cur); return json({ error: 'locked', message: LOCKED[lg] || LOCKED.en }, 402); } } // 한 달 뒤에는 이 길로도 새로 적지 않는다(고치기는 된다)
      const r = applyItems(cur, Array.isArray(body) ? body : (body.items || []), body.src || 'api');
      cur.agent = { name: body.src || 'api', at: new Date().toISOString(), via: 'http' };
      await env.PLANNER.put(key, JSON.stringify(cur)); return json({ ok: true, ...r });
    }
    return json({ error: 'not found' }, 404);
  }
};

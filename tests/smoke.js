// 올리기 전에 한 번 도는 점검: 탭마다 열어 보고, 자주 쓰는 동작을 한 번씩 해 본다.
//   node tests/smoke.js            (저장소 루트에서)
// 앱은 index.html 한 장을 그대로 띄우고(서버 없이), 서버는 worker/src/index.js를 가짜 KV로 직접 부른다.
// 하나라도 틀리면 목록을 찍고 종료 코드 1.
const path = require('path'), fs = require('fs'), { pathToFileURL } = require('url');
const { chromium, devices } = require('playwright');
const ROOT = path.resolve(__dirname, '..'), PAGE = pathToFileURL(path.join(ROOT, 'index.html')).href;
const fails = [], passed = [];
const check = (name, ok, detail) => { (ok ? passed : fails).push(name + (ok || detail === undefined ? '' : ' → ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); };

const LONG = '[신진] 설명회 발표자료(103쪽) 확인: 신진 A·B 온라인 서면만, 배점 창의성·도전성 40(융합분야는 융합성 포함)/내용·방법 적합성 30(연구비·기간 적정성 포함)/연구자 우수성 20/활용·기대효과 10. 계획서 분량 제한 초과 시 불이익.';

// 브라우저 안에서 도는 씨앗 데이터(오늘 기준으로 날짜를 만든다)
function seed(LONG) {
  try {
    if (localStorage.getItem('dpa_v1')) return;
    const p = n => String(n).padStart(2, '0'), f = d => d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
    const day = n => f(new Date(Date.now() + n * 864e5)), td = day(0), yd = day(-1), tm = day(1), old = day(-22);
    localStorage.setItem('dpa_dev', '1');
    const days = {};
    days[td] = { intent: '긴 의도 문장: ' + LONG.slice(0, 70), note: '', picks: ['a1', 'a2', 'a3'], inbox: [{ id: 'i_note', text: LONG, kind: 'note', src: 'mcp', at: '06:40', draft: { title: '신진 설명회 자료 확인' } }, { id: 'i_todo', text: '발표자료 PDF 받기', kind: 'todo', src: 'mcp', at: '06:45' }] };
    days[yd] = { intent: '', note: '어제의 한 줄 일기. ' + LONG.slice(0, 80), picks: [], aOpen: 1, inbox: [{ id: 'i_old', text: LONG, kind: 'note', src: 'mcp', at: '17:15', moved: true, dropped: true }] };
    const R = (id, bucket, title, x) => Object.assign({ id, week: td, bucket, role: '연구자', title, done: false, carry: 0, checks: {} }, x || {});
    localStorage.setItem('dpa_v1', JSON.stringify({
      v: 1, roles: ['교수자', '연구자'], preview: 'paid',
      settings: { theme: 'leather', calUrl: 'x', notify: { on: false, morning: '00:00', evening: '00:00', off: {} } },
      calCache: { url: 'x', at: Date.now(), events: [{ date: td, start: '09:00', end: '10:30', title: '게임기획의이해 수업' }, { date: td, allDay: true, title: '원서 접수' }, { date: tm, start: '10:00', end: '11:00', title: '산학협력단 미팅' }] },
      rocks: [
        R('a1', 'urgent', '중랑구 발표자료 제작 (11/18 발표)', { due: td }), R('a2', 'urgent', LONG, { due: yd }), R('a3', 'urgent', '끝낸 일', { done: true, doneAt: td, checks: { [td]: true } }),
        R('b1', 'important', '[신진] 연구계획서 초안 완성', { due: day(2) }), R('c1', 'light', '출판사 통화', { at: td + 'T' + p(new Date().getHours()) + ':' + p(new Date().getMinutes()), due: td, appt: true, role: '' }),
        R('d1', 'nice', 'HvsO 전역지도 스케치 다시 보기', { week: old, parkedAt: old, role: '' }), R('y1', 'light', LONG, { done: true, doneAt: yd, checks: { [yd]: true } })
      ],
      days, reviews: {}, seen: {}, vols: [], memos: [{ id: 'm_1', text: '연구실 5090 PC에 Qwen 올려 보기\n둘째 줄', at: new Date().toISOString(), u: '' }]
    }));
  } catch (e) {}
}

// 역할 병합: 화면(mergeState)과 서버(PUT)가 같은 규칙인지 같은 경우로 본다
const ROLE_CASES = `(m => { const S = (roles, at, mod) => ({ roles, settings: at ? { rolesAt: at, u: mod } : { trialFrom: '2026-12-22', u: mod }, _modified: mod });
  const had = S(['교수', '아빠'], '2026-12-01', '2026-12-10'), t = (a, b, want) => m(a, b).roles.join() === want && m(b, a).roles.join() === want;
  return t(had, S([], '', '2026-12-22'), '교수,아빠') && t(S(['교수'], '', '2026-12-10'), S([], '', '2026-12-22'), '교수') && t(had, S([], '2026-12-01', '2026-12-22'), '') && t(had, S(['교수'], '2026-12-22', '2026-12-22'), '교수'); })`;

async function ui(browser, label, ctxOpts) {
  const ctx = await browser.newContext(Object.assign({ timezoneId: 'Asia/Seoul', locale: 'ko-KR' }, ctxOpts)), pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
  // 점검은 바깥으로 아무것도 보내지 않는다(실제 서버에 시험 데이터가 쌓이면 안 된다)
  await ctx.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  await pg.addInitScript(seed, LONG);
  await pg.goto(PAGE); await pg.waitForTimeout(1200);
  const ev = (fn, arg) => pg.evaluate(fn, arg);
  const C = (name, ok, detail) => check(`[${label}] ${name}`, ok, detail);
  await ev(() => { document.querySelectorAll('.intro,.login').forEach(e => e.remove()); _moreNotes = true; _retro = true; _pkOpen = true; go('today'); }); // 접어 둔 포스트잇과 오늘의 회고는 펼쳐 놓고 점검한다
  // 실패했을 때 원인을 보려고, 화면을 다시 그린 최근 호출을 적어 둔다
  await ev(() => { window.__r = []; for (const nm of ['render', 'renderReview', 'renderWeek']) { const r0 = window[nm]; window[nm] = function () { window.__r.push(Math.round(performance.now()) + ' ' + nm + ' ← ' + new Error().stack.split('\n').slice(2, 4).map(x => x.trim().replace(/\(?file:\S+index\.html/, '(')).join(' ← ')); if (window.__r.length > 8) window.__r.shift(); return r0.apply(this, arguments); }; } });
  // 글이 칸 밖으로 넘쳐 아래와 겹치는지(달력 날짜 상세에서 났던 사고)
  const overflow = () => ev(() => [...document.querySelectorAll('.page.on .line, .page.on .lbl, .page.on .mrow, .page.on .ev, .page.on .nrow, .page.on .item')].filter(e => e.offsetParent && getComputedStyle(e).overflowY === 'visible' && e.scrollHeight - e.clientHeight > 3).map(e => (e.className || e.tagName) + ': ' + e.textContent.trim().slice(0, 24)));

  // 사용 기록: 시행일 전에는 보내지 않고, 단계는 처음 닿은 날만 적는다. 의견 보내기는 메뉴에서 열린다
  { const r = await ev(() => { const reqs = []; const f0 = window.fetch; window.fetch = (u, o) => { reqs.push(String(u)); return Promise.reject(new Error('off')); };
      localStorage.removeItem('dpa_ev'); track('dump'); track('dump'); const v = evGet(); const p = evSend(); window.fetch = f0;
      return p.then(() => ({ step: v.s.dump === today(), gated: today() < EV_FROM ? reqs.length === 0 : reqs.some(u => /\/ev$/.test(u)) })); });
    C('사용 기록: 단계는 처음 닿은 날로 적힌다', r.step); C('사용 기록: 시행일 전에는 보내지 않는다(뒤에는 /ev로 보낸다)', r.gated); }
  { const t = await ev(() => { openOpinion(); const el = document.getElementById('opinionBox'); return el ? el.innerText : ''; });
    C('의견 보내기 장이 열린다', /보내기/.test(t) && /할 일과 메모는 보내지 않아요/.test(t), t.slice(0, 80)); await ev(() => { moreSec = ''; go('today'); }); }
  C('버전 표시가 VERSION 파일과 같다', (await ev(() => APP_VER)) === fs.readFileSync(path.join(ROOT, 'VERSION'), 'utf8').trim(), await ev(() => APP_VER));

  // 1. 탭마다 열린다, 겹치는 줄이 없다
  for (const t of ['today', 'week', 'memo', 'review', 'more', 'notis', 'sub', 'priv']) {
    await ev(t => { if (t === 'more') moreSec = ''; go(t); }, t); await pg.waitForTimeout(120);
    const len = await ev(t => (document.querySelector('#p-' + t + ' .sheet') || { textContent: '' }).textContent.trim().length, t);
    C(`${t} 탭이 열린다`, len > 10, len);
    const o = await overflow(); C(`${t} 탭에 넘치는 줄이 없다`, !o.length, o.slice(0, 4));
  }
  for (const d of [-1, 1]) { await ev(d => { go('review'); selDay(addDays(today(), d)); }, d); const o = await overflow(); C(`달력 ${d < 0 ? '어제' : '내일'} 상세에 넘치는 줄이 없다`, !o.length, o.slice(0, 4)); }

  // 2. 오늘: 밤에도 할 일은 목록에, 제목 펼치기, 내일로
  await ev(() => go('today'));
  C('저녁 시각이 지나도 오늘 화면에 「오늘 닫기」가 붙지 않고, 한 줄 일기는 회고에 하나만 있다', await ev(() => nowHM() >= eveTime() && !document.getElementById('eveNote') && ![...document.querySelectorAll('#today .sticky .who')].some(e => /오늘 닫기/.test(e.textContent)) && document.querySelectorAll('#today input[aria-label="한 줄 일기"]').length === 1));
  C('밤에 오늘로 올린 일은 「오늘 할 것」 목록에 그대로 있다', await ev(() => { const row = () => [...document.querySelectorAll('#today .item')].some(e => e.querySelector('.chk') && e.textContent.includes(tHead(rock('b1').title))); const before = row(); pick('b1'); const after = row(); unpick('b1'); return !before && after; }));
  C('약속 포스트잇이 붙는다', await ev(() => [...document.querySelectorAll('#today .sticky .who')].some(e => /약속/.test(e.textContent))));
  C('오늘 화면에 내일 일정이 없다', await ev(() => !document.querySelector('#today .ev.tmr') && ![...document.querySelectorAll('#today .ev')].some(e => /산학협력단/.test(e.textContent))));
  C('일정 줄에 시작–끝이 붙어 나온다', await ev(() => [...document.querySelectorAll('#today .ev .tm')].some(e => /09:00–10:30/.test(e.textContent))));
  await pg.locator('#today .sticky .bn').first().click(); C('포스트잇 제목을 누르면 펼쳐진다', await ev(() => !!document.querySelector('#today .sticky .bn.open')));
  await ev(() => { toTomorrow('a1'); finishRock('a2'); });
  C('내일로: 내일 칸으로 옮겨 적는다', await ev(() => (D.days[addDays(today(), 1)].picks || []).includes('a1') && !D.days[today()].picks.includes('a1')));
  await ev(() => { const e = document.querySelector('#today input[aria-label="한 줄 일기"]'); e.value = '점검용 한 줄'; e.dispatchEvent(new Event('change')); }); C('회고 칸에 적은 일기가 그날 기록에 남는다', await ev(() => dayOf(today()).note === '점검용 한 줄'));
  // 오늘로 옮긴 일의 비서 메모: 오늘 줄에 펼친 채로 보이고, 사용자가 눌러야만 접힌다
  await ev(() => { const r = rock('b1'); r.why = '심사위원 세 명, 분량 10쪽'; save(); pick('b1'); });
  C('오늘로 옮긴 일의 비서 메모가 오늘 줄에 보인다', await ev(() => [...document.querySelectorAll('#today .why.wy1')].some(e => /심사위원/.test(e.textContent))));
  await ev(() => whyHide('b1'));
  C('메모를 누르면 접히고 줄을 펼치면 다시 보인다', await ev(() => { const a = ![...document.querySelectorAll('#today .why')].some(e => /심사위원/.test(e.textContent)); todayOpen = 'b1'; renderToday(); const b = [...document.querySelectorAll('#today .why')].some(e => /심사위원/.test(e.textContent)); todayOpen = null; unpick('b1'); return a && b; }));

  // 2-1. 알림을 누르고 들어오면 그 포스트잇이 맨 위에, 알림 문장 그대로
  await ev(() => { const ds = today(); dropNote('brief:' + ds); D.nlog = (D.nlog || []).filter(x => x.k !== 'brief:' + ds); D._sched = [{ k: 'brief:' + ds, label: '오늘 브리핑', text: '오늘 브리핑 · 점검용 알림 문장', tab: 'today', at: Date.now() - 60000 }]; go('week'); onNotifTap(2000); });
  const top = await ev(() => { const s = document.querySelector('#today .sticky'); return s ? { who: s.querySelector('.who').textContent, first: (s.querySelector('.bev') || { textContent: '' }).textContent, flash: s.classList.contains('flash'), pop: !!document.getElementById('npop') } : null; });
  C('아침 알림을 누르면 팝업 없이 오늘 맨 위에 브리핑이 강조돼 붙는다(뗀 것도)', !!top && /오늘 브리핑/.test(top.who) && top.flash && !top.pop, top);
  C('브리핑 첫 줄이 알림으로 나간 문장이다', !!top && top.first === '점검용 알림 문장', top);
  await pg.locator('#today .sticky').first().locator('.act button', { hasText: '떼기' }).click();
  C('알림으로 붙은 브리핑을 떼면 떼어진다', await ev(() => !!noteOff('brief:' + today()) && ![...document.querySelectorAll('#today .sticky .who')].some(e => /오늘 브리핑/.test(e.textContent))));
  C('약속 알림을 누르면 팝업 없이 오늘 맨 위에 약속이 붙는다', await ev(() => { onNotifTap(3000); const s = document.querySelector('#today .sticky'), l = document.getElementById('pickLbl'); return !document.getElementById('npop') && !!s && /약속/.test(s.querySelector('.who').textContent) && !!(s.compareDocumentPosition(l) & 4); }));
  await ev(() => { nTap = null; dayOf(today()).note = ''; D.rocks.push({ id: 'ev1', week: today(), bucket: 'urgent', role: '', title: '저녁 점검용', done: false, carry: 0, checks: {} }); dayOf(today()).picks.push('ev1'); onNotifTap(2001); });
  C('저녁 팝업은 켜질 때의 표지·로그인보다 아래에 있다', await ev(() => { const z = c => { const e = document.createElement('div'); e.className = c; document.body.appendChild(e); const v = +getComputedStyle(e).zIndex; e.remove(); return v; }; return z('npop') < z('intro') && z('npop') < z('login'); }));
  C('저녁 알림: 오늘 닫기가 팝업으로 뜬다', await ev(() => !!document.querySelector('#npop #eveNote') && document.querySelectorAll('#eveNote').length === 1));
  C('오늘 닫기 줄에는 [진행 적기]만 있고 [내일로]는 없다', await ev(() => { const b = [...document.querySelectorAll('#npop .bb button')].map(e => e.textContent); return b.includes('진행 적기') && !b.includes('내일로'); }));
  await pg.locator('#npop .npf button', { hasText: '닫기' }).click(); C('저녁 팝업을 닫으면 오늘 화면에 남지 않고 할 일은 목록에 있다', await ev(() => !document.getElementById('eveNote') && [...document.querySelectorAll('#today .item')].some(e => /저녁 점검용/.test(e.textContent)))); await ev(() => onNotifTap(2001));
  await pg.fill('#npop #eveNote', '팝업에서 쓴 일기'); await ev(() => document.querySelector('#npop #eveNote').blur()); await pg.waitForTimeout(150);
  C('팝업 안에서 일기를 적으면 팝업이 닫히고, 남은 일은 다음 날 넘어올 일로 잡힌다', await ev(() => !document.getElementById('npop') && dayOf(today()).note === '팝업에서 쓴 일기' && picksFor(addDays(today(), 1)).some(r => r.id === 'ev1')));
  await ev(() => { nTap = null; dropNote('brief:' + today()); });
  await ev(() => { isNative = () => true; const ds = today(); D.nLast = ''; dayOf(ds).note = ''; D.noteOff['eve:' + ds] = ds; D._sched = [{ k: 'eve:' + ds, label: '오늘 닫기', text: '오늘 닫기 · 놓친 알림', tab: 'today', at: Date.now() - 120000 }]; D.nlog = (D.nlog || []).filter(x => x.via !== 'n' && x.k !== 'eve:' + ds); go('memo'); notifCatchUp(); isNative = () => false; });
  C('저녁 알림 뒤 10분 안에 열면 오늘 화면만 연다(포스트잇 없음)', await ev(() => !!nTap && nTap.k === 'evening' && !document.getElementById('eveNote') && !document.getElementById('npop')), await ev(() => ({ nTap, last: D.nLast, log: (D.nlog || []).filter(x => /^eve/.test(x.k)), sched: D._sched, tab, eve: !!document.getElementById('eveNote') })));
  await ev(() => { nTap = null; });
  // 3. 하면 좋은 일
  await ev(() => { D.guide = D.guide || { done: {}, off: {} }; D.guide.off = Object.assign({}, D.guide.off, { write: true, notify: true, login: true, ai: true, cal: true, agent: true }); render(); }); // 첫인사는 다 넘긴 사람
  C('사흘 안 마감이 있으면 하면 좋은 일을 묻지 않는다', await ev(() => openItems().some(r => r.due && r.due <= addDays(today(), 3) && !r.routine) ? ![...document.querySelectorAll('#today .sticky')].some(e => /하면 좋은 일/.test(e.textContent)) : true));
  await ev(() => { window._due0 = openItems().filter(r => r.due && r.due <= addDays(today(), 3) && !r.routine).map(r => [r, r.due]); window._due0.forEach(([r]) => { r.due = addDays(today(), 10); }); render(); });
  C('하면 좋은 일 포스트잇이 붙는다(어제 A 1개)', await ev(() => [...document.querySelectorAll('#today .sticky')].some(e => /하면 좋은 일/.test(e.textContent) && /HvsO/.test(e.textContent))));
  await ev(() => { window._due0.forEach(([r, d]) => { r.due = d; }); render(); });
  C('적은 글에서 마감을 읽는다', await ev(() => { const a = parseDue('실기 접수 금 18시 마감'), b = parseDue('월간 보고서 초안'), c = parseDue('금 18시 미팅'); return !!a && a.t === '18:00' && new Date(a.due + 'T00:00').getDay() === 5 && b === null && c === null; }));
  await ev(() => niceToday('d1')); C('오늘로: 오늘 칸에 올리고 포스트잇은 떨어진다', await ev(() => D.days[today()].picks.includes('d1') && ![...document.querySelectorAll('#today .sticky')].some(e => /하면 좋은 일/.test(e.textContent))));

  // 4. 할 일: 제목 눌러 고치기, 칸 옮기기
  await ev(() => go('week'));
  await pg.locator('#week .item .tx[data-ed]', { hasText: '중랑구' }).first().click();
  C('할 일 제목을 누르면 고치는 줄이 펼쳐지고, 큰 제목이 그 자리에서 고치는 칸이 된다(따로 생기는 이름 칸 없음)', await ev(() => { const e = document.querySelector('#week .txed'); return !!e && e.isContentEditable && /중랑구/.test(e.textContent) && !document.querySelector('#week .rowed') && !!document.querySelector('#week .bslot'); }));
  await ev(() => { const e = document.querySelector('#week .txed'); e.focus(); e.textContent = '중랑구 제목 고쳐 봄'; e.blur(); });
  C('큰 제목을 고치고 나가면 이름이 바뀐다', await ev(() => rock('a1').title === '중랑구 제목 고쳐 봄'));
  // 바깥 누르기: 진짜 누르기로 본다(폰은 손가락, PC는 마우스)
  { const press = async l => { await (ctxOpts.hasTouch ? l.tap() : l.click()); await pg.waitForTimeout(60); };
    const blank = async () => { const b = await ev(() => { const e = document.querySelector('#week .lbl span'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; }); await (ctxOpts.hasTouch ? pg.touchscreen.tap(...b) : pg.mouse.click(...b)); await pg.waitForTimeout(60); };
    const open = id => ev(id => { document.activeElement.blur(); rowOpen = id; todayOpen = null; addOpen = false; showD = true; _rowMore = {}; go('week'); }, id);
    const type = t => ev(t => { const e = document.querySelector('#week .txed'); e.focus(); e.textContent = t; }, t);
    const row = id => pg.locator(`#week .tx[onclick*="'${id}'"]`).first();
    await ev(() => { window._o0 = rock('a1').title; ['o1', 'o2'].forEach(id => D.rocks.push({ id, week: weekKey(new Date()), bucket: 'light', role: '', title: '바깥 점검 ' + id, done: false, carry: 0, checks: {} })); });
    await open('a1'); await blank(); C('바깥 빈 곳을 누르면 펼친 줄이 닫힌다', await ev(() => rowOpen === null && !document.querySelector('#week .txed')));
    await open('a1'); await type('바깥 눌러 저장'); await blank(); C('고치던 제목은 바깥을 누르면 저장하고 닫힌다', await ev(() => rock('a1').title === '바깥 눌러 저장' && !document.querySelector('#week .txed')));
    await open('a1'); await type('다른 줄 눌러 저장'); await press(row('o1')); C('고치다 다른 줄을 누르면 저장하고 그 줄이 열린다', await ev(() => rock('a1').title === '다른 줄 눌러 저장' && rowOpen === 'o1' && document.querySelectorAll('#week .txed').length === 1));
    await open('o1'); await press(pg.locator('#week .txed')); await type('고친 o1'); await press(pg.locator('#week .bslot button', { hasText: /^A$/ })); C('고치다 같은 줄의 칸 단추를 누르면 둘 다 되고 줄은 열려 있다', await ev(() => { const r = rock('o1'); return r.title === '고친 o1' && r.bucket === 'urgent' && rowOpen === 'o1'; }));
    await open('o1'); await type('또 고친 o1'); await press(pg.locator(`#week [onclick="finishRock('o2')"]`)); C('고치다 다른 줄을 체크하면 체크되고 닫힌다', await ev(() => rock('o1').title === '또 고친 o1' && rock('o2').done && rowOpen === null && !document.querySelector('#week .txed')));
    await ev(() => { addKeepV = {}; }); await open('o1'); await ev(() => { addOpen = true; addBucket = 'light'; renderWeek(); }); await press(pg.locator('#rockTitle')); await pg.keyboard.type('abc'); C('적는 칸을 누르면 펼친 줄은 닫히고 커서는 그대로 있다', await ev(() => document.activeElement.id === 'rockTitle' && document.activeElement.value === 'abc' && rowOpen === null && !document.querySelector('#week .txed')));
    await open('o1'); await press(pg.locator('#week .dbtn2')); const dpOn = await ev(() => !!document.getElementById('dpick') && rowOpen === 'o1'); await press(pg.locator('#dpick .cd.td')); C('펼친 줄에서 날짜를 골라도 줄은 닫히지 않는다', dpOn && await ev(() => rowOpen === 'o1' && rock('o1').due === today()));
    await ev(() => { if (!dayOf(today()).picks.includes('o1')) dayOf(today()).picks.push('o1'); rowOpen = null; todayOpen = 'o1'; go('today'); }); await press(pg.locator('#today .lbl span', { hasText: '오늘 할 것' }).first()); C('오늘 화면의 펼친 줄도 바깥을 누르면 닫힌다', await ev(() => todayOpen === null && !document.querySelector('#today .txed')));
    await ev(() => { D.days[today()].picks = D.days[today()].picks.filter(x => x !== 'o1'); D.rocks = D.rocks.filter(r => !['o1', 'o2'].includes(r.id)); rock('a1').title = window._o0; addOpen = false; addPrefill = ''; showD = false; rowOpen = 'a1'; save(); go('week'); }); }
  await pg.locator('#week .item .bslot button', { hasText: /^D$/ }).first().click();
  C('칸 옮기기 A→D', await ev(() => rock('a1').bucket === 'nice'));
  await ev(() => { rowBucket('a1', 'important'); rowTitle('a1', '고친 제목'); });
  C('B로 옮기면 마감이 잡힌다 · 제목 고침', await ev(() => { const r = rock('a1'); return r.bucket === 'important' && !!r.due && r.title === '고친 제목'; }));
  await ev(() => rowDue('a1', '')); C('B는 마감을 비울 수 없다', await ev(() => !!rock('a1').due));
  // 날짜 고르기: 취소하면 그대로, 누르면 바뀐다
  const due0 = await ev(() => rock('a1').due);
  await pg.locator('#week .item .bslot .dbtn').first().click(); C('날짜 고르기가 열린다', await ev(() => !!document.querySelector('#dpick .dpbox')));
  await pg.locator('#dpick .dpf .go').click(); C('취소하면 날짜가 그대로다', await ev(d => !document.getElementById('dpick') && rock('a1').due === d, due0));
  await pg.locator('#week .item .bslot .dbtn').first().click(); await pg.locator('#dpick .dpq button', { hasText: '내일' }).click();
  C('고르면 바로 바뀐다', await ev(() => rock('a1').due === addDays(today(), 1)));
  await ev(() => openAdd('urgent')); await pg.waitForTimeout(400);
  C('글 칸에 들어가면 아래 탭이 치워진다', await ev(() => document.body.classList.contains('kb') && (!document.querySelector('.tabbar') || getComputedStyle(document.querySelector('.tabbar')).display === 'none')));
  await pg.locator('#addrock .dbtn').click(); await pg.locator('#dpick .dpf .go').click(); C('새 할 일: 마감을 눌렀다 취소해도 날짜가 안 잡힌다', await ev(() => document.getElementById('rockDue').value === ''));
  await ev(() => { addOpen = false; renderWeek(); document.body.classList.remove('kb'); });

  // 4-1. 계획: 배너 → 적기 → 한 장 → 딸린 할 일·루틴 → 할 일 탭에 계획 이름
  await ev(() => go('week'));
  C('할 일 목록 아래에 계획 배너가 있다', await ev(() => { const b = document.querySelector('#week .pbanner'); return !!b && /새로운 계획이 있으신가요/.test(b.textContent); }));
  await pg.locator('#week .pbanner').click(); await pg.waitForTimeout(150);
  await pg.fill('#plName', '영어 회화'); await pg.getByText('내가 직접 적기', { exact: true }).click(); await pg.waitForTimeout(100); await pg.fill('#plGoal', '국제 학회에서 질의응답을 영어로 받아낸다'); await pg.fill('#plHow', '평일 아침 리얼클래스 20분\n주 2회 영어 채팅');
  await pg.locator('#plan .dbtn').click(); await pg.locator('#dpick .dpq button', { hasText: '내일' }).click();
  C('날짜를 골라도 적던 글이 남는다', await ev(() => document.getElementById('plName').value === '영어 회화' && /리얼클래스/.test(document.getElementById('plHow').value)));
  await pg.locator('#plan .pbtns .go').click();
  const pid = await ev(() => (D.plans.find(p => p.name === '영어 회화') || {}).id || '');
  C('계획을 적으면 계획 한 장이 열린다', !!pid && await ev(id => planView === id && /국제 학회/.test(document.querySelector('#plan .plgh').textContent) && [...document.querySelectorAll('#cover .t1')].some(e => e.textContent.includes('영어 회화')), pid));
  await pg.fill('#plAdd', '모의 질의응답 한 번'); await pg.locator('#plan .pladd .go').click();
  await pg.locator('#plan .pladd button', { hasText: '루틴' }).click(); await pg.fill('#plAdd', '리얼클래스 20분'); await pg.selectOption('#plN', '5'); await pg.locator('#plan .pladd .go').click();
  C('계획 안에서 할 일과 루틴을 적는다', await ev(id => { const a = D.rocks.find(r => r.title === '모의 질의응답 한 번'), b = D.rocks.find(r => r.title === '리얼클래스 20분'); return !!a && a.plan === id && a.bucket === 'important' && !!a.due && !!b && b.plan === id && b.routine === 5; }, pid));
  { const o = await overflow(); C('계획 한 장에 넘치는 줄이 없다', !o.length, o.slice(0, 4)); }
  C('계획 한 장에 가는 길 그림이 나오고, 누르면 달력으로 바뀐다(펼친 화면은 둘 다)', await ev(() => { const a = !!document.querySelector('#plan .pvb svg') && /D-|오늘/.test(document.querySelector('#plan .pvh b').textContent); if (spread()) return a && document.querySelectorAll('#plan .pvb svg').length === 2; const m0 = pathMode(); pathFlip(); const b = pathMode() !== m0 && !!document.querySelector('#plan .pvb svg'); pathFlip(); return a && b && pathMode() === m0; }));
  await ev(() => go('week'));
  C('할 일 탭 맨 위에 계획 줄이 있고, 다음 할 일 하나가 보인다', await ev(() => { const w = document.getElementById('week'), r = w.querySelector('.prow'), a = w.querySelector('.lbl:not(:first-child)') ; return !!r && /영어 회화/.test(r.textContent) && /다음 · /.test(r.textContent) && [...w.children].indexOf(r) < [...w.children].findIndex(e => /A 급함/.test(e.textContent)); }));
  C('계획 한 장은 가는 길이 맨 위, 그 아래 할 일, 목표·어떻게는 한 줄로 접혀 있다가 누르면 편다', await ev(() => { const r = D.rocks.find(x => /모의 질의응답/.test(x.title)); openPlan(r.plan); const pg = document.getElementById('plan'), html = pg.innerHTML, w = html.indexOf('pvh'), a = html.indexOf('plrows'), b = html.indexOf('plgh'); const folded = w > -1 && a > w && b > a && !pg.querySelector('.plt.how'); pg.querySelector('.plgh').click(); const opened = !!document.querySelector('#plan .plt'); _plGoal = false; go('week'); return folded && opened; }));
  C('계획 한 장에서 그 계획의 할 일을 바로 체크하고 펼친다', await ev(() => { const r = D.rocks.find(x => /모의 질의응답/.test(x.title)); openPlan(r.plan); const row = [...document.querySelectorAll('#plan .plrows .item')].find(e => /모의 질의응답/.test(e.textContent)); if (!row || !row.querySelector('.chk')) return false; row.querySelector('.tx').click(); const opened = !!document.querySelector('#plan .plrows .rowmore'); rowOpen = null; go('week'); return opened; }));
  C('오늘 할 것 줄에는 역할·메모 표시가 없다(칸·마감만)', await ev(() => { go('today'); const rows = [...document.querySelectorAll('#today .item')].filter(e => e.querySelector('.chk')); const ok = rows.length > 0 && rows.every(e => !/연구자|교수자/.test((e.querySelector('.m') || {}).textContent || '') && !e.querySelector('.whyb')); go('week'); return ok; }));
  C('할 일 줄은 제목과 마감만, 펼치면 역할과 묶음 한 줄', await ev(() => { rowOpen = 'a1'; _rowMore = {}; renderWeek(); const e = [...document.querySelectorAll('#week .item')].find(x => x.querySelector('.rowmore')), t = e ? e.querySelector('.rowmore').textContent : ''; rowOpen = null; renderWeek(); return /연구자 · 묶음 없음/.test(t); }));
  await ev(id => rowPlan('a1', id), pid);
  { const pw = await ev(id => { const r = rock('a1'), was = r.due, has = () => { renderWeek(); return [...document.querySelectorAll('#week .item')].some(x => x.textContent.includes(r.title)); }, day = dayOf(today()), pk = day.picks; const sun = addDays(weekKey(new Date()), 6);
      day.picks = pk.filter(x => x !== 'a1'); r.due = sun; const inWeek = has(), tag = [...document.querySelectorAll('#week .item')].some(x => x.textContent.includes(r.title) && x.querySelector('.mt .pq')); r.due = addDays(today(), -3); const late = has(); r.due = addDays(sun, 1); const next = has(), row = /외 \d+개/.test([...document.querySelectorAll('#week .prow')].find(x => /영어 회화/.test(x.textContent)).textContent); r.due = null; const none = has(); r.due = addDays(sun, 1); day.picks = pk.concat(['a1']); const picked = has();
      day.picks = pk; r.due = was; renderWeek(); return { plan: r.plan === id, inWeek, tag, late, next, none, picked, row }; }, pid);
    C('계획에 묶인 일도 이번 주 일·지난 일·오늘에 올린 일은 제 칸에 보인다', pw.plan && pw.inWeek && pw.late && pw.picked, pw); C('할 일 탭 줄에 계획 이름이 붙는다', pw.tag, pw); C('계획에 묶인 다음 주 이후의 일은 계획 줄에만 있다', !pw.next && !pw.none && pw.row, pw); }
  await ev(id => { rowPlan('a1', id); closePlan(id); }, pid);
  C('닫은 계획은 목록에서 빠지고 따로 모인다', await ev(() => !document.querySelector('#week .prow') && [...document.querySelectorAll('#week .lbl button')].some(b => /닫은 계획 1/.test(b.textContent))));
  await ev(id => closePlan(id), pid);
  C('병합: 서버 계획과 내 계획이 다 남는다', await ev(() => { const m = mergeState(pickState(), { plans: [{ id: 'p_srv', name: '서버', at: '2026-01-01T00:00:00Z', u: '2026-01-01T00:00:00Z' }] }).plans; return m.length === 2 && m.some(x => x.id === 'p_srv'); }));
  // 4-2. 오늘에서 칸 바꾸기
  await ev(() => { D.rocks.push({ id: 'tb1', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '오늘에서 칸 바꿀 일', done: false, carry: 0, checks: {} }); dayOf(today()).picks.push('tb1'); todayOpen = null; eveOpen = ''; window._ne0 = (D.settings.notify || {}).evening; D.settings.notify = Object.assign({}, D.settings.notify, { evening: '23:59' }); go('today'); });
  const tbRow = () => pg.locator('#today .item', { hasText: '오늘에서 칸 바꿀 일' });
  C('오늘 줄에 지금 칸이 보인다', await ev(() => { const e = [...document.querySelectorAll('#today .item')].find(x => /오늘에서 칸 바꿀 일/.test(x.textContent)); return !!e && e.querySelector('.m .bk').textContent === 'A'; }));
  await tbRow().locator('.tx').click();
  C('오늘에서 제목을 누르면 고치는 줄이 펴진다', await tbRow().locator('.bslot').first().isVisible());
  { const o = await overflow(); C('오늘에서 넘치는 줄이 없다(칸 펼침)', !o.length, o.slice(0, 4)); }
  await tbRow().locator('.bslot button', { hasText: '닫기' }).click();
  C('닫기를 누르면 접힌다', await ev(() => !document.querySelector('#today .item .bslot')));
  await tbRow().locator('.tx').click();
  await tbRow().locator('.bslot button', { hasText: /^B$/ }).click();
  C('오늘에서 B로 옮기면 날짜를 멋대로 넣지 않고 묻는다', await ev(() => { const r = rock('tb1'); return r.bucket === 'important' && !r.due && !!document.getElementById('dpick') && !dayOf(today()).picks.includes('tb1'); }));
  await ev(() => closeDate(true));
  C('날짜를 안 고르면 원래 칸·오늘 칸으로 돌아온다', await ev(() => { const r = rock('tb1'); return r.bucket === 'urgent' && !r.due && dayOf(today()).picks.includes('tb1'); }));
  await ev(() => { rowBucket('tb1', 'important'); pickDate(addDays(today(), 5)); });
  C('날짜를 고르면 B로 옮기고 오늘 칸에서 뺀다', await ev(() => { const r = rock('tb1'); return r.bucket === 'important' && r.due === addDays(today(), 5) && !dayOf(today()).picks.includes('tb1'); }));
  await ev(() => { document.getElementById('quickIn').value = '칸 유지 확인 금요일까지'; setQuickB('important'); addToday(); });
  C('B를 고르면 적은 뒤에도 B가 남고, 끝의 마감 글자는 제목에서 덜어 낸다', await ev(() => { const r = D.rocks[D.rocks.length - 1]; const ok = quickB === 'important' && r.bucket === 'important' && r.title === '칸 유지 확인' && !!r.due; r._deleted = true; setQuickB('urgent'); save(); render(); return ok; }));
  { const n0 = await ev(() => D.rocks.length); await pg.focus('#quickIn'); await pg.keyboard.type('엔터 마무리 확인'); await pg.keyboard.press('Enter'); await pg.waitForTimeout(80);
    C('오늘 칸: 엔터는 저장하고 끝낸다(칸이 비고, 커서·A·B·C 줄이 닫힌다)', await ev(n0 => { const r = D.rocks[D.rocks.length - 1], q = document.getElementById('quickIn'), ok = D.rocks.length === n0 + 1 && r.title === '엔터 마무리 확인' && q.value === '' && document.activeElement !== q && !q.closest('.item').classList.contains('qbo') && !_qbo; save(); render(); return ok; }, n0));
    C('오늘 칸: 펼친 줄의 「지우기」로 잘못 적은 일을 지운다', await ev(() => { const r = D.rocks[D.rocks.length - 1]; todayOpen = r.id; renderToday(); const b = [...document.querySelectorAll('#today button')].find(x => x.textContent === '지우기' && /delRock/.test(x.getAttribute('onclick'))); if (!b) return false; b.click(); return !!rock(r.id) === false || r._deleted === true && !document.getElementById('today').textContent.includes('엔터 마무리 확인'); })); }
  await ev(() => { const wd = '일월화수목금토'[new Date(addDays(today(), 2) + 'T00:00').getDay()]; document.getElementById('quickIn').value = wd + '요일 다른 날 놓기 확인'; addToday(); });
  C('다른 날이 적힌 일은 오늘 칸이 아니라 그날 칸에 놓인다', await ev(() => { const r = D.rocks[D.rocks.length - 1], d2 = addDays(today(), 2); const ok = r.due === d2 && !dayOf(today()).picks.includes(r.id) && (dayOf(d2).picks || []).includes(r.id) && /칸에 적었어요/.test(document.getElementById('toast').textContent); r._deleted = true; dayOf(d2).picks = dayOf(d2).picks.filter(x => x !== r.id); save(); render(); return ok; }));
  await ev(() => { window._dn0 = D.rocks.length; const td = today(), wd = n => '일월화수목금토'[new Date(addDays(td, n) + 'T00:00').getDay()] + '요일'; ['- 쏟아 적기 보고서 ' + wd(2) + '까지 제출', '2. ' + wd(1) + ' 쏟아 적기 픽업', '쏟아 적기 날짜 없는 일', '쏟아 적기 먼 마감 ' + md(addDays(td, 20)) + ' 마감'].forEach(putLine); });
  C('쏟아 적기: 이번 주 마감은 마감 날 칸, 날짜만 적힌 일은 그날 칸, 날짜 없는 일·먼 마감은 목록에만', await ev(() => { const td = today(), rs = D.rocks.slice(window._dn0), inP = (r, d) => (dayOf(d).picks || []).includes(r.id), any = r => Object.values(D.days).some(d => (d.picks || []).includes(r.id)); return rs.length === 4 && !/^[-\d]/.test(rs[0].title) && rs[0].due === addDays(td, 2) && inP(rs[0], addDays(td, 2)) && !inP(rs[0], td) && !rs[0].on && rs[1].due === addDays(td, 1) && rs[1].on === 1 && inP(rs[1], addDays(td, 1)) && !inP(rs[1], td) && !rs[2].due && !any(rs[2]) && rs[3].due === addDays(td, 20) && !any(rs[3]); }), await ev(() => JSON.stringify(D.rocks.slice(window._dn0).map(r => [r.title, r.due]))));
  await ev(() => { window._dn1 = D.rocks.length; const td = today(), wd = n => '일월화수목금토'[new Date(addDays(td, n) + 'T00:00').getDay()] + '요일'; ['오늘 쏟아 적기 광고 카피', wd(2) + '까지 쏟아 적기 레퍼런스 정리', '오늘까지 쏟아 적기 정산'].forEach(putLine); });
  C('쏟아 적기: 오늘이라고 적은 일과 오늘 마감만 오늘 칸에, 제목 앞머리의 까지는 덜어 낸다', await ev(() => { const td = today(), rs = D.rocks.slice(window._dn1), inP = (r, d) => (dayOf(d).picks || []).includes(r.id); return rs.length === 3 && rs[0].title === '쏟아 적기 광고 카피' && !rs[0].due && inP(rs[0], td) && rs[1].title === '쏟아 적기 레퍼런스 정리' && rs[1].due === addDays(td, 2) && !inP(rs[1], td) && rs[2].due === td && inP(rs[2], td); }), await ev(() => JSON.stringify(D.rocks.slice(window._dn1).map(r => [r.title, r.due]))));
  await ev(() => { window._dn2 = D.rocks.length; const td = today(), wd = n => '일월화수목금토'[new Date(addDays(td, n) + 'T00:00').getDay()] + '요일'; putLine(wd(2) + ' 3시 쏟아 적기 회의'); });
  C('쏟아 적기: 시각이 적힌 그날의 일은 약속이 되어 그날 일정에 보인다', await ev(() => { const r = D.rocks[window._dn2], d = addDays(today(), 2); return !!r && r.appt === true && r.at === d + 'T15:00' && apptsOn(d).includes(r) && !Object.values(D.days).some(x => (x.picks || []).includes(r.id)); }), await ev(() => JSON.stringify(D.rocks[window._dn2])));
  await ev(() => { D.rocks[window._dn2]._deleted = true; });
  await ev(() => { window._dn3 = D.rocks.length; const td = today(), wd = n => '일월화수목금토'[new Date(addDays(td, n) + 'T00:00').getDay()] + '요일'; putLine(wd(3) + ' 5시 전 쏟아 적기 팀장님께 기획안 공유'); });
  C('쏟아 적기: "5시 전 …"은 약속이 아니라 그 시각 마감이다', await ev(() => { const r = D.rocks[window._dn3], d = addDays(today(), 3); return !!r && !r.appt && !r.at && r.due === d && r.dueT === '17:00' && !r.on; }), await ev(() => JSON.stringify(D.rocks[window._dn3])));
  await ev(() => { const r = D.rocks[window._dn3]; r._deleted = true; Object.values(D.days).forEach(d => { if (d.picks) d.picks = d.picks.filter(x => x !== r.id); }); });
  await ev(() => { D.rocks.slice(window._dn1).forEach(r => { r._deleted = true; Object.values(D.days).forEach(d => { if (d.picks) d.picks = d.picks.filter(x => x !== r.id); }); }); });
  await ev(() => { const td = today(), yd = addDays(td, -1), y2 = addDays(td, -2); D.rocks.slice(window._dn0).forEach(r => { r._deleted = true; Object.values(D.days).forEach(d => { if (d.picks) d.picks = d.picks.filter(x => x !== r.id); }); });
    D.rocks.push({ id: 'cy1', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '넘겨질 일', due: addDays(td, 2), done: false, carry: 0, checks: {} }, { id: 'cy2', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '지난 그날의 일', due: y2, on: 1, done: false, carry: 0, checks: {} });
    dayOf(yd).picks = (dayOf(yd).picks || []).concat(['cy1']); dayOf(y2).picks = (dayOf(y2).picks || []).concat(['cy2']); D.carried = ''; window._sp0 = D.seenPrev; D.seenPrev = yd; go('today'); });
  C('못 한 일은 오늘 칸으로 넘어오고, 날짜가 지난 그날의 일은 넘기지 않고 끝냄을 묻는다', await ev(() => { const p = dayOf(today()).picks; return p.includes('cy1') && !p.includes('cy2') && rock('cy1').carry === 1 && [...document.querySelectorAll('#today .row')].some(e => /지난 그날의 일/.test(e.textContent) && /끝냄/.test(e.textContent)); }));
  C('오늘 화면: 가져올 일은 「오늘 할 일 후보」 한 묶음뿐이고 넉 줄을 넘지 않는다', await ev(() => { const ls = [...document.querySelectorAll('#today .lbl')].map(e => e.textContent); const one = ls.filter(t => /오늘 할 일 후보/.test(t)).length <= 1 && !ls.some(t => /^곧 마감/.test(t) || /^가져올 것/.test(t)); const l = [...document.querySelectorAll('#today .lbl')].find(e => /오늘 할 일 후보/.test(e.textContent)); let n = 0, e = l && l.nextElementSibling; while (e && e.classList.contains('row')) { n++; e = e.nextElementSibling; } return one && n <= 4; }));
  await ev(() => { const td = today(); ['cy1', 'cy2'].forEach(id => { rock(id)._deleted = true; Object.values(D.days).forEach(d => { if (d.picks) d.picks = d.picks.filter(x => x !== id); }); }); D.seenPrev = window._sp0; D.carriedN = 0; save(); render(); });
  C('마감 읽기: 문장 중간의 전에, 앞머리 내일', await ev(() => { const a = parseDue('내일 오후 2시 리뷰 전에 로고 수정안 완성'), b = parseDue('회의 전에 자료 출력'), c = parseDue('내일 엄마한테 전화', true), d = parseDue('오늘 내일 하는 일', true); return !!a && a.due === addDays(today(), 1) && a.t === '14:00' && !b && !!c && c.due === addDays(today(), 1) && !d; }));
  await ev(() => { window._nh1 = nowHM; const H = Date.prototype.getHours; window._gh = H; Date.prototype.getHours = function () { return 9; }; const td = today(), yd = addDays(td, -1); D.rocks.push({ id: 'bf1', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '아침 한마디 확인할 일', due: td, done: false, carry: 0, checks: {} }); dayOf(td).picks.push('bf1'); dayOf(yd).part = ['bf1']; dayOf(yd).partNote = { bf1: '절반까지 함' }; window._cc1 = [D.settings.calUrl, D.calCache]; D.settings.calUrl = ''; D.calCache = null; delete (D.noteOff || {})['brief:' + td]; });
  C('캘린더가 없어도 아침 한마디가 오늘 먼저 할 것과 어제 한 줄을 말한다', await ev(() => { const h = briefHtml(today()); return /아침 한마디 확인할 일/.test(h) && /부터/.test(h) && /어제: 절반까지 함/.test(h); }), await ev(() => briefHtml(today()).replace(/<[^>]+>/g, ' ').slice(0, 200)));
  await ev(() => { Date.prototype.getHours = window._gh; const td = today(), yd = addDays(td, -1); rock('bf1')._deleted = true; dayOf(td).picks = dayOf(td).picks.filter(x => x !== 'bf1'); delete dayOf(yd).part; delete dayOf(yd).partNote; D.settings.calUrl = window._cc1[0]; D.calCache = window._cc1[1]; save(); render(); });
  C('마감 읽기: 전·느슨한 읽기', await ev(() => { const a = parseDue('엄마 생신선물 금 저녁전'), b = parseDue('금요일 회식 예약'), c = parseDue('금요일 회식 예약', true), d = parseDue('적금 넣기', true), e = parseDue('불량률 보고서 목 1시 리뷰전까지'); return !!a && a.cut === '엄마 생신선물' && !b && !!c && !d && !!e && e.t === '13:00' && !e.cut; }));
  await ev(() => { rock('tb1')._deleted = true; D.settings.notify.evening = window._ne0; save(); render(); });
  // 4-3. 일정 칸의 빈 시간
  await ev(() => { window._nh0 = nowHM; window.nowHM = () => '08:10'; const td = today(); const c1 = rock('c1'); window._c1at = c1 && c1.at; if (c1) c1.at = td + 'T07:00'; /* 씨앗의 '지금 시각' 약속이 아침 8~9시대에 빈 시간을 가리지 않게 */ window._cc0 = [D.settings.calUrl, D.calCache]; D.settings.calUrl = 'x'; D.calCache = { url: 'x', events: [{ date: td, start: '15:00', end: '16:00', title: '빈 시간 확인 회의' }] }; D.rocks.push({ id: 'gp1', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '빈 시간에 넣을 일', done: false, carry: 0, checks: {} }); dayOf(td).picks.push('gp1'); _gapOpen = false; go('today'); });
  C('일정 칸에 빈 시간 줄이 나온다', await ev(() => { const g = document.querySelector('#today .ev.gap'); const f = window._g0 = freeGap(today()); return !!g && !!f && f[0] === '09:00' && g.textContent.includes(f[0]) && g.textContent.includes(f[1]) && /넣기/.test(g.textContent); }), await ev(() => JSON.stringify({ gap: freeGap(today()), appts: apptsOn(today()).map(r => [r.title, r.at, r.atEnd]), hm: nowHM() })));
  await pg.locator('#today .ev.gap .gapb').click();
  await pg.locator('#today .ev.gapc button', { hasText: '빈 시간에 넣을 일' }).click();
  C('빈 시간에 넣으면 그 시각의 일정이 된다', await ev(() => { const r = rock('gp1'); return r.at === today() + 'T09:00' && r.atEnd === window._g0[1] && r.block === true && [...document.querySelectorAll('#today .ev.appt')].some(e => /빈 시간에 넣을 일/.test(e.textContent) && /09:00/.test(e.textContent)); }));
  C('남은 빈 시간은 그 뒤부터다', await ev(() => { const g = freeGap(today()); return !g || g[0] >= window._g0[1]; }));
  { const o = await overflow(); C('오늘에서 넘치는 줄이 없다(빈 시간)', !o.length, o.slice(0, 4)); }
  await ev(() => { const c1 = rock('c1'); if (c1 && window._c1at) c1.at = window._c1at; });
  await ev(() => { rock('gp1')._deleted = true; D.calCache = window._cc0[1]; if (window._cc0[0] === undefined) delete D.settings.calUrl; else D.settings.calUrl = window._cc0[0]; window.nowHM = window._nh0; save(); render(); });
  // 5. 메모: 적기, 고치기, 할 일로, 지우기, 비서 메모는 메모로 누른 것만
  await ev(() => go('memo'));
  const n0 = await ev(() => memoEntries().length);
  await pg.fill('#memoIn', '점검 메모\n둘째 줄'); await pg.locator('#memoGo').click();
  C('메모 적기', await ev(() => memoEntries().length) === n0 + 1);
  C('비서 메모는 자동으로 들어오지 않는다', await ev(() => !memoEntries().some(e => e.note)));
  // 비서 메모: 새 메모는 오늘 맨 위 한 줄, 펴서 읽고 접으면 아래로. 초안이 붙은 메모는 할 일 모양으로 옮겨진다
  await ev(() => { go('today'); });
  C('새 비서 메모는 오늘 맨 위 한 줄로 알린다', await ev(() => { const b = document.querySelector('#today .notebar'); return !!b && /1/.test(b.textContent) && !document.querySelector('#today .stickies .sticky .tx') || !!b && ![...document.querySelectorAll('#today .sticky .tx')].some(e => e.textContent === findNote('i_note').text); }));
  await pg.locator('#today .notebar').click();
  C('한 줄을 누르면 메모가 펴지고 읽은 것으로 적힌다', await ev(() => findNote('i_note').seen === true && !!document.querySelector('#today .notebar + .stickies .sticky')));
  await pg.locator('#today .notebar').click();
  C('접으면 한 줄은 사라지고 메모는 아래 포스트잇 자리에 남는다', await ev(() => !document.querySelector('#today .notebar') && [...document.querySelectorAll('#today .sticky .tx')].some(e => e.textContent === findNote('i_note').draft.title)));
  await ev(() => { dayOf(today()).inbox.unshift({ id: 'i_dr', text: '동의대 특강이 모레입니다. KTX를 미리 예매해 두시면 좋겠어요.', kind: 'note', src: 'mcp', at: '07:00', draft: { title: '동의대 특강 KTX 예매', bucket: 'light', due: addDays(today(), 1), at: addDays(today(), 1) + 'T16:00', end: '17:00' } }); save(); render(); });
  C('초안이 붙은 메모는 할 일 한 줄만 보이고 「할 일로」가 있다(근거는 「근거 보기」를 눌러야)', await ev(() => { noteBar(); const s = document.querySelector('#today .notebar + .stickies .sticky'); return !!s && (s.querySelector('.nt1') || {}).textContent === '동의대 특강 KTX 예매' && /^C/.test((s.querySelector('.nm') || {}).textContent || '') && !s.querySelector('.nwt') && /moveToRock/.test(s.querySelector('.act').innerHTML); }));
  C('「근거 보기」를 누르면 비서가 적은 문장이 펼쳐진다', await ev(() => { document.querySelector('#today .notebar + .stickies .sticky .nwhy').click(); const w = document.querySelector('#today .notebar + .stickies .sticky .nwt'); return !!w && w.textContent.length > 0; }));
  C('할 일 초안 없는 비서 메모(결정·기록)는 오늘에 안 뜬다', await ev(() => { _np = {}; dayOf(today()).inbox.unshift({ id: 'i_long', text: '12/22(화)에 학지사 촬영(종일), 종강, 동아리 회식(16시)이 겹칩니다 · 근거: 캘린더. 촬영이 몇 시에 끝나는지 확인해 두시면 좋겠어요.', kind: 'note', src: 'mcp', at: '06:48', log: 1 }); save(); render(); return ![...document.querySelectorAll('#today .sticky')].some(e => /학지사/.test(e.textContent)); }));
  C('달력 그날 상세에도 비서 메모는 첫 줄만, 누르면 전체', await ev(() => { go('review'); selDay(today()); const l = [...document.querySelectorAll('.cnote')].find(e => /학지사/.test(e.textContent)); if (!l || /근거/.test(l.textContent)) return false; l.click(); const ok = [...document.querySelectorAll('.cnote')].some(e => /근거: 캘린더/.test(e.textContent)); const n = findNote('i_long'); dayOf(today()).inbox = dayOf(today()).inbox.filter(x => x !== n); save(); go('today'); return ok; }));
  await ev(() => moveToRock('i_dr'));
  C('할 일로: 제목은 초안, 메모 문장은 근거로', await ev(() => { const r = D.rocks.find(x => x.title === '동의대 특강 KTX 예매'); return !!r && r.bucket === 'light' && /KTX를 미리/.test(r.why) && r.at === addDays(today(), 1) + 'T16:00' && r.atEnd === '17:00' && r.due === addDays(today(), 1) && findNote('i_dr').moved; }));
  await ev(() => { const r = D.rocks.find(x => x.title === '동의대 특강 KTX 예매'); go('week'); rowOpen = r.id; render(); });
  C('줄을 펴면 근거(비서 메모)가 보인다', await ev(() => /KTX를 미리/.test((document.querySelector('#week .bhint.why') || {}).textContent || '')));
  await ev(() => { rowOpen = null; go('memo'); });
  // Google 일정과 AI: 「비서도 읽기」를 켠 때만 역할 찾기·묶기로 가고, 고친 기록에는 늘 빠진다
  await ev(() => { window._keep = [JSON.stringify(D.settings || {}), JSON.stringify(D.calCache || null)]; D.settings = Object.assign({}, D.settings, { gcal: { email: 'me@example.com' }, ai: true }); D.calCache = { url: calWant(), g: 1, at: Date.now(), from: addDays(today(), -7), events: [{ date: today(), start: '10:00', end: '11:00', title: '구글에서 온 회의', allDay: false, g: 1 }, { date: today(), start: '13:00', end: '14:00', title: '주소로 넣은 일정', allDay: false }] }; });
  C('Google 일정도 화면에는 보인다', await ev(() => eventsOn(today()).some(e => e.title === '구글에서 온 회의')));
  C('묻기 전에는 Google 일정이 AI 쪽 목록에 없다', await ev(() => !allEvTitles().includes('구글에서 온 회의') && allEvTitles().includes('주소로 넣은 일정')));
  await ev(() => { D.settings.gcal.ai = true; });
  C('「비서도 읽기」를 켜면 AI 쪽 목록에 들어온다', await ev(() => allEvTitles().includes('구글에서 온 회의')));
  C('고친 기록에서는 Google 일정을 걷어 낸다', await ev(() => { const t = '구글에서 온 회의', o = scrubG({ a: [{ name: '교수', ids: [evId(t), 'r1'] }], b: [{ title: T('일정 · {t}', { t }), role: '교수' }, { title: '주소로 넣은 일정', role: '교수' }] }); return JSON.stringify(o) === JSON.stringify({ a: [{ name: '교수', ids: ['r1'] }], b: [{ title: '주소로 넣은 일정', role: '교수' }] }); }));
  await ev(() => { go('more'); openSec('cal'); });
  C('메뉴 › 캘린더에 Google 연결 상태와 끊기가 보인다', await ev(() => /me@example.com/.test(document.getElementById('calBox').textContent) && !!document.querySelector('#calBox .pill')));
  await ev(() => { D.settings = Object.assign({}, D.settings, { gcal: null }); D.calCache = null; authConf = { google: 'cid', gcal: true }; renderCalBox(); });
  C('연결 전에는 「Google 캘린더 연결」이 보인다', await ev(() => /gcalConnect/.test(document.getElementById('calBox').innerHTML)));
  await ev(() => { D.settings = JSON.parse(window._keep[0]); D.calCache = JSON.parse(window._keep[1]); save(); go('memo'); });
  await ev(() => noteToMemo('i_note')); C('메모로: 누른 비서 메모만 들어온다', await ev(() => memoEntries().filter(e => e.note).length === 1));
  await ev(() => { const m = liveMemos()[0]; memoToRock(m.id, 'light'); }); C('메모를 할 일로(여러 줄은 남는다)', await ev(() => D.rocks.some(r => r.title === '점검 메모' && r.bucket === 'light') && liveMemos().some(m => m.toRock)));
  await ev(() => delMemo('i_note')); C('메모 탭에서 지우면 빠진다', await ev(() => !memoEntries().some(e => e.note)));

  // 6. 달력: 내일 일정, 약속 적기(끝 시각)
  await ev(() => { go('review'); selDay(addDays(today(), 1)); });
  C('달력에서 내일 일정이 보인다', await ev(() => [...document.querySelectorAll('#review .ev')].some(e => /산학협력단/.test(e.textContent))));
  await pg.locator('#review .lbl button', { hasText: '+ 약속' }).click(); await pg.waitForTimeout(120); // 앱이 50ms 뒤 시각 칸에 초점을 주므로, 그 뒤에 적는다
  await pg.fill('#evTc', '13:00'); await pg.fill('#evEc', '14:00'); await pg.fill('#evNc', '점검 약속'); await pg.locator('#review .evadd button').click();
  C('달력에서 약속 적기(플래너에만, 끝 시각 포함)', await ev(() => { const r = D.rocks.find(x => x.title === '점검 약속'); return !!r && r.appt && r.at === addDays(today(), 1) + 'T13:00' && r.atEnd === '14:00'; }), await ev(() => ({ r: D.rocks.find(x => x.title === '점검 약속') || null, evAdd: _evAdd, form: !!document.getElementById('evNc'), val: (document.getElementById('evNc') || {}).value, toast: (document.querySelector('.toast') || {}).textContent, sel: calSel, now: Math.round(performance.now()), last: window.__r })));
  C('적은 약속이 시작–끝으로 보인다', await ev(() => [...document.querySelectorAll('#review .ev .tm')].some(e => /13:00–14:00/.test(e.textContent))));

  // 7. 메뉴: 첫 화면 줄, 쪽마다 들어갔다 나오기
  // 한 가지 일로 묶기: 포스트잇 → 줄 빼기·날짜 → 묶기
  { const r = await ev(() => { const P0 = D.plans.length, R0 = D.rocks.length, td = today(), mk = (id, t, due) => D.rocks.push({ id, week: weekKey(new Date()), bucket: 'light', role: '', title: t, due: due || '', done: false, carry: 0, checks: {}, c: td });
      mk('bn1', '묶기 연사 메일', addDays(td, 3)); mk('bn2', '묶기 편성표'); mk('bn3', '묶기 좌장 섭외'); mk('bn4', '묶기와 상관없는 줄');
      D.bundleSug = { day: td, key: 'bn1,bn2,bn3,bn4', name: '묶기 점검', ids: ['bn1', 'bn2', 'bn3', 'bn4'], end: addDays(td, 12), endTitle: '학술대회', guess: { bn2: addDays(td, 5), bn3: addDays(td, 8) }, due: {} };
      go('week'); const st = document.querySelector('#week .sticky.bundle'), shown = !!st && st.querySelectorAll('.bnr').length === 4 && !!st.querySelector('svg') && st.querySelectorAll('.bnd.ask').length === 3 && /네 줄/.test(st.textContent);
      bundleDrop('bn4'); const dropped = document.querySelectorAll('#week .sticky.bundle .bnr').length === 3;
      D.bundleSug.due.bn2 = addDays(td, 6); document.getElementById('bnName').value = '묶기 점검 2'; document.getElementById('bnName').oninput(); bundleTake();
      const q = D.plans[D.plans.length - 1], rs = ['bn1', 'bn2', 'bn3'].map(rock), took = D.plans.length === P0 + 1 && q.name === '묶기 점검 2' && q.due === addDays(td, 12) && rs.every(x => x.plan === q.id) && rock('bn2').due === addDays(td, 6) && !rock('bn3').due && rock('bn3').guess === addDays(td, 8) && !!document.querySelector('#plan .bnd.ask') && /날짜 미정 1/.test(document.querySelector('#plan .pvh').textContent) && !rock('bn4').plan && planView === q.id && !(dayOf(td).picks || []).some(id => /^bn/.test(id)) && !!document.querySelector('#plan .pvb svg');
      D.plans.length = P0; D.rocks.length = R0; D.bundleSug = { day: td, key: 'k', name: 'x', ids: ['a1', 'b1', 'c1'], end: '', endTitle: '', guess: {}, due: {} }; go('week'); const again = !!document.querySelector('#week .sticky.bundle'); bundleNo(); const off = !document.querySelector('#week .sticky.bundle') && (D.bundleOff || []).includes('k');
      delete D.bundleOff; D.bundleSug = { day: td }; planView = ''; go('week'); return { shown, dropped, took, again, off }; });
    C('묶기 권유 포스트잇: 줄·길 그림이 나오고, 줄을 빼고 날짜를 정해 묶으면 계획 한 장이 열린다', r.shown && r.dropped && r.took, r); C('묶기 권유: 아니요를 누르면 떼어지고 같은 묶음을 기억한다', r.again && r.off, r);
    const o = await overflow(); C('할 일 탭(묶기 뒤)에 넘치는 줄이 없다', !o.length, o.slice(0, 4)); }
  await ev(() => { moreSec = ''; go('more'); });
  C('메뉴 첫 화면에 줄이 있다', (await ev(() => document.querySelectorAll('#moreIdx .mrow').length)) >= 8);
  C('메뉴 첫 화면이 묶음 카드와 아이콘으로 나온다', await ev(() => document.querySelectorAll('#moreIdx .mgrp').length >= 4 && document.querySelectorAll('#moreIdx .mrow .mic').length >= 7 && /DUAL Planner \d/.test(document.querySelector('#moreIdx .mver').textContent)));
  for (const k of ['feats', 'roles', 'cal', 'cover', 'conn', 'legal']) {
    await ev(k => openSec(k), k);
    const r = await ev(() => ({ vis: [...document.querySelectorAll('#moreSecs .msec')].filter(e => e.style.display !== 'none').map(e => e.dataset.sec), len: (document.querySelector('#moreSecs .msec:not([style*="none"])') || { textContent: '' }).textContent.trim().length, idx: document.getElementById('moreIdx').style.display }));
    C(`메뉴 › ${k} 쪽만 보인다`, r.vis.length === 1 && r.vis[0] === k && r.len > 3 && r.idx === 'none', r);
  }
  await pg.locator('#cover button[aria-label="메뉴로"]').click(); C('‹로 메뉴 첫 화면에 돌아온다', await ev(() => moreSec === '' && document.getElementById('moreIdx').style.display !== 'none'));
  await ev(() => { isNative = () => true; scheduleNotifs = async () => {}; openSec('notify'); });
  C('메뉴 › 알림 쪽(앱 흉내)', (await ev(() => document.querySelectorAll('#notifyBox .mrow').length)) >= 4);
  await ev(() => { isNative = () => false; moreSec = ''; });

  // 8. 지난 알림
  await ev(() => go('today'));
  C('종 아이콘: 접은 화면은 오늘에만, 펼친 화면은 오른쪽 쪽에', await ev(() => { const h = [...document.querySelectorAll('#cover .half')]; return h.length ? !h[0].querySelector('.bell') && !!h[1].querySelector('.bell') : !!document.querySelector('#cover .bell'); }));
  await pg.locator('#cover .bell').click();
  const rows = await ev(() => [...document.querySelectorAll('#notis .nrow')].map(e => e.textContent));
  C('지난 알림에 포스트잇과 비서 메모가 모인다', rows.some(x => /오늘 닫기/.test(x)) && rows.some(x => /비서 메모/.test(x)), rows.length);
  await pg.locator('#cover button[aria-label="뒤로"]').click(); C('지난 알림에서 뒤로', await ev(() => (spread() ? rightTab : tab) !== 'notis'));

  // 9. 동기화 병합, 구독 안 한 화면
  C('병합: 서버 메모와 내 메모가 다 남는다', await ev(() => { const m = mergeState(pickState(), { memos: [{ id: 'm_srv', text: '서버', at: '2026-01-01T00:00:00Z', u: '2026-01-01T00:00:00Z' }] }).memos; return m.some(x => x.id === 'm_srv') && m.some(x => x.id === 'm_1'); }));
  C('판매 스위치를 끄면 전부 무료: 메뉴에 속지 줄이 없고, 속지 안내로 가지 않는다', await ev(() => { SELL = false; const p0 = D.preview; D.preview = 'free'; moreSec = ''; go('more'); const noRow = ![...document.querySelectorAll('#moreIdx .mrow b')].some(b => b.textContent === '속지' || b.textContent === '구독'), open = paid(); openSub(); const stay = (spread() ? rightTab : tab) !== 'sub', noWord = !/구독|무료|속지|써 보/.test(document.querySelector('.cover').textContent); D.preview = p0; return SELL === false && noRow && open && stay && noWord; }));
  await ev(() => { SELL = true; D.preview = 'free'; });
  for (const t of ['today', 'week', 'memo', 'review', 'more']) await ev(t => go(t), t);
  await ev(() => { const d3 = addDays(today(), 2); D.rocks.push({ id: 'fz1', week: weekKey(new Date()), bucket: 'important', role: '', title: '사흘 안 마감', due: d3, done: false, carry: 0, checks: {} }, { id: 'fz2', week: '2026-01-05', bucket: 'light', role: '', title: '날짜 지난 일', due: addDays(today(), -3), done: false, carry: 0, checks: {} }); delete D.freeNote; go('week'); });
  C('속지 밖: 비서 포스트잇이 붙지 않고, 오늘 장 대신 속지 안내 한 장이 나온다', await ev(() => { const none = !document.querySelector('#week .sticky.ro, #week .sticky.fold, #week .sticky.blur') && ![...document.querySelectorAll('#week .sticky .who')].some(w => /마감 임박|멈춘 일/.test(w.textContent)); go('today'); const lock = /한 달치 속지를 다 썼어요|속지가 .*끝났어요/.test(document.getElementById('today').textContent) && !document.getElementById('quickIn'); go('week'); return none && lock; }));
  C('속지 밖: 새로 적으려 하면 속지 안내로 가고 아무것도 늘지 않는다', await ev(() => { const n = D.rocks.length; openWrite(); const noBox = !document.getElementById('wrBox'), t = (spread() ? rightTab : tab) === 'sub'; go('week'); return noBox && t && D.rocks.length === n; }));
  await ev(() => { D.plans.filter(p => !p._deleted).forEach(p => delete p.closedAt); openPlan('new'); });
  C('속지 밖: 새 계획도 속지 안내로 간다', await ev(() => (spread() ? rightTab : tab) === 'sub'));
  C('속지 장(웹): 살 수 없는 구매·복원 단추 대신 앱에서 산다는 한 줄만 보인다', await ev(() => { const e = document.getElementById('subP'); return /다음 속지/.test(e.textContent) && /속지는 앱에서 살 수 있어요/.test(e.textContent) && !document.getElementById('subBuy') && !/구매 복원|26,000/.test(e.textContent); }));
  C('속지 장: 1년 속지 한 가지, 날짜를 사는 설명, 구독이라는 말이 없다', await ev(() => { const i0 = iap; iap = () => true; renderSubPage(); iap = i0; const t = document.getElementById('subP').textContent; return /1년치 속지 끼우기/.test(t) && /자동으로 다시 결제되지 않/.test(t) && /처음 한 달/.test(t) && /새로 적기와 웹은 다음 속지를 끼우면 이어/.test(t) && !/구독|하루 한 장/.test(t) && document.querySelector('.cover').textContent.includes('속지'); }));
  await ev(() => { D.plans.forEach(p => p._deleted = true); D.preview = ''; D.settings = Object.assign({}, D.settings, { trialFrom: addDays(today(), -13) }); delete D.sub; go('week'); openPlan('new'); });
  C('써 보기 한 달: 마지막 날까지 다 쓰고, 다음 날부터 닫힌다. 속지를 사면 열두 달이 열린다', await ev(() => { const td = today(), te = trialEnd(), a = planView === 'new' && !!document.getElementById('plName') && te === addDays(addMonths(addDays(td, -13), 1), -1) && dgap(addDays(td, -13), te) >= 27 && trialLeft() === dgap(td, te) + 1 && !dayLocked(te) && dayLocked(addDays(te, 1)) && addMonths('2027-01-31', 1) === '2027-02-28'; D.sub = subRange(td); const r = D.sub.until, b = !dayLocked(addDays(td, 300)) && !dayLocked(r) && dayLocked(addDays(r, 1)) && dgap(td, r) >= 364; delete D.sub; D.settings.trialFrom = addDays(td, -40); const c = dayLocked(td) && !paid(); D.preview = 'free'; return a && b && c; }));
  C('속지 사기: 한 달치를 쓰는 중에 사면 끝난 다음 날부터 열두 달, 끝난 뒤에 사면 산 날부터. 환불된 것은 빠진다', await ev(() => { const td = today(); D.preview = ''; delete D.sub; D.settings = Object.assign({}, D.settings, { trialFrom: addDays(td, -5) }); const te = trialEnd();
    const a = subCalc([{ id: '1', d: td }]), ok1 = a.from === addDays(te, 1) && a.until === subRange(addDays(te, 1)).until;
    const b = subCalc([{ id: '1', d: td }, { id: '2', d: addDays(td, 3) }]), ok2 = b.until === subRange(addDays(a.until, 1)).until;
    const late = addDays(te, 40), c = subCalc([{ id: '3', d: late }]), ok3 = c.from === late;
    const ok4 = subCalc([{ id: '1', d: td, rv: true }]) === null; return ok1 && ok2 && ok3 && ok4; }));
  await ev(() => { window._nat0 = nat; window._iap0 = iap; window._fake = { status: 'ok' }; iap = () => true; nat = () => Object.assign(new Proxy({}, { get: (o, k) => k in o ? o[k] : (async () => ({})) }), { iapBuy: async () => Object.assign({ tx: window._fake.status === 'ok' ? [{ id: '901', d: today(), rv: false }] : [] }, window._fake), iapRestore: async () => ({ tx: window._fake.tx || [] }), iapList: async () => ({ tx: [], price: '' }) }); D.preview = ''; delete D.sub; D.settings = Object.assign({}, D.settings, { trialFrom: addDays(today(), -5) }); _subMsg = ''; go('more'); openSub(); });
  C('속지 장: 지금 끼운 한 달치와 다음 1년치가 값·날짜와 함께 보이고, 다시 사는 값 이야기는 없다', await ev(() => { const t = document.getElementById('subP').textContent; return /지금 끼운 속지/.test(t) && /한 달치 속지 · 무료/.test(t) && /다음 속지/.test(t) && t.includes('26,000') && /한 달치가 끝난 다음 날부터/.test(t) && !/22,000|다시 사는 값|써 보/.test(t) && !!document.getElementById('subBuy'); }));
  await ev(() => { window._fake = { status: 'canceled' }; return subscribe(); });
  C('속지 사기: 결제 창을 닫으면 아무 말 없이 그대로다', await ev(() => !D.sub && _subMsg === '' && !!document.getElementById('subBuy') && !document.querySelector('#subP [role=status]')));
  await ev(() => { window._fake = { status: 'pending' }; return subscribe(); });
  C('속지 사기: 승인을 기다리면 그렇게 알리고 속지는 아직 없다', await ev(() => !D.sub && /승인을 기다리고/.test(document.getElementById('subP').textContent)));
  await ev(() => { window._fake = { status: 'error' }; return subscribe(); });
  C('속지 사기: 확인하지 못하면 구매 복원을 안내한다', await ev(() => !D.sub && /구매 복원」을 눌러/.test(document.getElementById('subP').textContent)));
  await ev(() => { window._fake = { status: 'ok' }; return subscribe(); });
  C('속지 사기: 사면 「사 둠」으로 바뀌고 사는 단추가 사라지며, 한 달치 뒤 날짜가 열린다', await ev(() => { const t = document.getElementById('subP').textContent, te = trialEnd(); return /1년치 속지를 끼웠어요/.test(t) && /사용 예정/.test(t) && !!document.querySelector('#subP .sjstamp') && /2027\.12\.31|\d{4}\.\d{1,2}\.\d{1,2}까지/.test(document.querySelector('.cover').textContent) && !document.getElementById('subBuy') && D.sub.tx.length === 1 && D.sub.from === addDays(te, 1) && !dayLocked(addDays(te, 200)) && dayLocked(addDays(D.sub.until, 1)) && pickState().sub.until === D.sub.until; }));
  C('속지 사기: 같은 거래가 다시 들어와도 늘지 않고, 환불되면 빠진다', await ev(() => { const u = D.sub.until, same = subApply([{ id: '901', d: today(), rv: false }]) === false && D.sub.until === u; const ch = subApply([{ id: '901', d: today(), rv: true }]); return same && ch && !D.sub.until && !subActive() && dayLocked(addDays(trialEnd(), 1)); }));
  await ev(() => { delete D.sub; window._fake = { tx: [] }; return subRestore(); });
  const none = await ev(() => /이 Apple 계정으로 산 속지가 없어요/.test(document.getElementById('subP').textContent));
  await ev(() => { window._fake = { tx: [{ id: '777', d: addDays(today(), -2), rv: false }] }; return subRestore(); });
  C('구매 복원: 없으면 없다고, 있으면 다시 끼운다', none && await ev(() => /산 속지를 다시 끼웠어요/.test(document.getElementById('subP').textContent) && !!D.sub.until));
  C('역할 동기화: 새 브라우저의 빈 목록은 계정의 역할을 지우지 않고, 직접 다 뺀 것은 따른다', await ev(ROLE_CASES + '(mergeState)'));
  C('속지 동기화: 두 기기의 거래를 합치고 환불 표시는 남는다', await ev(() => { const m = mergeState({ sub: { tx: [{ id: 'a', d: '2027-01-01' }], until: '2027-12-31', u: '1' } }, { sub: { tx: [{ id: 'a', d: '2027-01-01', rv: true }, { id: 'b', d: '2027-02-01' }], until: '2028-01-31', u: '2' } }).sub; return m.tx.length === 2 && m.tx.find(t => t.id === 'a').rv === true && m.until === '2028-01-31' && !('sub' in mergeState({}, {})); }));
  C('속지: 다시 깔아 써 보기가 새로 시작돼도 산 속지는 산 날에서 한 달 넘게 밀리지 않는다', await ev(() => { const s0 = D.settings, d = addDays(today(), -300); D.settings = Object.assign({}, s0, { trialFrom: today() }); const c = subCalc([{ id: 'r1', d }]); D.settings = s0; return c.from === addMonths(d, 1) && c.until === subRange(addMonths(d, 1)).until; }));
  C('속지 밖: 메모·메모에서 할 일로·오늘 칸 적기도 막히고, 켜 둔 채 날이 바뀌면 다시 그린다', await ev(() => { const s0 = D.settings, sub0 = D.sub, pv = D.preview, m0 = (D.memos || []).slice(), n0 = D.rocks.length; D.preview = ''; delete D.sub; D.settings = Object.assign({}, s0, { trialFrom: addDays(today(), -60) }); D.memos = m0.concat({ id: 'mlk', text: '잠긴 메모', at: '', u: '' }); go('memo');
    const e = document.getElementById('memoIn'); if (e) e.value = '만료 뒤 메모'; addMemo(); memoToRock('mlk', 'light'); go('today'); const q = document.createElement('input'); q.id = 'quickIn'; q.value = '자정 뒤'; document.body.appendChild(q); addToday(); q.remove();
    const ok = !!e && D.memos.length === m0.length + 1 && D.rocks.length === n0; go('today'); _drawnDay = '2000-01-01'; dayTurn(); const drawn = _drawnDay === today(); D.settings = s0; D.sub = sub0; D.preview = pv; D.memos = m0; save(); return ok && drawn; }));
  await pg.waitForTimeout(450); // 위젯 갱신(0.3초 뒤)이 가짜 기기에서 끝난 뒤에 되돌린다
  await ev(() => { nat = window._nat0; iap = window._iap0; delete D.sub; _subMsg = ''; D.settings.trialFrom = addDays(today(), -40); D.preview = 'free'; go('more'); });
  C('구독 안 한 화면에서도 탭이 열린다', (await ev(() => document.querySelector('#p-more .sheet').textContent.length)) > 10);

  await ev(() => { SELL = false; D.preview = ''; go('week'); openPlan('new'); }); await pg.waitForTimeout(150); await pg.fill('#plName', '탭 확인용'); await ev(() => savePlan()); await pg.waitForTimeout(80);
  C('글 칸에서 적고 저장한 뒤 아래 탭이 돌아온다', await ev(() => !document.body.classList.contains('kb')));
  await ev(() => { D.plans.forEach(p => { if (p.name === '탭 확인용') p._deleted = true; }); go('today'); });
  // 옆면 인덱스: 오른쪽 띠가 넓은 기기 흉내
  await ev(() => { SELL = false; D.preview = ''; edgeCheck(72); go('today'); });
  C('옆면 인덱스: 탭이 오른쪽 띠 안에 세로로 선다', await ev(() => { const bs = [...document.querySelectorAll('.tabbar button')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.getBoundingClientRect()); return bs.length >= 4 && bs.every(r => r.left >= innerWidth - 73 && r.right <= innerWidth + 1) && bs[1].top > bs[0].bottom - 1; }));
  C('옆면 인덱스: 본문이 띠를 침범하지 않는다', await ev(() => { const c = document.getElementById('cover').getBoundingClientRect(); return c.right <= innerWidth - 71; }));
  await pg.locator('.tabbar button[data-tab="review"]').click();
  C('옆면 인덱스: 눌러서 달력으로 간다', await ev(() => (spread() ? rightTab : tab) === 'review' && document.querySelector('.tabbar button[data-tab="review"]').classList.contains('on')));
  C('옆면 인덱스: 펼친 화면에서는 오늘 탭이 빠지고 표지 안 탭이 숨는다', await ev(() => !spread() || (getComputedStyle(document.querySelector('.tabbar button[data-tab="today"]')).display === 'none' && (!document.querySelector('#cover .right') || getComputedStyle(document.querySelector('#cover .right')).display === 'none'))));
  C('옆면 인덱스: 기본은 띠지, 52px', await ev(() => !document.documentElement.dataset.edge && getComputedStyle(document.querySelector('.tabbar button[data-tab="week"]'), '::before').height === '52px'));
  await ev(() => { go('more'); openSec('cover'); });
  C('옆면 인덱스: 표지 화면에서 띠지/탭을 고른다', await ev(() => [...document.querySelectorAll('#coverBox .chips button')].map(b => b.textContent).join() === '띠지,탭,아래 메뉴'));
  await ev(() => setEdgeStyle('tab'));
  C('옆면 인덱스: 탭을 고르면 두툼한 탭 모양이 되고 저장된다', await ev(() => document.documentElement.dataset.edge === 'tab' && D.settings.edge === 'tab' && getComputedStyle(document.querySelector('.tabbar button[data-tab="week"]'), '::before').borderTopRightRadius === '8px' && document.querySelector('.tabbar button[data-tab="week"]').getBoundingClientRect().height >= 44));
  await ev(() => setEdgeStyle('flag'));
  await ev(() => { edgeCheck(0); go('today'); });
  C('띠가 없으면 아래 탭으로 돌아온다', await ev(() => !document.documentElement.classList.contains('edge-r') && (spread() || document.querySelector('.tabbar').getBoundingClientRect().width > innerWidth - 2)));
  await ev(() => setEdgePick('on'));
  C('옆면 인덱스: 여백이 없는 화면에서도 고르면 켜진다', await ev(() => document.documentElement.classList.contains('edge-r') && document.body.style.paddingRight === '44px'));
  await ev(() => { const pr = document.getElementById('saProbe'); pr.style.paddingRight = '100px'; edgeCheck(); });
  C('옆면 인덱스: 내어 준 44px은 진짜 여백이 읽히면 거둔다(오른쪽이 잘리지 않게)', await ev(() => document.documentElement.classList.contains('edge-r') && !document.body.style.paddingRight && getComputedStyle(document.documentElement).getPropertyValue('--sar').trim() === '100px'));
  C('옆면 인덱스: 본문은 띠 폭만큼 비킨다(앱이 아닌 웹으로 열어도 오른쪽이 띠 밑으로 들어가지 않는다)', await ev(() => { const sar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sar')); return sar === 100 && !document.documentElement.classList.contains('native') && parseFloat(getComputedStyle(document.body).paddingRight) === sar; }));
  await ev(() => { document.getElementById('saProbe').style.paddingRight = ''; });
  await ev(() => setEdgePick('off'));
  C('옆면 인덱스: 아래 메뉴를 고르면 꺼진다', await ev(() => !document.documentElement.classList.contains('edge-r') && !document.body.style.paddingRight));
  await ev(() => { localStorage.removeItem('dpa_edge'); edgeCheck(); openWrite(); document.getElementById('wrIn').value = '모레 병원 예약\n우유 사기'; saveWrite('todo'); });
  C('적기: 줄마다 할 일로 놓고 날짜를 읽는다', await ev(() => !document.getElementById('wrBox') && D.rocks.some(r => r.title.includes('병원 예약') && r.due === addDays(today(), 2)) && D.rocks.some(r => r.title === '우유 사기' && !r.due)));
  await ev(() => { openWrite(); document.getElementById('wrIn').value = '수업 아이디어 하나'; saveWrite('memo'); });
  C('적기: 메모로 둔다', await ev(() => (D.memos || []).some(m => m.text === '수업 아이디어 하나')));
  await ev(() => { window._cyS = JSON.stringify({ r: D.rocks, d: D.days, c: D.carried }); const td = today(), yd = addDays(td, -1), dd = addDays(td, 1); D.rocks = [{ id: 'cy_dl', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '넘기기 마감 날 칸에 있는 일', due: dd, done: false, carry: 0, checks: {} }, { id: 'cy_x', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '넘기기 채움', done: false, carry: 0, checks: {} }, { id: 'cy_y', week: weekKey(new Date()), bucket: 'urgent', role: '', title: '넘기기 채움 2', done: false, carry: 0, checks: {} }]; D.days = {}; D.days[yd] = { picks: ['cy_dl'] }; D.days[dd] = { picks: ['cy_dl'] }; D.carried = ''; carryIn(); });
  C('넘기기: 마감 날 칸에 놓인 일도 오늘로 가져왔다 못 했으면 다음 날 오늘 칸으로 넘어온다', await ev(() => (dayOf(today()).picks || []).includes('cy_dl')));
  C('넘기기: 마감이 닷새 지나도 끝낼 때까지 오늘 칸에 남고, 오늘에서 뺀 일은 다음 날 돌아오지 않는다', await ev(() => {
    const td = today(), yd = addDays(td, -1), y2 = addDays(td, -2), mk = (id, x) => Object.assign({ id, week: weekKey(new Date()), bucket: 'urgent', role: '', title: id, due: addDays(td, -5), done: false, carry: 0, checks: {} }, x);
    D.rocks = [mk('cy_old'), mk('cy_off'), mk('cy_fin', { done: true })]; D.days = {}; D.days[y2] = { picks: ['cy_old', 'cy_off', 'cy_fin'] }; D.days[yd] = { picks: ['cy_old', 'cy_fin'] }; D.carried = yd; carryIn();
    const near = dayOf(td).picks.join(); D.days = {}; D.days[addDays(td, -20)] = { picks: ['cy_old'] }; D.carried = addDays(td, -20); carryIn(); return near === 'cy_old' && dayOf(td).picks.join() === 'cy_old'; }));
  { const pr = await ev(() => { const td = today(), tm = addDays(td, 1), yd = addDays(td, -1), mk = (id, x) => Object.assign({ id, week: weekKey(new Date()), bucket: 'urgent', role: '', title: '진행 ' + id, done: false, carry: 0, checks: {} }, x);
      D.rocks = [mk('pt_a'), mk('pt_b', { bucket: 'important', due: addDays(td, 3) }), mk('pt_c', { bucket: 'important', due: addDays(td, 3) }), mk('pt_d', { done: true, doneAt: td, checks: { [td]: true } })]; D.days = {}; D.days[td] = { picks: ['pt_a', 'pt_b', 'pt_d'] }; D.carried = td;
      partRock('pt_a', '절반까지 함'); partRock('pt_b', ''); const a = dayOf(td).picks.join() === 'pt_a,pt_b,pt_d' && !(dayOf(tm).picks || []).length, b = /3.*끝 1 · 일부 진행 2/.test(notifText('evening', td).title), c = /오늘: 절반까지 함/.test(partNote(rock('pt_a'), td));
      D.days = {}; D.rocks.push(mk('pt_r', { routine: 3 }), mk('pt_s', { routine: 3 })); D.days[yd] = { picks: ['pt_a', 'pt_b', 'pt_r', 'pt_s'], part: ['pt_s'] }; D.carried = yd; const e = picksFor(tm).length; carryIn(); return { a, b, c, d: dayOf(td).picks.join() === 'pt_a,pt_b,pt_s', e }; });
    C('진행 적기: 적은 일이 오늘 칸에 그대로 남는다', pr.a, pr); C('진행 적기: 오늘 개수를 두 번 세지 않는다', pr.b, pr); C('진행 적기: 오늘 줄에 적은 진행이 보인다', pr.c, pr); C('넘기기: 오늘에 올린 B도 넘어오고, 뺀 일과 루틴은 안 넘어온다(진행을 적은 루틴은 넘어온다)', pr.d, pr); }
  await ev(() => { const o = JSON.parse(window._cyS); D.rocks = o.r; D.days = o.d; D.carried = o.c; go('today'); });
  // 아침 오늘 고르기
  await ev(() => { window._pkS = JSON.stringify({ r: D.rocks, d: D.days, p: D.plans, g: D.guide, c: D.carried }); const td = today(), mk = (o) => Object.assign({ id: uid(), week: weekKey(new Date()), bucket: 'urgent', role: '', done: false, carry: 0, checks: {} }, o);
    D.rocks = [mk({ id: 'pk_fix', title: '고르기 오늘 마감', due: td }), mk({ id: 'pk_kept', title: '고르기 어제 남은 일', carry: 1 }), mk({ id: 'pk_soon', title: '고르기 곧 마감', due: addDays(td, 2) }), mk({ id: 'pk_step', title: '고르기 계획 단계', due: addDays(td, 9), bucket: 'important', plan: 'pk_p' }), mk({ id: 'pk_rt', title: '고르기 루틴', routine: 2, bucket: 'important', plan: 'pk_p' }), mk({ id: 'pk_far', title: '고르기 먼 일', due: addDays(td, 20) })];
    D.plans = [{ id: 'pk_p', name: '고르기 계획', goal: '', due: '', how: '', at: new Date().toISOString() }]; D.days = {}; D.days[td] = { picks: ['pk_fix', 'pk_kept'], intent: '', note: '' }; D.guide = Object.assign({}, D.guide, { sheet: null }); D.carried = td; _dump = null; _pk = null; go('today'); });
  C('오늘 화면은 오늘 할 것이 맨 위, 고르기는 그 아래 「오늘 할 일 후보 N」 한 줄로 접힌다', await ev(() => { const el = document.getElementById('today'), pos = s => el.innerHTML.indexOf(s); const order = pos('id="pickLbl"') > -1 && pos('id="pickLbl"') < pos('id="pkFold"'); const has = !!dayOf(today()).picks.length; _pkOpen = false; renderToday(); const folded = !has || ![...el.querySelectorAll('.sticky.wide')].some(x => /오늘 고르기/.test(x.textContent)); _pkOpen = true; renderToday(); return order && folded && /오늘 할 일 후보/.test(document.getElementById('pkFold').textContent); }));
  C('후보를 한 줄로 접어 둔 아침에는 브리핑이 붙고, 펴면 고르기만 보인다', await ev(() => { const real = Date.prototype.getHours, td = today(), day = dayOf(td), keep = JSON.stringify({ d: day, r: D.rocks, off: D.noteOff || {}, g: D.guide || {} }), kd = _dump; try { Date.prototype.getHours = () => 9; nTap = null; nPop = ''; _dump = null; if (D.guide) delete D.guide.sheet; D.noteOff = {}; delete day.pickAt; const mk = (id, due) => ({ id, title: id, bucket: 'urgent', due, done: false, checks: {}, role: '' }); D.rocks = [mk('bz1', ''), mk('bz2', addDays(td, 1)), mk('bz3', addDays(td, 2))]; day.picks = ['bz1']; const has = re => [...document.querySelectorAll('#today .sticky .who')].some(x => re.test(x.textContent)); const go1 = o => { _pkOpen = o; renderToday(); return [has(/오늘 브리핑/), has(/오늘 고르기/)].join(); }; return !!pickShow() && go1(false) === 'true,false' && go1(true) === 'false,true'; } finally { Date.prototype.getHours = real; const k = JSON.parse(keep); D.days[td] = k.d; D.rocks = k.r; D.noteOff = k.off; D.guide = k.g; _dump = kd; _pkOpen = true; renderToday(); } }));
  C('매일 아침 정리가 확인한 것과 적은 일을 오늘 브리핑 한 장에서 함께 보인다', await ev(() => { const real = Date.prototype.getHours, td = today(), keep = JSON.stringify({ d: dayOf(td), r: D.rocks, off: D.noteOff || {} }); try { Date.prototype.getHours = () => 9; nTap = null; nPop = ''; D.noteOff = {}; const mk = (id, x) => Object.assign({ id, title: '정리가 적은 일 ' + id, bucket: 'light', done: false, checks: {}, role: '' }, x || {}); D.rocks = [mk('g1'), mk('g2'), mk('g3'), mk('g4'), mk('g5', { done: true })]; const day = dayOf(td); day.picks = []; day.pickAt = 'done'; day.inbox = []; const none = briefHtml(td); day.inbox = [{ id: 'dg_' + td, text: '메일 12통 <확인>', kind: 'note', src: 'mcp', log: 1, ids: ['g1', 'g2', 'g3', 'g4', 'g5', 'gone'] }]; const h = briefHtml(td); D.noteOff['brief:' + td] = td; return !/메일 12통/.test(none) && /메일 12통 &lt;확인&gt;/.test(h) && /적은 일 g3/.test(h) && !/적은 일 g[45]/.test(h) && /외 1개/.test(h) && (h.match(/class="sticky/g) || []).length === 1 && !briefHtml(td); } finally { Date.prototype.getHours = real; const k = JSON.parse(keep); D.days[td] = k.d; D.rocks = k.r; D.noteOff = k.off; renderToday(); } }));
  C('오늘 고르기: 그날 처음 열면 오늘 마감·어제 남은 일은 켜진 채로, 곧 마감·계획 다음 단계·루틴은 꺼진 채로 한 장에 나온다', await ev(() => { const st = [...document.querySelectorAll('#today .sticky.wide')].find(x => /오늘 고르기/.test(x.textContent)); if (!st) return false; const t = st.innerText, on = [...st.querySelectorAll('.pkr')].map(b => [b.textContent.replace(/\s+/g, ' ').trim().slice(0, 14), b.getAttribute('aria-checked')]); return /오늘 마감/.test(t) && /어제 남은 일/.test(t) && /곧 마감/.test(t) && /다음 단계:/.test(t) && /루틴:/.test(t) && !/먼 일/.test(t) && on.length === 4 && on[0][1] === 'true' && on.slice(1).every(x => x[1] === 'false') && /이대로 시작 · 2개/.test(t); }), await ev(() => (document.querySelector('#today .sticky.wide') || {}).innerText));
  await ev(() => { pickTog('pk_kept', 1); pickTog('pk_soon', 0); pickTog('pk_step', 0); pickGo(); });
  C('오늘 고르기: 고른 대로 오늘 칸이 정해지고, 뺀 일은 목록에 남고, 그날은 다시 안 뜬다', await ev(() => { const d = dayOf(today()), p = d.picks; return d.pickAt === 'done' && p.includes('pk_fix') && p.includes('pk_soon') && p.includes('pk_step') && !p.includes('pk_kept') && !rock('pk_kept')._deleted && rock('pk_kept').carry === 0 && !/오늘 고르기/.test(document.getElementById('today').innerText) && !/넘겨 뒀어요/.test(document.getElementById('today').innerText); }));
  await ev(() => { delete dayOf(today()).pickAt; dayOf(today()).picks.push('pk_kept'); _pk = null; renderToday(); });
  C('오늘 고르기: 어제 남은 일에 [끝냄]이 있고, 누르면 끝낸 일로 적혀 장에서 빠진다', await ev(() => { const st = [...document.querySelectorAll('#today .sticky.wide')].find(x => /오늘 고르기/.test(x.textContent)); const b = st && [...st.querySelectorAll('button.pill')].find(x => x.textContent === '끝냄' && /고르기 어제 남은 일/.test(x.parentElement.textContent)); if (!b) return false; b.click(); const st2 = [...document.querySelectorAll('#today .sticky.wide')].find(x => /오늘 고르기/.test(x.textContent)); return rock('pk_kept').done === true && !!st2 && !/고르기 어제 남은 일/.test(st2.innerText); }));
  await ev(() => { toggleCheck('pk_kept', today()); dayOf(today()).picks = dayOf(today()).picks.filter(x => x !== 'pk_kept'); pickGo(1); });
  await ev(() => { delete dayOf(today()).pickAt; const td = today(); window._pkK = JSON.stringify(D.rocks); D.rocks = D.rocks.filter(r => ['pk_fix', 'pk_kept', 'pk_far'].includes(r.id)); D.plans = []; dayOf(td).picks = ['pk_fix', 'pk_kept']; _pk = null; renderToday(); });
  C('오늘 고르기: 이미 고른 일만 있는 날은 다시 묻지 않는다', await ev(() => !/오늘 고르기/.test(document.getElementById('today').innerText)));
  await ev(() => { rock('pk_fix').due = addDays(today(), -1); renderToday(); });
  C('오늘 고르기: 지난 마감이 있으면 "끝났나요?"로 묻고 [끝냄]이 있다', await ev(() => { const st = [...document.querySelectorAll('#today .sticky.wide')].find(x => /오늘 고르기/.test(x.textContent)); return !!st && /지난 마감 · 끝났나요\?/.test(st.innerText) && [...st.querySelectorAll('button.pill')].some(b => b.textContent === '끝냄' && /고르기 오늘 마감/.test(b.parentElement.textContent)); }));
  await ev(() => { const o = JSON.parse(window._pkK); D.rocks = o; D.plans = [{ id: 'pk_p', name: '고르기 계획', goal: '', due: '', how: '', at: new Date().toISOString() }]; dayOf(today()).picks = ['pk_fix', 'pk_soon', 'pk_step']; _pk = null; renderToday(); pickGo(1); });
  C('오늘 고르기: 나중에를 누르면 아무것도 안 바꾸고 그날은 다시 안 뜬다', await ev(() => dayOf(today()).pickAt === 'skip' && dayOf(today()).picks.length === 3 && !/오늘 고르기/.test(document.getElementById('today').innerText)));
  await ev(() => { const o = JSON.parse(window._pkS); D.rocks = o.r; D.days = o.d; D.plans = o.p; D.guide = o.g; D.carried = o.c; _pk = null; go('today'); });
  await ev(() => { _dump = 'more'; go('today'); });
  C('쏟아 적기: 끝에 붙은 오늘·내일을 읽고, 날짜 말은 제목에서 덜고, 선물·준비는 하루 전 마감', await ev(() => { const td = today(), wd = n => '일월화수목금토'[new Date(addDays(td, n) + 'T00:00').getDay()] + '요일';
    const a = putLine('점검 예산안 공유 오늘'), b = putLine('점검 사진 올리기 내일'), c = putLine('점검 기획안 ' + wd(2)), d = putLine('점검 생신 선물 ' + md(addDays(td, 5))), e = putLine('점검 회고 쓰기');
    const inDay = (r, ds) => (dayOf(ds).picks || []).includes(r.id);
    return a.title === '점검 예산안 공유' && inDay(a, td) && b.title === '점검 사진 올리기' && b.due === addDays(td, 1) && inDay(b, addDays(td, 1)) && c.title === '점검 기획안' && d.due === addDays(td, 4) && /선물/.test(d.title) && e.bucket === 'important' && !e.due; }));
  C('쏟아 적기에 [사진 불러오기]가 있고 누르면 찍기·보관함이 나온다', await ev(() => { const l = document.querySelector('#today .scanb'); if (!l || !/사진 불러오기/.test(l.textContent)) return false; l.click(); const m = document.querySelector('#today .scanm'); const ok = !!m && m.querySelectorAll('input[type=file][accept="image/*"]').length === 2 && m.querySelectorAll('input[capture]').length === 1; l.click(); return ok && !document.querySelector('.scanm'); }));
  C('줄 앞의 A·B·C가 칸이 된다(B는 날짜 칸에 놓지 않고, 날짜 없으면 묻는다. 표시 없는 날짜 없는 줄은 B)', await ev(() => { const a = putLine('A 점검가 하나'), b = putLine('B 점검나 둘 ' + md(addDays(today(), 3)) + '까지'), c = putLine('C. 점검다 셋'), n = putLine('점검라 넷'), b2 = putLine('B 점검마 다섯');
    const ok = a.bucket === 'urgent' && a.title === '점검가 하나' && b.bucket === 'important' && !!b.due && !Object.values(D.days).some(d => (d.picks || []).includes(b.id)) && c.bucket === 'light' && c.title === '점검다 셋' && n.bucket === 'important';
    askDues([a, b, b2]); const asked = !!document.getElementById('dpick'); closeDate(true); const fell = b2.bucket === 'light';
    [a, b, c, n, b2].forEach(r => { r._deleted = true; }); return ok && asked && fell; }));
  C('계획에 든 할 일은 계획 줄에 다음 하나만, 칸 목록엔 계획 밖 일만', await ev(() => { const now = new Date().toISOString(), pid = 'pl_grp'; D.plans = D.plans || []; D.plans.push({ id: pid, at: now, name: '묶음 점검 계획', goal: '', due: '', how: '', u: now });
    const mk = (t, d) => { const r = { id: uid(), week: weekKey(new Date()), bucket: 'important', role: '', title: t, due: addDays(today(), d), done: false, carry: 0, checks: {}, c: today(), plan: pid }; D.rocks.push(r); return r; }; const rs = [mk('묶음하나', 20), mk('묶음둘', 21), mk('묶음셋', 22)]; const lo = mk('묶음낱개', 19); delete lo.plan; rs.push(lo);
    renderWeek(); const tx = document.getElementById('week').textContent, pr = [...document.querySelectorAll('#week .prow')].find(x => /묶음 점검 계획/.test(x.textContent)), its = [...document.querySelectorAll('#week .item')].map(x => x.textContent).join('|'), ok = !!pr && /다음 · 묶음하나/.test(pr.textContent) && /외 2개/.test(pr.textContent) && !/묶음하나|묶음둘|묶음셋/.test(its) && /묶음낱개/.test(its);
    rs.forEach(r => { r._deleted = true; }); D.plans.find(p => p.id === pid)._deleted = true; renderWeek(); return ok; }));
  C('줄에서 [＋ 새 묶음]으로 이름만 있는 계획을 만들어 묶는다', await ev(() => { const r = putLine('새묶음 점검 줄'); rowOpen = r.id; _rowMore[r.id] = 1; go('week'); grpNew(r.id); const e = document.getElementById('grpNm'); if (!e) return false; e.value = '새묶음점검'; grpMake(r.id);
    const q = livePlans().find(x => x.name === '새묶음점검'), ok = !!q && r.plan === q.id && q.goal === ''; r._deleted = true; if (q) q._deleted = true; rowOpen = null; renderWeek(); return ok; }));
  C('적는 칸과 줄에 [비서에게 쪼개 달라고]가 있다', await ev(() => { openWrite(); const a = [...document.querySelectorAll('#wrBox button')].some(b => /쪼개 달라고/.test(b.textContent)); closeWrite(); const r = putLine('쪼개기 점검 줄'); rowOpen = r.id; _rowMore[r.id] = 1; go('week'); const b = [...document.querySelectorAll('#week button')].some(x => /쪼개 달라고/.test(x.textContent)); r._deleted = true; rowOpen = null; renderWeek(); return a && b; }));
  C('펼친 줄은 단출하다: 메모는 잘린 부분만, 칸 설명 줄 없음, 역할·묶음은 한 줄로 접혀 있다', await ev(() => { const r = putLine('단출 점검 줄'); r.why = '단출 점검 줄 (디자인·서버, 700만 원)'; r.role = D.roles[0]; rowOpen = r.id; _rowMore = {}; go('week'); const h = document.querySelector('#week').innerHTML, w = [...document.querySelectorAll('#week .bhint.why')].map(e => e.textContent); const ok = w.some(t => t === '디자인·서버, 700만 원') && !/A 급함·중요 · B 중요/.test(h) && !!document.querySelector('#week .rowmore') && !/＋ 새 묶음/.test(h); r._deleted = true; rowOpen = null; save(); render(); return ok; }));
  C('할 일 탭 맨 위에 [＋ 할 일 추가]가 없다(칸마다 + 추가로 적는다)', await ev(() => { renderWeek(); return ![...document.querySelectorAll('#week button')].some(x => /할 일 추가/.test(x.textContent)) && [...document.querySelectorAll('#week button')].some(x => x.textContent === '+ 추가'); }));
  await ev(() => { _dump = null; go('today'); });
  // 계획 초안
  await ev(() => { window._pl0 = [D.plans.length, D.rocks.length, (dayOf(today()).picks || []).length]; openPlan('new'); });
  C('새 계획: 한 줄 적기 화면에 초안 받기·에이전트와 논의하기·직접 적기가 있다', await ev(() => { const t = document.getElementById('plan').innerText; return !!document.getElementById('plName') && !!document.getElementById('plState') && /비서에게 초안 받기/.test(t) && /내 에이전트와 논의하기/.test(t) && /내가 직접 적기/.test(t); }));
  await ev(() => { document.getElementById('plName').value = '영어 회화. 3월 발표'; planKeep(); });
  C('새 계획: 에이전트에게 넘길 요청문에 하고 싶은 것과 적는 방법이 들어간다', await ev(() => { const t = planTalkText(); return t.includes('영어 회화. 3월 발표') && t.includes('planner_add') && t.includes('오늘 칸에는 아무것도 올리지 마'); }));
  await ev(() => { plAI = { goal: '3월 발표를 영어로', steps: [{ t: '원고 영어로 옮기기', due: addDays(today(), 20) }, { t: '뺄 단계', due: addDays(today(), 30) }], routine: { t: '말하기 20분', per: 3 } }; plMode = 'draft'; renderPlan(); });
  C('계획 초안: 포스트잇에 목표·단계·루틴이 고칠 수 있게 나온다', await ev(() => !!document.getElementById('paGoal') && !!document.getElementById('paS1') && !!document.getElementById('paR') && /이대로 받기/.test(document.getElementById('plan').innerText)));
  await ev(() => { plDrop(1); document.getElementById('paS0').value = '원고 영어로 옮기기 (고침)'; planTake(); });
  C('계획 초안: 받으면 계획 한 장과 B 칸 할 일·루틴이 생기고 오늘 칸에는 안 올린다', await ev(() => { const p = D.plans[D.plans.length - 1], rs = D.rocks.filter(r => r.plan === p.id); return D.plans.length === window._pl0[0] + 1 && p.name === '영어 회화' && p.goal === '3월 발표를 영어로' && rs.length === 2 && rs[0].title === '원고 영어로 옮기기 (고침)' && rs[0].bucket === 'important' && rs[0].due === addDays(today(), 20) && rs[1].routine === 3 && (dayOf(today()).picks || []).length === window._pl0[2] && planView === p.id; }));
  await ev(() => { const p = D.plans.pop(); D.rocks = D.rocks.filter(r => r.plan !== p.id); planView = 'new'; go('today'); });
  // 첫날: 비서 인사 한 장, 하나씩 권하기
  await ev(() => { window._D0 = JSON.stringify(D); D.rocks = []; D.days = {}; D.plans = []; D.guide = { done: {}, off: {} }; D.nlog = []; D.settings = Object.assign({}, D.settings, { calUrl: '', calNative: false, ai: true }); D.skipLogin = true; D.agent = null; D.preview = ''; go('today'); });
  C('첫날: 맨 위에 비서 인사 한 장만 있고 하면 좋은 일은 없다', await ev(() => { const st = [...document.querySelectorAll('#today .sticky')]; const hs = st.filter(e => e.classList.contains('start')); return hs.length === 1 && /하나만/.test(hs[0].textContent) && !!document.getElementById('dumpIn') && !st.some(e => /하면 좋은 일/.test(e.textContent)) && !(D.nlog || []).some(x => /하면 좋은/.test(x.label)); }));
  await ev(() => { go('today'); go('week'); });
  C('첫날: 할 일 탭에는 다섯 개 안내만 있고 계획 배너·A·B·C 고르기는 아직 없다', await ev(() => { const a = document.querySelector('#week .pbanner'), b = document.querySelector('#week .stickies'), q = document.querySelector('#today .qb > span'); return !a && !!b && !!q && q.style.display === 'none' && !/한꺼번에 추가하기/.test(document.querySelector('#today .qb').textContent); })); // 첫날엔 A·B·C를 숨긴다. 오늘 화면엔 「한꺼번에 추가하기」가 없다
  await ev(() => { go('today'); D.rocks.push({ id: 'f1', week: weekKey(new Date()), bucket: 'light', role: '', title: '첫 할 일', done: false, carry: 0, checks: {} }); dayOf(today()).picks.push('f1'); render(); });
  C('하나 적으면 다음 것(Claude 맛보기) 하나만 권한다', await ev(() => { const st = [...document.querySelectorAll('#today .sticky.start')]; return st.length === 1 && /Claude/.test(st[0].textContent) && st[0].querySelectorAll('.tipq').length === 2; }));
  await pg.locator('#today .sticky.start button', { hasText: '나중에' }).click();
  C('나중에를 누르면 그날은 더 권하지 않는다', await ev(() => !document.querySelector('#today .sticky.start')));
  await ev(() => { D.guide.skip.agent = addDays(today(), -1); render(); });
  C('나중에: 다음 날에는 그 항목 말고 다음 항목(캘린더)을 권한다', await ev(() => { const e = document.querySelector('#today .sticky.start'); return !!e && /캘린더/.test(e.textContent); }));
  await ev(() => { D.guide.skip = { agent: addDays(today(), -3) }; render(); });
  C('나중에: 사흘 뒤 같은 것을 다시 묻는다', await ev(() => { const e = document.querySelector('#today .sticky.start'); return !!e && e.querySelectorAll('.tipq').length === 2; }));
  await pg.locator('#today .sticky.start button', { hasText: '다시 보지 않기' }).click();
  C('다시 보지 않기: 그 항목은 끝나고 다음 항목을 권한다', await ev(() => { const e = document.querySelector('#today .sticky.start'); return D.guide.off.agent === true && !!e && /캘린더/.test(e.textContent); }));
  { const o = await overflow(); C('첫인사 한 장에 넘치는 줄이 없다', !o.length, o.slice(0, 4)); }
  await ev(() => { _moreNotes = false; renderToday(); });
  C('맨 위 포스트잇은 한 장만 펴 있고 나머지는 접힌다', await ev(() => { const vis = [...document.querySelectorAll('#today > .stickies')].filter(e => e.offsetParent && !e.closest('#moreNotes')); const more = document.getElementById('moreNotes'); return vis.length <= 2 && (!more || getComputedStyle(more).display === 'none'); }));
  C('의도 칸이 없고 오늘의 회고로 묶였다', await ev(() => !/의도/.test(document.getElementById('today').textContent) && /오늘의 회고/.test(document.getElementById('today').textContent)));
  await ev(() => { _moreNotes = true; renderToday(); });
  await ev(() => { D = JSON.parse(window._D0); save(); go('today'); });
  C('화면 오류가 없다', !errs.length, errs.slice(0, 3));
  await ctx.close();
}

async function server() {
  const C = (name, ok, detail) => check(`[서버] ${name}`, ok, detail);
  const w = (await import(pathToFileURL(path.join(ROOT, 'worker/src/index.js')).href)).default;
  const kv = new Map(), env = { PLANNER: { get: async k => (kv.has(k) ? kv.get(k) : null), put: async (k, v) => { kv.set(k, String(v)); }, delete: async k => { kv.delete(k); }, list: async () => ({ keys: [] }) } };
  const T = 'smoketoken_0123456789', call = async (kind, method, body) => { const r = await w.fetch(new Request(`https://x/u/${T}/${kind}`, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }), env); return r.json(); };
  await call('state', 'PUT', { rocks: [{ id: 'r1', title: '할 일', bucket: 'urgent', u: '2026-11-01T00:00:00Z' }], memos: [{ id: 'm1', text: '옛', at: '2026-11-01T00:00:00Z', u: '2026-11-01T00:00:00Z' }], _modified: '2026-11-01T00:00:00Z' });
  let S = await call('state', 'PUT', { memos: [{ id: 'm1', text: '새', at: '2026-11-01T00:00:00Z', u: '2026-11-02T00:00:00Z' }, { id: 'm2', text: '둘', at: '2026-11-02T00:00:00Z', u: '2026-11-02T00:00:00Z' }] });
  C('메모 병합: 새 것이 이기고 둘 다 남는다', S.memos.length === 2 && S.memos.find(m => m.id === 'm1').text === '새' && S.rocks.length === 1, S.memos);
  await call('items', 'POST', { src: 'mcp', items: [{ text: '비서가 적은 메모', kind: 'memo' }, { text: '그날 메모', kind: 'note' }, { text: '통화', kind: 'item', bucket: 'C', at: '2030-01-02T10:00', end: '11:00' }] });
  S = await call('state', 'GET');
  const ap = S.rocks.find(r => r.title === '통화');
  await call('items', 'POST', { src: 'mcp', items: [{ text: '학지사 Zoom 회의가 오늘 4시입니다. 회의 ID는 메일에 있어요.', kind: 'note', todo: '학지사 Zoom 회의', bucket: 'A', role: '교수', at: '2030-01-02 16:00' }] });
  { const S2 = await call('state', 'GET'), r = S2.rocks.find(x => x.title === '학지사 Zoom 회의'), n = Object.values(S2.days).flatMap(d => d.inbox || []).find(x => /학지사/.test(x.text)); C('할 만한 일은 메모가 아니라 할 일로 바로 적힌다(kind=note + todo)', !!r && !n && r.bucket === 'urgent' && r.at === '2030-01-02T16:00' && r.role === '교수' && /회의 ID/.test(r.why || ''), r); }
  await call('items', 'POST', { src: 'mcp', items: [{ text: '발표자료 PDF 받기 (메일 첨부)', kind: 'todo' }] });
  { const S2 = await call('state', 'GET'), r = S2.rocks.find(x => x.title === '발표자료 PDF 받기'); C('kind=todo도 할 일(C)로 바로, 괄호 속은 비서 메모로', !!r && r.bucket === 'light' && /메일 첨부/.test(r.why || ''), r); }
  { // 비서가 맡은 일을 끝내면 「한 일」로 남는다(done)
    const m = async (name, items) => (await call('mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { items } } })).result.content[0].text, st = () => call('state', 'GET'), of = (S, t) => S.rocks.filter(r => r.title === t);
    await m('planner_add', [{ text: '비서가 끝낸 새 일', done: true, kind: 'item' }]); let S4 = await st(), r = of(S4, '비서가 끝낸 새 일')[0];
    C('목록에 없던 일을 끝내면 한 일로 한 줄(칸을 안 주면 C)', !!r && r.done && !!r.doneAt && r.bucket === 'light', r);
    C('비서가 끝낸 일이 그날 한 일에 보인다', /한 일\([^)]*\): [^\n]*비서가 끝낸 새 일/.test((await call('mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planner_read', arguments: {} } })).result.content[0].text));
    await m('planner_add', [{ text: '비서가 끝낸 새 일', kind: 'item', done: true }]); C('두 번 남겨도 한 줄', of(await st(), '비서가 끝낸 새 일').length === 1);
    await m('planner_add', [{ text: '연구실 계약서 회신', kind: 'item', bucket: 'A' }]); await m('planner_add', [{ text: '연구실 계약서 회신', kind: 'item', done: true }]); S4 = await st(); r = of(S4, '연구실 계약서 회신');
    C('목록에 있던 일이면 새로 적지 않고 그 일을 끝낸다', r.length === 1 && r[0].done && !!r[0].doneAt && r[0].bucket === 'urgent', r);
    await m('planner_add', [{ text: '학회 발표자료 초안 보내기', kind: 'item', bucket: 'B', due: '2030-01-05' }]); const tx = await m('planner_add', [{ text: '학회 발표자료 초안', kind: 'item', done: true }]); r = (await st()).rocks.filter(x => /^학회 발표자료 초안/.test(x.title));
    C('비슷하기만 한 일은 끝내지 않고 id를 알려 준다', r.length === 1 && !r[0].done && tx.includes(r[0].id), [r, tx]);
    const id = of(await st(), '연구실 계약서 회신')[0].id; await m('planner_update', [{ id, done: false }]); r = of(await st(), '연구실 계약서 회신')[0]; C('끝낸 것을 되돌리면 그날 한 일에서도 빠진다', !r.done && !r.doneAt, r);
    const ask = async (ua, method) => JSON.stringify(await (await w.fetch(new Request(`https://x/u/${T}/mcp`, { method: 'POST', headers: { 'user-agent': ua }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method }) }), env)).json());
    // 주간 리뷰는 뺐다: Claude 지침·도구에는 없고(심사 중인 ChatGPT에는 그대로), 그래도 오면 달력 기록과 B 할 일로 남긴다
    { const ci = await ask('Claude-User', 'initialize'), ct = await ask('Claude-User', 'tools/list'), oi = await ask('openai-mcp/1.0.0', 'initialize'), ot = await ask('openai-mcp/1.0.0', 'tools/list');
      C('주간 리뷰 적기는 Claude 지침·도구에서 빠지고 ChatGPT에는 그대로', !/kind=review|kind=candidate/.test(ci) && /5\) .{0,3}이번 주 정리/.test(ci) && /kind=yearreview/.test(ci) && !/candidate \(a suggested|"candidate"|"review"/.test(ct) && /"yearreview"/.test(ct) && /kind=review/.test(oi) && /"candidate"/.test(ot));
      await m('planner_add', [{ text: '이번 주 리뷰 두 문장', kind: 'review' }, { text: '다음 주 후보로 온 일', kind: 'candidate', due: '2030-01-07' }]); const S5 = await st(), c5 = of(S5, '다음 주 후보로 온 일')[0];
      C('리뷰·후보로 온 글도 버리지 않는다', Object.values(S5.days).some(d => (d.inbox || []).some(x => x.text === '이번 주 리뷰 두 문장' && x.kind === 'note' && x.log)) && !!c5 && c5.bucket === 'important' && c5.due === '2030-01-07'); }
    C('끝난 일 남기기 안내는 Claude에게만(ChatGPT 심사 중)', /7\) 사용자가 너에게 맡긴 일/.test(await ask('Claude-User', 'initialize')) && !/7\) 사용자가/.test(await ask('openai-mcp/1.0.0', 'initialize')) && /handed to you/.test(await ask('Claude-User', 'tools/list')) && !/handed to you/.test(await ask('openai-mcp/1.0.0', 'tools/list'))); }
  { // 비서가 사용자 없이 정리를 마치면(digest) 알림을 켠 아이폰으로 한 통
    const { privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']), pem = '-----BEGIN PRIVATE KEY-----\n' + Buffer.from(await crypto.subtle.exportKey('pkcs8', privateKey)).toString('base64') + '\n-----END PRIVATE KEY-----';
    Object.assign(env, { APNS_KEY: pem, APNS_KEY_ID: 'KEY1234567', APNS_TEAM_ID: 'TEAM123456', APNS_TOPIC: 'app.test' });
    const real = globalThis.fetch, sent = []; let status = 200; globalThis.fetch = async (u, o) => { sent.push({ u: String(u), h: o.headers, b: JSON.parse(o.body) }); return new Response(status === 200 ? '' : '{"reason":"Unregistered"}', { status }); };
    const DG = '메일 12통·일정 3건 확인', add = (items, digest) => call('mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planner_add', arguments: { items, digest } } }), dev = 'ab'.repeat(32);
    const on = v => call('state', 'PUT', { settings: { notify: { on: v }, u: new Date().toISOString() } });
    await on(true); await call('push', 'POST', { t: dev, on: true }); await add([{ text: '특강 녹화 허락 회신', kind: 'item', bucket: 'C' }, { text: 'GPU 연장 신청 승인', kind: 'item', bucket: 'C' }], DG);
    C('비서가 혼자 적으면 폰으로 한 통, 제목은 적은 할 일', sent.length === 1 && sent[0].u.endsWith('/3/device/' + dev) && sent[0].h['apns-topic'] === 'app.test' && /^bearer [\w-]+\.[\w-]+\.[\w-]{86}$/.test(sent[0].h.authorization) && sent[0].b.aps.alert.title === '비서가 2개 적었어요' && sent[0].b.aps.alert.body.includes('GPU 연장 신청 승인'), sent);
    await add([{ text: '대화 중에 적은 일', kind: 'item', bucket: 'C' }]); C('대화 중에 적은 것은 알리지 않는다', sent.length === 1, sent.length);
    await add([], DG); const S3 = await call('state', 'GET'), lg = Object.values(S3.days).flatMap(d => d.inbox || []).filter(x => x.text === DG); C('적을 일이 없던 날도 정리가 끝난 것을 알리고 그날 기록에 한 줄만 남긴다', sent.length === 2 && sent[1].b.aps.alert.title === '비서가 정리를 마쳤어요' && sent[1].b.aps.alert.body === DG && lg.length === 1 && lg[0].log === 1, [sent[1], lg]); C('정리 기록은 그때 적은 일을 가리키고, 다시 돌아도 잃지 않는다', (lg[0].ids || []).map(id => (S3.rocks.find(r => r.id === id) || {}).title).join() === '특강 녹화 허락 회신,GPU 연장 신청 승인', lg[0]); sent.pop();
    const tl = async ua => (await (await w.fetch(new Request(`https://x/u/${T}/mcp`, { method: 'POST', headers: { 'user-agent': ua }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' }), env)).json()).result.tools.find(t => t.name === 'planner_add'); C('digest 칸은 Claude에게만 보인다(ChatGPT 심사 중)', !!(await tl('Claude-User')).inputSchema.properties.digest && !/digest/.test(JSON.stringify(await tl('openai-mcp/1.0.0'))));
    await on(false); await add([{ text: '알림 끈 뒤 적은 일', kind: 'item', bucket: 'C' }], DG); C('알림을 끄면 보내지 않는다', sent.length === 1, sent.length);
    await on(true); status = 410; await add([{ text: '앱을 지운 폰', kind: 'item', bucket: 'C' }], DG); C('앱을 지운 폰은 목록에서 뺀다', sent.length === 2 && !kv.has('push:' + T) && !kv.has('pushdev:' + dev));
    kv.set('push:other_token_0123456789', JSON.stringify({ d: [dev] })); kv.set('pushdev:' + dev, 'other_token_0123456789'); await call('push', 'POST', { t: dev, on: true }); C('다른 계정으로 바꾼 폰은 앞 계정에서 빠진다', (await call('push', 'GET')).devices === 1 && !kv.has('push:other_token_0123456789') && kv.get('pushdev:' + dev) === T);
    globalThis.fetch = real; delete env.APNS_KEY; }
  { // 빠른 관리자 화면: 사용 기록 저장소를 진짜 SQLite로 띄워 매출·광고비·지표를 센다
    const { DatabaseSync } = require('node:sqlite'), db = new DatabaseSync(':memory:');
    const sql = { exec: (q, ...a) => { if (!a.length && /^\s*CREATE/.test(q)) { db.exec(q); return { toArray: () => [] }; } const st = db.prepare(q); if (/^\s*SELECT/i.test(q)) { const rows = st.all(...a); return { toArray: () => rows }; } st.run(...a); return { toArray: () => [] }; } };
    const { StatsStore } = await import(pathToFileURL(path.join(ROOT, 'worker/src/index.js')).href), store = new StatsStore({ storage: { sql } });
    let reads = 0; const qenv = { GOOGLE_CLIENT_ID: 'cid', ADMIN_EMAILS: 'boss@example.com', STATS: { idFromName: n => n, get: () => ({ fetch: (u, o) => store.fetch(new Request(u, o)) }) }, PLANNER: { get: async k => { reads++; return k === 'adm:smokesession_0123456789' ? 'boss@example.com' : k === 'u:in1' ? '{"rocks":[{"id":"r"}]}' : k === 'u:in2' ? '{"rocks":[{"id":"r","_deleted":1}]}' : null; } } };
    const kd = n => new Date(Date.now() + 9 * 36e5 + n * 864e5).toISOString().slice(0, 10), td = kd(0), yd = kd(-1);
    const e = (tok, first, day, x) => store.ev(Object.assign({ tok, first, day, s: {}, f: {} }, x));
    e('p1', yd, yd, { s: { dump: yd }, f: { a: 1 }, pay: [{ r: 'ok', price: '$14.99' }, { r: 'ok', price: '₩26,000' }, { r: 'ok', price: '₩26,000', code: 'code' }, { r: 'canceled', price: '$14.99' }] }); e('p1', yd, td); e('p2', yd, yd); e('p3', td, td);
    e('dev', td, td, { dev: 1, pay: [{ r: 'ok', price: '$14.99' }] });
    const q = async b => { const r = await w.fetch(new Request('https://x/admin/quick', { method: 'POST', body: JSON.stringify(Object.assign({ session: 'smokesession_0123456789' }, b)) }), qenv); return { s: r.status, d: await r.json() }; };
    const a = await q({ spend: { day: yd, won: 1200 } }), [t0, t1] = a.d.days || [];
    C('빠른 관리자: 매출은 통화별로, 코드 사용·개발 기기는 뺀다', a.s === 200 && t0.paid === 2 && t0.sales['$'] === 14.99 && t0.sales['₩'] === 26000, t0);
    C('빠른 관리자: 광고비는 적은 날만, 다시 적으면 바뀐다', t0.spend === null && t1.spend === 1200 && (await q({ spend: { day: yd, won: 900 } })).d.days[1].spend === 900, t1);
    C('빠른 관리자: 새 사람·쓴 사람·단계', t0.fresh === 1 && t0.active === 2 && t1.fresh === 2 && a.d.fresh === 3 && a.d.wrote === 1 && a.d.agent === 1 && a.d.back.n === 1 && a.d.back.base === 2 && a.d.active7 === 3, a.d);
    reads = 0; await q({}); C('빠른 관리자: 물어볼 사람이 없으면 플래너를 읽지 않는다', reads === 1, reads);
    e('in1', td, td, { acct: true, s: { intro: td } }); e('in2', td, td, { acct: true, s: { intro: td } }); e('in3', td, td, { acct: true, s: { intro: td }, lines: 2 }); e('out', td, td, { s: { intro: td } });
    reads = 0; { const r = await q({}); C('빠른 관리자: 할 일 적음은 로그인만 한 사람을 빼고 센다', r.d.wrote === 4 && r.d.fresh === 7 && reads === 3 && !('ask' in r.d), [r.d.wrote, r.d.fresh, reads]); }
    C('빠른 관리자: 출입증이 없으면 막고, 틀린 광고비는 거른다', (await q({ session: 'wrongsession_0123456789' })).s === 401 && (await q({ spend: { day: yd, won: -1 } })).s === 400 && (await q({ spend: { day: 'x', won: 1 } })).s === 400);
  }
  { // Google 캘린더: 가짜 Google로 연결 → 일정 읽기 → 끊기
    Object.assign(env, { GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 'sec', GCAL_REDIRECTS: 'https://app.contenthibi.com/' });
    const realFetch = globalThis.fetch, seen = [];
    globalThis.fetch = async (u, o) => { u = String(u); seen.push(u.split('?')[0] + ' ' + String((o && o.body) || ''));
      if (u.startsWith('https://oauth2.googleapis.com/token')) { const p = new URLSearchParams(o.body); if (p.get('grant_type') === 'authorization_code') return new Response(JSON.stringify(p.get('code') === 'good' ? { access_token: 'at', refresh_token: 'rt-1', scope: 'https://www.googleapis.com/auth/calendar.events.readonly' } : { error: 'invalid_grant' }), { status: p.get('code') === 'good' ? 200 : 400 }); return new Response(JSON.stringify(p.get('refresh_token') === 'rt-1' ? { access_token: 'at2' } : { error: 'invalid_grant' }), { status: p.get('refresh_token') === 'rt-1' ? 200 : 400 }); }
      if (u.startsWith('https://oauth2.googleapis.com/revoke')) return new Response('{}');
      if (u.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) return new Response(JSON.stringify({ summary: 'me@example.com', items: [{ summary: '학과 회의', start: { dateTime: '2030-01-02T10:00:00+09:00' }, end: { dateTime: '2030-01-02T11:30:00+09:00' } }, { summary: '출장', start: { date: '2030-01-03' }, end: { date: '2030-01-05' } }, { status: 'cancelled', start: { date: '2030-01-03' } }] }));
      return new Response('{}', { status: 404 }); };
    try {
      let r = await call('gcal', 'POST', { op: 'connect', code: 'good', redirect_uri: 'https://evil.example/' }); C('Google 연결: 허용하지 않은 돌아올 주소는 거절', r.error === 'redirect not allowed', r);
      r = await call('gcal', 'POST', { op: 'connect', code: 'bad', redirect_uri: 'https://app.contenthibi.com/' }); C('Google 연결: 틀린 코드는 실패', r.error === 'exchange failed', r);
      r = await call('gcal', 'POST', { op: 'connect', code: 'good', redirect_uri: 'https://app.contenthibi.com/' }); C('Google 연결: 성공하면 계정 이름을 돌려준다', r.ok === true && r.email === 'me@example.com', r);
      const stored = kv.get('g:' + T); C('Google 토큰은 암호화해 둔다(평문 없음)', !!stored && !/rt-1/.test(stored) && /\./.test(stored), stored);
      r = await call('gcal', 'POST', { op: 'events', from: '2030-01-01', to: '2030-01-10' });
      C('Google 일정: 시각 있는 일정과 종일 일정(날마다 한 줄), 취소된 것은 뺌', Array.isArray(r.events) && r.events.length === 3 && r.events[0].title === '학과 회의' && r.events[0].start === '10:00' && r.events[0].end === '11:30' && r.events[1].allDay && r.events[1].date === '2030-01-03' && r.events[2].date === '2030-01-04' && r.events.every(e => e.g === 1), r);
      const S3 = await call('state', 'GET'); C('Google 일정은 서버 플래너에 저장하지 않는다', !/학과 회의/.test(JSON.stringify(S3)));
      r = await call('gcal', 'POST', { op: 'disconnect' }); C('Google 연결 끊기: 토큰을 지우고 권한을 거둔다', r.ok === true && !kv.has('g:' + T) && seen.some(x => /revoke/.test(x) && /rt-1/.test(x)), seen.slice(-2));
      r = await call('gcal', 'POST', { op: 'events' }); C('끊은 뒤에는 일정을 주지 않는다', r.error === 'not connected', r);
    } finally { globalThis.fetch = realFetch; }
  }
  { // 이용자 시간대: 비서가 보는 '오늘'과 캘린더 시각은 한국 시간이 아니라 이용자 시간대로 셈한다
    const U = (t, k, m, b, o) => { const r = new Request(`https://x/u/${t}/${k}`, { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }); if (o) Object.defineProperty(r, 'cf', { value: { timezone: o } }); return w.fetch(r, env).then(x => x.json()); };
    const read = async t => (await U(t, 'mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'planner_read', arguments: {} } })).result.content[0].text.split('\n')[0];
    const put = (t, title, x, o) => U(t, 'state', 'PUT', Object.assign({ rocks: [{ id: 'z1', title, bucket: 'urgent', u: '2026-11-01T00:00:00Z' }] }, x), o), N = 'tzny' + T, K = 'tzkr' + T, V = 'tzvp' + T;
    const s1 = await put(N, 'Finish the report', {}, 'America/New_York'), s2 = await put(V, '보고서 쓰기', {}, 'America/New_York'), s3 = await put(K, '보고서 쓰기', { tz: 'Asia/Seoul', lang: 'ko' }, 'America/New_York');
    C('시간대: 옛 앱은 접속 위치로 어림하되 한국어 플래너는 그대로, 새 앱이 보낸 것이 이긴다', s1.tz === 'America/New_York' && !s2.tz && s3.tz === 'Asia/Seoul' && s3.lang === 'ko', [s1.tz, s2.tz, s3.tz]);
    const now0 = Date.now; let a, b; try { Date.now = () => Date.parse('2026-12-22T20:30:00Z'); a = await read(N); b = await read(K); } finally { Date.now = now0; }
    C('시간대: 같은 순간 뉴욕은 22일, 서울은 23일로 읽힌다', /2026-12-22/.test(a) && /2026-12-23/.test(b), [a, b]);
    const f0 = globalThis.fetch, ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:1', 'DTSTART:20261222T150000Z', 'DTEND:20261222T160000Z', 'END:VEVENT', 'BEGIN:VEVENT', 'UID:2', 'DTSTART;TZID=America/New_York:20261026T090000', 'DTEND;TZID=America/New_York:20261026T100000', 'RRULE:FREQ=WEEKLY;COUNT=3', 'EXDATE;TZID=America/New_York:20261109T090000', 'SUMMARY:sync', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    try { globalThis.fetch = async () => new Response(ics);
      const c = async (t, tz, from, to) => (await U(t, 'cal', 'POST', { url: 'https://e.example/a.ics', from, to, tz })).events.map(e => e.date.slice(5) + ' ' + e.start + ' ' + e.title).join(' | ');
      const x1 = await c(N, 'America/New_York', '2026-12-20', '2026-12-30'), x2 = await c(K, 'Asia/Seoul', '2026-12-20', '2026-12-30'), x3 = await c(N, 'America/New_York', '2026-10-20', '2026-11-20'), x4 = await c(N, 'Asia/Seoul', '2026-10-20', '2026-11-20');
      C('구독 캘린더: 이용자 시간대 시각과 그 언어의 「제목 없음」', x1 === '12-22 10:00 (No title)' && x2 === '12-23 00:00 (제목 없음)', [x1, x2]);
      C('구독 캘린더: 반복 일정은 일정의 시간대로 펼친 뒤 옮긴다(서머타임)', x3 === '10-26 09:00 sync | 11-02 09:00 sync' && x4 === '10-26 22:00 sync | 11-02 23:00 sync', [x3, x4]);
    } finally { globalThis.fetch = f0; } }
  { // 연결 오류 화면은 브라우저 언어로
    const pg = async l => (await w.fetch(new Request('https://x/oauth/link?rid=none', { headers: { 'accept-language': l } }), Object.assign({}, env, { OAUTH: { idFromName: () => 1, get: () => ({ fetch: async () => Response.json({ v: null }) }) } }))).text();
    const r = {}; for (const l of ['ko-KR', 'en-US', 'ja', 'zh-TW', 'zh-CN', 'es-MX', 'de', 'fr', 'pt-BR']) r[l] = await pg(l);
    C('연결 오류 화면: 여덟 언어, 그 밖은 영어(한국어가 새지 않는다)', /연결할 수 없어요/.test(r['ko-KR']) && Object.keys(r).filter(l => l !== 'ko-KR').every(l => !/[가-힣]/.test(r[l])) && /連携できません/.test(r.ja) && /無法連接/.test(r['zh-TW']) && /无法连接/.test(r['zh-CN']) && r['pt-BR'] === r['en-US'], r.ja); }
  { // 새 브라우저에서 로그인: 빈 역할 목록이 계정의 역할을 덮지 않는다
    const u = `https://x/u/rl${T.slice(2)}/state`, put = async b => (await w.fetch(new Request(u, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }), env)).json();
    await put({ roles: ['교수', '아빠'], settings: { rolesAt: '2026-12-01', u: '2026-12-10T00:00:00Z' }, _modified: '2026-12-10T00:00:00Z' });
    const a = await put({ roles: [], settings: { trialFrom: '2026-12-22', u: '2026-12-22T00:00:00Z' }, _modified: '2026-12-22T00:00:00Z' }), b = await put({ roles: [], settings: { rolesAt: '2026-12-01', u: '2026-12-23T00:00:00Z' }, _modified: '2026-12-23T00:00:00Z' });
    C('역할: 새 브라우저의 빈 목록은 덮지 않고, 직접 다 뺀 것은 따른다', a.roles.join() === '교수,아빠' && b.roles.length === 0, [a.roles, b.roles]); }
  C('비서가 메모장에 적는다(kind=memo)', S.memos.some(m => m.text === '비서가 적은 메모' && m.by));
  C('그날 결정·기록은 달력 기록 한 줄로(kind=note, log)', Object.values(S.days).some(d => (d.inbox || []).some(x => x.text === '그날 메모' && x.kind === 'note' && x.log)));
  C('약속 끝 시각(end)', !!ap && ap.at === '2030-01-02T10:00' && ap.atEnd === '11:00', ap);
  await call('items', 'POST', { items: [{ id: ap.id, op: 'update', at: '' }] }); S = await call('state', 'GET');
  C('약속 시각을 빼면 끝 시각도 빠진다', !S.rocks.find(r => r.id === ap.id).at && !S.rocks.find(r => r.id === ap.id).atEnd);
  const mcp = async (method, params) => (await (await w.fetch(new Request(`https://x/u/${T}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), env)).text());
  { const T2 = 'zz' + T.slice(2), m2 = async (method, params) => JSON.parse(await (await w.fetch(new Request(`https://x/u/${T2}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }), env)).text());
    const i2 = await m2('initialize', { clientInfo: { name: 'claude-ai' } }), r2 = await m2('tools/call', { name: 'planner_read', arguments: {} });
    C('없는 주소로 온 비서: 빈 플래너를 만들지 않고 주소를 다시 넣으라고 알린다', !!(i2.result && i2.result.serverInfo) && r2.result && r2.result.isError === true && /연결 주소를 다시 복사/.test(r2.result.content[0].text) && !(await env.PLANNER.get('u:' + T2)), JSON.stringify(r2).slice(0, 200)); }
  { // 한 달치 속지가 끝나면 비서도 새로 적지 못한다(읽기·고치기는 된다). 속지를 사면 다시 적는다
    const T3 = 'lk' + T.slice(2), u3 = k => `https://x/u/${T3}/${k}`, j = async (k, m, b) => (await w.fetch(new Request(u3(k), { method: m, headers: { 'content-type': 'application/json' }, body: b ? JSON.stringify(b) : undefined }), env)).json();
    const m3 = async (name, args) => JSON.parse(await (await w.fetch(new Request(u3('mcp'), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }), env)).text());
    const ago = n => new Date(Date.now() + 9 * 3600e3 - n * 864e5).toISOString().slice(0, 10);
    await j('state', 'PUT', { settings: { trialFrom: ago(10), u: new Date().toISOString() }, rocks: [{ id: 'lk1', title: '있던 일', bucket: 'urgent', u: '2026-11-01T00:00:00Z' }], _modified: new Date().toISOString() });
    const a1 = await m3('planner_add', { items: [{ text: '한 달 안에 적기', kind: 'item', bucket: 'C' }] });
    C('속지: 한 달 안에는 비서가 적는다', !a1.result.isError && /추가 1/.test(a1.result.content[0].text), JSON.stringify(a1).slice(0, 200));
    await j('state', 'PUT', { settings: { trialFrom: ago(40), u: new Date(Date.now() + 1000).toISOString() }, _modified: new Date(Date.now() + 1000).toISOString() });
    const n0 = (await j('state', 'GET')).rocks.length, a2 = await m3('planner_add', { items: [{ text: '한 달 뒤에 적기', kind: 'item', bucket: 'C' }] }), n1 = (await j('state', 'GET')).rocks.length;
    C('속지: 한 달이 지나면 비서가 새로 적지 못하고 속지를 사라고 알린다', a2.result.isError === true && /속지/.test(a2.result.content[0].text) && n1 === n0, [n0, n1, JSON.stringify(a2).slice(0, 200)]);
    const r2 = await m3('planner_read', {}), up = await m3('planner_update', { items: [{ id: 'lk1', done: true }] });
    C('속지: 한 달이 지나도 읽기와 체크(고치기)는 된다', !r2.result.isError && !up.result.isError && (await j('state', 'GET')).rocks.find(r => r.id === 'lk1').done === true);
    { const S0 = await j('state', 'GET'); await j('state', 'PUT', { settings: Object.assign({}, S0.settings, { theme: 'leather', u: new Date(Date.now() + 1500).toISOString() }) });
      const S1 = await j('state', 'PUT', { settings: { trialFrom: ago(0), useDays: [ago(0)], u: new Date(Date.now() + 1800).toISOString() } });
      C('속지: 새 기기에서 로그인해도 무료 한 달이 다시 시작되지 않고 계정 설정이 남는다', S1.settings.trialFrom === ago(40) && S1.settings.theme === 'leather', S1.settings);
      const S2 = await j('state', 'PUT', { settings: { trialFrom: '2001-01-01', theme: 'x', u: new Date(Date.now() + 1900).toISOString() } });
      C('속지: 시계가 틀린 기기의 옛 시작일은 따르지 않고, 새로 고른 설정은 따른다', S2.settings.trialFrom === ago(40) && S2.settings.theme === 'x', S2.settings); }
    const h = await w.fetch(new Request(u3('items'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ src: 'mcp', items: [{ text: '옛 길로 적기', kind: 'item' }] }) }), env);
    C('속지: 옛 적기 주소(/items)도 한 달 뒤엔 새로 적지 못한다', h.status === 402);
    await j('state', 'PUT', { sub: { until: ago(-300) }, _modified: new Date(Date.now() + 2000).toISOString() });
    const a3 = await m3('planner_add', { items: [{ text: '속지 산 뒤 적기', kind: 'item', bucket: 'C' }] });
    C('속지: 1년치를 사면 비서가 다시 적는다', !a3.result.isError && /추가 1/.test(a3.result.content[0].text), JSON.stringify(a3).slice(0, 200));
  }
  { const n0 = ((await call('state', 'GET')).rocks || []).length; await call('items', 'POST', { src: 'mcp', items: [{ text: '중복 점검용 심사', kind: 'item', bucket: 'A' }] });
    const d2 = JSON.parse(await mcp('tools/call', { name: 'planner_add', arguments: { items: [{ text: '중복  점검용 심사', kind: 'item', bucket: 'A', due: '2026-12-01' }, { text: '중복 아닌 일', kind: 'item', bucket: 'C' }] } })), n1 = ((await call('state', 'GET')).rocks || []).length;
    C('비서가 이미 있는 일을 또 적으면 건너뛰고 알려 준다', n1 === n0 + 2 && /건너뜀 1/.test(d2.result.content[0].text), [n0, n1, JSON.stringify(d2).slice(0, 200)]); }
  { const n0 = ((await call('state', 'GET')).rocks || []).length;
    await call('items', 'POST', { src: 'mcp', items: [{ text: '학회 26-6호 게재료 납부', kind: 'item', bucket: 'C', due: '2030-01-10' }] });
    const d = JSON.parse(await mcp('tools/call', { name: 'planner_add', arguments: { items: [{ text: '학회 26-6호 게재료 680,000원 납부 (계좌이체)', kind: 'item', bucket: 'C', due: '2030-01-12' }] } })), n1 = ((await call('state', 'GET')).rocks || []).length;
    C('금액·괄호만 다른 같은 일은 새로 적지 않는다', n1 === n0 + 1 && /건너뜀 1/.test(d.result.content[0].text), [n0, n1]);
    const fin = (await call('state', 'GET')).rocks.find(r => r.title === '학회 26-6호 게재료 납부'); await call('items', 'POST', { items: [{ id: fin.id, op: 'update', done: true }] });
    const d3 = JSON.parse(await mcp('tools/call', { name: 'planner_add', arguments: { items: [{ text: '학회 26-6호 게재료 납부', kind: 'item', bucket: 'C' }] } }));
    C('2주 안에 끝낸 일은 다시 적지 않는다', /건너뜀 1/.test(d3.result.content[0].text) && /done/.test(d3.result.content[0].text));
  }
  await call('items', 'POST', { src: 'mcp', items: [{ text: '영어 회화', kind: 'plan', goal: '질의응답을 영어로', how: '리얼클래스', due: '2026-12-31' }] });
  S = await call('state', 'GET'); const sp = (S.plans || [])[0];
  C('비서가 계획을 적는다(kind=plan)', !!sp && sp.name === '영어 회화' && sp.goal === '질의응답을 영어로' && sp.due === '2026-12-31', S.plans);
  env.AI = { run: async () => ({ response: JSON.stringify({ name: '학술대회 준비', ids: ['x1', 'x2', 'x3', 'zz'], end: '2030-01-10', endTitle: '학술대회', guess: { x3: '2030-01-05', x1: '2030-01-04', x2: '2031-01-01' } }) }) };
  { const bd = await call('bundle', 'POST', { today: '2030-01-01', items: [{ id: 'x1', title: '연사 메일', due: '2030-01-03' }, { id: 'x2', title: '편성표' }, { id: 'x3', title: '좌장 섭외' }, { id: 'x4', title: '장보기' }], events: [{ date: '2030-01-10', title: '학술대회' }] });
    C('묶기 권유: 보낸 줄만 남고, 끝은 일정에 있는 날, 짐작은 날짜 없는 줄에만(끝을 넘으면 버림)', bd.name === '학술대회 준비' && (bd.ids || []).join() === 'x1,x2,x3' && bd.end === '2030-01-10' && bd.endTitle === '학술대회' && bd.guess.x3 === '2030-01-05' && !('x1' in bd.guess) && !('x2' in bd.guess), bd);
    const few = await call('bundle', 'POST', { today: '2030-01-01', items: [{ id: 'x1', title: '하나' }] }); C('묶기 권유: 줄이 적으면 묻지 않는다', few.none === true, few); }
  delete env.AI;
  await call('items', 'POST', { items: [{ text: '리얼클래스 20분', kind: 'item', bucket: 'B', routine: 5, plan: '영어 회화' }, { text: '모의 질의응답', kind: 'item', bucket: 'B', due: '2026-12-06', plan: sp.id }, { id: sp.id, op: 'update', goal: '고친 목표' }] });
  S = await call('state', 'GET');
  C('비서가 루틴·할 일을 계획에 묶는다(이름·id)', S.rocks.filter(r => r.plan === sp.id).length === 2 && S.plans[0].goal === '고친 목표', S.rocks.map(r => [r.title, r.plan]));
  const rd0 = await mcp('tools/call', { name: 'planner_read', arguments: {} });
  C('planner_read에 계획과 묶인 일이 나온다', /## 계획/.test(rd0) && /고친 목표/.test(rd0) && /\[계획: 영어 회화\] 모의 질의응답/.test(rd0), rd0.slice(0, 300));
  const tl = await mcp('tools/list', {});
  C('비서 도구 설명에 memo와 end가 있다', /memo/.test(tl) && /end/.test(tl));
  const rd = await mcp('tools/call', { name: 'planner_read', arguments: {} });
  C('planner_read에 메모장이 나온다', /메모장/.test(rd), rd.slice(0, 80));
  {
    const pid = JSON.parse(await mcp('tools/call', { name: 'planner_add', arguments: { items: [{ kind: 'plan', text: '단계 점검 계획', goal: 'g', how: '1월 설계', due: '2099-12-31' }] } })) && (await call('state', 'GET')).plans.find(p => p.name === '단계 점검 계획').id;
    const far = new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), near = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    const d4 = JSON.parse(await mcp('tools/call', { name: 'planner_add', arguments: { items: [{ text: '단계 점검 M2 설계', kind: 'item', bucket: 'B', due: near, plan: pid }, { text: '단계 점검 M5 출시', kind: 'item', bucket: 'B', due: far, plan: pid }] } }));
    const S4 = await call('state', 'GET'), pl = S4.plans.find(p => p.id === pid);
    C('계획의 먼 단계는 할 일이 아니라 계획 카드 단계 줄로, 가까운 단계만 할 일로', S4.rocks.some(r => r.title === '단계 점검 M2 설계') && !S4.rocks.some(r => r.title === '단계 점검 M5 출시') && /단계 점검 M5 출시/.test(pl.how) && /계획 카드/.test(d4.result.content[0].text), pl.how); }
}

// 언어: 한국어는 그대로, ?lang= 으로 고르면 사전에 있는 문구만 바뀌고 없는 문구는 한국어로 남는다
async function lang(browser) {
  const C = (n, ok, d) => check('[언어] ' + n, ok, d);
  const open = async q => { const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: 'Asia/Seoul', locale: 'ko-KR' }); await ctx.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort())); const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); await pg.addInitScript(seed, LONG); await pg.goto(PAGE + q); await pg.waitForTimeout(700); return { ctx, pg, errs }; };
  const tabs = pg => pg.evaluate(() => [...document.querySelectorAll('.tabbar span')].map(e => e.textContent).join('|'));
  { const { ctx, pg, errs } = await open('');
    C('기본은 한국어이고 T()는 원문을 그대로 돌려준다', await pg.evaluate(() => LANG === 'ko' && T('오늘') === '오늘' && T('{n}개', { n: 3 }) === '3개' && document.documentElement.lang === 'ko') && (await tabs(pg)) === '오늘|할 일|메모|달력|메뉴' && !errs.length, errs);
    C('한국어: 날짜 읽기·표기는 그대로(11/20 = 11월 20일)', await pg.evaluate(() => { const y = Number(today().slice(0, 4)), a = parseDue('보고서 11/20까지'); return md('2026-12-13') === '12/13' && kDate('2026-12-13') === '12월 13일' && ymLabel(2026, 11) === '2026년 11월' && dTag(3) === 'D-3' && mdw('2026-12-13') === '12/13 일' && a && a.due.slice(5) === '11-20' && won(22000) === '22,000원' && BUCKETS[0][1] === 'A 급함·중요'; }));
    C('한국어: 감싼 뒤에도 문장 앞 글자가 그대로다(· 와 「 」)', await pg.evaluate(() => { go('memo'); const a = /W\d+ · \d+장/.test(document.body.innerText) || !memoEntries().length; return a && T('「{nm}」로 묶었어요', { nm: '가' }) === '「가」로 묶었어요' && T('B {n}개를 A로 올렸어요', { n: 2 }) === 'B 2개를 A로 올렸어요' && document.getElementById('loginFine').textContent.includes('이용약관과 개인정보처리방침에 동의하게 돼요'); }));
    C('기기 언어 읽기: 번체·간체·영어·일본어·스페인어·독일어·프랑스어를 가린다', (await pg.evaluate(() => ['zh-TW', 'zh-HK', 'zh-Hant-TW', 'zh-CN', 'zh', 'en-US', 'ko-KR', 'ja-JP', 'es-MX', 'de-AT', 'fr-CA', 'it-IT'].map(DP_norm).join(','))) === 'zh-Hant,zh-Hant,zh-Hant,zh-Hans,zh-Hans,en,ko,ja,es,de,fr,');
    C('번역이 켜져 있다(기기가 한국어면 한국어)', await pg.evaluate(() => window.DP_LANG_ON === true && LANG === 'ko'));
    await ctx.close(); }
  { const { ctx, pg, errs } = await open('?lang=en');
    C('영어: 탭과 메뉴 첫 화면이 바뀐다', (await tabs(pg)) === 'Today|To-do|Notes|Calendar|Menu' && await pg.evaluate(() => { moreSec = ''; go('more'); const t = document.getElementById('moreIdx').textContent; return /Assistant/.test(t) && /Cover/.test(t) && /Leather/.test(t) && document.documentElement.lang === 'en'; }), await tabs(pg));
    C('영어: 복수와 값 끼우기', await pg.evaluate(() => T('{n}종 켜짐', { n: 1 }) === '1 on' && T('{p}로 로그인됨', { p: 'Apple' }) === 'Signed in with Apple' && T('없는 문구') === '없는 문구' && !!T_MISS['없는 문구']));
    C('영어: 날짜 읽기는 날/달 순서(5/12 = 12월 5일), 달 자리가 12를 넘으면 달/날', await pg.evaluate(() => { const y = Number(today().slice(0, 4)), f = (m, d) => { const a = `${y}-${m}-${d}`; return a < today() ? `${y + 1}-${m}-${d}` : a; }; const a = parseDue('Submit form by 5/12'), b = parseDue('Submit form by 12/25'), c = parseDue('Pay rent due 1 Dec 6pm'); return a.due === f('12', '05') && a.cut === 'Submit form' && b.due === f('12', '25') && c.due === f('12', '01') && c.t === '18:00' && c.cut === 'Pay rent'; }));
    C('영어: 요일·tomorrow·시각을 읽고, 신호 없는 줄은 건드리지 않는다', await pg.evaluate(() => { const wd = n => addDays(today(), (n - new Date(today() + 'T00:00').getDay() + 7) % 7); const a = parseDue('Send report by Friday 6pm'), b = parseDue('Call Sam tomorrow 2pm', true), c = parseDue('Call by fri at 2:30pm'); return a.due === wd(5) && a.t === '18:00' && a.cut === 'Send report' && b.due === addDays(today(), 1) && b.t === '14:00' && c.t === '14:30' && !parseDue('buy milk', true) && !parseDue('I sat down by the river', true) && !parseDue('Review before meeting') && JSON.stringify(parseTime('2pm call Sam')) === '["14:00","call Sam"]'; }));
    C('영어: 날짜는 날-달 이름으로 적는다(13 Dec)', await pg.evaluate(() => md('2026-12-13') === '13 Dec' && kDate('2026-12-13') === '13 Dec' && ymLabel(2026, 11) === 'November 2026' && dTag(1) === 'tomorrow' && mdw('2026-12-13') === 'Sun 13 Dec' && relFix('Call mom tomorrow', addDays(today(), 1), today()) === 'Call mom' && relFix('Send tomorrow morning brief', addDays(today(), 1), today()) === 'Send ' + md(addDays(today(), 1)) + ' morning brief' && relFix('내일 통화', addDays(today(), 1), today()) === md(addDays(today(), 1)) + ' 통화'));
    C('영어: 메뉴 안쪽·비서 포스트잇 이름·빠른 적기 안내가 영어다', await pg.evaluate(() => { go('more'); openSec('feats'); const a = document.body.innerText; go('today'); const b = document.getElementById('quickIn').placeholder; return /Due soon/.test(a) && !/Weekly review|Next week/.test(a) && !/[가-힣]/.test(a.replace(/[^\n]*(교수자|연구자)[^\n]*/g, '')) && b === 'Add a to-do' && featTab(T('마감 임박')) === 'week' && featTab(T('이번 주 숫자')) === 'review'; }), await pg.evaluate(() => { go('more'); openSec('feats'); return (document.body.innerText.match(/[^\n]*[가-힣][^\n]*/g) || []).slice(0, 5); }));
    C('영어: 약관·방침 링크는 영어판을 연다', await pg.evaluate(() => { go('more'); openSec('legal'); const a = document.querySelector('.msec[data-sec="legal"] a'); a.addEventListener('click', e => e.preventDefault()); a.click(); return a.getAttribute('href') === 'legal/terms.en.html'; }) && fs.existsSync(path.join(ROOT, 'legal/terms.en.html')) && fs.existsSync(path.join(ROOT, 'legal/privacy.en.html')));
    C('영어: 아직 옮기지 않은 화면도 오류 없이 뜬다', await pg.evaluate(() => { go('today'); go('week'); go('memo'); go('review'); return true; }) && !errs.length, errs);
    await ctx.close(); }
  { const { ctx, pg, errs } = await open('?lang=ja');
    C('일본어: 날짜 읽기(金曜までに · 12/5 締切 · 明日15時 · 来週の月曜)와 표기(12月13日 · 日)', await pg.evaluate(() => { const td = today(), wd = n => addDays(td, (n - new Date(td + 'T00:00').getDay() + 7) % 7), y = Number(td.slice(0, 4)), d125 = `${y}-12-05` < td ? `${y + 1}-12-05` : `${y}-12-05`; const a = parseDue('金曜までに報告書を提出'), b = parseDue('12/5 原稿締切'), c = parseDue('明日15時 会議', true), e = parseDue('来週の月曜までに見積もり'), n = parseDue('牛乳を買う'); return a && a.due === wd(5) && a.cut === '報告書を提出' && b && b.due === d125 && c && c.due === addDays(td, 1) && c.t === '15:00' && c.cut === '会議' && e && e.due > addDays(td, 0) && new Date(e.due + 'T00:00').getDay() === 1 && n === null && kDate('2026-12-13') === '12月13日' && wdn(0) === '日' && dayHead(12, 13, wdn(0)) === '12月13日(日)'; }));
    C('일본어: 탭·메뉴·약관 링크', (await tabs(pg)) === '今日|やること|メモ|カレンダー|メニュー' && await pg.evaluate(() => { go('more'); openSec('legal'); return [...document.querySelectorAll('.msec[data-sec="legal"] a')].map(a => { a.addEventListener('click', e => e.preventDefault()); a.click(); return a.getAttribute('href'); }).join() === 'legal/terms.ja.html,legal/privacy.ja.html' && document.documentElement.lang === 'ja'; }) && !errs.length, [await tabs(pg), errs]);
    C('일본어: 화면을 다 돌아도 오류가 없다', await pg.evaluate(() => { go('today'); go('week'); go('memo'); go('review'); go('more'); return true; }) && !errs.length, errs);
    await ctx.close(); }
  // 적은 줄의 제목에 「明日18時」 같은 말이 남으면 다음 날 틀린 말이 된다
  const CUT = {
    ja: [['今日 年賀状を投函', '年賀状を投函'], ['明日18時 忘年会', '忘年会'], ['明日18時忘年会', '忘年会'], ['木曜15時に会議', '会議'], ['今日中に返信', '返信'], ['歯医者 明日', '歯医者'], ['今日の議事録', '今日の議事録'], ['明日の会議の準備', '{tm}の会議の準備'], ['明日10時間勉強', '10時間勉強']],
    en: [['Today mail cards', 'mail cards'], ['Dinner tomorrow 6pm', 'Dinner'], ['Friday 3pm team meeting', 'team meeting'], ["Friday's report review", "Friday's report review"], ['Sun cream', 'Sun cream']],
    'zh-Hans': [['明天18点 聚餐', '聚餐'], ['周五下午3点 开会', '开会'], ['明天的会议准备', '{tm}的会议准备']],
    es: [['mañana a las 18 cena', 'cena']], de: [['morgen 18 Uhr Essen', 'Essen']], fr: [['demain 18h dîner', 'dîner']] };
  await Promise.all(Object.entries(CUT).map(async ([L, X]) => { const { ctx, pg } = await open('?lang=' + L);
    const bad = await pg.evaluate(X => X.map(([t, w]) => { const r = putLine(t); return [t, r && r.title, w.replace('{tm}', md(addDays(today(), 1)))]; }).filter(x => x[1] !== x[2]), X);
    C(L + ': 적은 줄의 제목에서 날짜·시각을 덜어 낸다', !bad.length, bad); await ctx.close(); }));
  // 스페인어·독일어·프랑스어(1.0.9): 날짜 읽기·표기·탭·약관 링크
  const EUT = {
    es: { tabs: 'Hoy|Tareas|Notas|Calendario|Menú', a: ['Entregar informe antes del viernes', 5, 'Entregar informe'], b: ['Propuesta para el 5/12', '12-05'], c: ['Reunión mañana a las 15:00', 'Reunión'], e: 'Presupuesto para el próximo lunes', md: '13 dic', wd: 'dom', hd: 'dom 13 dic' },
    de: { tabs: 'Heute|Aufgaben|Notizen|Kalender|Menü', a: ['Bericht bis Freitag abgeben', 5, ''], b: ['Angebot bis 5.12.', '12-05'], c: ['Meeting morgen 15 Uhr', 'Meeting'], e: 'Angebot bis nächsten Montag', md: '13. Dez.', wd: 'So', hd: 'So, 13. Dez.' },
    fr: { tabs: 'Aujourd\u2019hui|Tâches|Notes|Calendrier|Menu', a: ['Rendre le rapport avant vendredi', 5, 'Rendre le rapport'], b: ['Proposition pour le 5/12', '12-05'], c: ['Réunion demain 15h', 'Réunion'], e: 'Devis avant lundi prochain', md: '13 déc.', wd: 'dim', hd: 'dim 13 déc.' } };
  for (const [L, X] of Object.entries(EUT)) { const { ctx, pg, errs } = await open('?lang=' + L);
    const r = await pg.evaluate(X => { const td = today(), wd = n => addDays(td, (n - new Date(td + 'T00:00').getDay() + 7) % 7), y = Number(td.slice(0, 4)); const a = parseDue(X.a[0]), b = parseDue(X.b[0]), c = parseDue(X.c[0], true), e = parseDue(X.e), n = parseDue(X.a[2] || 'Mama anrufen');
      return { a: a && a.due === wd(X.a[1]) && (!X.a[2] || a.cut === X.a[2]), b: b && b.due.slice(5) === X.b[1], c: c && c.due === addDays(td, 1) && c.t === '15:00' && c.cut === X.c[1], e: e && e.due > td && new Date(e.due + 'T00:00').getDay() === 1, n: n === null, md: md('2026-12-13') === X.md, wd: wdn(0) === X.wd, hd: mdw('2026-12-13') === X.hd, ym: /2026/.test(ymLabel(2026, 12)) }; }, X);
    C(L + ': 날짜 읽기와 표기', Object.values(r).every(Boolean), r);
    C(L + ': 탭·메뉴·약관 링크', await pg.evaluate(() => { go('more'); openSec('legal'); return [...document.querySelectorAll('.msec[data-sec="legal"] a')].map(a => { a.addEventListener('click', e => e.preventDefault()); a.click(); return a.getAttribute('href'); }).join() === `legal/terms.${LANG}.html,legal/privacy.${LANG}.html` && document.documentElement.lang === LANG; }) && ['terms', 'privacy'].every(n => fs.existsSync(path.join(ROOT, `legal/${n}.${L}.html`))), await tabs(pg));
    C(L + ': 화면을 다 돌아도 오류가 없다', await pg.evaluate(() => { go('today'); go('week'); go('memo'); go('review'); go('more'); return true; }) && !errs.length, errs);
    await ctx.close(); }
  for (const L of ['zh-Hans', 'zh-Hant']) { const { ctx, pg } = await open('?lang=' + L);
    C(L + ': 약관·방침 링크는 그 언어판을 연다', await pg.evaluate(() => { go('more'); openSec('legal'); return [...document.querySelectorAll('.msec[data-sec="legal"] a')].map(a => { a.addEventListener('click', e => e.preventDefault()); a.click(); return a.getAttribute('href'); }).join(','); }) === `legal/terms.${L}.html,legal/privacy.${L}.html` && ['terms', 'privacy'].every(n => fs.existsSync(path.join(ROOT, `legal/${n}.${L}.html`))));
    await ctx.close(); }
  for (const [q, want] of [['?lang=zh-Hans', '今天|待办|备忘|日历|菜单'], ['?lang=zh-TW', '今天|待辦|備忘|月曆|選單']]) { const { ctx, pg, errs } = await open(q); C(q + ' 탭 이름', (await tabs(pg)) === want && !errs.length, [await tabs(pg), errs]); await ctx.close(); }
}

// 다른 나라의 날짜: 날짜 글자를 UTC로 읽으면 미주에서만 하루 밀린다(12/22에 났던 사고). 세 시간대에서 같은 날이면 같은 답이어야 한다
async function abroad(browser) {
  const open = async (tz, locale) => { const ctx = await browser.newContext({ ...devices['iPhone 14'], timezoneId: tz, locale }); await ctx.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort())); const pg = await ctx.newPage(), errs = []; pg.on('pageerror', e => errs.push(e.message)); await pg.clock.install({ time: new Date('2026-12-27T17:00:00Z') }); await pg.goto(PAGE); await pg.clock.runFor(1500); return { ctx, pg, errs }; };
  for (const tz of ['America/Los_Angeles', 'America/New_York', 'Europe/London']) { const C = (n, ok, d) => check(`[${tz}] ` + n, ok, d), { ctx, pg, errs } = await open(tz, 'en-US');
    const r = await pg.evaluate(async () => { document.querySelectorAll('#tour,.intro,.login').forEach(e => e.remove()); const out = {};
      D.rocks = [['mon', '2026-12-21'], ['sun', '2026-12-27'], ['before', '2026-12-20']].map(([t, d]) => ({ id: t, title: t, bucket: 'urgent', done: true, doneAt: d, checks: { [d]: true }, week: '2026-12-14', role: '' })).concat([{ id: 'x', title: 'Tax form', bucket: 'urgent', due: '2026-12-29', done: false, checks: {}, week: '2026-12-21', role: '' }]);
      go('review'); const m = () => document.querySelector('#review b').textContent, sel = () => document.getElementById('review').innerText; const a = [m()]; moveMonth(1); a.push(m()); moveMonth(1); a.push(m()); moveMonth(-3); a.push(m()); out.months = a.join('|'); calMonth = null; selDay('2026-12-24'); out.day = /Thu, Dec 24/.test(sel()); out.wno = /W52/.test(sel()) && /W52/.test(document.body.innerText) && !/W51/.test(document.body.innerText);
      D.preview = 'paid'; D.reviews = { [reviewWeek()]: { summary: 'OLD REVIEW', candidates: [{ id: 'c', title: 'OLD CAND' }] } }; go('review'); out.week = /2 done|Done: 2|2 finished/i.test(sel()) + '|' + /OLD/.test(sel()); out.wtx = sel().slice(-200);
      const pend = []; window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { LocalNotifications: { schedule: async x => { pend.push(...x.notifications); }, cancel: async () => {}, getPending: async () => ({ notifications: pend }) } } };
      D.settings = Object.assign({}, D.settings, { notify: { on: true, off: {} } }); await scheduleNotifs(); const at = n => { const d = new Date(n.schedule.at); return dstr(d) + ' ' + d.getHours(); };
      out.sun = pend.filter(n => /week/i.test(n.title)).map(at).join(); out.tmr = pend.filter(n => /Due tomorrow: Tax/.test(n.body)).map(at).join(); return out; });
    C('달력 달 이름과 앞뒤로 넘기기', r.months === 'December 2026|January 2027|February 2027|November 2026', r.months);
    C('고른 날과 주 번호가 밀리지 않는다', r.day && r.wno, r);
    C('이번 주 숫자는 월~일만 세고, 예전 주간 리뷰·후보는 달력에 안 보인다', r.week === 'true|false', [r.week, r.wtx]);
    C('일요일 회고 알림은 없고, 「내일까지」는 마감 전날에만', r.sun === '' && r.tmr === '2026-12-28 8,2026-12-28 21', [r.sun, r.tmr]); C('오류가 없다', !errs.length, errs); await ctx.close(); }
  for (const [loc, want] of [['en-US', '2027-01-05'], ['en-GB', '2027-05-01']]) { const { ctx, pg } = await open('America/New_York', loc); const d = await pg.evaluate(() => (parseDue('Dentist 1/5', true) || {}).due); check(`[${loc}] 1/5를 그 나라 순서로 읽는다`, d === want, d); await ctx.close(); }
  // 시각: 미국 영어만 3:30 PM, 저장과 알림 열쇠는 늘 15:30
  for (const [loc, us] of [['en-US', true], ['en-GB', false]]) { const { ctx, pg, errs } = await open('America/New_York', loc);
    const r = await pg.evaluate(() => { document.querySelectorAll('#tour,.intro,.login').forEach(e => e.remove()); const td = today(), tm = addDays(td, 1), out = {}; D.rocks = [['a', td + 'T09:00', '11:30'], ['b', td + 'T10:30', '12:30'], ['c', td + 'T00:05'], ['d', tm + 'T15:30']].map(([id, at, atEnd]) => ({ id, title: 'Meet ' + id, bucket: 'light', at, atEnd, done: false, checks: {}, role: '' }));
      const box = document.createElement('div'); box.innerHTML = calHtml(td, 'c'); out.tm = [...box.querySelectorAll('.tm')].map(e => e.textContent).join('|'); apptToast('15:30', tm, 'd'); out.toast = document.getElementById('toast').textContent; out.raw = rock('d').at.slice(11); out.typed = (parseDue('Dentist tomorrow 3:30 pm', true) || {}).t; go('today'); out.over = document.documentElement.scrollWidth > innerWidth; return out; });
    check(`[${loc}] 시각을 그 나라 방식으로 보여 준다`, r.tm.includes(us ? '12:05 AM|9:00–11:30 AM|10:30 AM–12:30 PM' : '00:05|09:00–11:30|10:30–12:30') && r.toast.includes(us ? '3:30 PM' : '15:30'), r); check(`[${loc}] 저장은 15:30 그대로, 화면이 넘치지 않는다`, r.raw === '15:30' && r.typed === '15:30' && !r.over && !errs.length, [r, errs]); await ctx.close(); }
  // 나라별 표기: 미국은 Dec 23, 영국은 23 Dec. 메뉴 줄 이름과 값은 어느 언어에서도 잘리지 않는다. 비서 메모의 약속 수·시각에 엉뚱한 말이 붙지 않는다
  for (const [loc, want] of [['en-US', 'Dec 23|Wed, Dec 23|Dec 23, 2026'], ['en-GB', '23 Dec|Wed 23 Dec|23 Dec 2026'], ['de-DE', ''], ['fr-FR', ''], ['es-ES', ''], ['ja-JP', '']]) { const { ctx, pg } = await open('America/New_York', loc);
    const r = await pg.evaluate(() => { document.querySelectorAll('#tour,.intro,.login').forEach(e => e.remove()); const out = { d: [md('2026-12-23'), mdw('2026-12-23'), ymdLabel(2026, 12, 23)].join('|') };
      const td = today(); out.block = fmtDue({ at: td + 'T13:30', block: true }); D.rocks = [{ id: 'ap', title: 'Call', bucket: 'light', at: td + 'T15:30', done: false, checks: {}, role: '' }]; const real = Date.prototype.getHours; Date.prototype.getHours = () => 9; out.brief = briefHtml(td).replace(/<[^>]+>/g, ''); Date.prototype.getHours = real;
      moreSec = ''; go('more'); out.cut = [...document.querySelectorAll('#moreIdx .mrow .in > b, #moreIdx .mrow .in > .v')].filter(e => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > innerWidth).map(e => e.textContent); return out; });
    if (want) check(`[${loc}] 날짜를 그 나라 순서로 쓴다`, r.d === want, r.d); check(`[${loc}] 메뉴 줄이 잘리지 않는다`, !r.cut.length, r.cut); check(`[${loc}] 시작 시각 뒤에 「먼저」가 붙지 않는다`, (loc === 'en-US' ? /^1:30 PM–$/ : /^13:30(–|から)$/).test(r.block), r.block);
    if (loc.startsWith('en')) check(`[${loc}] 일정 하나는 단수로`, /1 event \(1 appointment\)/.test(r.brief), r.brief); await ctx.close(); }
  for (const loc of ['es-ES', 'fr-FR', 'de-DE', 'ja-JP', 'zh-TW']) { const { ctx, pg } = await open('Europe/Paris', loc);
    const r = await pg.evaluate(() => { document.querySelectorAll('#tour,.intro,.login').forEach(e => e.remove()); const ph = document.getElementById('dumpIn').placeholder; ph.split('\n').forEach(putLine); const names = D.rocks.map(x => x.title); D.rocks = [{ id: 'q', title: 'Rapport annuel', bucket: 'urgent', due: addDays(today(), 3), done: false, checks: {}, week: today(), role: '' }]; _dump = null; go('today');
      const row = [...document.querySelectorAll('#today .row.ruled')].find(e => /Rapport/.test(e.textContent)), t = row && row.children[1]; toast(T('허용했어요. 비서 앱으로 돌아가면 연결이 끝나요')); const b = document.getElementById('toast').getBoundingClientRect(); return { names, w: t ? t.clientWidth : 0, full: t && t.scrollWidth, d3: /D-\d/.test(document.getElementById('today').innerText), toast: b.left >= 0 && b.right <= innerWidth }; });
    check(`[${loc}] 후보 줄에 제목이 보이고, D-3이 없고, 알림 글이 화면 안에 있다`, r.w >= 90 && !r.d3 && r.toast, r); check(`[${loc}] 예시를 적으면 제목 끝에 잇는 말이 남지 않는다`, !r.names.some(n => /\s(a las|à|um|at)$/.test(n)), r.names); await ctx.close(); }
}

// 처음 켠 기기: 소개 다섯 장 → 쏟아 적기 → 「오늘 할 것」 짚기. 씨앗 데이터 없이 연다
async function firstRun(browser) {
  const ctx = await browser.newContext(Object.assign({ timezoneId: 'Asia/Seoul', locale: 'ko-KR' }, devices['iPhone 14'])), pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await ctx.route('**/*', r => (r.request().url().startsWith('file:') ? r.continue() : r.abort()));
  await pg.clock.install({ time: new Date(new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10) + 'T12:00:00+09:00') }); // 밤 9시 반 뒤에 돌려도 첫날 낮 화면으로 본다
  await pg.goto(PAGE); await pg.waitForTimeout(1500);
  const C = (name, ok, detail) => check('[첫 실행] ' + name, ok, detail), ev = fn => pg.evaluate(fn);
  C('처음에는 인사 한 장만 뜬다(건너뛰기 없이 시작하기 하나)', await ev(() => !!document.querySelector('#tour.hi .hw svg') && !document.querySelector('#tour .sk') && document.querySelector('#tour .nx').textContent === '시작하기'));
  await pg.click('#tour .nx'); await pg.waitForTimeout(100);
  C('시작하기를 누르면 바로 적기 칸(시작 준비·로그인 화면 없이)', await ev(() => !document.getElementById('tour') && D.guide.tour === 1 && !!document.getElementById('dumpIn') && document.getElementById('dumpIn').rows === 3 && !document.getElementById('setup') && !document.querySelector('.login.on')));
  await ev(() => document.querySelectorAll('.intro,.login').forEach(e => e.remove()));
  await pg.fill('#dumpIn', '금요일까지 보고서 제출'); await pg.click('#today .sticky .go'); await pg.waitForTimeout(300);
  C('한 줄만 적어도 첫 적기로 센다', await ev(() => (evGet().s || {}).dump || JSON.stringify(evGet()).includes('dump')));
  C('처음 적은 날에는 로그인·AI·캘린더 포스트잇을 더 띄우지 않는다', await ev(() => helloNext() === null));
  C('처음 쏟아 적으면 오늘 할 것을 짚는다', await ev(() => !!document.getElementById('coach') && document.body.classList.contains('coaching')));
  await ev(() => document.querySelectorAll('.dpick').forEach(e => e.remove())); await pg.click('#coach button');
  C('시각 있는 줄(약속)만 적었어도 첫인사를 다시 띄우지 않는다(그날도 다음 날도)', await ev(() => {
    const keep = D.rocks, fd = D.guide.firstDay; D.rocks = []; const empty = (helloNext() || {}).id;
    putLine('목요일 15시 회의'); const only = D.rocks.length === 1 && D.rocks.every(r => r.appt), same = helloNext(); D.guide.firstDay = addDays(today(), -1); const next = (helloNext() || {}).id;
    D.rocks = keep; D.guide.firstDay = fd; return empty === 'write' && only && same === null && !!next && next !== 'write'; }));
  C('「알겠어요」를 누르면 다시 뜨지 않는다', await ev(() => { _dump = 'more'; render(); document.getElementById('dumpIn').value = '세금 서류'; weekDump(); return !document.getElementById('coach') && D.guide.coach === 1; }));
  await pg.reload(); await pg.waitForTimeout(1300);
  C('다시 켜면 소개가 안 뜬다', await ev(() => !document.getElementById('tour')));
  await ev(() => { document.querySelectorAll('.intro,.login,.dpick').forEach(e => e.remove()); moreSec = ''; go('more'); }); await pg.click('#moreIdx .mrow:has-text("Claude와 잘 쓰는 법")');
  C('메뉴 › Claude와 잘 쓰는 법: 상황별 문장 두 개가 오늘 맨 위에', await ev(() => document.querySelectorAll('#today .sticky.start .tipq').length === 2));
  await ev(() => { _tipsShow = false; render(); });
  C('비서를 연결한 다음 날에만 매일 아침 정리를 권한다', await ev(() => { tourEnd(); D.agent = { at: new Date().toISOString(), w: 1 }; D.settings = Object.assign({}, D.settings, { calUrl: 'x', ai: true }); D.guide.skip = {}; D.guide.firstDay = ''; const a = helloNext(); D.guide.agentDay = addDays(today(), -1); const b = helloNext(); return !a && !!b && b.id === 'digest'; }));
  // 같은 일을 두 번 적지 않는다
  const dp = await ev(() => { const n0 = D.rocks.length, td = today(); D.rocks.push({ id: 'dp1', week: td, bucket: 'urgent', role: '', title: '게임학회 논문 심사', due: td, done: false, carry: 0, checks: {} }); dayOf(td).picks = dayOf(td).picks.filter(x => x !== 'dp1'); go('today');
    const q = document.getElementById('quickIn'); quickB = 'urgent'; q.value = '게임학회  논문 심사'; addToday(); const a = D.rocks.length === n0 + 1 && dayOf(td).picks.includes('dp1');
    _dump = 'more'; render(); document.getElementById('dumpIn').value = '게임학회 논문 심사\n처음 적는 일'; weekDump(); const b = D.rocks.length === n0 + 2;
    rock('dp1').done = true; go('today'); document.getElementById('quickIn').value = '게임학회 논문 심사'; addToday(); const c = D.rocks.length === n0 + 3; return [a, b, c]; });
  C('오늘 칸에 이미 있는 일을 또 적으면 새로 만들지 않고 그 줄을 가져온다', dp[0], dp);
  C('한꺼번에 넣을 때 이미 있는 줄은 건너뛴다', dp[1], dp);
  C('끝낸 일과 같은 제목은 새로 적을 수 있다', dp[2], dp);
  C('첫 주 안내 알림: 연결 안 했으면 1일 연결 권하기 하나, 연결했으면 아침·회의 뒤 두 문장', await ev(() => { const g0 = JSON.stringify(D.guide), a0 = D.agent;
    D.guide = { done: {}, off: {}, newbie: today() }; D.agent = null; const a = guideNotifs(Date.now()); const a1 = a.length === 1 && /연결/.test(a[0].title) && a[0].at.getHours() === 8;
    D.agent = { at: new Date().toISOString(), name: 'claude' }; const b = guideNotifs(Date.now()); const b1 = b.length === 2 && b[1].id === 4001 && b[1].at.getHours() === 13;
    guideTap(4001); const t = document.querySelectorAll('#today .sticky.start .tipq').length === 2; _tipsShow = false;
    D.guide = JSON.parse(g0); D.agent = a0; render(); return a1 && b1 && t; }));
  C('연결 화면을 열고 「나중에」면 닫힌다', await ev(() => { claudeConnect(); const on = !!document.getElementById('setup') && /Claude/.test(document.getElementById('setup').textContent); setupNoClaude(); return on; }));
  await pg.waitForTimeout(400);
  C('예전부터 쓰던 사람에게는 안내 알림이 없다', await ev(() => { const g = D.guide.newbie; delete D.guide.newbie; const n = guideNotifs(Date.now()).length; if (g) D.guide.newbie = g; return n === 0; }));
  C('첫 실행에 스크립트 오류가 없다', !errs.length, errs);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch(process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {});
  try {
    await ui(browser, '접은 화면', devices['iPhone 14']);
    await ui(browser, '펼친 화면', { viewport: { width: 1100, height: 800 } });
    await lang(browser);
    await firstRun(browser);
    await abroad(browser);
    await server();
  } catch (e) { fails.push('점검이 중간에 멈춤 → ' + (e && e.message || e).toString().split('\n').slice(0, 3).join(' ') + ' / 마지막 통과: ' + passed[passed.length - 1]); }
  await browser.close();
  console.log(`통과 ${passed.length} · 실패 ${fails.length}`); fails.forEach(f => console.log('  ✗ ' + f));
  process.exit(fails.length ? 1 : 0);
})();

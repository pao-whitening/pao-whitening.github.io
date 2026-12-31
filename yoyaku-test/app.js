'use strict';
const PRICE = 9890, VISIT = 60, GAP = 15, CUTOFF = 15, DAYS_AHEAD = 30, LAST_START = 23 * 60;
const MAP_URL = 'https://maps.app.goo.gl/Re5ykC9QtrEDCWsXA';
const OLD_FORM = 'https://memberpay-help.zendesk.com/hc/ja/requests/new?ticket_form_id=5900527892894';
const PLANS = {
  n: ['ナチュラルホワイトニング', '1回あたりたったの330円から。白さをキープしたい方やメンテナンスにもおすすめ。'],
  m: ['医療提携ホワイトニング', '1回あたりたったの913円から。ワンランク上の本気で白い歯を追求したい方におすすめ。'],
};
const BANDS = [['深夜', '0–6時'], ['朝', '6–12時'], ['昼', '12–18時'], ['夜', '18–24時']];
const app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const yen = (n) => n.toLocaleString('ja-JP');
const pad = (n) => String(n).padStart(2, '0');

let S = null;          // サーバーから届いた状態
let gap = 0;           // 端末の時計とサーバーの時計の差
let docs = null;       // 同意書の文面
const V = { screen: '', plan: 'n', form: {}, date: '', band: 0, time: '', moving: false, ask: false, wait: null, oldBack: 'plan', quitDone: '' };

// ---- 通信 ----

async function call(action, data) {
  let r;
  try {
    const res = await fetch(PAO.api, { method: 'POST', credentials: 'omit', body: JSON.stringify({ ...data, action, idToken: liff.getIDToken() }) });
    r = await res.json();
  } catch { throw new Error('通信できませんでした。電波の良い場所で、もう一度お試しください。'); }
  if (r.login) { relogin(); return new Promise(() => {}); }
  if (!r.ok) throw new Error(r.msg);
  if (r.now) { S = r; gap = r.now - Date.now(); }
  return r;
}

// LINEのログイン情報は1時間ほどで切れる。1回だけ入り直す
function relogin() {
  if (Date.now() - Number(sessionStorage.getItem('relogin') || 0) < 60000) return fatal('LINEのログインを確認できませんでした。画面を閉じて、LINEのメニューから開き直してください。');
  sessionStorage.setItem('relogin', Date.now());
  liff.logout();
  liff.login({ redirectUri: location.origin + location.pathname });
}

const fatal = (text) => { app.innerHTML = `<div class="load" style="padding:0 24px;line-height:1.8">${esc(text)}</div>`; };

/** ボタンを押してから返事が来るまで、二度押しを止める */
async function run(btn, label, f) {
  const all = app.querySelectorAll('button'), was = [...all].map((b) => b.disabled), text = btn.innerHTML;
  all.forEach((b) => { b.disabled = true; });
  btn.textContent = label;
  try { await f(); } catch (e) {
    all.forEach((b, i) => { b.disabled = was[i]; });
    btn.innerHTML = text;
    say(e.message);
  }
}
const say = (text) => { const m = document.getElementById('msg'); if (m) m.textContent = text; };

// ---- 日付 ----

const nowMs = () => Date.now() + gap;
const at = (date, min) => new Date(`${date}T00:00:00+09:00`).getTime() + min * 60000;
const jst = (ms) => new Date(ms + 9 * 3600000).toISOString();
const dayAt = (i) => jst(at(S.today, 720) + i * 86400000).slice(0, 10);
const week = (date) => '日月火水木金土'[new Date(date + 'T00:00:00Z').getUTCDay()];
const jp = (date) => `${+date.slice(5, 7)}月${+date.slice(8)}日（${week(date)}）`;
const hm = (min) => `${Math.floor(min / 60)}:${pad(min % 60)}`;

const overDay = (date) => S.used.includes(date) || (S.member.until && date > S.member.until);
function shut(date, min) {
  const from = at(date, min), to = from + VISIT * 60000, g = GAP * 60000;
  return min > LAST_START || overDay(date) || from < nowMs() + CUTOFF * 60000 || S.busy.some(([a, b]) => from < b + g && a - g < to)
    || (V.moving && S.booking && S.booking.start === from);
}

// ---- 画面の部品 ----

const row = (k, v) => `<div class="row"><span>${k}</span><div>${v}</div></div>`;
const field = (k, label, more) => `<label class="f">${label}<input data-f="${k}" value="${esc(V.form[k])}" ${more}></label>`;
const check = (k, label) => `<label class="ck"><input type="checkbox" data-f="${k}" ${V.form[k] ? 'checked' : ''}>${label}</label>`;
const BACK = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>';

const VIEWS = {
  plan: () => ({ title: '通い放題', main: `
    <div class="dark"><h1 class="l">神戸最安値、<br>毎日通えて月額9,890円。</h1><p>月3回以上のご来店なら通い放題がお得。<br>ホワイトニングをもっと身近に、もっと続けやすく。</p></div>
    <div class="stack">${Object.entries(PLANS).map(([id, [name, text]]) => `<button class="plan" data-do="plan" data-v="${id}" aria-pressed="${V.plan === id}"><i></i><span><b>${name}</b><span>${text}</span></span></button>`).join('')}</div>
    <div><button class="quiet" data-do="old">以前に登録した方（メンバーペイ）はこちら</button></div>`,
    foot: '<button class="btn" data-do="enter">入会手続きへ進む</button>' }),

  doi: () => ({ title: '同意書', back: 'plan', main: `
    <div><h1>同意書のご提出</h1><p>ご提出は、最初の1回だけです。</p></div>
    <div>${docs.texts.map(([t, body]) => `<details><summary>${esc(t)}を読む</summary><div class="doc">${esc(body)}</div></details>`).join('')}</div>
    <div>${check('c1', '利用規約の内容に同意します。')}${check('c2', '個人情報の取扱いの内容に同意します。')}${check('c3', '同意書の内容に同意します（第3条の「利用をお断りする方」に該当しません）。')}</div>
    <div class="stack"><div class="two">${field('tel', '電話番号', 'type="tel" autocomplete="tel"')}${field('birth', '生年月日', `type="date" max="${S.today}"`)}</div>
    <div class="zip">${field('zip', '郵便番号', 'inputmode="numeric" autocomplete="postal-code"')}${field('addr', 'ご住所', 'autocomplete="street-address"')}</div>
    ${field('sign', 'ご署名（フルネーム）', 'autocomplete="name" placeholder="ご自身でご入力ください"')}</div>`,
    foot: `<button class="btn" data-do="consent" ${ready() ? '' : 'disabled'}>同意書を提出して進む</button>` }),

  conf: () => ({ title: 'お申し込み内容の確認', back: 'plan', main: `
    <div class="pale" style="gap:0"><div style="font-size:14px">今日お支払いいただく金額</div><div class="yen">9,890<small>円（税込）</small></div></div>
    <div>${row('プラン', PLANS[V.plan][0] + ' 通い放題')}${row('毎月の支払い', '9,890円を、毎月お申込日と同日に自動で決済')}${row('最低契約期間', '3か月' + (S.showTotal ? '（合計29,670円）' : ''))}${row('更新', '自動更新')}${row('利用回数', '1日1回まで。ご契約者様ご本人のみご利用いただけます')}${row('利用開始', 'お支払いのあと、すぐに予約できます')}${row('解約', 'この画面からいつでも手続きできます。やむを得ず3か月以内に解約される場合は、最低契約期間の残りの月額料金を一括でお支払いいただきます')}</div>
    ${V.plan === 'm' ? '<p>医療ジェル（約30回分）17,500円は、この金額に含まれません。</p>' : ''}`,
    foot: '<button class="btn" data-do="join">申し込んでカードを登録する</button><div class="mini">次にStripeの支払い画面が開きます</div>' }),

  paying: () => ({ title: 'お支払いの確認', main: '<div class="pale" role="status"><h1>お支払いを<br>確認しています</h1></div><p>このまま少しお待ちください。</p>' }),

  home: () => {
    const m = S.member, b = S.booking, late = m.status === '未払い';
    const top = b ? `<div class="dark"><div><p>次のご予約</p><h1 class="l">${esc(b.dateText)}<br>${esc(b.timeText)}</h1></div><div class="card">${b.code
      ? `<div class="num"><div>ドアの番号<b>${esc(b.code)}</b></div><div>ロッカー<b>${esc(b.locker)}</b></div></div>番号は、ご予約の時間内だけ使えます。`
      : 'ご入室及びご利用時に必要な暗証番号は、ご来店日時の15分前に、この画面とLINEのトークに改めてお送りいたします。'}</div></div>
      <p>ご予約は1件ずつのみです。別日をご希望される場合は、下の「予約の変更・取消」から日時を変更してください。</p>`
      : `<div class="dark"><h1 class="l">${V.fresh ? 'ご入会<br>ありがとうございます' : '次の予約を取りましょう'}</h1><p>${V.fresh ? '今日から予約できます。' : ''}30日先までの空いている時間から、1件ずつ取れます。</p></div>`;
    return { title: 'PAO 通い放題', main: top
      + (S.failed ? `<div class="note warn" role="status">${esc(S.failed.reason)}、${esc(S.failed.text)}${b ? 'への変更はできませんでした。今のご予約はそのままです。' : 'のご予約はお取りできませんでした。1回分には数えません。'}</div>` : '')
      + (late ? '<div class="note warn" role="status">今月分のお支払いを確認できませんでした。「カードを変更」からお手続きをお願いします。確認できるまで、新しいご予約はお取りできません。</div>' : '')
      + `<div><h2>ご契約</h2>${row('プラン', esc(m.planName) + ' 通い放題')}${m.until ? row('ご利用期間', esc(m.untilText) + 'まで（解約済み）') : row('次回の支払い', esc(m.nextPay) + '　9,890円')}</div>
      ${m.until ? '' : '<div class="links"><button class="quiet" data-do="card">カードを変更</button><button class="quiet" data-do="toQuit">解約の手続き</button></div>'}`,
      foot: b ? '<button class="btn" data-do="edit">予約の変更・取消</button>' : `<button class="btn" data-do="toBook" ${late ? 'disabled' : ''}>予約する</button>` };
  },

  book: () => ({ title: V.moving ? '日時の変更' : '日時を選ぶ', back: V.moving ? 'edit' : 'home', main: `
    <div class="stack"><h2>日にち</h2><div class="days">${Array.from({ length: DAYS_AHEAD + 1 }, (_, i) => {
      const d = dayAt(i), used = S.used.includes(d);
      return `<button data-do="date" data-v="${d}" aria-pressed="${V.date === d}" ${overDay(d) ? 'disabled' : ''}>${week(d)}<b>${+d.slice(8)}</b><small>${used ? '利用済' : i === 0 ? '今日' : +d.slice(8) === 1 ? `${+d.slice(5, 7)}月` : ''}</small></button>`;
    }).join('')}</div></div>
    <div class="stack"><h2>時間<small>1回60分</small></h2>
    <div class="bands">${BANDS.map(([n, r], k) => `<button data-do="band" data-v="${k}" aria-pressed="${V.band === k}">${n}<br><small>${r}</small></button>`).join('')}</div>
    <div class="slots">${Array.from({ length: 24 }, (_, k) => {
      const min = V.band * 360 + k * 15, t = `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
      return `<button data-do="time" data-v="${t}" aria-pressed="${V.time === t}" ${shut(V.date, min) ? 'disabled' : ''}>${hm(min)}</button>`;
    }).join('')}</div><p style="font-size:13px">来店の15分前まで予約できます。線の引いてある時間は選べません。</p></div>`,
    foot: `<button class="btn" data-do="book" ${V.time ? '' : 'disabled'}>${V.time ? `${jp(V.date)} ${V.time.replace(/^0/, '')}で${V.moving ? '変更' : '予約'}` : '時間を選んでください'}</button>` }),

  wait: () => ({ title: '予約の手続き中', main: `
    <div class="pale" role="status"><div style="font-size:14px">${esc(S.booking.dateText)}　${esc(S.booking.timeText)}</div><h1 style="font-size:28px">この時間を<br>確保しています</h1></div>
    <p style="color:var(--ink)">1〜2分ほどかかります。画面を閉じても手続きは続き、開き直すと結果を見られます。</p>
    <p>先にほかの予約が入っていたときは、LINEでお知らせします。その場合、1回分には数えません。</p>` }),

  done: () => ({ title: '予約が確定しました', main: `
    <div class="pale"><svg width="46" height="46" viewBox="0 0 46 46" fill="none" aria-hidden="true"><circle cx="23" cy="23" r="22" fill="#2F4F63"/><path d="M14 23.5l6.5 6.5L33 17" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg><h1 class="l">${esc(S.booking.dateText)}<br>${esc(S.booking.timeText)}</h1></div>
    <div>${row('入室の番号', `ご予約時間の15分前に${S.notice === 'line' ? 'LINE' : 'メール'}にてお知らせいたします`)}${row('変更・取消', S.booking.today ? '当日のため変更はできません。取消は画面からできます' : '前日の23:59まで、画面からできます')}</div>`,
    foot: '<button class="btn" data-do="home">会員の画面へ</button>' }),

  edit: () => {
    const b = S.booking;
    return { title: '予約の変更・取消', back: 'home', main: `<h1 class="l">${esc(b.dateText)}<br>${esc(b.timeText)}</h1>
      <div>${row('場所', `セルフホワイトニング PAO（3階）<br><a href="${MAP_URL}" target="_blank" rel="noopener">Googleマップで開く</a>`)}${row('変更の期限', b.today ? '当日のため、変更できません' : '前日の23:59まで')}</div>
      ${b.today ? `<p>${b.started ? 'ご予約の時間が始まっているため、取り消せません。' : '取り消すと、今日はもう予約できません。'}</p>` : ''}
      ${V.ask ? '<div class="note"><b>この予約を取り消しますか？</b><div class="two"><button class="ghost" data-do="askOff">やめる</button><button class="btn red" data-do="cancel">取り消す</button></div></div>' : ''}`,
      foot: `<button class="btn" data-do="move" ${b.today || S.member.status === '未払い' ? 'disabled' : ''}>${b.today ? '当日の変更はできません' : '日時を変更する'}</button><button class="ghost" data-do="askOn" ${b.started ? 'disabled' : ''}>予約を取り消す</button>` };
  },

  quit: () => {
    const q = S.member.quit;
    if (V.quitDone) return { title: '解約の手続き', main: `<div class="note" role="status">解約を受け付けました。${esc(V.quitDone)}まで、これまでどおりご利用いただけます。確認の内容を、このLINEのトークにお送りします。</div>`, foot: '<button class="btn" data-do="home">会員の画面へ</button>' };
    return { title: '解約の手続き', back: 'home', main: (q.rest
      ? `<h1>残り${q.rest}か月分のお支払いが<br>必要です</h1><div class="yen">${yen(q.amount)}<small>円（税込）</small></div><div>${row('内訳', `9,890円 × ${q.rest}か月`)}${row('支払い方法', '登録済みのカードで一括')}${row('通える期間', esc(q.untilText) + 'まで、これまでどおり')}</div>`
      : `<h1>追加のお支払いは<br>ありません</h1><div>${row('通える期間', esc(q.untilText) + 'まで')}${row('次回の支払い', '行われません')}${row('取ってある予約', '期間内の予約は、そのまま使えます')}</div>`)
      + '<div><p style="color:var(--ink)">メンバーペイで月額をお支払い中の方は、手続きの場所が違います。</p><button class="quiet" data-do="old">以前に登録した方はこちら</button></div>',
      foot: `<button class="btn" data-do="home">解約せずに戻る</button><button class="ghost red" data-do="quit">${q.rest ? `${yen(q.amount)}円を支払って解約する` : '解約する'}</button>` };
  },

  old: () => ({ title: '以前に登録した方へ', back: V.oldBack, main: `
    <div class="stack" style="gap:8px"><h1>メンバーペイで<br>お支払い中の方</h1><p>解約は、メンバーペイでのお手続きになります。このLINEの画面からは解約できません。</p></div>
    <div class="note" style="gap:8px"><b>いまは専用フォームで受け付けています</b>メンバーペイは緊急メンテナンス中で、ログインできません（2027年1月末ごろまでの見込み）。毎月のお支払いは、通常どおり続きます。</div>
    <div><h2>解約の申請の期限</h2>${row('更新日', '申請の期限')}${row('1月6〜15日', '1月3日（日）23:59')}${row('1月16〜31日', '1月8日（金）23:59')}${row('2月1〜7日', '1月24日（日）23:59')}</div>
    <p>期限を過ぎると、次の月額が引き落とされることがあります。</p>
    <div>${row('ご予約', 'これまでどおり、ホットペッパーの「定額通い放題の会員様はコチラ！」から')}${row('ご注意', '解約の前にこのLINEで申し込むと、月額が二重にかかります')}</div>`,
    foot: `<a class="btn" href="${OLD_FORM}" target="_blank" rel="noopener">メンバーペイの解約フォームを開く</a>` }),
};

function show(screen) {
  const moved = screen && screen !== V.screen;
  if (screen) V.screen = screen;
  const days = app.querySelector('.days')?.scrollLeft, top = app.querySelector('main')?.scrollTop;
  const v = VIEWS[V.screen]();
  app.innerHTML = (S.test ? '<div class="test">テスト中の画面です（実際の支払い・入室はできません）</div>' : '')
    + `<header>${v.back ? `<button aria-label="戻る" data-do="back" data-v="${v.back}">${BACK}</button>` : '<i></i>'}<span>${v.title}</span><i></i></header><main>${v.main}</main><footer><div id="msg" role="alert"></div>${v.foot || ''}</footer>`;
  if (!v.foot) app.querySelector('footer').remove();
  if (!moved) { app.querySelector('main').scrollTop = top; if (days) app.querySelector('.days').scrollLeft = days; }
}

const ready = () => V.form.c1 && V.form.c2 && V.form.c3 && ['tel', 'birth', 'zip', 'addr', 'sign'].every((k) => (V.form[k] || '').trim());

// ---- 操作 ----

const openBook = (moving) => {
  V.moving = moving; V.time = '';
  const i = Array.from({ length: DAYS_AHEAD + 1 }, (_, k) => k).find((k) => !overDay(dayAt(k)));
  V.date = dayAt(i ?? 0);
  V.band = V.date === S.today ? Math.floor(((nowMs() - at(S.today, 0)) / 60000) / 360) : 1;
  show('book');
};

const DO = {
  back: (v) => { V.ask = false; show(v); },
  plan: (v) => { V.plan = v; show(); },
  old: () => { V.oldBack = V.screen; show('old'); },
  enter: (_, btn) => {
    if (S.consented) return show('conf');
    return run(btn, '読み込んでいます', async () => { docs ??= await call('texts'); show('doi'); });
  },
  consent: (_, btn) => run(btn, '提出しています', async () => { await call('consent', { ...V.form, version: docs.version }); V.form = {}; show('conf'); }),
  join: (_, btn) => run(btn, '支払い画面を開いています', async () => {
    const r = await call('join', { plan: V.plan });
    if (r.done) return load();
    location.href = r.url;
  }),
  home: () => { V.quitDone = ''; V.ask = false; show('home'); },
  toBook: () => openBook(false),
  move: () => openBook(true),
  date: (v) => { V.date = v; V.time = ''; show(); },
  band: (v) => { V.band = +v; show(); },
  time: (v) => { V.time = v; show(); },
  book: (_, btn) => run(btn, '送っています', async () => {
    try { await call('book', { date: V.date, time: V.time, moveFrom: V.moving ? S.booking.id : '' }); } catch (e) {
      // 埋まっていたときは、最新の空きを見せて選び直してもらう
      await call('state').catch(() => {});
      if (V.moving && !S.booking) V.moving = false;
      if (shut(V.date, +V.time.slice(0, 2) * 60 + +V.time.slice(3))) V.time = '';
      show(); say(e.message); return;
    }
    V.fresh = false; wait();
  }),
  edit: () => show('edit'),
  askOn: () => { V.ask = true; show(); app.querySelector('main').scrollTop = 9999; },
  askOff: () => { V.ask = false; show(); },
  cancel: (_, btn) => run(btn, '取り消しています', async () => { await call('cancel', { id: S.booking.id }); V.ask = false; show('home'); }),
  card: (_, btn) => run(btn, '開いています', async () => { location.href = (await call('card')).url; }),
  toQuit: () => show('quit'),
  quit: (_, btn) => run(btn, '手続きしています', async () => { V.quitDone = (await call('quit', { amount: S.member.quit.amount })).quitResult.until; show('quit'); }),
};

app.addEventListener('click', (e) => {
  const b = e.target.closest('[data-do]');
  if (b && !b.disabled) DO[b.dataset.do](b.dataset.v, b);
});
app.addEventListener('input', (e) => {
  const k = e.target.dataset.f;
  if (!k) return;
  V.form[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  const go = app.querySelector('[data-do=consent]');
  if (go) go.disabled = !ready();
  if (k === 'zip') zip(e.target.value);
});

/** 7桁そろったら住所を入れる。すでに入力があれば触らない */
async function zip(v) {
  const z = v.normalize('NFKC').replace(/\D/g, '');
  if (z.length !== 7 || (V.form.addr || '').trim()) return;
  const r = await call('zip', { zip: z }).catch(() => null);
  const box = app.querySelector('[data-f=addr]');
  if (!r?.addr || !box || box.value.trim()) return;
  box.value = V.form.addr = r.addr;
  app.querySelector('[data-do=consent]').disabled = !ready();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function wait() {
  const id = S.booking?.id;
  if (S.booking?.state === '確保中') show('wait');
  while (S.booking?.state === '確保中') { await sleep(5000); await call('state').catch(() => {}); }
  show(S.booking?.id === id && S.booking ? 'done' : 'home');
}

/** 支払い画面から戻った直後は、Stripeの反映を少し待つ */
async function paid() {
  show('paying');
  for (let i = 0; i < 8 && !S.member; i++) { await sleep(2500); await call('state').catch(() => {}); }
  if (S.member) { V.fresh = true; return show('home'); }
  show('conf');
  say('お支払いを確認できませんでした。お支払い済みの場合は、少し待ってから画面を開き直してください。');
}

async function load() {
  await call('state');
  const from = new URLSearchParams(location.search).get('from');
  history.replaceState(null, '', location.pathname);
  if (S.member) { V.fresh = from === 'pay'; return S.booking?.state === '確保中' ? wait() : show('home'); }
  if (from === 'pay') return paid();
  show('plan');
}

// 閉じずに置いてあった画面を開き直したとき、番号や空きを新しくする
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || V.screen !== 'home') return;
  await call('state').catch(() => {});
  if (V.screen === 'home') show(S.member ? 'home' : 'plan');
});

(async () => {
  try {
    await liff.init({ liffId: PAO.liffId, withLoginOnExternalBrowser: true });
    await load();
  } catch (e) { console.error(e); fatal(e.message || '画面を開けませんでした。もう一度お試しください。'); }
})();

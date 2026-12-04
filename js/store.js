/* =====================================================================
   Хранилище: всё состояние приложения — один объект в localStorage.
   • Если localStorage недоступен (приватный режим, запрет сайта) —
     работаем в памяти и честно предупреждаем, что данные не сохранятся.
   • Если сохранённые данные испорчены — откладываем копию и начинаем заново.
   • Если память переполнена — чистим старые планы и пробуем ещё раз.
   • Экспорт/импорт — обычный JSON-файл.
   ===================================================================== */

import { CONFIG, DEFAULT_DATA } from './config.js';
import { addDays, clone, todayKey } from './util.js';

/** Темы из DEFAULT_DATA: строка — примерная тема, объект — настоящая тема с курса. */
export function defaultTopics(onlySubject = null) {
  return clone(DEFAULT_DATA.topics)
    .filter(([subject]) => !onlySubject || subject === onlySubject)
    .flatMap(([subject, list]) => list.map((t, i) => (typeof t === 'string'
      ? { id: `${subject}-${i + 1}`, subject, name: t, status: 'new', note: '', example: true }
      : { subject, status: 'new', note: '', example: false, ...t })));
}

/** Состояние «с нуля» — данные из опроса. */
export function defaultState() {
  const d = clone(DEFAULT_DATA);
  return {
    app: 'ramki',
    version: CONFIG.dataVersion,
    createdAt: Date.now(),
    settings: d.settings,
    week: d.week,
    subjects: d.subjects,
    classes: d.classes,
    events: d.events,
    topics: defaultTopics(),
    dayOverrides: d.dayOverrides || {}, // 'дата' → правки дня: wake, leave, classStart, classEnd, home, sleep, morningStudy, noClasses, study, noGame, energy, hot (id события или список id по важности)
    plans: {},        // 'дата' → сохранённый план дня (только сегодня и прошлые дни)
    done: {},         // 'дата' → { blockId: { status: 'done'|'skipped', min, itemKey, type, at } }
    progress: {},     // 'eventId:light|heavy', 'c:subject:kind' (догоняю), 'm:subject:monday:kind' → сделано минут
    practice: {},     // taskId → { seen, correct, wrong, streak, due, lastAt, lastOk }
    topicHist: {},    // topicId → последние ответы [{ at, ok }]
    cardStats: {},    // cardId → { box, due, seen, wrong }
    decks: [],        // колоды пользователя: { id, name, subject, topicId, cards: [{ id, q, a }] }
    customTasks: [],  // задания, добавленные текстом в приложении
    attendance: {},   // 'дата|classId' → 'present' | 'absent'
    focus: {},        // 'дата' → минут фокуса
    checkins: {},     // 'дата' → { morning: {...}, evening: {...} }
    bestStreak: 0,
    timer: null,      // таймер фокуса, чтобы пережить перезагрузку
  };
}

/** Дополнить старые/импортированные данные недостающими полями. */
export function migrate(raw) {
  const base = defaultState();
  const st = { ...base, ...raw };
  st.settings = { ...base.settings, ...(raw.settings || {}) };
  st.settings.quiet = { ...base.settings.quiet, ...(raw.settings?.quiet || {}) };
  for (const k of ['dayOverrides', 'plans', 'done', 'progress', 'practice', 'topicHist', 'cardStats', 'attendance', 'focus', 'checkins']) {
    if (!st[k] || typeof st[k] !== 'object' || Array.isArray(st[k])) st[k] = {};
  }
  for (const k of ['subjects', 'classes', 'events', 'topics', 'decks', 'customTasks']) {
    if (!Array.isArray(st[k])) st[k] = base[k];
  }
  if (!st.week || typeof st.week !== 'object') st.week = base.week;
  const from = Number(raw.version) || 1;
  if (from < 2) upgradeTo2(st);
  if (from < 3) upgradeTo3(st);
  if (from < 4) upgradeTo4(st);
  if (from < 5) upgradeTo5(st);
  if (from < 6) upgradeTo6(st);
  if (from < 7) upgradeTo7(st);
  if (from < 9) upgradeTo9(st);
  if (from < 10) upgradeTo10(st);
  if (from < 11) upgradeTo11(st);
  if (from < 13) upgradeTo13(st);
  if (from < 14) upgradeTo14(st);
  if (from < 15) upgradeTo15(st);
  if (from < 16) upgradeTo16(st);
  if (from < 17) upgradeTo17(st);
  if (from < 18) upgradeTo18(st);
  if (from < 19) upgradeTo19(st);
  if (from < 20) upgradeTo20(st);
  if (from < 21) upgradeTo21(st);
  if (from < 22) upgradeTo22(st);
  if (from < 23) upgradeTo23(st);
  if (from < 24) upgradeTo24(st);
  if (from < 25) upgradeTo25(st);
  if (from < 26) upgradeTo26(st);
  if (from < 27) upgradeTo27(st);
  if (from < 28) upgradeTo28(st);
  st.version = CONFIG.dataVersion;
  st.app = 'ramki';
  return st;
}

/**
 * Версия 2 (17.10): отставание по предметам, темы истории по докладам, воскресенье — линал.
 * Дописываем только то, чего у пользователя ещё нет: его правки и отметки не трогаем.
 */
function upgradeTo2(st) {
  const d = DEFAULT_DATA;
  for (const ds of d.subjects) {
    const s = st.subjects.find((x) => x.id === ds.id);
    if (!s) continue;
    for (const k of ['behindDays', 'behindSince', 'catchUpWeeks', 'catchUpMin', 'catchUpLight', 'catchUpByTopic', 'noStudy']) {
      if (s[k] === undefined && ds[k] !== undefined) s[k] = ds[k];
    }
    if (ds.id === 'hist') {
      if (Number(s.level) === 2) s.level = ds.level; // «вообще не учил» — уровень 1
      if (!s.note) s.note = ds.note;
    }
  }
  // История: примерные темы → темы докладов. Если примерные темы уже правили — новые просто добавляем.
  const untouched = (t) => t.example && t.status === 'new' && !t.note;
  const histNow = st.topics.filter((t) => t.subject === 'hist');
  if (histNow.every(untouched)) st.topics = st.topics.filter((t) => t.subject !== 'hist');
  const have = new Set(st.topics.map((t) => t.id));
  st.topics.push(...defaultTopics('hist').filter((t) => !have.has(t.id)));
  // КР по линалу подтверждена, готовимся с воскресенья.
  const kr = st.events.find((e) => e.id === 'ev-linal-kr');
  const krNew = d.events.find((e) => e.id === 'ev-linal-kr');
  if (kr && kr.prepFrom === undefined) {
    kr.prepFrom = krNew.prepFrom;
    kr.confirmed = true;
    if (!kr.note || kr.note.startsWith('Точно не известно')) kr.note = krNew.note;
  }
  for (const [day, ov] of Object.entries(d.dayOverrides || {})) {
    st.dayOverrides[day] = { ...ov, ...(st.dayOverrides[day] || {}) };
  }
  st.settings.updateSeen = 1; // показать заметку «что нового»
}

/** Версия 3 (17.10): сессия — в конце декабря, а не 1 декабря. Если дату уже правили руками — не трогаем. */
function upgradeTo3(st) {
  const d = DEFAULT_DATA;
  const ev = st.events.find((e) => e.id === 'ev-session');
  const evNew = d.events.find((e) => e.id === 'ev-session');
  if (ev && ev.date === '2026-12-01' && !ev.confirmed) {
    ev.date = evNew.date;
    ev.title = evNew.title;
    ev.note = evNew.note;
  }
  if (st.settings.sessionStart === '2026-12-01' && st.settings.sessionApprox !== false) st.settings.sessionStart = d.settings.sessionStart;
}

/** Добавить события из DEFAULT_DATA, если такого ещё нет (тот же id или тот же предмет, тип и дата). */
function addDefaultEvents(st, ids) {
  for (const id of ids) {
    const fresh = DEFAULT_DATA.events.find((e) => e.id === id);
    const has = st.events.some((e) => e.id === fresh.id || (e.subject === fresh.subject && e.type === fresh.type && e.date === fresh.date));
    if (!has) st.events.push(clone(fresh));
  }
}

/** Версия 28 (28.11): 9.12 защита домашки по физике и пересказ двух текстов по немецкому (со слов). */
function upgradeTo28(st) {
  addDefaultEvents(st, ['ev-phys-defense', 'ev-de-retell']);
}

/** Версия 27 (19.11): КР №2 по матану перенесли с 26.11 на 3.12. Если дату правили сами — не трогаем. */
function upgradeTo27(st) {
  const ev = st.events.find((e) => e.id === 'ev-matan-kr-3');
  const fresh = DEFAULT_DATA.events.find((e) => e.id === 'ev-matan-kr-3');
  if (ev && ev.date === '2026-11-26') { ev.date = fresh.date; ev.note = fresh.note; }
}

/** Версия 26 (18.11): КР по немецкому 2.12 (со слов). */
function upgradeTo26(st) {
  addDefaultEvents(st, ['ev-de-kr']);
}

/** Версия 25 (18.11): расписание физики с доски: КР по МКТ и термодинамике 16.12, подведение итогов 21.12. */
function upgradeTo25(st) {
  addDefaultEvents(st, ['ev-phys-kr-2', 'ev-phys-itogi']);
}

/** Версия 24 (15.11): КР №2 по матану (производные) в четверг 26.11 (со слов). */
function upgradeTo24(st) {
  addDefaultEvents(st, ['ev-matan-kr-3']);
}

/** Версия 23 (11.11): КР по линалу 23.11 и по матлогике ≈3.12 (со слов). */
function upgradeTo23(st) {
  addDefaultEvents(st, ['ev-linal-kr-2', 'ev-matlog-kr-3']);
}

/** Версия 22 (2.11): КР по физике перенесена со среды 4.11 (праздник) на 11.11; дни «только подготовка» на пн–вт больше не нужны.
 *  Дату и дни, которые правили сами, не трогаем. */
function upgradeTo22(st) {
  const ev = st.events.find((e) => e.id === 'ev-phys-kr');
  const fresh = DEFAULT_DATA.events.find((e) => e.id === 'ev-phys-kr');
  if (ev && ev.date === '2026-11-04') { ev.date = fresh.date; ev.note = fresh.note; }
  for (const k of ['2026-11-02', '2026-11-03']) {
    const o = st.dayOverrides?.[k];
    if (o && Object.keys(o).length === 1 && o.onlyPrep === true) delete st.dayOverrides[k];
  }
}

/** Версия 21 (1.11): 4 ноября — праздник, пар нет. Если день правили сами — не трогаем. */
function upgradeTo21(st) {
  st.dayOverrides = st.dayOverrides || {};
  if (!st.dayOverrides['2026-11-04']) st.dayOverrides['2026-11-04'] = clone(DEFAULT_DATA.dayOverrides['2026-11-04']);
}

/** Версия 20 (1.11): в КР по физике — диктант по формулам и 5 задач (со слов). Свой формат не трогаем. */
function upgradeTo20(st) {
  const ev = st.events.find((e) => e.id === 'ev-phys-kr');
  if (ev && (!ev.format || ev.format === 'диктант по формулам механики + задачи')) ev.format = DEFAULT_DATA.events.find((e) => e.id === 'ev-phys-kr').format;
}

/** Версия 19 (1.11): подготовка к КР по физике идёт с динамики, кинематика — последней (повторение). Только если темы КР не правили. */
function upgradeTo19(st) {
  const ev = st.events.find((e) => e.id === 'ev-phys-kr');
  const old = ['phys-1', 'phys-2', 'phys-3', 'phys-4', 'phys-6'];
  if (ev && Array.isArray(ev.topics) && ev.topics.length === old.length && ev.topics.every((id, i) => id === old[i])) {
    ev.topics = clone(DEFAULT_DATA.events.find((e) => e.id === 'ev-phys-kr').topics);
  }
}

/** Версия 18 (1.11): физика по листу «Механика. Итоговые формулы» — темы динамики стали настоящими, добавлена тема про вращение,
 *  в КР по физике отмечены темы (если сам не отмечал). */
function upgradeTo18(st) {
  for (const id of ['phys-2', 'phys-3', 'phys-4']) {
    const t = st.topics.find((x) => x.id === id);
    const fresh = defaultTopics('phys').find((x) => x.id === id);
    if (t && fresh && t.example && t.name === fresh.name) t.example = false;
  }
  if (!st.topics.some((x) => x.id === 'phys-6')) {
    const add = defaultTopics('phys').find((x) => x.id === 'phys-6');
    const at = st.topics.findIndex((x) => x.id === 'phys-4');
    st.topics.splice(at < 0 ? st.topics.length : at + 1, 0, add);
  }
  const ev = st.events.find((e) => e.id === 'ev-phys-kr');
  if (ev && !(Array.isArray(ev.topics) && ev.topics.length)) {
    ev.topics = clone(DEFAULT_DATA.events.find((e) => e.id === 'ev-phys-kr').topics);
    if (!ev.format) ev.format = DEFAULT_DATA.events.find((e) => e.id === 'ev-phys-kr').format;
  }
}

/** Версия 17 (1.11): контрольная по физике в среду 4.11 (со слов). */
function upgradeTo17(st) {
  addDefaultEvents(st, ['ev-phys-kr']);
  st.dayOverrides = st.dayOverrides || {};
  for (const k of ['2026-11-02', '2026-11-03']) if (!st.dayOverrides[k]) st.dayOverrides[k] = { onlyPrep: true }; // позже, в v22, их уберёт перенос КР
}

/** Версия 16 (27.10): контрольная по информатике в пятницу 30.10 (со слов); дорога в универ в этот день — учебная,
 *  если день ещё не правили сами. */
function upgradeTo16(st) {
  addDefaultEvents(st, ['ev-inf-kr-2']);
  st.dayOverrides = st.dayOverrides || {};
  if (!st.dayOverrides['2026-10-30']) st.dayOverrides['2026-10-30'] = clone(DEFAULT_DATA.dayOverrides['2026-10-30']);
}

/** Версия 15 (26.10): контрольные по матлогике и матану в четверг 29.10 (со слов). */
function upgradeTo15(st) {
  addDefaultEvents(st, ['ev-matlog-kr-2', 'ev-matan-kr-2']);
}

/** Версия 14 (25.10): сессия в начале января, а не 22 декабря. Если дату поправили сами — не трогаем. */
function upgradeTo14(st) {
  const d = DEFAULT_DATA;
  const ev = st.events.find((e) => e.id === 'ev-session');
  const evNew = d.events.find((e) => e.id === 'ev-session');
  if (ev && ev.date === '2026-12-22' && !ev.confirmed) {
    ev.date = evNew.date;
    ev.title = evNew.title;
  }
  if (st.settings.sessionStart === '2026-12-22' && st.settings.sessionApprox !== false) st.settings.sessionStart = d.settings.sessionStart;
}

/** Версия 4 (17.10): историю растянули с 6 до 8 недель — сессия в конце декабря. Если срок меняли сами — не трогаем. */
function upgradeTo4(st) {
  const hist = st.subjects.find((s) => s.id === 'hist');
  const dh = DEFAULT_DATA.subjects.find((s) => s.id === 'hist');
  if (hist?.catchUpByTopic && Number(hist.catchUpWeeks) === 6 && Number(hist.catchUpMin) === Number(dh.catchUpMin)) hist.catchUpWeeks = dh.catchUpWeeks;
}

/** Версия 5 (17.10): к лабам не готовятся — дома доделывают прошлую (расчёты и контрольные вопросы). Свои заметки не трогаем. */
const OLD_LAB_NOTES = {
  'ev-phys-lab1': 'Допуск и подготовка — уточнить.',
  'ev-phys-lab2': 'Каждые 4 недели после 20 октября.',
  'ev-phys-lab3': '',
  'ev-phys-lab4': '',
};

function upgradeTo5(st) {
  for (const fresh of DEFAULT_DATA.events.filter((e) => e.type === 'lab')) {
    const ev = st.events.find((e) => e.id === fresh.id);
    if (ev && (ev.note || '') === (OLD_LAB_NOTES[ev.id] ?? '')) ev.note = fresh.note;
  }
}

/** Версия 6 (17.10): контрольная по информатике в пятницу 23.10. Если такое событие уже есть (добавил сам) — не дублируем. */
function upgradeTo6(st) {
  const fresh = DEFAULT_DATA.events.find((e) => e.id === 'ev-inf-kr');
  const has = st.events.some((e) => e.id === fresh.id || (e.subject === fresh.subject && e.type === fresh.type && e.date === fresh.date));
  if (!has) st.events.push(clone(fresh));
}

/** Версия 7 (17.10): воскресенье 18.10 — до обеда информатика (КР в пятницу), после — линал. Если день правили руками — не трогаем. */
function upgradeTo7(st) {
  const ov = st.dayOverrides['2026-10-18'];
  const fresh = DEFAULT_DATA.dayOverrides['2026-10-18'];
  if (ov && ov.study === true && Number(ov.studyMin) === 180 && ov.hot === 'ev-linal-kr') {
    st.dayOverrides['2026-10-18'] = { ...ov, studyMin: fresh.studyMin, hot: [...fresh.hot] };
  }
}

/** Версия 9 (18.10): «Кинематика» — настоящая тема курса (практики 2–3, игра «Кинематика на зачёт»), а не примерная. */
function upgradeTo9(st) {
  const t = st.topics.find((x) => x.id === 'phys-1');
  if (t && t.example && t.name === 'Кинематика') t.example = false;
}

/**
 * Примерные темы предмета → темы по практикам. Нетронутые примерные темы убираем, свои — оставляем рядом.
 * Ссылки на убранные темы (события, свои задания, колоды) переводим по map: старая тема → новая (или null).
 */
function replaceExampleTopics(st, subject, map) {
  const untouched = (t) => t.example && t.status === 'new' && !t.note;
  const gone = new Set(st.topics.filter((t) => t.id in map && untouched(t)).map((t) => t.id));
  st.topics = st.topics.filter((t) => !gone.has(t.id));
  const have = new Set(st.topics.map((t) => t.id));
  const fresh = defaultTopics(subject).filter((t) => !have.has(t.id));
  const at = st.topics.findIndex((t) => t.subject === subject); // практики — в начало списка предмета
  st.topics.splice(at < 0 ? st.topics.length : at, 0, ...fresh);
  const remap = (id) => (gone.has(id) ? map[id] : id);
  for (const e of st.events) {
    if (Array.isArray(e.topics)) e.topics = [...new Set(e.topics.map(remap).filter(Boolean))];
  }
  for (const t of st.customTasks) if (gone.has(t.topic)) t.topic = map[t.topic];
  for (const d of st.decks) if (gone.has(d.topicId)) d.topicId = map[d.topicId];
  for (const id of gone) {
    const to = map[id];
    if (st.topicHist[id] && to && !st.topicHist[to]) st.topicHist[to] = st.topicHist[id];
    delete st.topicHist[id];
  }
}

/** Версия 10 (18.10): темы информатики — 8 практик курса вместо примерных. */
function upgradeTo10(st) {
  replaceExampleTopics(st, 'inf', { 'inf-1': 'inf-p4', 'inf-2': 'inf-p2', 'inf-3': null, 'inf-4': null });
}

/** Версия 11 (18.10): темы линала — 6 практик по тетради; КР 19.10 — по практикам 1–5, если темы ещё не отмечены. */
function upgradeTo11(st) {
  replaceExampleTopics(st, 'linal', { 'linal-1': 'linal-p1', 'linal-2': 'linal-p2', 'linal-3': 'linal-p3', 'linal-4': 'linal-p3', 'linal-5': 'linal-p6', 'linal-6': null });
  const kr = st.events.find((e) => e.id === 'ev-linal-kr');
  const fresh = DEFAULT_DATA.events.find((e) => e.id === 'ev-linal-kr');
  if (kr && !kr.done && !(kr.topics || []).length) kr.topics = [...fresh.topics];
}

/** Версия 13 (25.10): зал и по воскресеньям (утром). Если дни зала уже меняли сами — не трогаем. */
function upgradeTo13(st) {
  const d = st.settings.gymDays;
  if (Array.isArray(d) && d.length === 2 && d.includes(3) && d.includes(6)) st.settings.gymDays = [...DEFAULT_DATA.settings.gymDays];
}

export const store = {
  state: null,
  rev: 0,          // растёт при каждом изменении — для кэша расчётов
  storageOk: true,
  firstRun: false,
  migratedFrom: null, // данные обновились с этой версии при запуске
  lastError: null,
  listeners: new Set(),
};

function safeStorage() {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    const k = '__ramki_probe__';
    ls.setItem(k, '1');
    ls.removeItem(k);
    return ls;
  } catch {
    return null;
  }
}

export function loadState() {
  const ls = safeStorage();
  store.storageOk = !!ls;
  let st = null;
  if (ls) {
    let raw = null;
    try {
      raw = ls.getItem(CONFIG.storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        const v = Number(parsed.version) || 1;
        if (v < CONFIG.dataVersion) store.migratedFrom = v; // приложение пересоберёт сегодняшний план
        st = migrate(parsed);
      }
    } catch {
      try { ls.setItem(`${CONFIG.storageKey}.broken.${Date.now()}`, raw || ''); } catch { /* места нет — ничего страшного */ }
      store.lastError = 'Сохранённые данные оказались повреждены. Я начал с чистого листа, а старую копию отложил. Если есть файл копии — импортируй его в настройках.';
      st = null;
    }
  }
  store.firstRun = !st;
  store.state = st || defaultState();
  return store.state;
}

const isQuota = (e) => e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);

/** Удалить старые планы (больше 60 дней) и отметки (больше 400 дней). */
export function pruneOld(st, today = todayKey()) {
  const plansBefore = addDays(today, -60);
  const doneBefore = addDays(today, -400);
  for (const k of Object.keys(st.plans)) if (k < plansBefore) delete st.plans[k];
  for (const k of Object.keys(st.done)) if (k < doneBefore) delete st.done[k];
  for (const k of Object.keys(st.dayOverrides)) if (k < plansBefore) delete st.dayOverrides[k];
}

let saveTimer = null;

export function persistNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!store.storageOk) return false;
  const write = () => globalThis.localStorage.setItem(CONFIG.storageKey, JSON.stringify(store.state));
  try {
    write();
    return true;
  } catch (e) {
    if (isQuota(e)) {
      pruneOld(store.state);
      try {
        write();
        return true;
      } catch { /* ниже — сообщение */ }
    }
    store.lastError = 'Не получилось сохранить: память браузера заполнена. Сделай копию в настройках («Данные»), потом удали старые колоды или задания.';
    emit();
    return false;
  }
}

function emit() {
  for (const fn of store.listeners) {
    try { fn(store); } catch (e) { console.error(e); }
  }
}

/**
 * Изменить состояние: mutator получает state и правит его на месте.
 * silent — сохранить без перерисовки экрана (например, пока печатаешь конспект).
 */
export function commit(mutator, { silent = false } = {}) {
  mutator(store.state);
  store.rev += 1;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistNow, 250);
  if (!silent) emit();
}

export const onChange = (fn) => store.listeners.add(fn);

/* ---------- Экспорт / импорт ---------- */

export function exportPayload() {
  return { app: 'ramki', version: CONFIG.dataVersion, exportedAt: new Date().toISOString(), state: store.state };
}

/** Проверить файл копии. Бросает понятную ошибку, если что-то не так. */
export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error('Файл не читается как JSON. Возможно, это не копия «Рамок» или файл обрезан.');
  }
  const st = obj?.state ?? obj;
  if (!st || (obj.app && obj.app !== 'ramki')) throw new Error('Это не файл копии «Рамок».');
  if (!Array.isArray(st.subjects) || !Array.isArray(st.events) || typeof st.week !== 'object') {
    throw new Error('В файле не хватает разделов (предметы, события, режим недели). Нужен файл, сделанный кнопкой «Сохранить копию».');
  }
  return migrate(st);
}

export function replaceState(next) {
  store.state = next;
  store.rev += 1;
  persistNow();
  emit();
}

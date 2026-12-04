/* =====================================================================
   «Рамки» — точка входа: загрузка данных, маршруты, нижнее меню,
   обработка нажатий, офлайн-режим (service worker).
   ===================================================================== */

import { CONFIG } from './config.js';
import { commit, loadState, onChange, persistNow, store } from './store.js';
import { loadBank } from './bank.js';
import { loadTheory } from './theory.js';
import { seedModules, startedTopics } from './modules.js';
import { go, initNav, route, setRenderer } from './nav.js';
import { closeSheet, icon, sheetIsOpen } from './ui.js';
import { buildTodayPlan, catchUpWindow, streakInfo, subjectOf } from './planner.js';
import { daysBetween, esc, humanDate, minutesNow, plural } from './util.js';
import { blockActionHandlers, ensureTodayPlan, today } from './views/shared.js';
import { calendarActions, renderCalendar } from './views/calendar.js';
import { mountHome, renderFun, renderHome, renderProjects } from './views/home.js';
import { mountSpiral, renderSpiral } from './views/game.js';
import { eventActions } from './views/events.js';
import { dayActions, renderDay } from './views/day.js';
import { ensureTicker, paintTimer, renderBurning, renderToday, todayActions } from './views/today.js';
import {
  renderCards, renderDrill, renderImport, renderPractice, renderSubject, renderTopic, renderTopics, topicsActions, topicsInputs,
} from './views/topics.js';
import {
  applyLook, mountSettings, renderAttendance, renderClasses, renderSettings, renderSubjects, settingsActions,
} from './views/settings.js';

const ROUTES = {
  home: { tab: 'home', title: 'Главная', render: renderHome, mount: mountHome },
  fun: { tab: 'home', title: 'Развлечения', render: renderFun },
  spiral: { tab: 'home', title: 'Спираль', render: renderSpiral, mount: mountSpiral },
  projects: { tab: 'home', title: 'Проекты', render: renderProjects },
  calendar: { tab: 'calendar', title: 'Календарь', render: renderCalendar },
  day: { tab: 'calendar', title: 'День', render: renderDay, scrollToNow: true },
  burning: { tab: 'calendar', title: 'Горит', render: renderBurning },
  today: { tab: 'today', title: 'Сегодня', render: renderToday },
  topics: { tab: 'topics', title: 'Предметы', render: renderTopics },
  subject: { tab: 'topics', title: 'Предмет', render: renderSubject },
  topic: { tab: 'topics', title: 'Тема', render: renderTopic },
  practice: { tab: 'topics', title: 'Отработка', render: renderPractice },
  cards: { tab: 'topics', title: 'Карточки', render: renderCards },
  drill: { tab: 'topics', title: 'Карточки', render: renderDrill },
  import: { tab: 'topics', title: 'Добавить задания', render: renderImport },
  settings: { tab: 'settings', title: 'Настройки', render: renderSettings, mount: mountSettings },
  subjects: { tab: 'settings', title: 'Предметы', render: renderSubjects },
  classes: { tab: 'settings', title: 'Пары', render: renderClasses },
  attendance: { tab: 'settings', title: 'Посещаемость', render: renderAttendance },
};

const TABS = [
  ['home', 'Главная', 'home'],
  ['calendar', 'Календарь', 'calendar'],
  ['today', 'Сегодня', 'today'],
  ['topics', 'Предметы', 'topics'],
  ['settings', 'Настройки', 'settings'],
];

const actions = {
  go: (el) => go(el.dataset.to),
  'intro-dismiss': () => commit((st) => { st.settings.introSeen = true; }),
  'update-dismiss': () => commit((st) => { st.settings.updateSeen = CONFIG.noteVersion; }),
  ...blockActionHandlers, ...calendarActions, ...eventActions, ...dayActions,
  ...todayActions, ...topicsActions, ...settingsActions,
};
const inputs = { ...topicsInputs };

/* ---------- Отрисовка ---------- */

function renderStrip() {
  const st = store.state;
  const t = today();
  const s = streakInfo(st, t);
  const session = st.events.find((e) => e.type === 'session' && !e.done);
  const left = session ? daysBetween(t, session.date) : null;
  document.getElementById('strip').innerHTML = `<div class="strip-in">
    <span>Серия <b>${s.streak}</b></span>
    ${left != null && left >= 0 ? `<span>До сессии <b>${session.confirmed ? '' : '~'}${left}</b> ${plural(left, 'день', 'дня', 'дней')}</span>` : ''}
    <span>Сон ≥ <b>${String(st.settings.minSleepHours).replace('.', ',')} ч</b></span>
    <span id="strip-timer" hidden></span>
  </div>`;
}

function renderNav(tab) {
  document.getElementById('nav').innerHTML = `<div class="nav-in">${TABS.map(([id, label, ic]) => `
    <a href="#${id}" data-act="go" data-to="${id}" ${tab === id ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')}</div>`;
}

function updateNote() {
  const seen = Number(store.state.settings.updateSeen) || 0;
  const hist = subjectOf(store.state, 'hist');
  const parts = [];
  if (seen < 2) {
    parts.push('Учёл отставание: физика и информатика — около 8 дней (догоняем по ~4,5 ч за 3 недели), остальные предметы — 1–2 дня, история — с нуля, по темам докладов (~12,5 ч). Воскресенье 18.10 — подготовка к КР по линалу.');
  }
  if (seen < 3) {
    const until = hist ? ` до ${humanDate(catchUpWindow(hist, today()).until)}` : '';
    parts.push(`Сессия — в конце декабря (дата примерная, 22.12), поэтому историю растянул${until}: около 1,5 ч в неделю.`);
  }
  if (seen < 4) {
    parts.push('Лабы по физике: к допуску готовиться не нужно, в плане только доделать прошлую лабу — досчитать и ответить на контрольные вопросы (~1,5 ч). Время можно поправить в карточке события.');
  }
  if (seen < 5) {
    parts.push('Добавил контрольную по информатике в пятницу 23.10 (время — по первой паре, 16:20). Неделя очень плотная: что не влезает и что сократить — на экране «Горит».');
  }
  if (seen < 6) {
    parts.push('Воскресенье 18.10: до обеда — информатика (КР в пятницу), после обеда — линал. Учёбы около 4,5 ч с перерывами, вечер свободен.');
  }
  if (seen < 12) {
    parts.push('Добавил контрольные в четверг 29.10: матлогика (14:20) и матан (18:00). Время поставил по парам этого дня, тем и формата не знаю — поправь в карточке события. Подготовка уже в плане, что не влезает — на экране «Горит».');
  }
  if (seen < 13) {
    parts.push('Добавил контрольную по информатике в пятницу 30.10 — время по первой паре, 16:20 (если КР на второй — поправь на 18:00). Сначала план готовит к четвергу, информатика — в четверг вечером в электричке и в пятницу по дороге в универ (ты встаёшь в 12:10, досыпать не нужно; выключается в «Править день»). Отметь в карточке, какие практики входят, — подготовка пойдёт по ним, в блоках будут «Теория →» и «Игра →».');
  }
  if (seen < 14) {
    parts.push('Добавил контрольную по физике в среду 4.11 — время по паре физики, 9:00. В понедельник и вторник — только подготовка к ней, без догоняния других предметов (выключается в «Править день»). Темы и формат не знаю — отметь в карточке события, что входит, и в блоках появятся «Теория →» и «Игра →» («Кинематика на зачёт»).');
  }
  if (seen < 15) {
    parts.push('Физика: записал твои «Итоговые формулы» по механике — 50 карточек для диктанта (кинематика, законы Ньютона, энергия, законы сохранения, вращение), у каждой темы шпаргалка. В КР по физике отметил эти темы. Заходи в «Физика» → «Карточки»: сначала напиши формулу на бумаге, потом открой ответ.');
  }
  if (seen < 16) {
    parts.push('КР по физике: подготовка теперь идёт с новых тем — динамика, энергия, законы сохранения, вращение; кинематика (её ты уже учил) — последней, на повторение.');
  }
  if (seen < 17) {
    parts.push('Добавил твой задачник по механике (темы 1–8): 79 задач с проверкой ответа и разбором + 7 задач «реши и сверь» там, где ответ — формула. Они разложены по темам физики: «Темы» → Физика → тема → «Отработка» (задачи) и «Карточки» (формулы). Звёздочки из задачника сохранены в источнике задачи.');
  }
  if (seen < 18) {
    parts.push('4 ноября — праздник, пар нет: отметил день как выходной. КР по физике в приложении пока стоит на 4.11 — как узнаешь настоящую дату, поменяй её в карточке события, и план пересоберётся.');
  }
  if (seen < 19) {
    parts.push('КР по физике перенёс со среды 4.11 (праздник) на среду 11.11. В пн–вт «только подготовка» убрал — времени теперь хватает: примерно по часу в день, диктант и задачи по разделам идут по плану.');
  }
  if (seen < 20) {
    parts.push('Добавил две контрольные: линал — понедельник 23.11, матлогика — примерно через 3 недели (поставил на четверг 3.12). Время и дату матлогики поправь в карточке, когда узнаешь точно.');
  }
  if (seen < 21) {
    parts.push('Добавил КР №2 по матану (производные) — четверг 26.11, время по практике. Если день или время другие, поправь в карточке.');
  }
  if (seen < 22) {
    parts.push('Добавил расписание физики с доски: практики 18.11 МКТ, 25.11 газовые законы, 02.12 первое начало, 09.12 КПД и работа; КР 16.12 и подведение итогов 21.12.');
  }
  if (seen < 23) {
    parts.push('Добавил КР по немецкому — среда 2.12, время по паре. Нужно уточнить, до какого места учить текст и что за карточка по 4-му номеру.');
  }
  if (seen < 24) {
    parts.push('КР №2 по матану перенесли на неделю: теперь четверг 3.12 (время по практике). В тот же день примерно матлогика — когда узнаешь точную дату, поправь.');
  }
  if (seen < 25) {
    parts.push('Добавил на среду 9.12 два события: защита домашки по физике и пересказ двух текстов по немецкому. Время и что именно проверяют, поправь в карточке, когда узнаешь.');
  }
  const fresh = [];
  if (seen < 7) {
    fresh.push('В «Темах» у каждого предмета своя страница: темы, теория (кратко или подробно) и игры. Физика → «Кинематика на зачёт» — твоя игра уже здесь, прогресс перенесён: 25 звёзд, дальше 12-й уровень. В карточке контрольной можно отметить темы — подготовка пойдёт по ним, а в плане появится «Теория →».');
  }
  if (seen < 8) {
    fresh.push('Информатика: вместо примерных тем — твои 8 практик, у каждой теория и номера задач по уровням. Игра «Бит за битом» — там же, прогресс перенесён. Отметь в карточке КР в пятницу, какие практики в неё входят.');
  }
  if (seen < 11) {
    fresh.push('Добавил зал: среда и суббота сразу после пар, воскресенье — утром после завтрака. Дорога плюс тренировка около 2,5 ч, ужин и учёба — после. Дни меняются в «Настройках → Игра и привычки»; в день с коротким вечером зала не будет — сон важнее.');
  }
  if (seen < 9) {
    fresh.push('Линал: темы — твои 6 практик по тетради, у каждой теория на твоих примерах, задачи с проверкой и карточки. В теории помечены места, где в тетради ошибка — посмотри до КР. КР завтра идёт по практикам 1–5.');
  }
  const hub = fresh.join(' ');
  return `<div class="note">${parts.length ? `<span><b>Обновление плана.</b> ${parts.join(' ')} Поправить — «Настройки → Предметы».</span>` : ''}
    ${hub ? `<span><b>Новое.</b> ${hub}</span>` : ''}
    <div class="row" style="gap:4px">${hub ? '<button class="btn quiet small" type="button" data-act="go" data-to="topics">К предметам →</button>' : ''}<button class="btn quiet small" type="button" data-act="update-dismiss">Понятно</button></div></div>`;
}

function introNote() {
  const s = store.state.settings;
  if ((Number(s.updateSeen) || 0) < CONFIG.noteVersion) return updateNote(); // что изменилось — важнее приветствия
  if (s.introSeen) return '';
  return `<div class="note"><b>Данные из опроса уже внутри:</b> режим недели, пары, предметы, дедлайны, отставание по предметам и темы истории по докладам. Мои предположения — отбой в чт и пт, подъём в вс, «иностранный = немецкий», дата сессии — поправь в «Настройках», если не так. Задания и карточки с пометкой «пример» — для старта.
    <button class="btn quiet small" type="button" data-act="intro-dismiss">Понятно</button></div>`;
}

let rendering = false;

function render() {
  if (rendering) return;
  rendering = true;
  const view = document.getElementById('view');
  try {
    ensureTodayPlan();
    if (!ROUTES[route.name]) {
      route.name = 'calendar';
      route.params = [];
    }
    const def = ROUTES[route.name];
    view.dataset.route = route.name;
    view.innerHTML = (['home', 'calendar', 'today'].includes(route.name) ? introNote() : '') + def.render(route.params || []);
    renderStrip();
    renderNav(def.tab);
    document.title = `${def.title} · ${CONFIG.appName}`;
    if (route.changed) {
      route.changed = false;
      window.scrollTo(0, 0);
      def.mount?.(route.params);
      if (def.scrollToNow) document.getElementById('tl-now')?.scrollIntoView({ block: 'center' });
    }
    paintTimer();
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="note danger">Экран не отрисовался: ${esc(e.message)}. Данные целы.
      <button class="btn small" type="button" data-act="go" data-to="calendar">На главный</button></div>`;
  } finally {
    rendering = false;
  }
}

// Не перерисовывать, пока человек печатает в поле на экране — дождаться, пока уберёт фокус.
let pending = false;
let raf = 0;
const typing = () => {
  const a = document.activeElement;
  return !!a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !!a.closest('#view');
};
function scheduleRender() {
  if (typing()) {
    pending = true;
    return;
  }
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    render();
  });
}
document.addEventListener('focusout', () => {
  if (!pending) return;
  pending = false;
  setTimeout(scheduleRender, 0);
});

/* ---------- Нажатия ---------- */

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  if (el.dataset.act === 'go' && sheetIsOpen()) closeSheet(true);
  fn(el, e);
});
document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-submit]');
  if (!f) return;
  e.preventDefault();
  actions[f.dataset.submit]?.(f, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (el) inputs[el.dataset.input]?.(el, e);
});

/* ---------- Запуск ---------- */

function registerServiceWorker() {
  if (globalThis.__RAMKI_PREVIEW__ || !('serviceWorker' in navigator)) return;
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (location.protocol !== 'https:' && !local) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => { /* без офлайна — тоже работает */ });
  // Новая версия встала в кэш — один раз перезапустить экран, чтобы не приходилось закрывать приложение дважды.
  // Если человек печатает или открыта шторка — не трогаем: новая версия подхватится при следующем запуске.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || typing() || sheetIsOpen()) return;
    try {
      if (sessionStorage.getItem('ramki.reloaded')) return;
      sessionStorage.setItem('ramki.reloaded', '1');
    } catch { return; }
    persistNow();
    location.reload();
  });
}

function start() {
  loadState();
  if (store.migratedFrom) {
    // данные обновились — пересобрать остаток сегодняшнего плана (отметки и прошедшие блоки остаются)
    const t = today();
    if (store.state.plans[t]) commit((st) => { st.plans[t] = buildTodayPlan(st, t, minutesNow()); }, { silent: true });
  }
  applyLook();
  document.documentElement.classList.add('motion');
  initNav('home');
  setRenderer(render);
  onChange(scheduleRender);
  render();
  loadBank().then(scheduleRender);
  loadTheory().then(scheduleRender);
  seedModules().then(() => {
    // игру по теме уже начали — тема «учу», а не «не начал»
    const ids = startedTopics(store.state);
    if (ids.length) commit((st) => { for (const t of st.topics) if (ids.includes(t.id)) t.status = 'learning'; });
    else scheduleRender();
  });
  ensureTicker();
  registerServiceWorker();

  // Раз в 5 минут обновить «сейчас» на ленте; после полуночи — новый день.
  let lastTick = `${today()}|${Math.floor(minutesNow() / 5)}`;
  setInterval(() => {
    const k = `${today()}|${Math.floor(minutesNow() / 5)}`;
    if (k === lastTick || sheetIsOpen() || typing()) return;
    lastTick = k;
    if (['calendar', 'day', 'today', 'burning'].includes(route.name)) scheduleRender();
  }, 30000);

  window.addEventListener('pagehide', persistNow);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) persistNow();
    else {
      scheduleRender();
      paintTimer();
    }
  });
}

start();

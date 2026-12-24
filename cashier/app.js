/*
 * الواجهة. الحسابات كلها في core.js، والملف ده بيعرضها وبس.
 *
 * Data reaches the page only through textContent and attributes (see `h`), never as HTML.
 */
(function () {
  'use strict';

  const Core = window.Core;
  const shopName = () => state.settings.shop || 'ماركت الناصية';
  const embedded = window.self !== window.top;
  const phone = window.matchMedia('(max-width: 899px)');
  const $ = (id) => document.getElementById(id);

  /* ==================== Element helpers ==================== */

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [name, value] of Object.entries(attrs || {})) {
      if (value === null || value === undefined || value === false) continue;
      if (name === 'on') for (const [event, handler] of Object.entries(value)) el.addEventListener(event, handler);
      else el.setAttribute(name, value === true ? '' : String(value));
    }
    el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
    return el;
  }

  function svg(tag, attrs, ...children) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [name, value] of Object.entries(attrs || {})) el.setAttribute(name, String(value));
    el.append(...children);
    return el;
  }

  const icon = (name) => svg('svg', { class: 'icon', 'aria-hidden': 'true' }, svg('use', { href: '#i-' + name }));
  const number = (value) => h('bdi', { dir: 'ltr' }, typeof value === 'number' ? value.toLocaleString('en-US') : value);
  const money = (piasters) => h('span', { class: 'money' }, number(Core.formatAmount(piasters)), h('span', { class: 'unit' }, ' ج.م'));
  const moneyText = (piasters) => `${piasters < 0 ? '\u200E' : ''}${Core.formatAmount(piasters)} ج.م`;

  function button(label, attrs, onClick, iconName) {
    return h('button', Object.assign({ type: 'button', class: 'btn' }, attrs, { on: { click: onClick } }), iconName && icon(iconName), h('span', {}, label));
  }

  function iconButton(name, label, onClick, attrs) {
    return h('button', Object.assign({ type: 'button', class: 'icon-btn', 'aria-label': label, title: label }, attrs, { on: { click: onClick } }), icon(name));
  }

  /** Arabic counted nouns: 1 صنف, 2 صنفين, 3-10 أصناف, 11+ صنف */
  function counted(n, one, two, few) {
    if (n === 1) return `${one} واحد`;
    if (n === 2) return two;
    const last = n % 100;
    return `${n.toLocaleString('en-US')} ${last >= 3 && last <= 10 ? few : one}`;
  }
  const countItems = (n) => (n === 0 ? 'مفيش أصناف' : counted(n, 'صنف', 'صنفين', 'أصناف'));
  const countDays = (n) => counted(n, 'يوم', 'يومين', 'أيام');
  const countUnits = (n) => (n === 1 ? 'قطعة واحدة' : counted(n, 'قطعة', 'قطعتين', 'قطع'));
  const countInvoices = (n) => (n === 0 ? 'مفيش فواتير' : n === 1 ? 'فاتورة واحدة' : counted(n, 'فاتورة', 'فاتورتين', 'فواتير'));

  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const WEEKDAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

  function dayText(day) {
    const today = Core.dayOf(Date.now());
    if (day === today) return 'النهارده';
    if (day === Core.addDays(today, -1)) return 'امبارح';
    const d = Core.dayDate(day);
    const year = day.slice(0, 4) === today.slice(0, 4) ? '' : ' ' + d.getFullYear();
    return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${year}`;
  }
  function fullDate(day) {
    const d = Core.dayDate(day);
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  }
  function timeText(ts) {
    const d = new Date(ts);
    return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'ص' : 'م'}`;
  }

  /** The calendar date and time of a record, for paper that leaves the shop. */
  const moment = (ts) => `${fullDate(Core.dayKey(ts))}، ${timeText(ts)}`;

  /* ==================== Form pieces ==================== */

  let fieldCount = 0;

  /** A labelled control with a hint and an error line. */
  function field(label, control, options) {
    const opts = options || {};
    const id = `f${(fieldCount += 1)}`;
    control.id = id;
    const error = h('p', { class: 'error', id: id + 'e', role: 'alert' });
    if (opts.hint) control.setAttribute('aria-describedby', id + 'h');
    const root = h('div', { class: 'field ' + (opts.class || '') },
      h('label', { for: id }, label),
      opts.suffix ? h('div', { class: 'with-suffix' }, control, h('span', { 'aria-hidden': 'true' }, opts.suffix)) : control,
      opts.hint && h('p', { class: 'hint', id: id + 'h' }, opts.hint),
      error);
    const setError = (message) => {
      error.textContent = message || '';
      if (message) {
        control.setAttribute('aria-invalid', 'true');
        control.setAttribute('aria-describedby', id + 'e');
      } else {
        control.removeAttribute('aria-invalid');
        if (opts.hint) control.setAttribute('aria-describedby', id + 'h');
        else control.removeAttribute('aria-describedby');
      }
    };
    control.addEventListener('input', () => setError(''));
    return { root, control, setError };
  }

  const input = (attrs) => h('input', Object.assign({ type: 'text', autocomplete: 'off' }, attrs));
  /** Entering a box that already holds a number selects it, so typing replaces it. */
  function numberBox(attrs) {
    const box = input(attrs);
    let entered = false;
    box.addEventListener('focus', () => { entered = true; box.select(); });
    box.addEventListener('click', () => { if (entered) box.select(); entered = false; });
    return box;
  }
  const moneyInput = (piasters, attrs) =>
    numberBox(Object.assign({ inputmode: 'decimal', class: 'num', maxlength: 16, value: piasters ? Core.plainAmount(piasters) : '' }, attrs));
  const qtyInput = (qty, attrs) => numberBox(Object.assign({ inputmode: 'numeric', class: 'num', maxlength: 7, value: qty === null || qty === undefined ? '' : qty }, attrs));
  const select = (options, value) =>
    h('select', {}, Object.entries(options).map(([key, label]) => h('option', { value: key, selected: key === value }, label)));

  let groupCount = 0;

  /** One choice out of a few, as real radio buttons. options: [[value, label]] */
  function choice(label, options, value, onChange, className) {
    const name = `g${(groupCount += 1)}`;
    const root = h('fieldset', { class: 'choice ' + (className || '') }, h('legend', { class: 'sr-only' }, label),
      options.map(([key, text]) => h('label', {},
        h('input', { type: 'radio', name, value: key, checked: key === value, on: { change: () => onChange(key) } }),
        h('span', {}, text))));
    return {
      root,
      get value() { return root.querySelector('input:checked').value; },
      set value(key) { for (const radio of root.querySelectorAll('input')) radio.checked = radio.value === key; }
    };
  }

  /** A visible title, and a line of help, over a control that has no label of its own. */
  const group = (label, control, hint) => h('div', { class: 'field group' }, h('p', { class: 'label', 'aria-hidden': 'true' }, label), control, hint && h('p', { class: 'hint' }, hint));

  /** Puts a refused operation's message on the field it belongs to, or on the form itself. */
  function showProblem(result, fields, general) {
    const target = fields[result.code];
    if (target) {
      target.setError(result.message);
      target.control.focus();
    } else general.textContent = result.message;
  }

  /* ==================== Dialogs and toasts ==================== */

  const dialogs = [];
  let dialogCount = 0;

  /** build(close) returns { body, footer }. The dialog traps focus and closes on Esc natively. */
  function openDialog(title, build, options) {
    const opts = options || {};
    const opener = document.activeElement;
    const id = `d${(dialogCount += 1)}`;
    const dialog = h('dialog', { class: 'dialog ' + (opts.class || ''), 'aria-labelledby': id });
    const close = () => dialog.close();
    const { body, footer } = build(close);
    dialog.append(
      h('div', { class: 'dialog-head' }, h('h2', { id }, title), iconButton('close', 'قفل', close)),
      h('div', { class: 'dialog-body' }, body));
    if (footer) dialog.append(h('div', { class: 'dialog-foot' }, footer));
    // The second press of a double click must not hit whatever just appeared under it.
    const openedAt = performance.now();
    if (opts.settle) dialog.addEventListener('click', (event) => {
      if (performance.now() - openedAt < 600) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (event) => { pressedOutside = event.target === dialog; });
    dialog.addEventListener('click', (event) => { if (pressedOutside && event.target === dialog) close(); });
    dialog.addEventListener('close', () => {
      dialogs.splice(dialogs.indexOf(dialog), 1);
      placeToasts();
      dialog.remove();
      releaseBack();
      if (opts.onClose) opts.onClose();
      if (!dialogs.length && !document.activeElement.closest('dialog, #screen, .rail')) {
        if (opener && opener.isConnected && opener !== document.body) opener.focus();
        else $('main').focus({ preventScroll: true });
      }
    });
    if (!toasts.querySelector('button')) toasts.replaceChildren(); // an old message must not cover the new window
    document.body.append(dialog);
    dialogs.push(dialog);
    dialog.showModal();
    placeToasts();
    holdBack();
    return close;
  }

  const closeDialogs = () => { for (const dialog of dialogs.slice().reverse()) dialog.close(); };

  // The phone's Back button closes what is open before it leaves the screen. An embedding page
  // owns its own history, so there Back only changes the screen.
  let backHeld = false;
  let releasing = false; // history.back() was asked for and has not landed yet
  function holdBack() {
    if (embedded || backHeld || releasing) return;
    window.history.pushState(null, '');
    backHeld = true;
  }
  function releaseBack() {
    // Wait a moment: one dialog often opens the next.
    setTimeout(() => {
      if (!backHeld || dialogs.length) return;
      backHeld = false;
      releasing = true;
      window.history.back();
    });
  }
  // A screen link pressed in that short gap waits, or the pending step back would undo it.
  function visit(hash) {
    const move = () => { window.location.hash = hash; };
    if (releasing || backHeld) window.addEventListener('popstate', () => setTimeout(move), { once: true });
    else move();
  }
  $('nav').addEventListener('click', (event) => {
    const link = event.target.closest('a');
    if (!link || !(releasing || backHeld)) return;
    event.preventDefault();
    visit(link.getAttribute('href'));
  });
  window.addEventListener('popstate', () => {
    if (releasing) {
      releasing = false;
      if (dialogs.length) holdBack();
      return;
    }
    if (!backHeld || !dialogs.length) return;
    backHeld = false;
    dialogs[dialogs.length - 1].close();
    if (dialogs.length) holdBack();
  });

  // An open dialog makes the rest of the page inert, so the toasts live inside the top one.
  const toasts = $('toasts');
  function placeToasts() {
    const top = dialogs[dialogs.length - 1];
    const host = top ? top.querySelector('.dialog-foot') || top : document.body;
    if (toasts.parentNode !== host) host.append(toasts);
  }

  function toast(message, action) {
    const item = h('div', { class: 'toast' }, h('span', {}, message));
    const remove = () => item.remove();
    if (action) item.append(h('button', { type: 'button', on: { click: () => { remove(); action.run(); } } }, action.label));
    // A moment later, so screen readers notice the change even if the region just moved.
    setTimeout(() => toasts.replaceChildren(item), 60);
    setTimeout(remove, action ? 9000 : 3500);
  }

  /** Buttons that hand a text over: WhatsApp and copy, with a box to copy by hand if both are blocked. */
  function sharing(text, name, phoneNumber) {
    const number = (phoneNumber || '').replace(/^0/, '20');
    const manual = h('textarea', { class: 'copy-text', readonly: true, rows: 6, 'aria-label': name, hidden: true });
    manual.value = text;
    const copy = async () => {
      let copied = false;
      try {
        await navigator.clipboard.writeText(text);
        copied = true;
      } catch (error) {
        manual.hidden = false;
        manual.select();
        try { copied = document.execCommand('copy'); } catch (ignored) { copied = false; }
        manual.hidden = copied;
      }
      toast(copied ? `اتنسخ ${name}.` : 'انسخ النص من الخانة اللي ظهرت.');
    };
    return {
      manual,
      buttons: [
        h('a', { class: 'btn', href: `https://wa.me/${number}?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('share'), h('span', {}, 'واتساب')),
        button('نسخ', {}, copy, 'copy')
      ]
    };
  }

  /* ==================== Small touches: sound and movement ==================== */

  const SOUND_KEY = 'z-pos:sound';
  let soundOn = true;
  try { soundOn = window.localStorage.getItem(SOUND_KEY) !== 'off'; } catch (error) { /* blocked: keep the default */ }
  let audio = null;
  /** The short beep of a cashier's scanner. notes: [[hertz, start, seconds]] */
  function beep(notes) {
    if (!soundOn || !window.AudioContext) return;
    try {
      audio = audio || new window.AudioContext();
      for (const [hertz, start, length] of notes) {
        const tone = audio.createOscillator();
        const volume = audio.createGain();
        const at = audio.currentTime + start;
        tone.frequency.value = hertz;
        volume.gain.setValueAtTime(0.05, at);
        volume.gain.exponentialRampToValueAtTime(0.0001, at + length);
        tone.connect(volume).connect(audio.destination);
        tone.start(at);
        tone.stop(at + length);
      }
    } catch (error) { /* no sound is not a problem */ }
  }

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  /** The product jumps from its shelf to the customer's bill. */
  function fly(from, to) {
    if (calm.matches || !from || !to || !from.animate) return;
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    if (!a.width || !b.width) return;
    const copy = h('span', { class: 'flying', 'aria-hidden': 'true' }, from.cloneNode(true));
    Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
    document.body.append(copy);
    const x = b.left + b.width / 2 - a.left - a.width / 2;
    const y = b.top + Math.min(b.height / 2, 60) - a.top - a.height / 2;
    copy.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${x * 0.45}px, ${y * 0.45 - 50}px) scale(.9)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${x}px, ${y}px) scale(.3)`, opacity: 0.3 }
    ], { duration: 420, easing: 'ease-in' }).onfinish = () => copy.remove();
  }

  /** A banknote in the colour people know it by. A sum made of several notes is drawn as a stack. */
  function banknote(piasters) {
    const pounds = piasters / 100;
    const note = [200, 100, 50, 20, 10, 5].find((n) => pounds % n === 0) || [200, 100, 50, 20, 10, 5].find((n) => pounds > n) || 5;
    return h('span', { class: `note-paper note-${note}` + (pounds > note ? ' bundle' : ''), 'aria-hidden': 'true' }, h('b', {}, Core.formatAmount(piasters)));
  }

  /* ==================== Saved data ==================== */

  const KEY = 'z-pos:v3';
  let state;
  let savedText = null;
  let canSave = true;
  let full = false;
  let almostFull = false;

  const today = () => Core.dayOf(Date.now());

  /** Picks up what another tab saved. Returns true when something changed. */
  function sync() {
    if (!canSave) return false;
    let text;
    try {
      text = window.localStorage.getItem(KEY);
    } catch (error) {
      canSave = false;
      return false;
    }
    if (text === null || text === savedText) return false;
    const loaded = Core.load(text);
    if (!loaded) return false;
    savedText = text;
    // Numbering that went backwards means a reset: whatever is open belongs to the old data.
    const wasReset = state && loaded.seq.movement < state.seq.movement;
    state = loaded;
    if (wasReset) { closeDialogs(); cartPanel.forget(); }
    return true;
  }

  function save(force) {
    try {
      // After a failed save another tab may have moved on; only a reset may write over it.
      if (!canSave && !force && window.localStorage.getItem(KEY) !== savedText) return;
      const text = JSON.stringify(state);
      window.localStorage.setItem(KEY, text);
      savedText = text;
      canSave = true;
      almostFull = text.length > 4200000; // browsers stop at about five million
    } catch (error) {
      full = error.name === 'QuotaExceededError';
      canSave = false; // Blocked or full: carry on in memory.
      showNotices();
    }
  }

  /** The only way data changes: re-read, run one Core operation, save, redraw. */
  function mutate(operation) {
    sync();
    const result = operation(state);
    if (result.ok) {
      state = Object.assign({}, result.state, { touched: true });
      save();
    }
    refresh();
    return result;
  }

  function setGuide(change) {
    sync();
    if (Object.keys(change).every((key) => state.guide[key] === change[key])) return;
    state = Object.assign({}, state, { guide: Object.assign({}, state.guide, change) });
    save();
    showNotices();
  }

  function reseed(guide) {
    state = Object.assign(window.Seed.build(Date.now()), guide ? { guide } : {});
    save(true);
  }

  /** Starting data nobody has touched is rebuilt every new day, so "today" is never empty. */
  function freshen() {
    if (!state) reseed();
    else if (!state.touched && state.seedDay !== today()) reseed(state.guide);
    else return false;
    return true;
  }

  window.addEventListener('storage', (event) => {
    if (event.key === KEY && sync()) refresh();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const changed = sync();
    if (freshen() || changed || shownDay !== today()) refresh();
  });
  // A screen left open into the next day must not keep calling yesterday "today".
  setInterval(() => { if (!document.hidden && shownDay !== today()) { freshen(); refresh(); } }, 30000);

  /* ==================== Tables ==================== */

  /**
   * A real table that CSS turns into cards on phones. The explicit roles keep it a table for
   * screen readers when its display changes.
   * columns: { label, class, cell(row), short (label on phones), hidden (label for screen readers only) }
   */
  function table(caption, columns, rows, className) {
    return h('table', { class: 'table ' + (className || ''), role: 'table' },
      h('caption', { class: 'sr-only' }, caption),
      h('thead', { role: 'rowgroup' }, h('tr', { role: 'row' },
        columns.map((c) => h('th', { role: 'columnheader', scope: 'col', class: c.class }, c.label || h('span', { class: 'sr-only' }, c.hidden))))),
      h('tbody', { role: 'rowgroup' }, rows.map((row) => h('tr', { role: 'row' },
        columns.map((c) => h('td', { role: 'cell', class: c.class, 'data-label': c.short || c.label || null }, c.cell(row)))))));
  }

  /** Every typed word must be in the name, in any order; four digits or more also search barcodes. */
  function matchesSearch(product, key) {
    const name = Core.searchKey(product.name);
    return key.split(' ').every((word) => name.includes(word)) || (key.length >= 4 && product.barcode.toLowerCase().includes(key));
  }

  const gone = (what) => toast(`${what} مبقاش موجود. البيانات اتغيرت من صفحة تانية.`);

  const empty = (title, text, action) => h('div', { class: 'empty' }, h('p', { class: 'empty-title' }, title), text && h('p', {}, text), action);

  /** Shows a long list a page at a time. draw(rows) returns the element. */
  function paged(rows, size, draw) {
    const root = h('div');
    let shown = size;
    const update = () => {
      root.replaceChildren(draw(rows.slice(0, shown)));
      if (shown < rows.length) {
        root.append(button(`اعرض كمان (باقي ${(rows.length - shown).toLocaleString('en-US')})`, { class: 'btn quiet more' }, () => {
          const from = shown;
          shown += size;
          update();
          const next = root.querySelectorAll('tbody tr')[from];
          const target = next && next.querySelector('button');
          if (target) target.focus({ preventScroll: true });
        }));
      }
    };
    update();
    return root;
  }

  // Drawings for the starting products (index.html). A product the visitor adds gets its section's icon.
  const PICTURES = {
    'أرز أبيض 1 كجم': 'rice', 'سكر أبيض 1 كجم': 'sugar', 'مكرونة قلم 400 جم': 'pasta', 'زيت طعام 800 مل': 'oil',
    'شاي ناعم 250 جم': 'tea', 'فول مدمس علبة 400 جم': 'foul', 'لبن كامل الدسم 1 لتر': 'milk', 'زبادي طبيعي 105 جم': 'yogurt',
    'جبنة بيضا 500 جم': 'cheese', 'جبنة رومي 250 جم': 'roumy', 'مياه معدنية 1.5 لتر': 'water', 'مشروب غازي 1 لتر': 'soda',
    'عصير مانجو 235 مل': 'juice', 'قهوة مطحونة 200 جم': 'coffee', 'بسكويت سادة': 'biscuit', 'بطاطس مقرمشة عائلي': 'chips',
    'شوكولاتة باللبن 45 جم': 'choco', 'حلاوة طحينية 500 جم': 'halawa', 'عيش توست أبيض': 'toast', 'عيش فينو 5 قطع': 'fino',
    'كرواسون جبنة': 'croissant', 'مسحوق غسيل 1 كجم': 'powder', 'سائل أطباق 675 مل': 'dish', 'مناديل ورق 500 منديل': 'tissue'
  };
  const picture = (product) => (Object.prototype.hasOwnProperty.call(PICTURES, product.name)
    ? svg('svg', { class: 'art', 'aria-hidden': 'true' }, svg('use', { href: '#p-' + PICTURES[product.name] }))
    : icon(product.category));
  const swatch = (product) => h('span', { class: 'swatch' }, picture(product));

  const STATUS = { ok: ['متوفر', 'check'], low: ['قرب يخلص', 'low'], out: ['خلص', 'out'] };
  function statusTag(product) {
    const status = Core.stockStatus(product);
    return h('span', { class: `tag tag-${status}` }, icon(STATUS[status][1]), STATUS[status][0]);
  }

  /* ==================== Role and navigation ==================== */

  const SCREENS = {
    pos: { label: 'بيع', title: 'البيع', render: posScreen },
    stock: { label: 'البضاعة', title: 'البضاعة', render: stockScreen },
    customers: { label: 'الحسابات', title: 'حسابات الزباين', render: customersScreen },
    dashboard: { label: 'المكسب', title: 'المكسب', render: dashboardScreen, ownerOnly: true },
    // On phones these two live behind «المزيد».
    invoices: { label: 'الفواتير', title: 'الفواتير', render: invoicesScreen, second: true },
    expenses: { label: 'المصاريف', title: 'المصاريف', render: expensesScreen, ownerOnly: true, second: true }
  };

  let role = 'owner';
  let current = null;
  let redraw = () => {};
  let shownDay = null;
  const isOwner = () => role === 'owner';

  function drawShop() {
    $('shop-name').textContent = shopName();
    document.title = `${SCREENS[current].title} | ${shopName()}`;
  }

  function drawNav() {
    $('nav').replaceChildren(...Object.entries(SCREENS)
      .filter(([, screen]) => isOwner() || !screen.ownerOnly)
      .map(([key, screen]) => h('a', { href: '#' + key, class: screen.second ? 'second' : null, 'aria-current': key === current ? 'page' : null }, icon(key), h('span', {}, screen.label))),
    h('button', { type: 'button', class: 'nav-more', 'aria-haspopup': 'dialog', 'aria-current': SCREENS[current].second ? 'page' : null, on: { click: openMenu } }, icon('more'), h('span', {}, 'المزيد')));
  }

  function refresh() {
    shownDay = today();
    drawShop();
    showNotices();
    redraw();
  }

  function go(moveFocus) {
    let key = window.location.hash.slice(1);
    if (!Object.prototype.hasOwnProperty.call(SCREENS, key) || (SCREENS[key].ownerOnly && !isOwner())) {
      if (key && !embedded) window.history.replaceState(null, '', '#pos');
      key = 'pos';
    }
    current = key;
    document.body.dataset.screen = key;
    sync();
    if (tour === 'profit' ? key !== 'dashboard' : key !== 'pos') tour = null;
    drawNav();
    showNotices();
    drawShop();
    const root = h('div', { class: `screen screen-${key}` });
    $('screen').replaceChildren(root);
    shownDay = today();
    redraw = SCREENS[key].render(root) || (() => {});
    window.scrollTo(0, 0);
    if (moveFocus) {
      const heading = root.querySelector('h1');
      if (key === 'pos' && !phone.matches) focusSearch();
      else if (heading) heading.focus({ preventScroll: true });
    }
  }

  const heading = (text) => h('h1', { tabindex: '-1' }, text);
  const lead = (text) => h('p', { class: 'lead' }, text);

  /* ---------- First visit: one customer, one sale, then the profit ---------- */

  let tour = null; // 'sell' on the selling screen, 'sold' once the sale is saved, 'profit' on the profit screen
  let tourProfit = 0;

  function coach(text, className) {
    return h('div', { class: 'coach ' + (className || '') }, h('p', { role: 'status' }, text),
      iconButton('close', 'اقفل الشرح', () => { tour = null; refresh(); $('main').focus({ preventScroll: true }); }));
  }

  function startTour() {
    if (!state.products.some((p) => !p.archived && p.onHand > 0)) { toast('ضيف صنف وكميته الأول، وبعدها نبيع لأول زبون.'); return; }
    cart.clear();
    cartPanel.reset();
    tour = 'sell';
    if (current === 'pos') refresh();
    else visit('#pos');
  }

  /** The shop front: an awning, the sign with the shop's name, and goods in the window. */
  function shopFront(name) {
    const sign = h('p', { class: 'front-sign' }, name);
    const goods = ['rice', 'oil', 'milk', 'chips', 'juice', 'toast'];
    return { sign, root: h('div', { class: 'front', 'aria-hidden': 'true' }, sign, h('div', { class: 'awning' }),
      h('div', { class: 'front-window' }, goods.map((item) => svg('svg', { class: 'art' }, svg('use', { href: '#p-' + item }))))) };
  }

  function openWelcome() {
    openDialog('أهلاً بيك في محلك', (close) => {
      const front = shopFront(shopName());
      const name = field('اسم محلك', input({ maxlength: Core.LIMITS.shop, placeholder: 'مثلاً: ماركت الناصية', value: state.settings.shop }), { hint: 'هيتكتب على اليافطة وعلى كل فاتورة. تقدر تسيبه فاضي وتغيّره بعدين.' });
      name.control.addEventListener('input', () => { front.sign.textContent = Core.cleanText(name.control.value) || shopName(); });
      const start = (run) => () => {
        const result = name.control.value.trim() ? mutate((s) => Core.setShop(s, name.control.value)) : { ok: true };
        if (!result.ok) { name.setError(result.message); name.control.focus(); return; }
        close();
        run();
      };
      name.control.addEventListener('keydown', (event) => { if (event.key === 'Enter' && !event.isComposing) start(startTour)(); });
      return {
        body: [
          front.root,
          h('p', { class: 'welcome-lead' }, 'بيع من هنا، وهو لوحده بيعدّ البضاعة، ويمسك حساب اللي عليه فلوس، ويقول لك كسبت كام.'),
          name.root,
          h('p', { class: 'hint' }, 'ملينا الرفوف ببضاعة وأرقام من عندنا عشان تشوف شكله وهو شغال.')
        ],
        footer: [button('يلا نبيع لأول زبون', { class: 'btn primary', autofocus: true }, start(startTour)), button('هتفرج لوحدي', { class: 'btn link' }, start(() => {}))]
      };
    }, { class: 'welcome', onClose: () => setGuide({ hidden: true }) });
  }

  /** Phones: everything that is not selling, goods or profit. */
  function openMenu() {
    const links = Object.entries(SCREENS).filter(([, screen]) => screen.second && (isOwner() || !screen.ownerOnly));
    const about = { invoices: 'كل بيعة عملتها، ومنها ترجّع حاجة', expenses: 'إيجار وكهربا ومرتبات' };
    openDialog('المزيد', (close) => {
      const item = (name, title, text, run) => h('li', {}, h('button', { type: 'button', on: { click: () => { close(); run(); } } }, icon(name), h('span', {}, h('strong', {}, title), h('small', {}, text))));
      return {
        body: h('ul', { class: 'menu' },
          links.map(([key, screen]) => item(key, screen.label, about[key], () => visit('#' + key))),
          item('drawer', 'تقفيل اليوم', 'عدّ فلوس الدرج وقارنها بالمتسجل', openClosing),
          item('role', isOwner() ? 'شوفه كأنك الموظف' : 'ارجع لصاحب المحل', isOwner() ? 'بيبيع ويقفل الدرج، ومش بيشوف المكسب' : 'عشان تشوف المكسب والمصاريف', () => setRole(isOwner() ? 'cashier' : 'owner')),
          item('help', 'عيد الشرح', 'بيعة واحدة خطوة بخطوة', () => { setRole('owner'); startTour(); }),
          isOwner() && item('settings', 'الإعدادات', 'اسم المحل، والضريبة، والصوت، ونسخة من بياناتك', openSettings))
      };
    }, { class: 'narrow' });
  }

  /* ---------- Quiet notices ---------- */

  function showNotices() {
    const items = [];
    if (!isOwner()) {
      items.push(h('p', { class: 'notice' }, 'دي شاشة الموظف: بيبيع ويحصّل ويقفل الدرج، ومش بيشوف المكسب ولا المصاريف.'));
    }
    if (canSave && almostFull) items.push(h('p', { class: 'notice' }, 'المساحة اللي المتصفح سايبها للبيانات قرّبت تتملي. نزّل نسخة من بياناتك من الإعدادات.'));
    if (!canSave) items.push(h('p', { class: 'notice' }, full ? 'مساحة الحفظ في المتصفح اتملت، فاللي هتسجله من دلوقتي هيروح لما تقفل الصفحة. نزّل نسخة من بياناتك من الإعدادات.' : embedded ? 'اللي بتسجله هنا بيفضل لحد ما تقفل الصفحة.' : 'المتصفح مش سامح بالحفظ، فاللي هتعمله هيروح لما تقفل الصفحة.'));
    $('notices').replaceChildren(...items);
  }

  const beforeLabel = (t) => (t.discount && t.vatRate ? 'قبل الخصم والضريبة' : t.discount ? 'قبل الخصم' : 'قبل الضريبة');

  /* ==================== 1. Cashier ==================== */

  // The cart holds ids and quantities only; names, prices and stock always come from the data.
  const cart = new Map();
  let lastSale = new Map(); // productId -> [before, after], shown once in the stock screen
  let updateTiles = () => {};
  let updateCoach = () => {};
  let focusSearch = () => {};

  const available = (product) => product.onHand - (cart.get(product.id) || 0);

  function addToCart(product) {
    if (product.archived || product.onHand === 0) { cartPanel.say(`«${product.name}» خلص. لو وصلك منه، سجّله من «البضاعة».`); return false; }
    if (available(product) <= 0) { cartPanel.say(`المتاح من «${product.name}» ${product.onHand} بس.`); return false; }
    cart.set(product.id, (cart.get(product.id) || 0) + 1);
    cartPanel.say('');
    cartChanged();
    beep([[1760, 0, 0.09]]);
    return true;
  }

  function cartChanged() {
    updateCoach();
    if (!cart.size) cartPanel.reset(); // a discount never leaks into the next sale
    cartPanel.update();
    updateTiles();
  }

  /** After the data changes underneath (another tab, a count, an archive), keep the cart possible. */
  function reconcileCart() {
    const notes = [];
    for (const [id, qty] of cart) {
      const product = Core.findProduct(state, id);
      if (!product || product.archived || product.onHand === 0) {
        cart.delete(id);
        notes.push(product ? `«${product.name}» اتشال` : 'صنف اتشال');
      } else if (qty > product.onHand) {
        cart.set(id, product.onHand);
        notes.push(`«${product.name}» بقى ${product.onHand}`);
      }
    }
    if (!cart.size) cartPanel.reset();
    if (notes.length) cartPanel.say(`البضاعة اتغيرت، فالحساب اتعدّل: ${notes.join('، ')}.`);
  }

  function posScreen(root) {
    let category = 'all';
    const message = h('p', { class: 'search-message', role: 'status' });
    const search = input({ type: 'search', placeholder: phone.matches ? 'اسم الصنف أو رقم الباركود' : 'اكتب اسم الصنف، أو اضربه بقارئ الباركود', 'aria-label': 'دوّر بالاسم أو اضرب الباركود', maxlength: 60, enterkeyhint: 'search' });
    const grid = h('div', { class: 'tiles' });
    let tiles = new Map();

    const matches = () => {
      const key = Core.searchKey(search.value);
      return state.products.filter((p) => !p.archived && (category === 'all' || p.category === category || key) &&
        (!key || matchesSearch(p, key)));
    };

    const tile = (product) => {
      const stock = h('span', { class: 'tile-stock' });
      const badge = h('span', { class: 'tile-count' });
      const art = h('span', { class: 'tile-art' }, picture(product), badge);
      const el = h('button', { type: 'button', class: 'tile', on: { click: () => {
        if (addToCart(Core.findProduct(state, product.id))) fly(art.firstChild, phone.matches ? cartPanel.bar : cartPanel.root);
      } } },
        art,
        h('span', { class: 'tile-rail' }, h('span', { class: 'tile-price' }, money(product.price))),
        h('span', { class: 'tile-name' }, product.name), stock);
      return { el, stock, badge };
    };

    const coachBox = h('div');
    let coached = '';
    updateCoach = () => {
      const first = tour === 'sell' && state.products.find((p) => !p.archived && p.onHand > 0);
      root.classList.toggle('touring', Boolean(first));
      const text = !first ? '' : !cart.size ? `الزبون عايز «${first.name}». دوس على صورته.` : phone.matches ? 'تمام، اتحسب عليه. دوس «حاسب الزبون» تحت.' : '';
      if (text !== coached) coachBox.replaceChildren(...(text ? [coach(text)] : []));
      coached = text;
      for (const [id, t] of tiles) t.el.classList.toggle('target', Boolean(first) && !cart.size && id === first.id);
      cartPanel.bar.classList.toggle('target', Boolean(first) && cart.size > 0);
    };

    updateTiles = () => {
      for (const [id, { el, stock, badge }] of tiles) {
        const product = Core.findProduct(state, id);
        const inCart = cart.get(id) || 0;
        const status = Core.stockStatus(product);
        el.classList.toggle('sold-out', product.onHand === 0);
        el.setAttribute('aria-disabled', String(product.onHand === 0));
        el.classList.toggle('maxed', product.onHand > 0 && available(product) === 0);
        stock.className = `tile-stock ${status}`;
        if (status === 'out') stock.replaceChildren(icon('out'), 'خلص');
        else stock.replaceChildren('فاضل ', number(available(product)), ...(status === 'low' ? [' بس'] : []));
        badge.textContent = inCart ? String(inCart) : '';
        badge.hidden = !inCart;
      }
    };

    const draw = () => {
      const products = matches();
      tiles = new Map(products.map((p) => [p.id, tile(p)]));
      grid.replaceChildren(...(products.length
        ? Array.from(tiles.values(), (t) => t.el)
        : [state.products.some((p) => !p.archived) ? empty('مفيش صنف بالاسم أو الباركود ده', 'جرّب كلمة أقصر أو امسح البحث.')
          : empty('الرفوف فاضية', 'ضيف أول صنف وهيظهر هنا على الرف.', isOwner() ? button('ضيف صنف', { class: 'btn primary' }, () => openProductForm(null), 'plus') : null)]));
      updateTiles();
      updateCoach();
    };

    // A barcode scanner types the digits and presses Enter.
    search.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.isComposing) return;
      event.preventDefault();
      const typed = Core.latinDigits(Core.cleanText(search.value));
      if (!typed) return;
      const exact = state.products.find((p) => !p.archived && p.barcode === typed);
      // Digits are a barcode: only the whole number counts, never a piece of it.
      const isCode = /^\d+$/.test(typed);
      const shown = matches();
      const found = exact ? [exact] : isCode ? [] : shown;
      if (found.length !== 1) {
        message.textContent = !shown.length ? '' : isCode ? 'مفيش باركود كده بالظبط. كمّل الرقم أو اختار الصنف.' : 'فيه كذا صنف. اختار واحد أو كمّل الاسم.';
        search.select();
        return;
      }
      search.value = '';
      draw();
      message.textContent = addToCart(found[0]) ? `اتضاف «${found[0].name}».` : '';
    });
    search.addEventListener('input', () => { message.textContent = ''; draw(); });
    focusSearch = () => search.focus({ preventScroll: true });

    const chips = choice('القسم', [['all', 'الكل'], ...Object.entries(Core.CATEGORIES)], category, (key) => {
      category = key;
      search.value = '';
      message.textContent = '';
      draw();
    }, 'chips');

    const side = h('aside', { class: 'cart-side', 'aria-label': 'حساب الزبون' });
    const bar = cartPanel.bar;
    root.append(
      h('div', { class: 'pos-products' },
        heading('البيع'),
        h('div', { class: 'awning', 'aria-hidden': 'true' }),
        coachBox,
        h('div', { class: 'search' }, icon('barcode'), search),
        message, chips.root, grid),
      side, bar);
    const place = () => { if (!phone.matches && side.isConnected) { cartPanel.closeSheet(); side.append(cartPanel.root); } };
    phone.onchange = place;
    place();
    reconcileCart();
    draw();
    cartPanel.update();
    return () => { reconcileCart(); draw(); cartPanel.update(); };
  }

  // Digits typed anywhere on the cashier screen go to the search box, so a scan is never lost.
  document.addEventListener('keydown', (event) => {
    if (current !== 'pos' || dialogs.length || event.ctrlKey || event.altKey || event.metaKey) return;
    if (/^[0-9٠-٩]$/.test(event.key) && !event.target.closest('input:not([type=radio]), textarea, select')) focusSearch();
  });

  // A scanner types a whole barcode in a few milliseconds, wherever the cursor happens to be.
  // In a quantity or money box, or over the receipt of the last sale, it must still mean "add
  // this item", so the box gets its old value back.
  let scan = null;
  /** What the scanner has just typed, if this Enter is the one that ends a scan. */
  function scanned(event) {
    if (event.key !== 'Enter' || !scan || event.timeStamp - scan.last > 80) return null;
    const { text } = scan;
    const product = state.products.find((p) => !p.archived && p.barcode === text);
    return product || text.length >= 8 ? { product } : null;
  }
  document.addEventListener('keydown', (event) => {
    if (current !== 'pos' || event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'F2' && !dialogs.length) { event.preventDefault(); cartPanel.sell(); return; }
    const top = dialogs[dialogs.length - 1];
    if (top && !top.matches('.sheet, .fresh')) return;
    const box = event.target.closest('input:not([type=radio])');
    if (box && box.type === 'search') { scan = null; return; }
    const key = Core.latinDigits(event.key);
    if (/^[\w-]$/.test(key)) {
      if (!scan || event.timeStamp - scan.last > 80) scan = { text: '', box, value: box && box.value, cart: new Map(cart) };
      scan.text += key;
      scan.last = event.timeStamp;
      return;
    }
    const found = scanned(event);
    if (!found) return;
    const done = scan;
    const { product } = found;
    scan = null;
    event.preventDefault();
    event.stopPropagation();
    if (done.box) {
      done.box.value = done.value;
      cart.clear();
      done.cart.forEach((qty, id) => cart.set(id, qty));
      cartChanged();
    }
    const earlier = document.querySelector('.search-message');
    if (earlier) earlier.textContent = '';
    const overReceipt = Boolean(top && top.matches('.fresh'));
    if (!product) {
      if (overReceipt) toast('مفيش صنف بالباركود ده.');
      else cartPanel.say('مفيش صنف بالباركود ده.');
      return;
    }
    if (overReceipt) top.close();
    addToCart(product);
  }, true);

  /* ---------- Cart ---------- */

  const cartPanel = (function () {
    const rows = new Map();
    let method = 'cash';
    let customerId = null; // whose account, when the sale is on account
    const parked = []; // bills set aside while another customer is served
    let closeSheet = () => {};

    const list = h('ul', { class: 'cart-list' });
    const hint = h('p', { class: 'cart-hint' }, 'دوس على صورة أي حاجة الزبون عايزها، وهتنزل هنا بسعرها.');
    const message = h('p', { class: 'error cart-message', role: 'alert' });
    /** The open bill and the parked ones outlive a reload, in this tab only. */
    const BILLS_KEY = 'z-pos:bills';
    const pack = (kept) => Object.assign({}, kept, { lines: Array.from(kept.lines) });
    function keepBills() {
      try {
        window.sessionStorage.setItem(BILLS_KEY, JSON.stringify({ open: cart.size && !tour ? pack(snapshot()) : null, parked: parked.map(pack) }));
      } catch (error) { /* blocked: they last as long as the page */ }
    }
    function readBills() {
      const text = (v) => typeof v === 'string' && v.length < 30;
      const unpack = (kept) => {
        if (!kept || !Array.isArray(kept.lines) || !Object.prototype.hasOwnProperty.call(Core.METHODS, kept.method) || !text(kept.received) || !(kept.discount === null || text(kept.discount)) || !['amount', 'percent'].includes(kept.type)) return null;
        const lines = new Map(kept.lines.filter((l) => Array.isArray(l) && Core.findProduct(state, l[0]) && Number.isSafeInteger(l[1]) && l[1] > 0));
        return lines.size ? Object.assign({}, kept, { lines }) : null;
      };
      try {
        const saved = JSON.parse(window.sessionStorage.getItem(BILLS_KEY));
        parked.push(...saved.parked.map(unpack).filter(Boolean));
        const open = unpack(saved.open);
        if (open) restore(open);
      } catch (error) { /* nothing saved, or not readable */ }
    }

    /** The whole bill as it stands: goods, discount and payment. */
    const snapshot = () => ({ lines: new Map(cart), method, customerId, received: received.value, discount: discountRow.hidden ? null : discountInput.value, type: discountType.value });
    /** Puts a bill back. Anything added since then stays, and so does its own payment and discount. */
    function restore(kept) {
      const untouched = cart.size === 0;
      kept.lines.forEach((qty, id) => cart.set(id, qty + (cart.get(id) || 0)));
      if (untouched) {
        method = kept.method;
        methods.value = kept.method;
        customerId = kept.customerId;
        showOptions = kept.method !== 'cash' || kept.discount !== null;
        received.value = kept.received;
        if (kept.discount !== null) {
          discountRow.hidden = false;
          discountInput.value = kept.discount;
          discountType.value = kept.type;
        }
      }
      reconcileCart();
      cartChanged();
    }
    const clear = button('امسح الكل', { class: 'btn link' }, () => {
      const kept = snapshot();
      reset();
      cartChanged();
      toast('الحساب اتمسح.', { label: 'تراجع', run: () => { restore(kept); clear.focus(); } });
    });
    const park = button('علّقه', { class: 'btn link', title: 'اركن الحساب ده وحاسب زبون تاني' }, () => {
      parked.push(snapshot());
      reset();
      cartChanged();
      closeSheet();
      toast('الحساب اتركن على جنب. حاسب الزبون التاني وارجع له.');
    });
    const parkedBox = h('div', { class: 'parked' });
    function drawParked() {
      parkedBox.replaceChildren(...parked.map((kept, i) => {
        const units = Array.from(kept.lines.values()).reduce((s, n) => s + n, 0);
        const worth = Array.from(kept.lines).reduce((s, [id, qty]) => s + (Core.findProduct(state, id) || { price: 0 }).price * qty, 0);
        return h('button', { type: 'button', on: { click: () => {
          parked.splice(i, 1);
          if (cart.size) parked.push(snapshot());
          reset();
          restore(kept);
        } } }, icon('park'), h('span', {}, 'كمّل حساب متعلّق: ', countUnits(units), '، ', money(worth)));
      }));
      parkedBox.hidden = !parked.length;
    }

    // Discount
    const discountInput = moneyInput(0, { 'aria-label': 'قيمة الخصم', placeholder: '0' });
    const discountType = choice('نوع الخصم', [['amount', 'ج.م'], ['percent', '%']], 'amount', () => edited(), 'small');
    const discountRow = h('div', { class: 'discount-row', hidden: true }, h('span', {}, 'خصم'), discountInput, discountType.root,
      iconButton('close', 'شيل الخصم', () => { hideDiscount(); update(); addDiscount.focus(); }));
    const addDiscount = button('ضيف خصم', { class: 'btn link' }, () => {
      discountRow.hidden = false;
      addDiscount.hidden = true;
      discountInput.focus();
    });
    const hideDiscount = () => {
      discountInput.value = '';
      discountRow.hidden = true;
      addDiscount.hidden = false;
    };
    discountInput.addEventListener('input', () => edited());

    // Totals
    const lines = h('dl', { class: 'cart-lines' });
    const total = h('output', { class: 'cart-total', 'aria-live': 'polite', 'aria-atomic': 'true' });

    // Payment
    const methods = choice('طريقة الدفع', [['cash', 'كاش'], ['card', 'فيزا'], ['wallet', 'محفظة / إنستاباي'], ['credit', 'على الحساب']], method, (key) => { method = key; edited(); if (key === 'credit') whose.control.focus(); }, 'methods');
    const whose = field('على حساب مين؟', select({}, ''), { hint: ' ' });
    whose.control.addEventListener('change', () => { customerId = Number(whose.control.value) || null; edited(); });
    const creditBox = h('div', { class: 'credit-box' }, whose.root, button('زبون جديد', { class: 'btn small' }, () => openCustomerForm((customer) => { customerId = customer.id; edited(); sell.focus(); }), 'plus'));
    const received = moneyInput(0, { 'aria-label': 'الزبون دفع مبلغ تاني، اكتبه بالجنيه' });
    const quick = h('div', { class: 'quick' });
    const change = h('p', { class: 'change', 'aria-live': 'polite' });
    const cashBox = h('div', { class: 'cash-box' }, h('div', { class: 'received' }, h('span', {}, 'أو اكتب المبلغ'), received), change);
    const paidLabel = h('p', { class: 'paid-label' }, 'الزبون دفع كام؟');
    cashBox.prepend(paidLabel, quick);
    received.addEventListener('input', () => edited());
    received.addEventListener('keydown', (event) => { if (event.key !== 'Enter' || event.isComposing || event.repeat || !received.value.trim() || scanned(event)) return; event.preventDefault(); look(); checkout(); });

    // Leaving a box with a wrong quantity corrects it. When that happens between pressing «خلّص البيعة»
    // and letting go, the cashier has not seen the correction yet, so that press does not sell.
    let corrections = 0;
    let seen = 0;
    const look = () => { seen = corrections; };
    const sell = h('button', { type: 'button', class: 'btn primary sell', 'aria-keyshortcuts': 'F2', title: 'F2', on: { pointerdown: look, keydown: look, click: () => checkout() } },
      'خلّص البيعة');
    // Most sales are cash at full price, so the rest waits behind one button.
    let showOptions = false;
    const optionsButton = button('خصم، فيزا، أو على الحساب', { class: 'btn link options-button' }, () => { showOptions = true; update(); methods.root.querySelector('input:checked').focus(); });
    const options = h('div', { class: 'cart-options' }, h('p', { class: 'paid-label' }, 'هيدفع إزاي؟'), methods.root, creditBox, addDiscount, discountRow);
    const cartCoach = h('div');
    let coached = '';
    const foot = h('div', { class: 'cart-foot' }, lines, options, cashBox, cartCoach, message, sell, optionsButton);
    const root = h('section', { class: 'cart' },
      h('div', { class: 'cart-head' }, h('h2', {}, 'حساب الزبون'), park, clear),
      parkedBox, hint, list, foot);

    // Phone: a sticky bar that opens the same panel as a full-height sheet.
    const barCount = h('span');
    const barTotal = h('strong');
    const bar = h('button', { type: 'button', class: 'cart-bar', on: { click: openSheet } }, barCount, barTotal, h('span', { class: 'cart-bar-go' }, 'حاسب الزبون'));

    function openSheet() {
      closeSheet = openDialog('حساب الزبون', () => ({ body: root }), { class: 'sheet', onClose: () => { closeSheet = () => {}; } });
    }

    const say = (text) => {
      message.textContent = text;
      if (text && (phone.matches || !cart.size) && !dialogs.length) toast(text);
    };

    /** A changed discount or payment answers whatever the last message asked for. */
    function edited() {
      message.textContent = '';
      whose.setError('');
      update();
    }

    function reset() {
      cart.clear();
      showOptions = false;
      hideDiscount();
      discountType.value = 'amount';
      received.value = '';
      method = 'cash';
      customerId = null;
      methods.value = 'cash';
      message.textContent = '';
    }

    function setQty(product, qty) {
      if (qty > product.onHand) {
        say(`المتاح من «${product.name}» ${product.onHand} بس.`);
        qty = product.onHand;
      } else say('');
      if (qty <= 0) cart.delete(product.id);
      else cart.set(product.id, qty);
      cartChanged();
    }

    function removeRow(id) {
      const ids = Array.from(cart.keys());
      const neighbour = ids[ids.indexOf(id) + 1] || ids[ids.indexOf(id) - 1];
      cart.delete(id);
      say('');
      cartChanged();
      const next = rows.get(neighbour);
      if (next) next.input.focus();
      else if (!phone.matches) focusSearch();
    }

    function row(id) {
      const product = () => Core.findProduct(state, id);
      const name = product().name;
      const nameText = h('span', { class: 'cart-row-name' });
      const qty = qtyInput(1, { 'aria-label': `كمية ${name}`, maxlength: 5 });
      const lineTotal = h('span', { class: 'cart-row-total' });
      const unit = h('span', { class: 'cart-row-unit' });
      const minus = iconButton('minus', `قلل ${name}`, () => setQty(product(), cart.get(id) - 1));
      const plus = iconButton('plus', `زوّد ${name}`, () => setQty(product(), cart.get(id) + 1));
      qty.addEventListener('input', () => {
        const value = Core.parseQty(qty.value);
        if (value > 0 && value <= product().onHand) setQty(product(), value);
      });
      qty.addEventListener('change', () => {
        const value = Core.parseQty(qty.value);
        const huge = value === null && /^\d*[1-9]\d*$/.test(Core.latinDigits(qty.value).trim());
        if (value === null || value === 0 || value > product().onHand) corrections += 1;
        if (value > 0 || huge) setQty(product(), huge ? Infinity : value);
        else say('اكتب كمية صحيحة من 1 وطالع.');
        if (cart.has(id)) qty.value = String(cart.get(id));
      });
      qty.addEventListener('keydown', (event) => { if (event.key === 'Enter') qty.blur(); });
      const el = h('li', { class: 'cart-row' },
        nameText, lineTotal, unit,
        h('span', { class: 'stepper' }, plus, qty, minus),
        iconButton('trash', `شيل ${name}`, () => removeRow(id), { class: 'icon-btn faint' }));
      return {
        el,
        input: qty,
        update() {
          const p = product();
          const count = cart.get(id);
          nameText.textContent = p.name;
          if (document.activeElement !== qty || Core.parseQty(qty.value) !== count) qty.value = String(count);
          minus.disabled = count <= 1;
          plus.disabled = count >= p.onHand;
          unit.replaceChildren(money(p.price), ' للواحد');
          lineTotal.replaceChildren(money(p.price * count));
        }
      };
    }

    const cartLines = () => Array.from(cart, ([productId, qty]) => ({ productId, qty }));

    /** The typed discount, or null when it cannot be read. */
    function readDiscount() {
      if (discountRow.hidden || !discountInput.value.trim()) return { type: 'amount', value: 0 };
      const value = Core.parseMoney(discountInput.value);
      return value === null ? null : { type: discountType.value, value };
    }

    /** Everything the footer needs, computed once: { priced, cash, problem }. */
    function reckon() {
      if (!cart.size) return { priced: null };
      const discount = readDiscount();
      const priced = discount ? Core.quote(state, cartLines(), discount) : { ok: false, message: 'اكتب خصم صحيح، زي 5 أو 5.50.' };
      if (!priced.ok) return { priced: null, problem: priced.message, full: Core.quote(state, cartLines(), { type: 'amount', value: 0 }) };
      if (method !== 'cash') return { priced, discount };
      const typed = received.value.trim();
      const cash = typed ? Core.parseMoney(received.value) : priced.total;
      if (cash === null) return { priced, discount, problem: 'المبلغ المستلم مش مكتوب صح.' };
      if (cash < priced.total) return { priced, discount, cash, short: priced.total - cash };
      return { priced, discount, cash, typed: Boolean(typed) };
    }

    function update() {
      for (const [id, item] of rows) if (!cart.has(id)) { item.el.remove(); rows.delete(id); }
      for (const id of cart.keys()) {
        if (!rows.has(id)) {
          rows.set(id, row(id));
          list.append(rows.get(id).el);
          list.scrollTop = list.scrollHeight;
        }
        rows.get(id).update();
      }
      const isEmpty = cart.size === 0;
      hint.hidden = !isEmpty;
      list.hidden = isEmpty;
      clear.hidden = isEmpty;
      park.hidden = isEmpty || Boolean(tour);
      drawParked();
      creditBox.hidden = method !== 'credit';
      if (method === 'credit') {
        const owed = Core.balances(state);
        if (!owed.has(customerId)) customerId = null;
        whose.control.replaceChildren(h('option', { value: '' }, state.customers.length ? 'اختار الزبون' : 'لسه مفيش زباين'), ...state.customers.map((c) => h('option', { value: c.id, selected: c.id === customerId }, c.name)));
        const before = owed.get(customerId);
        const now = reckon();
        whose.root.querySelector('.hint').textContent = customerId === null ? 'المبلغ هيتكتب عليه لحد ما يدفعه.'
          : now.priced ? `${before > 0 ? `عليه ${moneyText(before)}` : before < 0 ? `ليه ${moneyText(-before)}` : 'مش عليه حاجة'}، وبعد البيعة دي ${before + now.priced.total >= 0 ? 'هيبقى عليه' : 'هيفضل ليه'} ${moneyText(Math.abs(before + now.priced.total))}.` : '';
      }
      addDiscount.hidden = !discountRow.hidden;
      options.hidden = !showOptions;
      optionsButton.hidden = showOptions;
      foot.classList.toggle('idle', isEmpty);
      for (const el of foot.querySelectorAll('button, input, select')) if (el !== sell) el.disabled = isEmpty;

      const { priced, cash, short, typed, problem, full } = reckon();
      sell.disabled = isEmpty || !priced;
      const units = Array.from(cart.values()).reduce((a, b) => a + b, 0);
      lines.replaceChildren();
      const line = (label, value) => lines.append(h('div', {}, h('dt', {}, label), h('dd', {}, value)));
      if (priced && (priced.discount || priced.vatRate)) {
        line(beforeLabel(priced), money(priced.subtotal));
        if (priced.discount) line('الخصم', money(-priced.discount));
        if (priced.vatRate) line(`ضريبة ${priced.vatRate}%`, money(priced.vat));
      }
      // While the discount is unreadable, show the full price, never zero.
      total.replaceChildren(money(priced ? priced.total : full && full.ok ? full.total : 0));
      lines.append(h('div', { class: 'cart-total-line' }, h('dt', {}, 'الإجمالي'), h('dd', {}, total)));
      message.textContent = problem || (message.textContent && !message.dataset.computed ? message.textContent : '');
      if (problem) message.dataset.computed = '1';
      else delete message.dataset.computed;

      cashBox.hidden = method !== 'cash';
      if (priced && method === 'cash') {
        received.placeholder = Core.plainAmount(priced.total);
        const notes = [1000, 5000, 10000, 20000].map((n) => Math.ceil(priced.total / n) * n).filter((n) => n > priced.total);
        const amounts = Array.from(new Set(notes)).slice(0, 3);
        const buttons = [['بالظبط', priced.total], ...amounts.map((n) => [Core.formatAmount(n), n])];
        quick.replaceChildren(...buttons.map(([label, value]) => h('button', {
          type: 'button', 'aria-pressed': String(cash === value), 'aria-label': value === priced.total ? 'دفع بالظبط' : `دفع ${label} ج.م`, 'data-amount': label,
          on: { click: () => { received.value = Core.plainAmount(value); edited(); quick.querySelector('[aria-pressed=true]').focus(); } }
        }, value === priced.total ? h('span', { class: 'exact' }, label) : banknote(value))));
        change.className = 'change' + (short ? ' short' : cash > priced.total ? ' due' : '');
        if (problem) change.replaceChildren();
        else if (short) change.replaceChildren('ناقص ', money(short));
        else if (cash > priced.total) change.replaceChildren('رجّع للزبون ', money(cash - priced.total));
        else change.replaceChildren(tour === 'sell' ? '' : 'المبلغ مظبوط، مفيش باقي.');
      } else {
        received.placeholder = '0';
        quick.replaceChildren();
        change.replaceChildren();
      }
      barCount.textContent = isEmpty ? 'دوس على اللي الزبون عايزه' : countUnits(units);
      if (isEmpty && parked.length) barCount.textContent = parked.length === 1 ? 'فيه حساب متعلّق' : `فيه ${parked.length} حسابات متعلّقة`;
      barTotal.replaceChildren(...(priced ? [money(priced.total)] : []));
      bar.disabled = isEmpty && !parked.length;
      root.dataset.count = String(cart.size);
      keepBills();

      // The guided sale: hand over a note, then finish.
      const guided = tour === 'sell' && priced && method === 'cash';
      const note = guided && cash === priced.total ? quick.querySelectorAll('button')[1] : null;
      const text = !guided ? '' : note ? `الزبون اداك ${note.dataset.amount} ج.م. دوس عليها فوق.` : 'حسبنا لك الباقي. دوس «خلّص البيعة».';
      if (text !== coached) cartCoach.replaceChildren(...(text ? [coach(text)] : []));
      coached = text;
      if (note) note.classList.add('target');
      sell.classList.toggle('target', Boolean(guided && !note));
      sell.classList.toggle('waiting', Boolean(note));
    }

    function checkout() {
      if (corrections !== seen) {
        look();
        message.textContent = `${message.textContent} راجع الكمية ودوس «خلّص البيعة» تاني.`.trim();
        return undefined;
      }
      const { priced, discount, cash, short, problem } = reckon();
      if (problem) return (discountRow.hidden || priced ? received : discountInput).focus();
      if (!priced) return undefined;
      if (short) {
        message.textContent = `المبلغ المستلم ناقص ${moneyText(short)}.`;
        return received.focus();
      }
      if (method === 'credit' && customerId === null) {
        whose.setError('اختار البيعة دي على حساب مين.');
        return whose.control.focus();
      }
      const lineList = cartLines();
      const result = mutate((s) => Core.createSale(s, { lines: lineList, discount, method, received: cash, customerId, expectedTotal: priced.total }, Date.now()));
      if (!result.ok) {
        update();
        message.textContent = result.message;
        return undefined;
      }
      lastSale = new Map(result.sale.lines.map((l) => {
        const now = Core.findProduct(state, l.productId).onHand;
        return [l.productId, [now + l.qty, now]];
      }));
      if (tour === 'sell') tour = 'sold';
      closeSheet();
      reset();
      cartChanged();
      openResult(result.sale);
      return undefined;
    }

    return { root, bar, update, reset, say, readBills, forget: () => { parked.length = 0; reset(); keepBills(); }, sell: () => {
      look();
      if (root.contains(document.activeElement)) document.activeElement.blur(); // commits a typed quantity
      if (!sell.disabled) sell.click();
    }, closeSheet: () => closeSheet() };
  })();

  /** Right after a sale: the change to hand back, and what the sale did to the shop. */
  function openResult(sale) {
    const guided = tour === 'sold';
    const profit = sale.net - sale.lines.reduce((s, l) => s + l.cost, 0);
    const todayProfit = Core.report(state, sale.day, sale.day).netProfit;
    const row = (name, title, ...text) => h('li', {}, icon(name), h('div', {}, h('strong', {}, title), h('p', {}, ...text)));
    const shown = sale.lines.slice(0, 3);
    const goods = shown.map((l) => {
      const now = Core.findProduct(state, l.productId).onHand;
      return h('span', { class: 'line' }, `${l.name}: كان `, number(now + l.qty), '، بقى ', h('b', {}, number(now)));
    });
    if (sale.lines.length > shown.length) goods.push(h('span', { class: 'line' }, `و${countItems(sale.lines.length - shown.length)} كمان`));
    beep([[1320, 0, 0.12], [1760, 0.11, 0.22]]);
    const slip = h('div', { class: 'printer', 'aria-hidden': 'true' }, h('div', { class: 'slip' },
      h('p', { class: 'slip-shop' }, shopName()), h('p', {}, `فاتورة ${sale.no}`),
      h('ul', {}, shown.map((l) => h('li', {}, h('span', {}, `${l.qty} × ${l.name}`), money(l.gross)))),
      sale.lines.length > shown.length ? h('p', {}, `و${countItems(sale.lines.length - shown.length)} كمان`) : null,
      h('p', { class: 'slip-total' }, h('span', {}, 'الإجمالي'), money(sale.total))));
    const buyer = sale.customerId === null ? null : Core.findCustomer(state, sale.customerId);
    openDialog('تم البيع', (close) => {
      const again = (attrs) => button('بيع تاني', attrs, close);
      return {
        body: [
          slip,
          sale.change ? h('p', { class: 'change-due' }, h('span', {}, 'رجّع للزبون'), money(sale.change)) : null,
          h('p', { class: 'result-title' }, 'وده اللي اتعمل لوحده:'),
          h('ul', { class: 'result' },
            row('stock', 'البضاعة نقصت', goods),
            buyer
              ? row('customers', `اتكتبت على حساب «${buyer.name}»`, 'اللي عليه دلوقتي ', h('b', {}, money(Core.balances(state).get(buyer.id))))
              : sale.method === 'cash'
              ? row('expenses', 'الفلوس دخلت الدرج', money(sale.total), ' من البيعة دي')
              : row('expenses', 'الفلوس اتسجلت', money(sale.total), ` ${Core.METHODS[sale.method]}`),
            isOwner() && row('dashboard', profit < 0 ? 'البيعة دي خسّرتك' : 'مكسبك زاد', money(Math.abs(profit)), todayProfit < 0 ? '، وإنت لسه خسران النهارده ' : '، ومكسب النهارده بقى ', h('b', {}, money(Math.abs(todayProfit)))))
        ].filter(Boolean),
        footer: [
          guided
            ? button('شوف كسبت كام النهارده', { class: 'btn primary', autofocus: true }, () => { tour = 'profit'; tourProfit = profit; period = '1'; close(); visit('#dashboard'); })
            : again({ class: 'btn primary', autofocus: true }),
          h('div', { class: 'actions' }, guided ? again({}) : null, button('الفاتورة', {}, () => { close(); openReceipt(sale.no); }, 'invoices'))
        ]
      };
    }, { class: 'narrow fresh', settle: true, onClose: () => {
      if (tour === 'sold') { tour = null; refresh(); }
      if (current === 'pos' && !phone.matches && !dialogs.length) focusSearch();
    } });
  }

  /* ==================== 2. Invoices, receipt, returns ==================== */

  const RETURNED = { partial: 'مرتجع جزئي', full: 'مرتجع كامل' };
  const saleTag = (status) => h('span', { class: 'tag ' + (status ? `tag-${status}` : 'tag-ok') }, icon(status ? 'return' : 'check'), status ? RETURNED[status] : 'تمت');

  function invoicesScreen(root) {
    let range = 'all';
    const search = input({ type: 'search', inputmode: 'numeric', placeholder: 'مثلاً 2290', 'aria-label': 'دوّر برقم الفاتورة', maxlength: 12 });
    const day = input({ type: 'date', 'aria-label': 'فواتير يوم معين', max: today() });
    const summary = h('p', { class: 'summary', role: 'status' });
    const results = h('div', { class: 'panel flush' });
    const draw = () => {
      const now = today();
      const from = { all: '', today: now, week: Core.addDays(now, -6), day: day.value }[range];
      const to = range === 'day' ? day.value : now;
      const key = Core.latinDigits(search.value).replace(/\D/g, '');
      const letters = !key && search.value.trim() !== '';
      const rows = letters ? [] : state.sales.filter((s) => (range === 'all' || (s.day >= from && s.day <= to)) && (!key || String(s.no).includes(key))).reverse();
      const statuses = Core.returnStatuses(state);
      summary.replaceChildren(countInvoices(rows.length), ...(rows.length ? ['، بإجمالي ', money(rows.reduce((t, s) => t + s.total, 0))] : []));
      if (!rows.length) {
        results.replaceChildren(empty('مفيش فواتير هنا', letters ? 'البحث هنا برقم الفاتورة بس.' : key || range !== 'all' ? 'غيّر الرقم أو التاريخ.' : 'أول ما تبيع حاجة فاتورتها هتظهر هنا.'));
        return;
      }
      results.replaceChildren(paged(rows, 30, (shown) => table('الفواتير', [
        { label: 'الفاتورة', class: 'c-main', cell: (s) => button('#' + s.no, { class: 'row-link', 'aria-label': `افتح فاتورة ${s.no}` }, () => openReceipt(s.no)) },
        { label: 'التاريخ', class: 'c-date', cell: (s) => `${dayText(s.day)}، ${timeText(s.ts)}` },
        { label: 'الأصناف', class: 'c-items', cell: (s) => countItems(s.lines.length) },
        { label: 'الدفع', class: 'c-method', cell: (s) => (s.customerId === null ? Core.METHODS[s.method] : `على حساب ${Core.findCustomer(state, s.customerId).name}`) },
        { label: 'الإجمالي', class: 'c-total end', cell: (s) => money(s.total) },
        { label: 'الحالة', class: 'c-status', cell: (s) => saleTag(statuses.get(s.no)) }
      ], shown, 't-invoices linked')));
    };
    const ranges = choice('الفترة', [['all', 'الكل'], ['today', 'النهارده'], ['week', 'آخر 7 أيام']], range, (key) => { range = key; day.value = ''; draw(); }, 'segments');
    day.addEventListener('change', () => {
      if (Core.isDay(day.value)) {
        range = 'day';
        for (const radio of ranges.root.querySelectorAll('input')) radio.checked = false;
      } else { range = 'all'; ranges.value = 'all'; }
      draw();
    });
    search.addEventListener('input', draw);
    results.addEventListener('click', (event) => {
      const row = event.target.closest('tbody tr');
      if (row && !event.target.closest('button')) row.querySelector('button').click();
    });
    root.append(
      h('div', { class: 'page-head' }, heading('الفواتير'), summary),
      lead('كل بيعة بتتسجل هنا لوحدها. افتح أي فاتورة عشان تطبعها، أو تبعتها للزبون واتساب، أو ترجّع منها حاجة.'),
      h('div', { class: 'toolbar' }, group('دوّر برقم الفاتورة', h('div', { class: 'search' }, icon('search'), search)), group('الفترة', ranges.root), group('أو اختار يوم بعينه', day)),
      results);
    draw();
    return draw;
  }

  /** What the customer sees. Cost never appears here. */
  function receipt(sale) {
    const returns = state.returns.filter((r) => r.saleNo === sale.no);
    const back = Core.returnedQty(state, sale);
    const line = (label, value, className) => h('div', { class: className }, h('dt', {}, label), h('dd', {}, value));
    return h('article', { class: 'receipt', 'aria-label': `فاتورة ${sale.no}` },
      h('header', {}, h('p', { class: 'receipt-shop' }, shopName()), h('p', {}, `فاتورة رقم ${sale.no}`), h('p', {}, moment(sale.ts))),
      h('ul', { class: 'receipt-lines' }, sale.lines.map((l, i) => h('li', {},
        h('span', { class: 'receipt-name' }, l.name), h('span', {}, money(l.gross)),
        h('span', { class: 'receipt-sub' }, number(l.qty), ' × ', money(l.price), back[i] ? ` (رجع منها ${back[i]})` : '')))),
      h('dl', {},
        (sale.discount || sale.vatRate) ? line(beforeLabel(sale), money(sale.subtotal)) : null,
        sale.discount ? line(sale.discountType === 'percent' ? `خصم ${Core.plainAmount(sale.discountValue)}%` : 'خصم', money(-sale.discount)) : null,
        sale.vatRate ? line(`ضريبة القيمة المضافة ${sale.vatRate}%`, money(sale.vat)) : null,
        line('الإجمالي', money(sale.total), 'receipt-total'),
        line('الدفع', Core.METHODS[sale.method]),
        sale.customerId === null ? null : line('الزبون', Core.findCustomer(state, sale.customerId).name),
        sale.change ? line('المستلم', money(sale.received)) : null,
        sale.change ? line('الباقي للزبون', money(sale.change)) : null,
        returns.map((r) => line(`مرتجع ${fullDate(r.day)}`, money(-r.total))),
        returns.length ? line('الصافي بعد المرتجع', money(sale.total - returns.reduce((s, r) => s + r.total, 0)), 'receipt-total') : null),
      h('p', { class: 'receipt-end' }, 'شكراً لزيارتك، نورتنا.'));
  }

  function receiptText(sale) {
    const refunded = state.returns.filter((r) => r.saleNo === sale.no).reduce((s, r) => s + r.total, 0);
    return [
      shopName(), `فاتورة رقم ${sale.no}`, moment(sale.ts), '',
      ...sale.lines.map((l) => `${l.name}: ${l.qty} × ${Core.formatAmount(l.price)} = ${moneyText(l.gross)}`), '',
      sale.discount ? `الخصم: ${moneyText(sale.discount)}` : null,
      sale.vatRate ? `ضريبة ${sale.vatRate}%: ${moneyText(sale.vat)}` : null,
      `الإجمالي: ${moneyText(sale.total)}`, `الدفع: ${Core.METHODS[sale.method]}`,
      sale.customerId === null ? null : `الزبون: ${Core.findCustomer(state, sale.customerId).name}`,
      refunded ? `المرتجع: ${moneyText(refunded)}` : null,
      'شكراً لزيارتك، نورتنا.'
    ].filter((l) => l !== null).join('\n');
  }

  function openReceipt(no) {
    const sale = Core.findSale(state, no);
    if (!sale) return gone('الفاتورة دي');
    const status = Core.returnStatuses(state).get(no);
    const text = receiptText(sale);
    openDialog(`فاتورة ${no}`, (close) => {
      const share = sharing(text, 'نص الفاتورة');
      return {
        body: [
          receipt(sale), share.manual
        ],
        footer: [
          h('div', { class: 'actions' },
            embedded ? null : button('اطبع', {}, printReceipt, 'print'),
            ...share.buttons,
            status === 'full' ? null : button('رجّع حاجة', {}, () => { close(); openReturn(no); }, 'return'))
        ]
      };
    }, { class: 'narrow' });
  }

  // The browser's own print command gives the same clean receipt as the button.
  const printReceipt = () => window.print();
  window.addEventListener('beforeprint', () => {
    const top = dialogs[dialogs.length - 1];
    document.body.classList.toggle('printing', Boolean(top && top.querySelector('.receipt')));
  });
  window.addEventListener('afterprint', () => document.body.classList.remove('printing'));

  function openReturn(no) {
    const sale = Core.findSale(state, no);
    if (!sale) return gone('الفاتورة دي');
    const back = Core.returnedQty(state, sale);
    let quoted = null;
    const chosen = sale.lines.map(() => 0);
    openDialog(`إيه اللي رجع من فاتورة ${no}`, (close) => {
      const error = h('p', { class: 'error', role: 'alert' });
      const confirm = h('button', { type: 'button', class: 'btn primary', on: { click: submit } });
      const picked = () => chosen.map((qty, index) => ({ index, qty })).filter((l) => l.qty > 0);
      const updates = [];
      let pressed = null; // the refund that was on the button when it was pressed
      const look = () => { pressed = quoted; };
      confirm.addEventListener('pointerdown', look);
      confirm.addEventListener('keydown', look);
      const update = () => {
        updates.forEach((run) => run());
        const lines = picked();
        const priced = lines.length ? Core.quoteReturn(state, no, lines) : null;
        quoted = priced && priced.ok ? priced.total : null;
        confirm.disabled = quoted === null;
        confirm.replaceChildren(...(priced && priced.ok ? [sale.customerId === null ? 'رجّع للزبون ' : 'شيل من حسابه ', money(priced.total)] : ['اختار اللي هيرجع']));
        error.textContent = priced && !priced.ok ? priced.message : '';
      };
      function submit() {
        if (pressed !== quoted) {
          look();
          error.textContent = 'الكمية اتعدلت. راجع المبلغ ودوس تاني.';
          return;
        }
        const result = mutate((s) => {
          // Refund exactly what the button says, from the invoice that is on screen.
          const same = Core.findSale(s, no);
          const priced = same && same.ts === sale.ts ? Core.quoteReturn(s, no, picked()) : null;
          if (!priced || (priced.ok && priced.total !== quoted)) return { ok: false, message: 'الفاتورة دي اتغيرت من صفحة تانية. اقفلها وافتحها تاني.' };
          return Core.createReturn(s, no, picked(), Date.now());
        });
        if (!result.ok) { error.textContent = result.message; return; }
        close();
        openReceipt(no);
        toast(sale.customerId === null ? `رجّعت ${moneyText(result.ret.total)} (${Core.METHODS[result.ret.method]}) والبضاعة رجعت مكانها.` : `${moneyText(result.ret.total)} اتشالت من حسابه، والبضاعة رجعت مكانها.`);
      }
      const rows = sale.lines.map((line, index) => {
        const left = line.qty - back[index];
        const qty = qtyInput(0, { 'aria-label': `الكمية المرتجعة من ${line.name}`, maxlength: 5, disabled: !left });
        const set = (value) => { chosen[index] = Math.max(0, Math.min(left, value)); update(); };
        const minus = iconButton('minus', `قلل ${line.name}`, () => set(chosen[index] - 1));
        const plus = iconButton('plus', `زوّد ${line.name}`, () => set(chosen[index] + 1));
        qty.addEventListener('input', () => {
          const value = Core.parseQty(qty.value);
          if (value !== null && value <= left) set(value);
        });
        qty.addEventListener('change', () => { set(Core.parseQty(qty.value) || 0); qty.value = String(chosen[index]); });
        updates.push(() => {
          qty.value = String(chosen[index]);
          minus.disabled = chosen[index] <= 0;
          plus.disabled = chosen[index] >= left;
        });
        return h('li', { class: left ? null : 'gone' },
          h('span', {}, h('strong', {}, line.name), h('small', {}, left ? `اتباع ${line.qty}، ينفع يرجع ${left}` : 'رجع كله قبل كده')),
          h('span', { class: 'stepper' }, plus, qty, minus));
      });
      const all = button('رجّع الفاتورة كلها', { class: 'btn', autofocus: true }, () => { sale.lines.forEach((l, i) => { chosen[i] = l.qty - back[i]; }); update(); });
      update();
      return {
        body: [all, h('ul', { class: 'return-lines' }, rows),
          h('p', { class: 'hint' }, `${sale.customerId === null ? `الفلوس هترجع ${Core.METHODS[sale.method]} زي ما اتدفعت` : 'المبلغ هيتشال من حساب الزبون'}، والبضاعة هترجع مكانها. لو تالفة، افتح الصنف ودوس «العدد مش مظبوط».`), error],
        footer: [confirm]
      };
    }, { class: 'narrow' });
  }

  /* ==================== 3. Stock ==================== */

  let stockFilter = 'all';

  function stockScreen(root) {
    const owner = isOwner();
    const highlights = lastSale;
    const search = input({ type: 'search', placeholder: 'مثلاً: شاي', 'aria-label': 'دوّر في البضاعة بالاسم أو الباركود', maxlength: 60 });
    const facts = h('dl', { class: 'facts' });
    const results = h('div', { class: 'panel flush' });

    const draw = () => {
      const active = state.products.filter((p) => !p.archived);
      const archived = state.products.filter((p) => p.archived);
      if (stockFilter === 'archived' && !archived.length) { stockFilter = 'all'; filters.value = 'all'; }
      filters.root.querySelector('[value=archived]').parentNode.hidden = !archived.length;
      const low = active.filter((p) => Core.stockStatus(p) === 'low').length;
      const out = active.filter((p) => Core.stockStatus(p) === 'out').length;
      const value = state.products.reduce((s, p) => s + p.stockValue, 0);
      const fact = (label, content) => h('div', {}, h('dt', {}, label), h('dd', {}, content));
      facts.replaceChildren(...[
        fact('محتاج شراء', h('button', { type: 'button', class: 'fact-link', 'aria-label': `اعرض ${low + out} أصناف محتاجة شراء`, on: { click: () => { stockFilter = 'low'; filters.value = 'low'; draw(); } } }, number(low + out))),
        owner && fact('فلوسك في البضاعة', money(value)),
        owner && fact('هتتباع بـ', money(active.reduce((s, p) => s + p.price * p.onHand, 0)))
      ].filter(Boolean));

      const key = Core.searchKey(search.value);
      const source = stockFilter === 'archived' ? archived : active;
      const rows = source
        .filter((p) => stockFilter !== 'low' || Core.stockStatus(p) !== 'ok')
        .filter((p) => !key || matchesSearch(p, key));
      // What was just sold comes first, with its before and after.
      rows.sort((a, b) => Number(highlights.has(b.id)) - Number(highlights.has(a.id)));
      if (!rows.length) {
        results.replaceChildren(stockFilter === 'low' && !key ? empty('مفيش حاجة ناقصة', 'كل الأصناف فوق الحد الأدنى.') : state.products.length ? empty('مفيش صنف بالاسم ده', 'جرّب كلمة أقصر.') : empty('لسه مفيش بضاعة', 'دوس «ضيف صنف» وابدأ بأكتر حاجة بتبيعها.'));
        return;
      }
      const name = (p) => [swatch(p), h('span', { class: 'product-name' },
        owner ? button(p.name, { class: 'row-link', 'aria-label': `تفاصيل ${p.name}` }, () => openProduct(p.id)) : h('strong', {}, p.name),
        h('small', { class: 'sub-price' }, money(p.price)))];
      const onHand = (p) => {
        const sold = highlights.get(p.id);
        return sold && sold[1] === p.onHand ? [h('span', { class: 'was' }, 'كان ', number(sold[0])), number(p.onHand)] : number(p.onHand);
      };
      results.replaceChildren(table('البضاعة', [
        { label: 'الصنف', class: 'c-main', cell: name },
        { label: 'فاضل', class: 'c-qty', cell: onHand },
        { label: 'الحالة', class: 'c-status', cell: statusTag },
        { label: 'سعر البيع', class: 'c-price', cell: (p) => money(p.price) },
        owner && { hidden: 'إجراء', class: 'c-action', cell: (p) => (p.archived
          ? button('رجّعه', { class: 'btn small', 'aria-label': `رجّع ${p.name} من الأرشيف` }, () => archive(p, false))
          : button('وصلت بضاعة', { class: 'btn small', 'aria-label': `وصلت بضاعة ${p.name}` }, () => openPurchase(p.id), 'plus')) }
      ].filter(Boolean), rows, owner ? 't-stock linked' : 't-stock cashier'));
    };

    const filters = choice('اعرض', [['all', 'الكل'], ['low', 'محتاج شراء'], ['archived', 'المشيول']], stockFilter, (key) => { stockFilter = key; draw(); }, 'segments');
    search.addEventListener('input', draw);
    results.addEventListener('click', (event) => {
      const link = !event.target.closest('button') && event.target.closest('tbody tr')?.querySelector('.row-link');
      if (link) link.click();
    });
    root.append(
      h('div', { class: 'page-head' }, heading('البضاعة'),
        owner && h('div', { class: 'actions' },
          embedded ? null : button('نزّل Excel', { class: 'btn wide-only' }, exportStock, 'download'),
          button('اطلب بضاعة', {}, openOrder, 'order'),
          button('ضيف صنف', { class: 'btn primary' }, () => openProductForm(null), 'plus'))),
      lead(owner ? 'ده اللي على الرفوف دلوقتي. كل بيعة بتنقص منه لوحدها. دوس على أي صنف تشوف مكسبك فيه، أو تسجّل بضاعة وصلت.' : 'ده اللي على الرفوف دلوقتي، وكل بيعة بتنقص منه لوحدها.'),
      facts,
      h('div', { class: 'toolbar' }, group('دوّر بالاسم أو الباركود', h('div', { class: 'search' }, icon('search'), search)), group('اعرض', filters.root)),
      results);
    draw();
    return draw;
  }

  function download(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
    const link = h('a', { href: url, download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function exportStock() {
    const rows = state.products.filter((p) => !p.archived).map((p) => [
      p.name, Core.CATEGORIES[p.category], { code: p.barcode }, p.onHand, p.minStock,
      Core.averageCost(p) / 100, p.price / 100, p.stockValue / 100, STATUS[Core.stockStatus(p)][0]
    ]);
    const csv = Core.toCsv([['الصنف', 'القسم', 'الباركود', 'فاضل', 'نبّهني عند', 'واقف عليك بكام', 'سعر البيع', 'القيمة', 'الحالة'], ...rows]);
    download(`stock-${today()}.csv`, csv, 'text/csv');
    toast('ملف البضاعة نزل. بيفتح في Excel.');
  }

  function archive(product, archived) {
    const result = mutate((s) => Core.setArchived(s, product.id, archived));
    if (!result.ok) return toast(result.message);
    return toast(archived ? `«${product.name}» اتشال من شاشة البيع. هتلاقيه في «المشيول».` : `«${product.name}» رجع لشاشة البيع.`,
      archived ? { label: 'تراجع', run: () => archive(product, false) } : null);
  }

  function openProduct(id) {
    const product = Core.findProduct(state, id);
    if (!product) return gone('الصنف ده');
    const movements = state.movements.filter((m) => m.productId === id).reverse();
    const perDay = Core.dailySales(state, today(), 14).get(id) || 0;
    const daysLeft = Math.floor(product.onHand / (perDay || 1));
    const refs = { sale: (m) => `فاتورة ${m.ref}`, return: (m) => `مرتجع ${m.ref}`, adjust: (m) => Core.REASONS[state.adjustments[m.ref - 1].reason] };
    openDialog(product.name, (close) => {
      const then = (open) => () => { close(); open(id); };
      const fact = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
      return {
        body: [
          h('dl', { class: 'facts inline' }, fact('فاضل عندك', number(product.onHand)),
            fact('بتبيعه بـ', money(product.price)),
            fact('واقف عليك بـ', product.onHand ? money(Core.averageCost(product)) : 'خلص'),
            fact('كسبك في الواحد', product.onHand ? money(product.price - Core.averageCost(product)) : 'خلص'),
            fact('بيتباع في اليوم', perDay < 0.1 ? 'نادراً' : `حوالي ${perDay < 1 ? perDay.toFixed(1) : Math.round(perDay)}`),
            fact('يكفّيك', !product.onHand ? 'خلص' : perDay < 0.1 ? 'مدة طويلة' : daysLeft < 1 ? 'أقل من يوم' : countDays(daysLeft)),
            fact('القسم', Core.CATEGORIES[product.category]), fact('الباركود', number(product.barcode))),
          h('div', { class: 'actions' },
            product.archived ? null : button('وصلت بضاعة', { class: 'btn primary', autofocus: true }, then(openPurchase), 'plus'),
            button('العدد مش مظبوط', {}, then(openAdjust)),
            button('تعديل', {}, then(openProductForm)),
            button(product.archived ? 'رجّعه للبيع' : 'شيله من البيع', {}, () => { close(); archive(product, !product.archived); })),
          h('details', { class: 'more-numbers' }, h('summary', {}, 'شوف اللي دخل واللي خرج'), movements.length ? paged(movements, 20, (rows) => table(`حركة ${product.name}`, [
            { label: 'الحركة', class: 'c-main', cell: (m) => [h('strong', {}, Core.MOVEMENTS[m.type]), refs[m.type] ? h('small', {}, refs[m.type](m)) : null].filter(Boolean) },
            { label: 'التاريخ', class: 'c-date', cell: (m) => `${dayText(m.day)}، ${timeText(m.ts)}` },
            { label: 'الكمية', class: 'c-qty', cell: (m) => number((m.qty > 0 ? '+' : '') + m.qty) },
            { label: 'فاضل بعدها', class: 'c-balance', cell: (m) => number(m.onHand) }
          ], rows, 't-moves')) : empty('لسه مفيش حاجة', 'أول بيع أو بضاعة توصل هتظهر هنا.'))
        ]
      };
    }, { class: 'wide' });
  }

  /** Shared frame for the small forms: submit button in the footer, Enter submits. */
  function openForm(title, build, options) {
    openDialog(title, (close) => {
      const general = h('p', { class: 'error', role: 'alert' });
      const { content, submitLabel, submit } = build(close, general);
      const id = `form${dialogCount}`;
      return {
        body: h('form', { id, novalidate: true, on: { submit: (event) => { event.preventDefault(); general.textContent = ''; submit(); } } }, content, general),
        footer: [h('button', { type: 'submit', form: id, class: 'btn primary' }, submitLabel), button('إلغاء', {}, close)]
      };
    }, options);
  }

  function openProductForm(id) {
    const product = id === null ? null : Core.findProduct(state, id);
    if (id !== null && !product) return gone('الصنف ده');
    openForm(product ? 'تعديل الصنف' : 'صنف جديد', (close, general) => {
      const fields = {
        name: field('اسم الصنف', input({ value: product ? product.name : '', maxlength: Core.LIMITS.name, autofocus: true, placeholder: 'مثلاً: رز مصري 1 كجم' }), { hint: 'زي ما الزبون هيشوفه على الفاتورة.' }),
        category: field('القسم', select(Core.CATEGORIES, product ? product.category : 'grocery'), { hint: 'عشان تلاقيه بسرعة في شاشة البيع.' }),
        barcode: field('الباركود', input({ value: product ? product.barcode : '', maxlength: Core.LIMITS.barcode, class: 'num' }), { hint: product ? 'الرقم اللي على العبوة تحت الخطوط.' : 'الرقم اللي على العبوة. سيبه فاضي ونعمل له واحد.' }),
        price: field('سعر البيع', moneyInput(product && product.price, { placeholder: 'مثلاً 38' }), { suffix: 'ج.م', hint: 'اللي الزبون بيدفعه في الواحد.' }),
        minStock: field('نبّهني لما يفضل', qtyInput(product ? product.minStock : 5), { suffix: 'قطعة', hint: 'لما يوصل للعدد ده هنقول لك «قرب يخلص».' })
      };
      if (!product) {
        fields.openingQty = field('عندك منه كام دلوقتي؟', qtyInput(null, { placeholder: '0' }), { suffix: 'قطعة', hint: 'لو لسه مجاش سيبها فاضية.' });
        fields.openingCost = field('الواحد واقف عليك بكام؟', moneyInput(0, { placeholder: 'مثلاً 31.50' }), { suffix: 'ج.م', hint: 'سعر الشرا، عشان نحسب مكسبك.' });
      }
      const hint = h('p', { class: 'warn', role: 'status' });
      const checkPrice = () => {
        const price = Core.parseMoney(fields.price.control.value);
        const cost = product ? Core.averageCost(product) : Core.parseMoney(fields.openingCost.control.value);
        hint.textContent = price && cost && price < cost ? `خد بالك: هتبيعه بأقل من اللي واقف عليك بيه (${moneyText(cost)}).` : '';
      };
      fields.price.control.addEventListener('input', checkPrice);
      if (!product) fields.openingCost.control.addEventListener('input', checkPrice);
      const blank = (control) => control.value.trim() === '';
      return {
        content: [h('div', { class: 'form-grid' }, Object.values(fields).map((f) => f.root)), hint],
        submitLabel: product ? 'احفظ التعديل' : 'ضيف الصنف',
        submit() {
          const values = {
            name: fields.name.control.value,
            category: fields.category.control.value,
            price: Core.parseMoney(fields.price.control.value),
            minStock: Core.parseQty(fields.minStock.control.value)
          };
          if (!product) {
            values.openingQty = blank(fields.openingQty.control) ? 0 : Core.parseQty(fields.openingQty.control.value);
            if (values.openingQty === null) return showProblem({ code: 'openingQty', message: 'اكتب كمية صحيحة.' }, fields, general);
            values.openingCost = Core.parseMoney(fields.openingCost.control.value);
          }
          const result = mutate((s) => {
            values.barcode = !product && blank(fields.barcode.control) ? Core.freeBarcode(s) : fields.barcode.control.value;
            return product ? Core.editProduct(s, id, values) : Core.addProduct(s, values, Date.now());
          });
          if (!result.ok) return showProblem(result, fields, general);
          close();
          return toast(product ? 'اتحفظ التعديل.' : `«${result.product.name}» اتضاف وظهر في شاشة البيع.`);
        }
      };
    });
  }

  function openPurchase(id) {
    const product = Core.findProduct(state, id);
    if (!product) return gone('الصنف ده');
    openForm(`وصلت بضاعة: ${product.name}`, (close, general) => {
      let mode = 'total';
      const last = Core.lastUnitCost(state, id);
      const fields = {
        qty: field('وصلك كام واحدة؟', qtyInput(null, { autofocus: true, placeholder: 'مثلاً 24' }), { suffix: 'قطعة', hint: `عندك دلوقتي ${product.onHand}.` }),
        total: field('دفعت فيها كام؟', moneyInput(0, { placeholder: 'مثلاً 500' }), { suffix: 'ج.م', hint: last ? `آخر مرة اشتريت الواحد بـ ${moneyText(last)}.` : null })
      };
      const modes = choice('السعر ده', [['total', 'للكمية كلها'], ['unit', 'للواحد']], mode, (key) => {
        mode = key;
        preview();
      });
      const methods = choice('الدفع', Object.entries(Core.PURCHASE_METHODS), 'cash', () => {});
      const result = h('p', { class: 'preview', role: 'status' });
      const read = () => {
        const qty = Core.parseQty(fields.qty.control.value);
        const cost = Core.parseMoney(fields.total.control.value);
        return { qty, total: qty && cost !== null ? (mode === 'unit' ? qty * cost : cost) : null };
      };
      const preview = () => {
        const { qty, total } = read();
        const outcome = qty && total ? Core.receivePurchase(state, { productId: id, qty, total, method: 'cash' }, Date.now()) : null;
        if (!outcome || !outcome.ok) return result.replaceChildren(qty ? 'اكتب دفعت فيها كام.' : 'اكتب وصلك كام واحدة.');
        const after = Core.findProduct(outcome.state, id);
        const average = Core.averageCost(after);
        return result.replaceChildren('إجمالي الشراء ', money(total), '. هيبقى عندك ', number(after.onHand), '، والواحد واقف عليك في المتوسط بـ ', money(average), '.',
          average > product.price ? ' خد بالك: ده أعلى من سعر البيع.' : '');
      };
      fields.qty.control.addEventListener('input', preview);
      fields.total.control.addEventListener('input', preview);
      preview();
      return {
        content: [fields.qty.root, fields.total.root, group('المبلغ اللي كتبته ده تمن', modes.root), group('الفلوس خرجت منين؟', methods.root, 'لو من الدرج هتتخصم منه في تقفيل اليوم.'), result],
        submitLabel: 'سجّل البضاعة',
        submit() {
          const { qty, total } = read();
          const outcome = mutate((s) => Core.receivePurchase(s, { productId: id, qty, total, method: methods.value }, Date.now()));
          if (!outcome.ok) return showProblem(outcome, fields, general);
          close();
          return toast(`وصل ${qty} من «${product.name}»، وبقى عندك ${Core.findProduct(state, id).onHand}.`);
        }
      };
    }, { class: 'narrow' });
  }

  function openAdjust(id) {
    const product = Core.findProduct(state, id);
    if (!product) return gone('الصنف ده');
    const expected = product.onHand;
    openForm(`العدد مش مظبوط: ${product.name}`, (close, general) => {
      const fields = {
        counted: field('لقيت على الرف كام؟', qtyInput(null, { autofocus: true }), { suffix: 'قطعة', hint: `المتسجل عندنا ${expected}. عدّ اللي على الرف واكتبه.` }),
        reason: field('إيه اللي حصل؟', select(Core.REASONS, 'count'), { hint: 'بيظهر في حركة الصنف عشان تراجعه بعدين.' })
      };
      if (expected === 0) fields.unitCost = field('الواحد واقف عليك بكام؟', moneyInput(Core.lastUnitCost(state, id)), { suffix: 'ج.م', hint: 'آخر سعر شرا متسجل.' });
      const result = h('p', { class: 'preview', role: 'status' });
      const read = () => ({
        productId: id,
        counted: Core.parseQty(fields.counted.control.value, Core.LIMITS.onHand),
        reason: fields.reason.control.value,
        unitCost: fields.unitCost ? Core.parseMoney(fields.unitCost.control.value) : undefined,
        expected
      });
      const preview = () => {
        const outcome = Core.adjustStock(state, read(), Date.now());
        if (!outcome.ok) return result.replaceChildren('الفرق وقيمته هيظهروا هنا.');
        const { qty, value } = outcome.adjustment;
        return result.replaceChildren(qty < 0 ? 'ناقص ' : 'زيادة ', number(Math.abs(qty)), ' بقيمة ', money(Math.abs(value)),
          qty < 0 ? '، وهتتخصم من المكسب.' : '، وهتتضاف للمكسب.');
      };
      Object.values(fields).forEach((f) => f.control.addEventListener('input', preview));
      preview();
      return {
        content: [...Object.values(fields).map((f) => f.root), result],
        submitLabel: 'سجّل العدد',
        submit() {
          const outcome = mutate((s) => Core.adjustStock(s, read(), Date.now()));
          if (!outcome.ok) return showProblem(outcome, fields, general);
          close();
          return toast(`عدد «${product.name}» بقى ${Core.findProduct(state, id).onHand}.`);
        }
      };
    }, { class: 'narrow' });
  }

  /* ==================== 4. Expenses ==================== */

  /** Labelled horizontal bars. rows: [{ label, value (piasters), note }] */
  function bars(rows, className) {
    const top = Math.max(1, ...rows.map((r) => r.value));
    return h('ul', { class: 'bars ' + (className || '') }, rows.map((row) => {
      const fill = h('span', { class: 'bar-fill' });
      fill.style.inlineSize = `${Math.max(0, (row.value / top) * 100)}%`;
      return h('li', {}, h('span', { class: 'bar-label' }, row.label, row.note && h('small', {}, row.note)), h('span', { class: 'bar-value' }, money(row.value)), h('span', { class: 'bar-track' }, fill));
    }));
  }

  function expensesScreen(root) {
    let month = today().slice(0, 7);
    const general = h('p', { class: 'error', role: 'alert' });
    const fields = {
      amount: field('المبلغ', moneyInput(0, { placeholder: 'مثلاً 250' }), { suffix: 'ج.م', hint: 'اللي دفعته كله.' }),
      category: field('النوع', select({ '': 'اختار النوع', ...Core.EXPENSE_CATEGORIES }, ''), { hint: 'عشان تعرف فلوسك بتروح فين كل شهر.' }),
      note: field('ملاحظة (لو حابب)', input({ maxlength: Core.LIMITS.note, placeholder: 'مثلاً: فاتورة كهربا نوفمبر' })),
      day: field('التاريخ', input({ type: 'date', value: today(), max: today() }), { hint: 'يوم ما دفعت، مش يوم ما سجّلت.' })
    };
    let dayPicked = false;
    fields.day.control.addEventListener('input', () => { dayPicked = true; });
    /** A page left open past midnight must not book today's expense on yesterday. */
    const freshDay = () => {
      fields.day.control.max = today();
      if (!dayPicked) fields.day.control.value = today();
    };
    const methods = choice('الدفع', [['cash', 'كاش'], ['card', 'فيزا'], ['wallet', 'محفظة / إنستاباي']], 'cash', () => {}, 'methods');
    const form = h('form', {
      class: 'panel expense-form', novalidate: true,
      on: {
        submit(event) {
          event.preventDefault();
          general.textContent = '';
          freshDay();
          const result = mutate((s) => Core.addExpense(s, {
            amount: Core.parseMoney(fields.amount.control.value),
            category: fields.category.control.value,
            note: fields.note.control.value,
            method: methods.value,
            day: fields.day.control.value
          }, Date.now()));
          if (!result.ok) return showProblem(result, fields, general);
          fields.amount.control.value = '';
          fields.note.control.value = '';
          fields.category.control.value = '';
          month = result.expense.day.slice(0, 7);
          draw();
          return toast(`اتسجل ${moneyText(result.expense.amount)} (${Core.EXPENSE_CATEGORIES[result.expense.category]}).`);
        }
      }
    }, h('h2', {}, 'مصروف جديد'), fields.amount.root, fields.category.root, fields.day.root, fields.note.root, group('دفعته منين؟', methods.root, 'الكاش بيتخصم من فلوس الدرج.'), general,
      h('button', { type: 'submit', class: 'btn primary' }, 'سجّل المصروف'),
      h('p', { class: 'hint' }, 'شراء البضاعة ما يتكتبش هنا. افتح الصنف من «البضاعة» ودوس «وصلت بضاعة».'));

    const title = h('h2');
    const total = h('p', { class: 'month-total' });
    const split = h('div');
    const list = h('div', { class: 'panel flush' });
    const step = (count) => {
      const [y, m] = month.split('-').map(Number);
      month = Core.dayKey(new Date(y, m - 1 + count, 1, 12).getTime()).slice(0, 7);
      draw();
    };
    const older = iconButton('prev', 'الشهر اللي قبله', () => step(-1));
    const newer = iconButton('next', 'الشهر اللي بعده', () => step(1));

    const remove = (expense) => {
      const result = mutate((s) => Core.deleteExpense(s, expense.no));
      if (!result.ok) return toast(result.message);
      $('main').focus({ preventScroll: true });
      return toast('المصروف اتمسح.', { label: 'تراجع', run: () => { const back = mutate((s) => Core.restoreExpense(s, expense)); toast(back.ok ? 'المصروف رجع.' : back.message); } });
    };

    function draw() {
      const now = today();
      freshDay();
      const first = `${month}-01`;
      const last = `${month}-31`;
      const rows = state.expenses.filter((e) => e.day >= first && e.day <= last).sort((a, b) => (a.day === b.day ? b.no - a.no : a.day < b.day ? 1 : -1));
      const [y, m] = month.split('-').map(Number);
      title.textContent = `${MONTHS[m - 1]} ${y}`;
      total.replaceChildren(money(rows.reduce((s, e) => s + e.amount, 0)));
      newer.disabled = month >= now.slice(0, 7);
      older.disabled = !state.expenses.some((e) => e.day < first);
      const groups = new Map();
      rows.forEach((e) => groups.set(e.category, (groups.get(e.category) || 0) + e.amount));
      split.replaceChildren(rows.length
        ? bars(Array.from(groups, ([key, value]) => ({ label: Core.EXPENSE_CATEGORIES[key], value })).sort((a, b) => b.value - a.value), 'ink')
        : h('p', { class: 'hint' }, 'مفيش مصروفات في الشهر ده.'));
      list.hidden = !rows.length;
      list.replaceChildren(table('مصروفات الشهر', [
        { label: 'النوع', class: 'c-main', cell: (e) => [h('strong', {}, Core.EXPENSE_CATEGORIES[e.category]), e.note ? h('small', {}, e.note) : null].filter(Boolean) },
        { label: 'التاريخ', class: 'c-date', cell: (e) => dayText(e.day) },
        { label: 'الدفع', class: 'c-method', cell: (e) => Core.METHODS[e.method] },
        { label: 'المبلغ', class: 'c-total', cell: (e) => money(e.amount) },
        { hidden: 'مسح', class: 'c-action', cell: (e) => iconButton('trash', `امسح ${Core.EXPENSE_CATEGORIES[e.category]} ${moneyText(e.amount)}`, () => remove(e), { class: 'icon-btn faint' }) }
      ], rows, 't-expenses'));
    }
    root.append(h('div', { class: 'page-head' }, heading('المصاريف')), lead('سجّل هنا كل حاجة بتدفعها غير البضاعة: إيجار، كهربا، مرتبات. بتتخصم من مكسبك لوحدها.'),
      h('div', { class: 'expenses' }, form, h('div', { class: 'stack' },
        h('section', { class: 'panel' }, h('div', { class: 'month' }, older, title, newer), total, split), list)));
    draw();
    return draw;
  }

  /* ==================== Customers who buy on account ==================== */

  /** A new customer, or the name and phone of one who is already there. */
  function openCustomerForm(done, customer) {
    openForm(customer ? 'بيانات الزبون' : 'زبون جديد', (close, general) => {
      const fields = {
        name: field('اسم الزبون', input({ maxlength: Core.LIMITS.customer, autofocus: true, placeholder: 'مثلاً: أم كريم', value: customer ? customer.name : '' }), { hint: 'الاسم اللي بتعرفه بيه، عشان تلاقيه بسرعة.' }),
        phone: field('رقم موبايله (لو حابب)', input({ type: 'tel', inputmode: 'tel', dir: 'ltr', class: 'num phone', maxlength: 20, placeholder: '01012345678', value: customer ? customer.phone : '' }), { hint: 'عشان رسالة التذكير تفتح على رقمه في الواتساب.' })
      };
      if (!customer) fields.opening = field('عليه كام من قبل كده؟', moneyInput(0, { placeholder: '0' }), { suffix: 'ج.م', hint: 'انقله من الكشكول. لو مش عليه حاجة سيبه فاضي.' });
      return {
        content: Object.values(fields).map((f) => f.root),
        submitLabel: customer ? 'احفظ التعديل' : 'ضيف الزبون',
        submit() {
          const values = { name: fields.name.control.value, phone: fields.phone.control.value };
          if (!customer) values.opening = fields.opening.control.value.trim() === '' ? 0 : Core.parseMoney(fields.opening.control.value);
          const result = mutate((s) => (customer ? Core.editCustomer(s, customer.id, values) : Core.addCustomer(s, values, Date.now())));
          if (!result.ok) return showProblem(result, fields, general);
          close();
          return done(result.customer);
        }
      };
    }, { class: 'narrow' });
  }

  const owesText = (balance) => (balance > 0 ? 'عليه' : balance < 0 ? 'ليه عندك' : 'خالص');

  function customersScreen(root) {
    const total = h('div');
    const results = h('div', { class: 'panel flush' });
    const search = input({ type: 'search', placeholder: 'مثلاً: أم كريم', 'aria-label': 'دوّر باسم الزبون', maxlength: 40 });
    const draw = () => {
      const owed = Core.balances(state);
      const debts = Array.from(owed.values()).filter((v) => v > 0);
      const key = Core.searchKey(search.value);
      total.replaceChildren(h('section', { class: 'owed' }, h('h2', {}, 'ليك برّه'), h('p', { class: 'drawer-number' }, money(debts.reduce((s, v) => s + v, 0))),
        h('p', {}, debts.length ? `عند ${debts.length === 1 ? 'زبون واحد' : counted(debts.length, 'زبون', 'زبونين', 'زباين')}` : 'محدش عليه حاجة.')));
      const rows = state.customers.filter((c) => !key || Core.searchKey(c.name).includes(key)).sort((a, b) => owed.get(b.id) - owed.get(a.id) || a.id - b.id);
      if (!rows.length) {
        results.replaceChildren(key ? empty('مفيش زبون بالاسم ده', 'جرّب جزء من الاسم.') : empty('لسه مفيش زباين على الحساب', 'ضيف زبون من هنا، أو اختار «على الحساب» وإنت بتحاسبه.'));
        return;
      }
      const last = new Map();
      for (const s of state.sales) if (s.customerId !== null) last.set(s.customerId, s.day);
      results.replaceChildren(table('حسابات الزباين', [
        { label: 'الزبون', class: 'c-main', cell: (c) => [h('span', { class: 'face', 'aria-hidden': 'true' }, Array.from(c.name)[0]), button(c.name, { class: 'row-link', 'aria-label': `افتح حساب ${c.name}` }, () => openCustomer(c.id))] },
        { label: 'آخر مرة اشترى', class: 'c-date', cell: (c) => (last.has(c.id) ? dayText(last.get(c.id)) : 'لسه') },
        { label: 'الحساب', class: 'c-total', cell: (c) => [h('small', {}, owesText(owed.get(c.id))), owed.get(c.id) ? money(Math.abs(owed.get(c.id))) : ''] },
        { hidden: 'تحصيل', class: 'c-action', cell: (c) => (owed.get(c.id) > 0 ? button('سجّل سداد', { class: 'btn small', 'aria-label': `سجّل إن ${c.name} سدّد` }, () => openPayment(c.id)) : '') }
      ], rows, 't-customers linked'));
    };
    search.addEventListener('input', draw);
    results.addEventListener('click', (event) => {
      const link = !event.target.closest('button') && event.target.closest('tbody tr')?.querySelector('.row-link');
      if (link) link.click();
    });
    root.append(
      h('div', { class: 'page-head' }, heading('حسابات الزباين'), h('div', { class: 'actions' }, button('زبون جديد', { class: 'btn primary' }, () => openCustomerForm((c) => toast(`«${c.name}» اتضاف. وإنت بتحاسبه اختار «على الحساب».`)), 'plus'))),
      lead('بدل كشكول الحساب: كل زبون واخد حاجة ولسه مدفعش، وعليه كام، ودفع إمتى.'),
      total,
      h('div', { class: 'toolbar' }, group('دوّر باسم الزبون', h('div', { class: 'search' }, icon('search'), search))),
      results);
    draw();
    return draw;
  }

  function openCustomer(id) {
    const customer = Core.findCustomer(state, id);
    if (!customer) return gone('الزبون ده');
    const { rows, balance } = Core.accountOf(state, id);
    const names = { opening: 'حساب قديم', paidback: 'رجّعنا له فلوس', sale: 'أخد بضاعة', return: 'رجّع بضاعة', payment: 'سدّد' };
    const text = balance > 0
      ? `أهلاً ${customer.name}، حسابك في ${shopName()} لحد ${fullDate(today())}: ${moneyText(balance)}. تنوّرنا في أي وقت، وشكراً ليك.`
      : `أهلاً ${customer.name}، حسابك في ${shopName()} خالص. شكراً ليك.`;
    openDialog(customer.name, (close) => {
      const share = sharing(text, 'الرسالة', customer.phone);
      return {
        body: [
          h('p', { class: 'balance' + (balance > 0 ? ' owes' : '') }, h('span', {}, balance ? owesText(balance) : 'حسابه خالص'), balance ? money(Math.abs(balance)) : null),
          balance > 0 ? h('div', { class: 'reminder' }, h('p', { class: 'label' }, 'رسالة تذكير جاهزة'), h('p', {}, text), h('div', { class: 'actions' }, share.buttons), share.manual) : null,
          h('div', { class: 'actions contact' }, h('p', { class: 'hint' }, customer.phone ? ['موبايله ', number(customer.phone)] : 'مفيش رقم موبايل. ضيفه عشان التذكير يروح له على طول.'), button('عدّل الاسم أو الرقم', { class: 'btn small' }, () => { close(); openCustomerForm(() => openCustomer(id), customer); })),
          h('h3', {}, 'كشف الحساب'),
          rows.length ? paged(rows.slice().reverse(), 20, (shown) => table(`كشف حساب ${customer.name}`, [
            { label: 'اللي حصل', class: 'c-main', cell: (r) => [h('strong', {}, names[r.type]), h('small', {}, r.type === 'opening' ? 'من قبل البرنامج' : r.method ? Core.METHODS[r.method] : `فاتورة ${r.ref}`)] },
            { label: 'التاريخ', class: 'c-date', cell: (r) => `${dayText(r.day)}، ${timeText(r.ts)}` },
            { label: 'المبلغ', class: 'c-qty', cell: (r) => number(`${r.amount > 0 ? '+' : ''}${Core.formatAmount(r.amount)}`) },
            { label: 'بقى عليه', class: 'c-balance', cell: (r) => number(Core.formatAmount(r.balance)) }
          ], shown, 't-moves')) : empty('لسه مأخدش حاجة على الحساب', 'وإنت بتحاسبه اختار «على الحساب» وبعدين اسمه.')
        ].filter(Boolean),
        footer: balance > 0 ? [button('سجّل إنه سدّد', { class: 'btn primary', autofocus: true }, () => { close(); openPayment(id); })] : balance < 0 ? [button('سجّل إنك رجّعت له فلوسه', { class: 'btn primary', autofocus: true }, () => { close(); openPayment(id); })] : null
      };
    });
  }

  function openPayment(id) {
    const customer = Core.findCustomer(state, id);
    if (!customer) return gone('الزبون ده');
    const owes = Core.accountOf(state, id).balance;
    const out = owes < 0; // the shop holds the customer's money and hands it back
    const balance = Math.abs(owes);
    openForm(out ? `رجّع فلوس لـ${customer.name}` : `${customer.name} بيسدّد`, (close, general) => {
      const amount = field(out ? 'رجّعت له كام؟' : 'دفع كام؟', moneyInput(balance, { autofocus: true }), { suffix: 'ج.م', hint: out ? `اللي ليه عندك كله ${moneyText(balance)}.` : `اللي عليه كله ${moneyText(balance)}. لو دفع جزء اكتبه.` });
      const methods = choice('الدفع', Object.entries(Core.PAID_METHODS).map(([key, label]) => [key, key === 'wallet' ? 'محفظة / إنستاباي' : label]), 'cash', () => {});
      const result = h('p', { class: 'preview', role: 'status' });
      const preview = () => {
        const paid = Core.parseMoney(amount.control.value);
        result.replaceChildren(...(paid && paid <= balance ? (paid === balance ? ['حسابه هيبقى خالص.'] : [out ? 'هيفضل ليه ' : 'هيفضل عليه ', money(balance - paid), '.']) : ['الباقي هيظهر هنا.']));
      };
      amount.control.addEventListener('input', preview);
      preview();
      return {
        content: [amount.root, group(out ? 'رجّعتها إزاي؟' : 'دفع إزاي؟', methods.root, out ? 'الكاش بيتخصم من فلوس الدرج.' : 'الكاش بيتضاف لفلوس الدرج.'), result],
        submitLabel: out ? 'سجّل إنه أخد فلوسه' : 'سجّل السداد',
        submit() {
          const outcome = mutate((s) => Core.addPayment(s, { customerId: id, amount: Core.parseMoney(amount.control.value), out, method: methods.value }, Date.now()));
          if (!outcome.ok) return showProblem(outcome, { amount }, general);
          close();
          beep([[1320, 0, 0.12], [1760, 0.11, 0.22]]);
          const left = Math.abs(Core.accountOf(state, id).balance);
          const undo = { label: 'تراجع', run: () => { const back = mutate((s) => Core.undoPayment(s, outcome.payment.no)); toast(back.ok ? 'اتراجعنا، والحساب رجع زي ما كان.' : back.message); } };
          return toast(`${out ? `رجّعت لـ«${customer.name}»` : `«${customer.name}» سدّد`} ${moneyText(outcome.payment.amount)}${left ? `، وفاضل ${out ? 'ليه' : 'عليه'} ${moneyText(left)}` : '، وحسابه بقى خالص'}.`, undo);
        }
      };
    }, { class: 'narrow' });
  }

  /* ==================== End of the day ==================== */

  const drawerTag = (off) => h('span', { class: 'tag ' + (off ? (off < 0 ? 'tag-out' : 'tag-low') : 'tag-ok') }, off ? null : icon('check'), off ? [off < 0 ? 'ناقص ' : 'زيادة ', money(Math.abs(off))] : 'مظبوط');

  /** The drawer is counted first and compared after, so nobody counts towards the answer. */
  function openClosing() {
    openForm('تقفيل اليوم', (close, general) => {
      const total = h('output', { class: 'count-total' });
      const counts = [20000, 10000, 5000, 2000, 1000, 500].map((note) => {
        const label = Core.formatAmount(note);
        const box = qtyInput(null, { 'aria-label': `عدد ورق الـ${label} جنيه`, placeholder: '0', maxlength: 4 });
        const worth = h('span', { class: 'count-worth' });
        const set = (value) => { box.value = value ? String(value) : ''; update(); };
        const read = () => (box.value.trim() === '' ? 0 : Core.parseQty(box.value));
        box.addEventListener('input', () => update());
        return { note, read, worth, typed: () => box.value.trim() !== '', el: h('li', {}, banknote(note),
          h('span', { class: 'stepper' }, iconButton('plus', `زوّد ورقة ${label}`, () => set((read() || 0) + 1)), box, iconButton('minus', `قلل ورقة ${label}`, () => set(Math.max(0, (read() || 0) - 1)))), worth) };
      });
      const coins = field('الفكة والمعدن', moneyInput(0, { placeholder: '0' }), { suffix: 'ج.م', hint: 'اللي أقل من 5 جنيه، مجموعه كله.' });
      coins.control.addEventListener('input', () => update());
      const reckon = () => {
        const loose = coins.control.value.trim() === '' ? 0 : Core.parseMoney(coins.control.value);
        const parts = counts.map((c) => c.read());
        return loose === null || parts.includes(null) ? null : parts.reduce((s, n, i) => s + n * counts[i].note, loose);
      };
      function update() {
        for (const c of counts) c.worth.replaceChildren(money((c.read() || 0) * c.note));
        const sum = reckon();
        total.replaceChildren(sum === null ? 'فيه رقم مش مكتوب صح' : money(sum));
        general.textContent = '';
      }
      update();
      return {
        content: [
          h('p', { class: 'hint' }, `عدّ كل اللي في الدرج، ومعاه الفكة اللي بدأت بيها. ${isOwner() ? 'بعدها هنقول لك مظبوط ولا فيه فرق.' : 'العدد بيتسجل ويوصل لصاحب المحل.'}`),
          new Date().getHours() < Core.DAY_STARTS ? h('p', { class: 'preview' }, `بتقفّل يوم ${WEEKDAYS[Core.dayDate(today()).getDay()]}. البيع بعد نص الليل محسوب عليه لحد الساعة 5 الصبح.`) : null,
          h('ul', { class: 'counts' }, counts.map((c) => c.el)), coins.root,
          h('p', { class: 'count-line' }, h('span', {}, 'اللي عدّيته'), total)
        ],
        submitLabel: isOwner() ? 'قارن بالمتسجل' : 'سجّل العدّ',
        submit() {
          const counted = reckon();
          const typed = coins.control.value.trim() !== '' || counts.some((c) => c.typed());
          if (counted === null || !typed) { general.textContent = counted === null ? 'فيه رقم مش مكتوب صح. راجعه.' : 'اكتب عدد الورق أو الفكة. لو الدرج فاضي اكتب 0.'; return; }
          const result = mutate((s) => Core.closeDay(s, { counted, byOwner: isOwner() }, Date.now()));
          if (!result.ok) { general.textContent = result.message; return; }
          close();
          openClosed(result.closing);
        }
      };
    }, { class: 'narrow' });
  }

  function openClosed(closing) {
    const off = closing.counted - closing.expected;
    const r = Core.report(state, closing.day, closing.day);
    const cash = Core.cashOfDay(state, closing.day);
    if (!isOwner()) return openCounted(closing);
    const verdict = off === 0 ? 'الدرج مظبوط' : off < 0 ? 'الدرج ناقص' : 'الدرج فيه زيادة';
    const lines = [
      ['بعت بـ', r.netSales + r.vat], ['فيزا ومحفظة', r.byMethod.card + r.byMethod.wallet], ['على الحساب', r.byMethod.credit]
    ].filter(([, value], i) => !i || value);
    // These add up to what should be in the drawer, line by line.
    const drawer = [
      ['كان فيه أول اليوم', closing.expected - cash.net], ['بيع كاش', cash.sales], ['زباين سددوا', cash.collected], ['رجعت من حساب زبون', 0 - cash.handedBack],
      ['مصاريف', 0 - cash.expenses], ['شراء بضاعة', 0 - cash.purchases], ['رجعت لزباين', 0 - cash.refunds]
    ].filter(([, value], i) => i < 2 || value);
    const text = [`تقفيل ${shopName()}`, `يوم ${fullDate(closing.day)}، اتعدّ ${timeText(closing.ts)}`, '', `الفواتير: ${r.invoices}`, ...lines.map(([label, value]) => `${label}: ${moneyText(value)}`),
      `صافي المكسب: ${moneyText(r.netProfit)}`, '', 'الدرج:', ...drawer.map(([label, value]) => `${label}: ${moneyText(value)}`),
      `المفروض في الدرج: ${moneyText(closing.expected)}`, `اتعدّ: ${moneyText(closing.counted)}`, off ? `${verdict} ${moneyText(Math.abs(off))}` : verdict].join('\n');
    openDialog('نتيجة العدّ', (close) => {
      const share = sharing(text, 'ملخص اليوم');
      const line = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, value));
      return {
        body: [
          h('div', { class: 'verdict ' + (off === 0 ? 'good' : off < 0 ? 'bad' : 'extra') }, icon(off === 0 ? 'check' : 'low'), h('p', {}, h('strong', {}, verdict), off ? money(Math.abs(off)) : h('span', {}, 'اللي عدّيته هو اللي متسجل بالظبط.'))),
          h('dl', { class: 'sheet-lines' }, drawer.map(([label, value]) => line(label, money(value))), h('div', { class: 'sum' }, h('dt', {}, 'المفروض في الدرج'), h('dd', {}, money(closing.expected))), line('اللي عدّيته', money(closing.counted))),
          off ? h('p', { class: 'hint' }, off < 0 ? 'راجع لو فيه مصروف أو بضاعة اتدفعت من الدرج ومتسجلتش.' : 'راجع لو فيه بيعة أو سداد دخل الدرج ومتسجلش.') : null,
          h('h3', {}, 'ملخص اليوم'),
          h('dl', { class: 'sheet-lines' }, line('الفواتير', number(r.invoices)), lines.map(([label, value]) => line(label, money(value))), line('صافي المكسب', money(r.netProfit))),
          share.manual
        ].filter(Boolean),
        footer: [h('div', { class: 'actions' }, share.buttons, off ? button('عدّ تاني', {}, () => { close(); openClosing(); }) : null, button('تمام', { class: 'btn primary', autofocus: true }, close))]
      };
    }, { class: 'narrow' });
  }

  /** The employee's side of the count: no expected amount, so a shortage cannot be typed away. */
  function openCounted(closing) {
    openDialog('اتسجل العدّ', (close) => ({
      body: [
        h('div', { class: 'verdict good' }, icon('check'), h('p', {}, h('strong', {}, 'عدّيت'), money(closing.counted))),
        h('p', { class: 'hint' }, 'العدد وصل لصاحب المحل ومعاه الوقت. لو غلطت في العدّ تقدر تعدّ تاني، والعدّتين هيتسجلوا.')
      ],
      footer: [button('تمام', { class: 'btn primary', autofocus: true }, close), button('عدّ تاني', {}, () => { close(); openClosing(); })]
    }), { class: 'narrow' });
  }

  /* ==================== What to buy ==================== */

  const lasts = (w) => (!w.product.onHand ? 'خلص' : w.daysLeft === null ? 'قرب يخلص' : w.daysLeft < 1 ? 'يخلص النهارده' : w.daysLeft === 1 ? 'يخلص بكرة' : `يكفّي ${countDays(w.daysLeft)}`);

  function openOrder() {
    const wanted = Core.shoppingList(state, today());
    if (!wanted.length) return toast('كل البضاعة مكفّياك. مفيش حاجة مستعجلة.');
    const chosen = new Map(wanted.map((w) => [w.product.id, w.qty]));
    openDialog('طلب بضاعة', () => {
      const total = h('output', { class: 'count-total' });
      const foot = h('div', { class: 'actions' });
      const manual = h('div');
      const update = () => {
        const rows = wanted.filter((w) => chosen.get(w.product.id) > 0);
        total.replaceChildren(money(rows.reduce((s, w) => s + Core.lastUnitCost(state, w.product.id) * chosen.get(w.product.id), 0)));
        const text = [`طلب بضاعة لـ${shopName()}`, fullDate(today()), '', ...rows.map((w) => `${w.product.name}: ${chosen.get(w.product.id)}`)].join('\n');
        const share = sharing(text, 'الطلب');
        foot.replaceChildren(...(rows.length ? share.buttons : [h('p', { class: 'hint' }, 'اكتب كمية لصنف واحد على الأقل.')]));
        manual.replaceChildren(share.manual);
      };
      const items = wanted.map((w) => {
        const id = w.product.id;
        const box = qtyInput(w.qty, { 'aria-label': `كمية ${w.product.name} في الطلب`, maxlength: 5 });
        const set = (value) => { chosen.set(id, value); if (document.activeElement !== box) box.value = String(value); update(); };
        box.addEventListener('input', () => set(Core.parseQty(box.value) || 0));
        box.addEventListener('change', () => { box.value = String(chosen.get(id)); });
        return h('li', {}, h('span', {}, h('strong', {}, w.product.name), h('small', {}, `${lasts(w)}${w.product.onHand ? `، فاضل ${w.product.onHand}` : ''}`)),
          h('span', { class: 'stepper' }, iconButton('plus', `زوّد ${w.product.name}`, () => set(chosen.get(id) + 1)), box, iconButton('minus', `قلل ${w.product.name}`, () => set(Math.max(0, chosen.get(id) - 1)))));
      });
      update();
      return {
        body: [h('p', { class: 'hint' }, 'الكميات مقترحة عشان تكفّيك 10 أيام بنفس سرعة البيع. غيّرها زي ما تحب، وابعتها للمورد.'),
          h('ul', { class: 'return-lines' }, items), h('p', { class: 'count-line' }, h('span', {}, 'هيكلّفك حوالي'), total), manual],
        footer: [foot]
      };
    }, { class: 'narrow' });
  }

  /* ==================== 5. Dashboard ==================== */

  let period = '1';
  let showMore = false;
  let chartAsTable = false;
  let stopWatching = () => {};

  const PERIODS = {
    1: { label: 'النهارده', when: 'النهارده', before: 'عن امبارح لحد نفس الساعة' },
    7: { label: '7 أيام', when: 'في 7 أيام', before: 'عن الـ7 أيام اللي قبلها، لحد نفس الساعة' },
    30: { label: '30 يوم', when: 'في 30 يوم', before: 'عن الـ30 يوم اللي قبلها، لحد نفس الساعة' }
  };

  /** Change against the previous period; a zero or negative past has no honest percentage. */
  function comparison(now, before, moreIsGood) {
    if (before === null || before === 0) return h('span', { class: 'delta' }, 'مفيش قبلها');
    if (before < 0) return h('span', { class: 'delta' }, 'كان ', money(before));
    const percent = Math.round(((now - before) / before) * 100);
    if (percent === 0) return h('span', { class: 'delta' }, 'زي الفترة اللي قبلها');
    const up = percent > 0;
    return h('span', { class: `delta ${up === moreIsGood ? 'good' : 'bad'}` }, icon(up ? 'up' : 'down'),
      h('span', { class: 'sr-only' }, up ? 'زاد ' : 'قل '), number(`${Math.abs(percent).toLocaleString('en-US')}%`));
  }

  function dashboardScreen(root) {
    const content = h('div', { class: 'dash' });
    const periodChoice = choice('الفترة', Object.entries(PERIODS).map(([key, p]) => [key, p.label]), period, (key) => { period = key; draw(); }, 'segments');

    function draw() {
      const now = Date.now();
      const day = Core.dayOf(now);
      const span = Core.periods(day, Number(period));
      const r = Core.report(state, span.from, span.to);
      const past = Core.report(state, span.previousFrom, span.previousTo, { untilMinute: Core.minuteOfDay(now) });
      // A previous period that starts before the first record would make any growth look huge.
      const known = state.movements.length > 0 && state.movements[0].day <= span.previousFrom;
      const comparable = known && past.invoices > 0;
      const compare = (field, moreIsGood) => (comparable ? comparison(r[field], past[field], moreIsGood) : null);
      const profitDelta = compare('netProfit', true);
      const loss = r.netProfit < 0;
      const profitName = `${loss ? 'خسرت' : 'كسبت'} ${PERIODS[period].when}`;
      const cash = Core.cashOfDay(state, day);

      const surplus = r.losses < 0;
      const term = (sign, label, value) => h('div', {}, h('dt', {}, sign && h('span', { class: 'sign' }, sign), label), h('dd', {}, money(value)));
      const hero = h('section', { class: 'hero', 'aria-label': profitName },
        h('div', { class: 'hero-main' },
          h('h2', {}, profitName),
          h('p', { class: 'hero-number' }, money(Math.abs(r.netProfit))),
          h('p', { class: 'hero-delta' }, profitDelta,
            profitDelta && profitDelta.querySelector('.icon') ? h('span', {}, ' ', PERIODS[period].before) : null)),
        h('dl', { class: 'equation' },
          term('', 'بعت بـ', r.netSales),
          term('−', 'تمن البضاعة عليك', r.cogs),
          r.losses ? term(surplus ? '+' : '−', surplus ? 'زيادة في العدّ' : 'ناقص أو تالف', Math.abs(r.losses)) : null,
          term('−', 'المصاريف', r.expenses),
          term('=', loss ? 'خسارتك' : 'مكسبك', Math.abs(r.netProfit))));

      const tile = (label, value, delta, note) => h('div', {}, h('dt', {}, label), h('dd', { class: 'tile-value' }, value), h('dd', {}, delta), note && h('dd', { class: 'note' }, note));
      const tiles = h('dl', { class: 'panel numbers' },
        tile('المبيعات', money(r.netSales), compare('netSales', true), r.refunds ? `بعد مرتجع ${moneyText(r.refunds)}` : null),
        tile('الفواتير', number(r.invoices), compare('invoices', true)),
        tile('متوسط الفاتورة', r.average === null ? 'لسه' : money(r.average), r.average === null ? '' : compare('average', true)),
        tile('المصاريف', money(r.expenses), compare('expenses', false)),
        r.vat ? tile('ضريبة محصّلة', money(r.vat), 'مش محسوبة في المبيعات') : null);

      const cashLine = (label, value) => h('div', {}, h('dt', {}, label), h('dd', {}, money(value)));
      // Every day starts with the same change in the drawer.
      const inDrawer = state.settings.float + cash.net;
      const drawer = h('section', { class: 'panel drawer' }, h('h2', {}, inDrawer < 0 ? 'دفعت من الدرج أكتر من اللي فيه بـ' : 'المفروض في الدرج دلوقتي'), h('p', { class: 'drawer-number' }, money(Math.abs(inDrawer))),
        h('dl', {}, cashLine('كان فيه أول اليوم', state.settings.float), cashLine('بيع كاش', cash.sales), cash.collected ? cashLine('زباين سددوا', cash.collected) : null, cash.handedBack ? cashLine('رجعت من حساب زبون', 0 - cash.handedBack) : null, cash.refunds ? cashLine('رجعت لزباين', 0 - cash.refunds) : null,
          cash.expenses ? cashLine('مصاريف', 0 - cash.expenses) : null, cash.purchases ? cashLine('شراء بضاعة', 0 - cash.purchases) : null),
        button('عدّ الدرج وقفّل اليوم', {}, openClosing, 'drawer'));

      const nameOf = (id) => Core.findProduct(state, id).name;
      const best = r.topProducts.slice(0, 6);
      const top = h('section', { class: 'panel' }, h('h2', {}, 'أكتر حاجة بتبيع'),
        best.length ? bars(best.map((p) => ({ label: nameOf(p.productId), note: countUnits(p.qty), value: p.net }))) : empty('لسه مفيش بيع', 'بيع حاجة وهتظهر هنا.'));
      const paid = h('section', { class: 'panel' }, h('h2', {}, 'اتدفع إزاي', r.vat ? h('small', {}, 'شامل الضريبة') : null),
        bars(Object.entries(r.byMethod).map(([key, value]) => ({ label: Core.METHODS[key], value }))));
      const spent = h('section', { class: 'panel' }, h('h2', {}, 'المصاريف راحت فين'),
        r.expensesByCategory.length ? bars(r.expensesByCategory.map((e) => ({ label: Core.EXPENSE_CATEGORIES[e.category], value: e.amount })), 'ink') : h('p', { class: 'hint' }, 'مفيش مصاريف في الفترة دي.'));

      const wanted = Core.shoppingList(state, day);
      const low = h('section', { class: 'panel' }, h('h2', {}, 'اشتري إيه؟'),
        wanted.length ? h('p', { class: 'hint' }, 'محسوبة من سرعة البيع عندك في آخر أسبوعين.') : null,
        wanted.length ? h('ul', { class: 'low-list' }, wanted.slice(0, 5).map((w) => h('li', {}, h('span', {}, w.product.name), h('span', { class: 'low-when' + (w.product.onHand ? '' : ' none') }, lasts(w)), h('span', { class: 'low-qty' }, 'فاضل ', number(w.product.onHand))))) : h('p', { class: 'hint' }, state.products.length ? 'كل البضاعة مكفّياك. مفيش حاجة مستعجلة.' : 'ضيف بضاعتك وهنقول لك هنا إيه اللي قرب يخلص.'),
        wanted.length ? button('جهّز طلب للمورد', { class: 'btn' }, openOrder, 'order') : null);

      const owed = Array.from(Core.balances(state).values()).filter((v) => v > 0);
      const habit = Core.habits(state, day);
      const partOfDay = (hour) => `${hour % 12 || 12} ${hour < 5 ? 'بالليل' : hour < 12 ? 'الصبح' : hour < 15 ? 'الضهر' : hour < 18 ? 'العصر' : 'بالليل'}`;
      const say = (name, title, text) => h('li', {}, icon(name), h('p', {}, h('strong', {}, title), h('span', {}, text)));
      // A drawer that came out wrong today or yesterday, even in a count that was done again.
      const wrong = state.closings.filter((c) => c.day >= Core.addDays(day, -1) && c.counted !== c.expected).pop();
      const gap = wrong ? wrong.counted - wrong.expected : 0;
      const recounted = wrong && state.closings.some((c) => c.day === wrong.day && c.no > wrong.no);
      const tips = h('ul', { class: 'tips', 'aria-label': 'حاجات تهمك' },
        wrong && say('drawer', `الدرج ${gap < 0 ? 'ناقص' : 'زيادة'} ${moneyText(Math.abs(gap))}`, `${dayText(wrong.day)} الساعة ${timeText(wrong.ts)}${wrong.byOwner ? '' : '، عدّه الموظف'}${recounted ? '، وبعدها اتعدّ تاني مظبوط' : ''}.`),
        owed.length ? h('li', {}, icon('customers'), h('p', {}, h('strong', {}, money(owed.reduce((s, v) => s + v, 0)), ' ليك برّه'), h('a', { href: '#customers' }, `عند ${owed.length === 1 ? 'زبون واحد' : counted(owed.length, 'زبون', 'زبونين', 'زباين')}`))) : null,
        habit && say('clock', `الزحمة الساعة ${partOfDay(habit.hour)}`, 'جهّز الفكة وحد يساعدك قبلها.'),
        habit && !wrong && say('star', `يوم ${WEEKDAYS[habit.weekday]} أحسن يوم`, 'أكتر يوم بتبيع فيه في آخر 4 أسابيع.'),
        habit && say('dashboard', nameOf(habit.earner), ['بيكسّبك أكتر من أي صنف: ', money(habit.earned), ' في 4 أسابيع.']));

      // Every count of a day is shown, so a shortage cannot be counted away.
      const counts = new Map();
      for (const c of state.closings) counts.set(c.day, (counts.get(c.day) || []).concat(c));
      const closings = Array.from(counts.values()).slice(-7).reverse();
      const closed = h('section', { class: 'panel' }, h('h2', {}, 'تقفيل الأيام اللي فاتت'),
        closings.length ? h('ul', { class: 'low-list' }, closings.map((list) => {
          const last = list[list.length - 1];
          const off = (c) => c.counted - c.expected;
          const said = (c) => (off(c) ? `${off(c) < 0 ? 'ناقص' : 'زيادة'} ${moneyText(Math.abs(off(c)))}` : 'مظبوط');
          return h('li', {}, h('span', {}, dayText(last.day)), drawerTag(off(last)), h('span', { class: 'low-qty' }, 'كان في الدرج ', money(last.counted), last.byOwner ? '' : '، عدّه الموظف'),
            list.length > 1 ? h('span', { class: 'recount' }, `اتعدّ ${counted(list.length, 'مرة', 'مرتين', 'مرات')}. قبلها: ${list.slice(0, -1).map((c) => `${said(c)} الساعة ${timeText(c.ts)}`).join('، ')}.`) : null);
        })) : h('p', { class: 'hint' }, 'أول ما تقفّل يوم هيظهر هنا.'));

      stopWatching();
      const more = h('details', { class: 'more-numbers', open: showMore, on: { toggle: () => { showMore = more.open; } } },
        h('summary', {}, 'أرقام أكتر'), tiles, h('div', { class: 'dash-more' }, paid, spent, closed));
      const contact = document.querySelector('.cta').href;
      const finish = tour === 'profit' ? h('section', { class: 'finish' },
        h('div', {}, h('h2', {}, 'خلصنا، كده عرفت الفكرة كلها.'), h('p', {}, tourProfit > 0 ? ['بيعتك كسّبتك ', money(tourProfit), '، واتضافت على مكسب النهارده اللي تحت. باقي الأرقام حطيناها عشان تشوف شكله وهو شغال.'] : 'بيعتك اتضافت على حساب النهارده اللي تحت.')),
        h('div', { class: 'actions' },
          button('جرّب براحتك', { class: 'btn primary' }, () => { tour = null; visit('#pos'); }),
          h('a', { class: 'btn', href: contact, target: '_blank', rel: 'noopener noreferrer' }, 'عايز نظام زي ده'))) : null;
      content.replaceChildren(...[finish, hero, tips.children.length ? tips : null, h('div', { class: 'dash-main' }, h('div', { class: 'stack' }, chartPanel(r), top), h('div', { class: 'stack' }, drawer, low)), more].filter(Boolean));
      stopWatching = content.querySelector('.chart') ? watchChart(content.querySelector('.chart')) : () => {};
    }

    function chartPanel(r) {
      const daily = period !== '1';
      let points;
      if (daily) {
        points = r.byDay.map((d) => {
          const date = Core.dayDate(d.day);
          return { value: d.net, count: d.count, name: dayText(d.day), short: d.day === r.to ? 'النهارده' : period === '7' ? WEEKDAYS[date.getDay()] : `${date.getDate()}/${date.getMonth() + 1}` };
        });
      } else {
        const active = r.byHour.filter((x) => x.count || x.net).map((x) => x.hour);
        // The working day ends in the small hours, so they come last.
        const order = (hour) => (hour < Core.DAY_STARTS ? hour + 24 : hour);
        const from = Math.min(8, ...active.map(order));
        const to = Math.max(23, ...active.map(order));
        const hourName = (x) => `${x % 12 || 12} ${x < 12 ? 'ص' : 'م'}`;
        points = Array.from({ length: to - from + 1 }, (_, i) => r.byHour[(from + i) % 24]).map((x) => ({ value: x.net, count: x.count, name: `الساعة ${hourName(x.hour)}`, short: hourName(x.hour) }));
      }
      const title = daily ? 'بعت بكام كل يوم' : 'بعت بكام كل ساعة النهارده';
      const toggle = button(chartAsTable ? 'اعرض رسم' : 'اعرض جدول', { class: 'btn small' }, () => {
        chartAsTable = !chartAsTable;
        draw();
        content.querySelector('.chart-head button').focus();
      });
      const view = chartAsTable
        ? h('div', { class: 'chart-table', tabindex: '0', role: 'region', 'aria-label': title }, table(title, [
          { label: daily ? 'اليوم' : 'الساعة', class: 'c-main', cell: (p) => p.name },
          { label: 'الفواتير', class: 'c-qty', cell: (p) => number(p.count) },
          { label: 'المبيعات', class: 'c-total', cell: (p) => money(p.value) }
        ], daily ? points.slice().reverse() : points, 't-chart'))
        : Object.assign(h('div', { class: 'chart' }), { points });
      return h('section', { class: 'panel chart-panel' }, h('div', { class: 'chart-head' }, h('h2', {}, title), toggle), view);
    }

    root.append(h('div', { class: 'page-head' }, heading('المكسب'), periodChoice.root), lead('اللي بعت بيه، ناقص تمن البضاعة والمصاريف. والبيع على الحساب محسوب من يوم ما اتباع.'), content);
    draw();
    return draw;
  }

  /** Redraws the chart when its box changes width. */
  function watchChart(box) {
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (Math.abs(box.clientWidth - width) < 1 || !box.clientWidth) return;
      width = box.clientWidth;
      columnChart(box, box.points, width);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }

  function niceStep(range) {
    const rough = Math.max(range, 100) / 4;
    const power = 10 ** Math.floor(Math.log10(rough));
    return [1, 2, 2.5, 5, 10].find((n) => n * power >= rough) * power;
  }

  /** Column chart. Time runs right to left like the text, so the newest column is on the left. */
  function columnChart(box, points, width) {
    const height = 250;
    const area = { top: 26, bottom: 30, right: 54, left: 6 };
    const plotWidth = width - area.right - area.left;
    const plotHeight = height - area.top - area.bottom;
    const highest = Math.max(0, ...points.map((p) => p.value)) / 100;
    const lowest = Math.min(0, ...points.map((p) => p.value)) / 100;
    const step = niceStep(highest - lowest);
    const max = Math.max(step, Math.ceil(highest / step) * step);
    const min = Math.floor(lowest / step) * step;
    const y = (pounds) => area.top + ((max - pounds) / (max - min)) * plotHeight;
    const slot = plotWidth / points.length;
    const barWidth = Math.max(3, Math.min(24, slot * 0.62));
    const center = (i) => width - area.right - slot * (i + 0.5);

    const chart = svg('svg', { width, height, viewBox: `0 0 ${width} ${height}`, role: 'group', 'aria-label': 'رسم المبيعات. اتنقل بالأسهم.' });
    for (let tick = min; tick <= max + step / 2; tick += step) {
      chart.append(svg('line', { class: tick === 0 ? 'axis' : 'grid', x1: area.left, x2: width - area.right, y1: y(tick), y2: y(tick) }));
      chart.append(svg('text', { class: 'y-label', x: width - area.right + 8, y: y(tick) + 4 }, Math.round(tick).toLocaleString('en-US')));
    }
    const tip = h('div', { class: 'tip', hidden: true, 'aria-hidden': 'true' });
    const longest = Math.max(...points.map((p) => p.short.length));
    const every = Math.max(1, Math.ceil((longest * 8 + 8) / slot));
    const hits = [];
    const show = (i) => {
      const p = points[i];
      tip.replaceChildren(h('strong', {}, money(p.value)), h('span', {}, p.name), h('span', {}, countInvoices(p.count)));
      tip.hidden = false;
      const half = tip.offsetWidth / 2;
      tip.style.left = `${Math.min(Math.max(center(i), half), width - half)}px`;
      tip.style.top = `${Math.max(0, y(Math.max(0, p.value / 100)) - tip.offsetHeight - 8)}px`;
      hits.forEach((hit, k) => hit.classList.toggle('on', k === i));
    };
    const hide = () => { tip.hidden = true; hits.forEach((hit) => hit.classList.remove('on')); };
    points.forEach((p, i) => {
      const x = center(i) - barWidth / 2;
      const base = y(0);
      const end = y(p.value / 100);
      const size = Math.abs(base - end);
      const hit = svg('g', { class: 'column', tabindex: i === points.length - 1 ? 0 : -1, role: 'img', 'aria-label': `${p.name}: ${moneyText(p.value)}، ${countInvoices(p.count)}` });
      hit.append(svg('rect', { class: 'hit', x: center(i) - slot / 2, y: area.top - 14, width: slot, height: plotHeight + 14 }));
      if (p.value !== 0) {
        const radius = Math.min(4, size, barWidth / 2);
        const dir = end < base ? 1 : -1; // round the data end only
        hit.append(svg('path', { class: 'bar', d: `M${x} ${base}V${end + dir * radius}Q${x} ${end} ${x + radius} ${end}H${x + barWidth - radius}Q${x + barWidth} ${end} ${x + barWidth} ${end + dir * radius}V${base}Z` }));
      }
      hit.addEventListener('pointerenter', () => show(i));
      hit.addEventListener('focus', () => show(i));
      hit.addEventListener('blur', hide);
      hit.addEventListener('keydown', (event) => {
        const to = { ArrowLeft: i + 1, ArrowRight: i - 1, Home: 0, End: points.length - 1 }[event.key];
        if (to === undefined || !hits[to]) return;
        event.preventDefault();
        hits.forEach((other, k) => other.setAttribute('tabindex', k === to ? '0' : '-1'));
        hits[to].focus();
      });
      hits.push(hit);
      chart.append(hit);
      const fromEnd = points.length - 1 - i;
      if (fromEnd % every === 0) chart.append(svg('text', { class: 'x-label' + (p.short === 'النهارده' ? ' strong' : ''), x: Math.max(center(i), p.short.length * 3.6 + 2), y: height - 8 }, p.short));
    });
    chart.addEventListener('pointerleave', hide);
    box.replaceChildren(chart, tip);
  }

  /* ==================== Settings ==================== */

  function openSettings() {
    openDialog('الإعدادات', (close) => {
      const vat = h('input', { type: 'checkbox', checked: state.settings.vat, on: { change: () => {
        const result = mutate((s) => Core.setVat(s, vat.checked));
        toast(result.state.settings.vat ? 'الضريبة هتتضاف على الفواتير الجديدة.' : 'الضريبة اتقفلت للفواتير الجديدة.');
      } } });
      const sound = h('input', { type: 'checkbox', checked: soundOn, on: { change: () => {
        soundOn = sound.checked;
        try { window.localStorage.setItem(SOUND_KEY, soundOn ? 'on' : 'off'); } catch (error) { /* only this visit */ }
        beep([[1760, 0, 0.09]]);
      } } });
      const toggle = (control, title, text) => h('label', { class: 'switch' }, h('span', {}, h('strong', {}, title), h('small', {}, text)), control, h('span', { class: 'switch-track', 'aria-hidden': 'true' }));
      const name = field('اسم المحل', input({ value: state.settings.shop, maxlength: Core.LIMITS.shop, placeholder: 'مثلاً: ماركت الناصية' }), { hint: 'بيظهر فوق في البرنامج وعلى الفواتير وتقفيل اليوم.' });
      const nameForm = h('form', { class: 'inline-form', novalidate: true, on: { submit: (event) => {
        event.preventDefault();
        const result = mutate((s) => Core.setShop(s, name.control.value));
        if (!result.ok) return name.setError(result.message);
        return toast(`اسم المحل بقى «${shopName()}».`);
      } } }, name.root, h('button', { type: 'submit', class: 'btn' }, 'احفظ الاسم'));
      const float = field('الفكة اللي بتبدأ بيها اليوم', moneyInput(state.settings.float, { placeholder: 'مثلاً 500' }), { suffix: 'ج.م', hint: 'اللي بتسيبه في الدرج كل يوم الصبح. بيدخل في حساب تقفيل اليوم.' });
      const floatForm = h('form', { class: 'inline-form', novalidate: true, on: { submit: (event) => {
        event.preventDefault();
        const result = mutate((s) => Core.setFloat(s, Core.parseMoney(float.control.value)));
        if (!result.ok) return float.setError(result.message);
        return toast(`الدرج هيبدأ كل يوم بـ ${moneyText(state.settings.float)}.`);
      } } }, float.root, h('button', { type: 'submit', class: 'btn' }, 'احفظ المبلغ'));
      const file = h('input', { type: 'file', accept: '.json,application/json', class: 'sr-only', tabindex: '-1', 'aria-label': 'اختار ملف النسخة', on: { change: async () => {
        const picked = file.files[0];
        file.value = '';
        if (!picked) return;
        const loaded = picked.size > 20000000 ? null : Core.load(await picked.text());
        if (!loaded) { toast('الملف ده مش نسخة سليمة من بيانات البرنامج، فمغيّرناش حاجة.'); return; }
        const earlier = state;
        const use = (data, message, action) => { cartPanel.forget(); lastSale = new Map(); state = Object.assign({}, data, { touched: true }); save(true); refresh(); toast(message, action); };
        const latest = loaded.sales[loaded.sales.length - 1];
        openDialog('ترجّع النسخة دي؟', (cancel) => ({
          body: [h('p', {}, `فيها ${countInvoices(loaded.sales.length)}${latest ? `، وآخرها ${moment(latest.ts)}` : ''}.`), h('p', { class: 'hint' }, `هتيجي مكان اللي عندك دلوقتي: ${countInvoices(state.sales.length)}.`)],
          footer: [button('أيوه، رجّعها', { class: 'btn primary' }, () => { cancel(); use(loaded, 'النسخة رجعت.', { label: 'تراجع', run: () => use(earlier, 'رجّعنا بياناتك زي ما كانت.') }); }), button('لأ', { autofocus: true }, cancel)]
        }), { class: 'narrow' });
      } } });
      const backup = h('div', { class: 'setting' }, h('strong', {}, 'نسخة من بياناتك'), h('p', { class: 'hint' }, 'نزّل كل حاجة في ملف واحد واحفظه عندك، ورجّعه لو غيّرت الجهاز.'),
        h('div', { class: 'actions' }, embedded ? null : button('نزّل نسخة', {}, () => download(`backup-${today()}.json`, JSON.stringify(state), 'application/json'), 'download'), button('رجّع نسخة', {}, () => file.click(), 'return')), file);
      let wipe = null; // what the confirmation will do
      const question = h('p');
      const ask = h('div', { class: 'confirm', hidden: true }, question,
        h('div', { class: 'actions' },
          button('أيوه، امسح وابدأ', { class: 'btn danger' }, () => { cartPanel.forget(); lastSale = new Map(); close(); wipe(); refresh(); }),
          button('لأ', {}, () => { ask.hidden = true; choices.hidden = false; choices.querySelector('button').focus(); })));
      const offer = (label, text, run) => button(label, {}, () => { wipe = run; question.textContent = text; ask.hidden = false; choices.hidden = true; ask.querySelector('.actions button:last-child').focus(); });
      const choices = h('div', { class: 'actions' },
        offer('محل فاضي', 'كل البضاعة والفواتير والحسابات هتتمسح وتبدأ بمحل فاضي. متأكد؟', () => {
          state = Object.assign(Core.emptyState(today()), { touched: true, guide: state.guide, settings: state.settings });
          save(true);
          stockFilter = 'all';
          visit('#stock');
          toast('المحل فاضي وجاهز. ضيف أول صنف.');
        }),
        offer('رجّع البيانات الأصلية', 'كل اللي سجلته هيتمسح، وترجع البضاعة والأرقام اللي بدأنا بيها. متأكد؟', () => { reseed(state.guide); toast('البيانات الأصلية رجعت.'); }));
      return {
        body: [
          nameForm, floatForm,
          toggle(vat, 'ضريبة القيمة المضافة 14%', 'شغّلها لو محلك مسجّل في الضريبة. بتتحسب بعد الخصم على الفواتير الجديدة بس.'),
          toggle(sound, 'صوت البيع', 'صفّارة قصيرة مع كل صنف زي قارئ الباركود.'),
          backup,
          h('div', { class: 'setting' }, h('strong', {}, 'ابدأ من الأول'), h('p', { class: 'hint' }, 'ابدأ بمحل فاضي وضيف بضاعتك إنت، أو رجّع البضاعة والأرقام اللي بدأنا بيها. الاتنين بيمسحوا اللي سجلته.'), choices, ask),
          h('p', { class: 'hint' }, canSave ? 'كل اللي بتسجله بيتحفظ على جهازك إنت بس، ومفيش حاجة بتتبعت لحد.' : 'اللي بتسجله بيفضل لحد ما تقفل الصفحة، ومفيش حاجة بتتبعت لحد.')
        ]
      };
    }, { class: 'narrow' });
  }

  /* ==================== Start ==================== */

  try {
    savedText = window.localStorage.getItem(KEY);
    state = Core.load(savedText);
  } catch (error) {
    canSave = false;
  }
  freshen();

  const roleChoice = choice('شكل النظام عند', [['owner', 'صاحب المحل'], ['cashier', 'الموظف']], role, setRole, 'role-choice');
  $('role').append(roleChoice.root);

  function setRole(key) {
    if (role === key) return;
    role = key;
    roleChoice.value = key;
    $('settings').hidden = !isOwner();
    tour = null;
    go(false);
  }

  $('settings').addEventListener('click', openSettings);
  $('closing').addEventListener('click', openClosing);
  window.addEventListener('hashchange', () => { backHeld = false; closeDialogs(); go(true); });
  document.querySelector('.skip').addEventListener('click', (event) => { event.preventDefault(); $('main').focus(); });
  cartPanel.readBills();
  go(false);
  if (current === 'pos' && !state.guide.hidden) openWelcome();
  else if (current === 'pos' && window.matchMedia('(pointer: fine)').matches && !phone.matches && !embedded) focusSearch();
})();

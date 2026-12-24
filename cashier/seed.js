/*
 * بيانات البداية: 60 يوم شغل، نفس الأرقام كل مرة بالنسبة للنهارده.
 *
 * Everything is produced by calling the Core operations in time order, never by writing
 * records directly, so the demo data obeys exactly the same rules as a visitor's sale.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'));
  else root.Seed = factory(root.Core);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  // Two full 30-day periods, so the 30-day comparison in the dashboard is a fair one.
  const DAYS = 60;
  const OPEN = 8 * 60; // first possible sale, minutes after midnight
  const CLOSE = 23 * 60 + 30;

  // name, category, price, usual unit cost (piasters), reorder level, how often it sells, where it should stand today
  const PRODUCTS = [
    ['أرز أبيض 1 كجم', 'grocery', 3800, 3150, 15, 10],
    ['سكر أبيض 1 كجم', 'grocery', 3600, 3050, 15, 10],
    ['مكرونة قلم 400 جم', 'grocery', 1500, 1180, 20, 9],
    ['زيت طعام 800 مل', 'grocery', 7800, 6500, 12, 7],
    ['شاي ناعم 250 جم', 'grocery', 6400, 5150, 8, 5, 5],
    ['فول مدمس علبة 400 جم', 'grocery', 2250, 1720, 12, 6],
    ['لبن كامل الدسم 1 لتر', 'dairy', 4500, 3780, 14, 9],
    ['زبادي طبيعي 105 جم', 'dairy', 950, 720, 24, 9, 9],
    ['جبنة بيضا 500 جم', 'dairy', 5800, 4550, 8, 6],
    ['جبنة رومي 250 جم', 'dairy', 8200, 6600, 6, 4],
    ['مياه معدنية 1.5 لتر', 'drinks', 1000, 710, 30, 11],
    ['مشروب غازي 1 لتر', 'drinks', 2400, 1870, 18, 9],
    ['عصير مانجو 235 مل', 'drinks', 1050, 780, 24, 8],
    ['قهوة مطحونة 200 جم', 'drinks', 11500, 9100, 5, 3, 0],
    ['بسكويت سادة', 'snacks', 750, 545, 24, 9],
    ['بطاطس مقرمشة عائلي', 'snacks', 2000, 1530, 18, 8],
    ['شوكولاتة باللبن 45 جم', 'snacks', 2500, 1890, 15, 7],
    ['حلاوة طحينية 500 جم', 'snacks', 7400, 5850, 6, 4],
    ['عيش توست أبيض', 'bakery', 3500, 2700, 10, 7, 4],
    ['عيش فينو 5 قطع', 'bakery', 1500, 1080, 15, 8],
    ['كرواسون جبنة', 'bakery', 1250, 880, 14, 7],
    ['مسحوق غسيل 1 كجم', 'cleaning', 8800, 7000, 6, 4],
    ['سائل أطباق 675 مل', 'cleaning', 4400, 3380, 8, 5, 6],
    ['مناديل ورق 500 منديل', 'cleaning', 3200, 2450, 12, 6]
  ];

  // days ago, minutes after midnight, category, amount, note, method
  const EXPENSES = [
    [59, 660, 'supplies', 32000, 'أكياس بلاستيك', 'cash'],
    [52, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [50, 720, 'rent', 550000, 'إيجار المحل', 'wallet'],
    [48, 750, 'utilities', 89000, 'فاتورة الكهربا', 'wallet'],
    [45, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [42, 780, 'transport', 18000, 'نقل بضاعة', 'cash'],
    [38, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [35, 870, 'utilities', 19000, 'فاتورة المياه', 'cash'],
    [33, 840, 'maintenance', 45000, 'تصليح التلاجة', 'cash'],
    [31, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [27, 840, 'supplies', 29000, 'أكياس وبكر فواتير', 'cash'],
    [24, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [20, 720, 'rent', 550000, 'إيجار المحل', 'wallet'],
    [18, 750, 'utilities', 94000, 'فاتورة الكهربا', 'wallet'],
    [17, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [13, 810, 'transport', 16000, 'نقل بضاعة', 'cash'],
    [10, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [9, 900, 'maintenance', 22000, 'كشافات للمحل', 'cash'],
    [6, 870, 'utilities', 21000, 'فاتورة المياه', 'cash'],
    [4, 690, 'transport', 15500, 'نقل بضاعة', 'cash'],
    [3, 1290, 'wages', 120000, 'أجرة العامل عن الأسبوع', 'cash'],
    [1, 780, 'supplies', 18500, 'أكياس بلاستيك', 'cash'],
    [0, 630, 'transport', 6000, 'توصيل طلبية', 'cash']
  ];

  // Neighbours who buy on account: name, how often, the share of the debt they pay each time
  const CUSTOMERS = [
    ['أم كريم', 5, 100],
    ['كافيه الناصية', 6, 60],
    ['الأستاذ حسام', 4, 100],
    ['عم سيد البواب', 3, 50],
    ['مدام نادية', 3, 100]
  ];

  /** Small deterministic generator (mulberry32). */
  function generator(seed) {
    let a = seed >>> 0;
    const next = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min, max) => min + Math.floor(next() * (max - min + 1));
    const chance = (p) => next() < p;
    const weighted = (items, weight) => {
      let at = next() * items.reduce((s, item) => s + weight(item), 0);
      for (const item of items) {
        at -= weight(item);
        if (at < 0) return item;
      }
      return items[items.length - 1];
    };
    return { int, chance, weighted };
  }

  function build(now) {
    const rnd = generator(20450);
    const today = Core.dayOf(now);
    const firstDay = Core.addDays(today, -DAYS);
    let state = Core.emptyState(today);

    const apply = (result) => {
      if (!result.ok) throw new Error('seed: ' + result.message);
      state = result.state;
      return result;
    };
    const at = (day, minute) => {
      const [y, m, d] = day.split('-').map(Number);
      // Never later than now, even on a day whose midnight the clock change skips.
      return Math.min(now, new Date(y, m - 1, d, 0, minute, (minute * 37) % 60).getTime());
    };

    const plans = PRODUCTS.map(([name, category, price, cost, minStock, demand, target]) => {
      const { product } = apply(
        Core.addProduct(state, {
          name, category, price, minStock,
          barcode: Core.freeBarcode(state),
          openingQty: minStock * 3 + demand,
          openingCost: cost
        }, at(firstDay, OPEN - 30))
      );
      return { id: product.id, price, cost, minStock, demand, target };
    });
    // A generator of its own, so the accounts do not move any other number.
    const side = generator(811);
    const regulars = CUSTOMERS.map(([name, often, pays]) => ({ id: apply(Core.addCustomer(state, { name }, at(firstDay, OPEN - 30))).customer.id, often, pays }));
    const stock = (plan) => Core.findProduct(state, plan.id).onHand;

    const buy = (plan, qty, minute, day) => {
      const unit = Math.round((plan.cost * rnd.int(97, 103)) / 100 / 5) * 5;
      apply(Core.receivePurchase(state, { productId: plan.id, qty, total: unit * qty, method: rnd.chance(0.25) ? 'cash' : 'transfer' }, at(day, minute)));
    };

    const received = (total) => {
      if (rnd.chance(0.35)) return total;
      const note = [5000, 10000, 20000].find((n) => n >= total);
      return note || Math.ceil(total / 20000) * 20000;
    };

    const sell = (day, minute, plansToUse, forced) => {
      const lines = [];
      const add = (plan, qty) => {
        const amount = Math.min(qty, stock(plan));
        if (amount > 0 && !lines.some((l) => l.productId === plan.id)) lines.push({ productId: plan.id, qty: amount });
      };
      if (forced) add(forced.plan, forced.qty);
      const count = rnd.weighted([1, 2, 3, 4, 5, 6], (n) => [2, 4, 5, 4, 2, 1][n - 1]);
      for (let i = 0; i < count; i += 1) {
        const plan = rnd.weighted(plansToUse, (p) => p.demand);
        add(plan, plan.price > 5000 ? 1 : rnd.weighted([1, 2, 3, 4], (n) => [6, 4, 1, 1][n - 1]));
      }
      if (!lines.length) return;
      // Shops round a discount to whole pounds.
      const { subtotal } = Core.quote(state, lines);
      const discount = rnd.chance(0.08) ? { type: 'amount', value: Math.round((subtotal * rnd.int(4, 10)) / 10000) * 100 } : undefined;
      const firstToday = day === today && !state.sales.some((s) => s.day === today);
      const method = firstToday ? 'cash' : rnd.weighted(['cash', 'wallet', 'card'], (m) => ({ cash: 62, wallet: 24, card: 14 })[m]);
      const { total } = Core.quote(state, lines, discount);
      const onAccount = method === 'wallet' && !discount && total < 50000 && side.chance(0.16);
      const paid = received(total);
      apply(Core.createSale(state, onAccount
        ? { lines, method: 'credit', customerId: side.weighted(regulars, (c) => c.often).id }
        : { lines, discount, method, received: paid }, at(day, minute)));
    };

    const collect = (day, minute, customer) => {
      const owed = Core.balances(state).get(customer.id);
      const amount = customer.pays === 100 ? owed : Math.floor((owed * customer.pays) / 100 / 1000) * 1000;
      if (amount > 0) apply(Core.addPayment(state, { customerId: customer.id, amount, method: side.chance(0.7) ? 'cash' : 'wallet' }, at(day, minute)));
    };

    /** The evening count: usually exact, sometimes a few pounds out. */
    const closeDay = (day, minute) => {
      const expected = state.settings.float + Core.cashOfDay(state, day).net;
      const off = side.weighted([0, -500, -1000, 500, -2000], (n) => ({ 0: 12, '-500': 3, '-1000': 2, 500: 2, '-2000': 1 })[n]);
      if (expected + off >= 0) apply(Core.closeDay(state, { counted: expected + off, byOwner: true }, at(day, minute)));
    };

    const refund = (day, minute) => {
      const recent = state.sales.slice(-60, -5).filter((s) => !Core.returnStatuses(state).has(s.no));
      if (!recent.length) return;
      const sale = recent[rnd.int(0, recent.length - 1)];
      const index = rnd.int(0, sale.lines.length - 1);
      apply(Core.createReturn(state, sale.no, [{ index, qty: 1 }], at(day, minute)));
    };

    const minuteNow = Core.minuteOfDay(now);
    for (let ago = DAYS; ago >= 0; ago -= 1) {
      const day = Core.addDays(today, -ago);
      const weekday = Core.dayDate(day).getDay();
      const events = [];
      const plan = (minute, run) => events.push({ minute, run });

      // Morning delivery for whatever is running low. The four "low" items stop being restocked.
      if (ago > 0) {
        plans.forEach((p, i) => {
          const steered = p.target !== undefined && ago <= 6;
          if (!steered && stock(p) <= p.minStock * (ago === 1 ? 2.4 : 1.5)) {
            const packs = Math.ceil((p.minStock * (ago === 1 ? 4 : 3.5) - stock(p)) / 6);
            plan(OPEN - 25 + i, () => buy(p, packs * 6, OPEN - 25 + i, day));
          }
        });
      }

      // Thursdays and Fridays are the busy days; evenings are busier than mornings.
      const base = { 4: 25, 5: 27, 6: 21 }[weekday] || 18;
      const busy = base + rnd.int(-3, 4);
      let sellable = plans;
      let forced = [];
      if (ago >= 1 && ago <= 3) {
        // Bring the low items to their target through ordinary sales over three days.
        for (const p of plans.filter((x) => x.target !== undefined)) {
          let extra = Math.ceil((stock(p) - p.target) / ago);
          const missing = p.target - stock(p);
          if (missing > 0) plan(OPEN - 5, () => buy(p, missing, OPEN - 5, day));
          while (extra > 0) {
            const qty = Math.min(extra, 3);
            forced.push({ plan: p, qty });
            extra -= qty;
          }
        }
      }
      if (ago <= 3) sellable = plans.filter((p) => p.target === undefined);
      const minutes = [];
      for (let i = 0; i < Math.max(busy, forced.length); i += 1) {
        const window = rnd.weighted([[OPEN, 12 * 60], [12 * 60, 17 * 60], [17 * 60, 22 * 60], [22 * 60, CLOSE]], (w) => ({ 480: 22, 720: 28, 1020: 42, 1320: 8 })[w[0]]);
        minutes.push(rnd.int(window[0], window[1] - 1));
      }
      if (ago === 0) {
        // Only what has already happened. Right after midnight or at opening, squeeze a few in.
        const past = minutes.filter((m) => m < minuteNow);
        minutes.length = 0;
        minutes.push(...past);
        const least = 4 + Math.max(0, Math.floor((minuteNow - OPEN) / 50));
        while (minutes.length < least) minutes.push(rnd.int(Math.min(OPEN, Math.floor(minuteNow / 2)), Math.max(0, minuteNow - 1)));
      }
      minutes.sort((a, b) => a - b).forEach((minute, i) => plan(minute, () => sell(day, minute, sellable, forced[i])));

      regulars.forEach((customer, i) => { if (ago > 1 && (ago + i * 3) % 14 === 4) plan(1140 + i, () => collect(day, 1140 + i, customer)); });
      if (ago > 0) plan(CLOSE + 10, () => closeDay(day, CLOSE + 10));
      if (ago > 0 && ago % 6 === 2) plan(1180, () => refund(day, 1180));
      if (ago === 0 && minuteNow > 13 * 60) plan(12 * 60 + 40, () => refund(day, 12 * 60 + 40));
      for (const [when, minute, category, amount, note, method] of EXPENSES) {
        if (when === ago && (ago > 0 || minute < minuteNow)) {
          plan(minute, () => apply(Core.addExpense(state, { category, amount, note, method, day }, at(day, minute))));
        }
      }
      const spoil = { 51: [16, 2, 'damaged'], 40: [18, 2, 'expired'], 33: [6, 2, 'expired'], 19: [18, 3, 'expired'], 9: [16, 2, 'damaged'], 5: [6, 1, 'expired'] }[ago];
      if (spoil) {
        plan(1350, () => {
          const p = plans[spoil[0]];
          if (stock(p) > spoil[1]) apply(Core.adjustStock(state, { productId: p.id, counted: stock(p) - spoil[1], reason: spoil[2] }, at(day, 1350)));
        });
      }
      events
        .map((event, order) => Object.assign(event, { order }))
        .sort((a, b) => a.minute - b.minute || a.order - b.order)
        .forEach((event) => event.run());
    }
    return state;
  }

  return Object.freeze({ build, DAYS });
});

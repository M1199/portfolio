'use strict';
// node --test tests/core.test.js
process.env.TZ = process.env.TZ || 'Africa/Cairo';
const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../core.js');

const NOW = new Date(2026, 4, 10, 15, 30).getTime();
const TODAY = '2026-05-10';

function random(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min, max) => min + Math.floor(next() * (max - min + 1));
  return { next, int, pick: (list) => list[int(0, list.length - 1)] };
}

function must(result) {
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(Core.audit(result.state), []);
  return result.state;
}

/** Freezes everything, so an operation that writes to its input throws. */
function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
}

function rejects(state, result, code) {
  assert.equal(result.ok, false);
  assert.equal(result.code, code);
  assert.ok(result.message);
  assert.equal('state' in result, false);
}

function shop(items) {
  let state = Core.emptyState(TODAY);
  items.forEach(([price, qty, cost], i) => {
    state = must(Core.addProduct(state, {
      name: `صنف ${i + 1}`, category: 'grocery', barcode: `10${i + 1}`, price, minStock: 2, openingQty: qty, openingCost: cost
    }, NOW));
  });
  return freeze(state);
}
const sell = (state, lines, extra) =>
  Core.createSale(state, { lines: lines.map(([productId, qty]) => ({ productId, qty })), method: 'card', ...extra }, NOW);

test('parseMoney accepts Arabic digits and separators, and nothing sloppy', () => {
  const good = {
    '12': 1200, '12.5': 1250, '12.05': 1205, '12,5': 1250, '٣٫٥٠': 350, '١٢': 1200, '۱۲': 1200, ' 7 ': 700, '.5': 50, '0': 0,
    '1,250': 125000, '1,250.75': 125075, '١٬٢٥٠٫٥': 125050, '10000000': 1000000000
  };
  for (const [input, value] of Object.entries(good)) assert.equal(Core.parseMoney(input), value, input);
  const bad = ['', ' ', '.', ',', '-5', '+5', '1.234', '1e5', 'abc', '12 ج', '1.2.3', '1,25,0', 'NaN', 'Infinity', '10000000.01', '9'.repeat(19), '0x10', '1 000'];
  for (const input of bad) assert.equal(Core.parseMoney(input), null, input);
  for (const input of [null, undefined, 5, NaN, {}]) assert.equal(Core.parseMoney(input), null);
});

test('parseQty takes whole numbers only', () => {
  assert.equal(Core.parseQty('٢٥'), 25);
  assert.equal(Core.parseQty('0'), 0);
  for (const input of ['', '-1', '1.5', '1٫5', '10001', '99999999999', 'x']) assert.equal(Core.parseQty(input), null, input);
});

test('money is written with piasters only when there are any', () => {
  assert.equal(Core.formatAmount(125000), '1,250');
  assert.equal(Core.formatAmount(125005), '1,250.05');
  assert.equal(Core.formatAmount(-50), '-0.50');
  assert.equal(Core.formatAmount(123456789), '1,234,567.89');
  assert.equal(Core.plainAmount(123456789), '1234567.89');
});

test('mulDiv rounds half up and stays exact beyond 2^53', () => {
  assert.equal(Core.mulDiv(1, 1, 2), 1);
  assert.equal(Core.mulDiv(1, 1, 3), 0);
  const rnd = random(5);
  for (let i = 0; i < 5000; i += 1) {
    const a = rnd.int(0, 1e12), b = rnd.int(0, 1e6), c = rnd.int(1, 1e6);
    const exact = (2n * BigInt(a) * BigInt(b) + BigInt(c)) / (2n * BigInt(c));
    if (exact <= BigInt(Number.MAX_SAFE_INTEGER)) assert.equal(Core.mulDiv(a, b, c), Number(exact));
  }
});

test('allocate always adds up and never exceeds a weight', () => {
  assert.deepEqual(Core.allocate(100, [1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(Core.allocate(0, [0, 0]), [0, 0]);
  const rnd = random(9);
  for (let i = 0; i < 3000; i += 1) {
    const weights = Array.from({ length: rnd.int(1, 9) }, () => rnd.int(0, 5000));
    const whole = weights.reduce((a, b) => a + b, 0);
    const total = rnd.int(0, whole);
    const parts = Core.allocate(total, weights);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
    parts.forEach((p, k) => assert.ok(p >= 0 && p <= weights[k]));
  }
});

test('calendar days survive both Cairo clock changes', () => {
  const days = Core.daysBetween('2026-04-20', '2026-11-05');
  assert.equal(new Set(days).size, days.length);
  assert.equal(days.length, 200);
  assert.equal(Core.addDays('2026-04-24', 1), '2026-04-25');
  assert.equal(Core.addDays('2026-10-29', 1), '2026-10-30');
  assert.equal(Core.addDays('2028-02-28', 1), '2028-02-29');
  assert.equal(Core.dayKey(new Date(2026, 4, 10, 0, 5).getTime()), TODAY);
  assert.equal(Core.dayKey(new Date(2026, 4, 10, 23, 59).getTime()), TODAY);
  assert.equal(Core.isDay('2026-02-30'), false);
  assert.deepEqual(Core.periods(TODAY, 7), { from: '2026-05-04', to: TODAY, previousFrom: '2026-04-27', previousTo: '2026-05-03' });
});

test('average cost: purchase changes it, the last unit takes the remainder', () => {
  let state = shop([[1500, 3, 1000]]);
  state = must(Core.receivePurchase(state, { productId: 1, qty: 4, total: 4999, method: 'cash' }, NOW));
  assert.equal(state.products[0].stockValue, 7999);
  assert.equal(Core.averageCost(state.products[0]), 1143);
  let cost = 0;
  for (let i = 0; i < 7; i += 1) {
    const result = sell(state, [[1, 1]]);
    cost += result.sale.lines[0].cost;
    state = must(result);
  }
  assert.equal(cost, 7999);
  assert.equal(state.products[0].onHand, 0);
  assert.equal(state.products[0].stockValue, 0);
  assert.equal(Core.lastUnitCost(state, 1), 1142);
});

test('sale: discount, VAT snapshot, change and numbering', () => {
  let state = shop([[1050, 20, 700], [333, 20, 200]]);
  state = freeze(must(Core.setVat(state, true)));
  const result = sell(state, [[1, 3], [2, 1]], { method: 'cash', received: 5000, discount: { type: 'percent', value: 1000 } });
  const { sale } = result;
  state = must(result);
  assert.equal(sale.no, 1001);
  assert.equal(sale.subtotal, 3483);
  assert.equal(sale.discount, 348);
  assert.equal(sale.net, 3135);
  assert.equal(sale.vat, 439);
  assert.equal(sale.total, 3574);
  assert.equal(sale.change, 1426);
  state = must(Core.setVat(state, false));
  state = must(Core.editProduct(state, 1, { name: 'اسم جديد', category: 'dairy', barcode: '101', price: 9999, minStock: 0 }));
  assert.equal(state.sales[0].vatRate, 14);
  assert.equal(state.sales[0].lines[0].name, 'صنف 1');
  const second = sell(state, [[2, 1]]);
  assert.equal(second.sale.no, 1002);
  assert.equal(second.sale.vat, 0);
});

test('a rejected sale changes nothing', () => {
  const state = shop([[1000, 5, 700], [500, 1, 200]]);
  const before = JSON.stringify(state);
  rejects(state, sell(state, []), 'empty');
  rejects(state, sell(state, [[1, 2], [2, 2]]), 'stock');
  rejects(state, sell(state, [[1, 1], [1, 1]]), 'duplicate');
  rejects(state, sell(state, [[99, 1]]), 'missing');
  for (const qty of [0, -1, 1.5, NaN, Infinity, '1', 1e9]) rejects(state, sell(state, [[1, qty]]), 'qty');
  rejects(state, sell(state, [[1, 1]], { method: 'cash', received: 999 }), 'received');
  rejects(state, sell(state, [[1, 1]], { method: 'cash' }), 'received');
  rejects(state, sell(state, [[1, 1]], { method: 'toString' }), 'method');
  rejects(state, sell(state, [[1, 1]], { discount: { type: 'amount', value: 1001 } }), 'discount');
  rejects(state, sell(state, [[1, 1]], { discount: { type: 'percent', value: 10001 } }), 'discount');
  rejects(state, sell(state, [[1, 1]], { discount: { type: 'amount', value: -1 } }), 'discount');
  rejects(state, sell(state, [[1, 1]], { expectedTotal: 900 }), 'changed');
  assert.equal(JSON.stringify(state), before);
});

test('returns: limits, original method, counted on the return day', () => {
  let state = must(sell(shop([[1000, 5, 700]]), [[1, 3]], { method: 'wallet' }));
  rejects(state, Core.createReturn(state, 1001, [{ index: 0, qty: 4 }], NOW), 'qty');
  rejects(state, Core.createReturn(state, 1001, [{ index: 1, qty: 1 }], NOW), 'line');
  rejects(state, Core.createReturn(state, 1001, [{ index: 0, qty: 1 }, { index: 0, qty: 1 }], NOW), 'line');
  rejects(state, Core.createReturn(state, 7, [{ index: 0, qty: 1 }], NOW), 'missing');
  rejects(state, Core.createReturn(state, 1001, [], NOW), 'empty');
  const tomorrow = new Date(2026, 4, 11, 10).getTime();
  const result = Core.createReturn(state, 1001, [{ index: 0, qty: 2 }], tomorrow);
  state = must(result);
  assert.equal(result.ret.method, 'wallet');
  assert.equal(Core.returnStatuses(state).get(1001), 'partial');
  rejects(state, Core.createReturn(state, 1001, [{ index: 0, qty: 2 }], tomorrow), 'qty');
  assert.equal(Core.report(state, TODAY, TODAY).netSales, 3000);
  const next = Core.report(state, '2026-05-11', '2026-05-11');
  assert.equal(next.netSales, -2000);
  assert.equal(next.cogs, -1400);
  assert.equal(next.byMethod.wallet, -2000);
  state = must(Core.createReturn(state, 1001, [{ index: 0, qty: 1 }], tomorrow));
  assert.equal(Core.returnStatuses(state).get(1001), 'full');
});

test('returning everything in any order refunds the invoice and its cost exactly', () => {
  const rnd = random(77);
  for (let round = 0; round < 400; round += 1) {
    let state = shop(Array.from({ length: rnd.int(1, 5) }, () => [rnd.int(1, 9999), rnd.int(1, 25), rnd.int(1, 9000)]));
    if (rnd.next() < 0.6) state = must(Core.setVat(state, true));
    // Uneven average costs, so cost shares need rounding too.
    for (const p of state.products) state = must(Core.receivePurchase(state, { productId: p.id, qty: rnd.int(1, 9), total: rnd.int(1, 9999), method: 'transfer' }, NOW));
    const before = state.products.map((p) => [p.onHand, p.stockValue]);
    const discount = rnd.next() < 0.5 ? { type: 'percent', value: rnd.int(0, 10000) } : undefined;
    const sold = sell(state, state.products.map((p) => [p.id, rnd.int(1, p.onHand)]), { discount });
    state = must(sold);
    let net = 0, vat = 0, total = 0, cost = 0;
    while (Core.returnStatuses(state).get(1001) !== 'full') {
      const done = Core.returnedQty(state, sold.sale);
      const open = sold.sale.lines.map((l, index) => ({ index, left: l.qty - done[index] })).filter((l) => l.left > 0);
      const chosen = open.filter(() => rnd.next() < 0.5);
      const lines = (chosen.length ? chosen : [rnd.pick(open)]).map((l) => ({ index: l.index, qty: rnd.int(1, l.left) }));
      const result = Core.createReturn(state, 1001, lines.reverse(), NOW);
      state = must(result);
      net += result.ret.net; vat += result.ret.vat; total += result.ret.total;
      cost += result.ret.lines.reduce((s, l) => s + l.cost, 0);
    }
    assert.deepEqual([net, vat, total], [sold.sale.net, sold.sale.vat, sold.sale.total]);
    assert.equal(cost, sold.sale.lines.reduce((s, l) => s + l.cost, 0));
    assert.deepEqual(state.products.map((p) => [p.onHand, p.stockValue]), before);
    const report = Core.report(state, TODAY, TODAY);
    assert.deepEqual([report.netSales, report.cogs, report.vat, report.byMethod.card], [0, 0, 0, 0]);
  }
});

test('stock counts: loss, correction, and counting up from zero', () => {
  let state = shop([[1000, 10, 333]]);
  rejects(state, Core.adjustStock(state, { productId: 1, counted: 10, reason: 'count' }, NOW), 'counted');
  rejects(state, Core.adjustStock(state, { productId: 1, counted: -1, reason: 'count' }, NOW), 'counted');
  rejects(state, Core.adjustStock(state, { productId: 1, counted: 12, reason: 'damaged' }, NOW), 'reason');
  rejects(state, Core.adjustStock(state, { productId: 1, counted: 9, reason: 'count', expected: 8 }, NOW), 'changed');
  state = must(Core.adjustStock(state, { productId: 1, counted: 7, reason: 'damaged' }, NOW));
  assert.equal(Core.report(state, TODAY, TODAY).losses, 999);
  state = must(Core.adjustStock(state, { productId: 1, counted: 10, reason: 'count' }, NOW));
  assert.equal(Core.report(state, TODAY, TODAY).losses, 0);
  state = must(Core.adjustStock(state, { productId: 1, counted: 0, reason: 'expired' }, NOW));
  rejects(state, Core.adjustStock(state, { productId: 1, counted: 2, reason: 'count' }, NOW), 'unitCost');
  state = must(Core.adjustStock(state, { productId: 1, counted: 2, reason: 'count', unitCost: 400 }, NOW));
  assert.equal(state.products[0].stockValue, 800);
});

test('products: unique barcode, clean text, archive', () => {
  let state = shop([[1000, 1, 500]]);
  const base = { name: 'جديد', category: 'dairy', barcode: '555', price: 100, minStock: 0 };
  rejects(state, Core.addProduct(state, { ...base, barcode: '١٠١' }, NOW), 'barcode');
  rejects(state, Core.addProduct(state, { ...base, name: ' \u202E ' }, NOW), 'name');
  rejects(state, Core.addProduct(state, { ...base, name: 'س'.repeat(61) }, NOW), 'name');
  rejects(state, Core.addProduct(state, { ...base, category: '__proto__' }, NOW), 'category');
  rejects(state, Core.addProduct(state, { ...base, price: 0 }, NOW), 'price');
  rejects(state, Core.addProduct(state, { ...base, openingQty: 3 }, NOW), 'openingCost');
  assert.match(Core.freeBarcode(state), /^200\d{10}$/);
  state = must(Core.setArchived(state, 1, true));
  rejects(state, sell(state, [[1, 1]]), 'missing');
});

test('expenses: no future dates, delete and undo', () => {
  let state = shop([]);
  const base = { category: 'rent', amount: 5000, note: ' إيجار  المحل ', method: 'cash', day: TODAY };
  rejects(state, Core.addExpense(state, { ...base, day: '2026-05-11' }, NOW), 'day');
  rejects(state, Core.addExpense(state, { ...base, day: '2026-13-01' }, NOW), 'day');
  rejects(state, Core.addExpense(state, { ...base, amount: 0 }, NOW), 'amount');
  rejects(state, Core.addExpense(state, { ...base, note: 'x'.repeat(121) }, NOW), 'note');
  state = must(Core.addExpense(state, base, NOW));
  state = must(Core.addExpense(state, { ...base, amount: 70 }, NOW));
  assert.equal(state.expenses[0].note, 'إيجار المحل');
  const removed = Core.deleteExpense(state, 1);
  const without = must(removed);
  assert.equal(Core.report(without, TODAY, TODAY).expenses, 70);
  assert.deepEqual(must(Core.restoreExpense(without, removed.expense)), state);
  rejects(state, Core.restoreExpense(state, removed.expense), 'duplicate');
});

test('report and today\'s cash add up by hand', () => {
  let state = shop([[1000, 50, 600], [2000, 50, 1500]]);
  const yesterday = new Date(2026, 4, 9, 20).getTime();
  state = must(Core.createSale(state, { lines: [{ productId: 1, qty: 1 }], method: 'cash', received: 1000 }, yesterday));
  state = must(sell(state, [[1, 4], [2, 1]], { method: 'cash', received: 10000, discount: { type: 'amount', value: 600 } }));
  state = must(sell(state, [[2, 2]]));
  state = must(Core.createReturn(state, 1002, [{ index: 0, qty: 1 }], NOW));
  state = must(Core.addExpense(state, { category: 'transport', amount: 250, note: '', method: 'cash', day: TODAY }, NOW));
  state = must(Core.receivePurchase(state, { productId: 1, qty: 1, total: 600, method: 'cash' }, NOW));
  state = must(Core.receivePurchase(state, { productId: 1, qty: 1, total: 600, method: 'transfer' }, NOW));
  state = must(Core.adjustStock(state, { productId: 2, counted: 46, reason: 'damaged' }, NOW));
  const r = Core.report(state, TODAY, TODAY);
  assert.equal(r.netSales, 5400 + 4000 - 900);
  assert.equal(r.cogs, 3900 + 3000 - 600);
  assert.equal(r.losses, 1500);
  assert.equal(r.netProfit, r.netSales - r.cogs - 1500 - 250);
  assert.equal(r.invoices, 2);
  assert.equal(r.average, 4250);
  assert.deepEqual(r.byMethod, { cash: 4500, card: 4000, wallet: 0, credit: 0 });
  assert.equal(r.topProducts[0].productId, 2);
  assert.deepEqual(Core.cashOfDay(state, TODAY), { sales: 5400, collected: 0, handedBack: 0, refunds: 900, expenses: 250, purchases: 600, net: 3650 });
  const two = Core.report(state, '2026-05-09', TODAY);
  assert.deepEqual(two.byDay.map((d) => d.net), [1000, r.netSales]);
  assert.equal(two.byHour.reduce((s, h) => s + h.net, 0), two.netSales);
  assert.equal(Core.report(state, '2026-05-09', '2026-05-09', { untilMinute: 19 * 60 }).netSales, 0);
  const empty = Core.report(state, '2026-01-01', '2026-01-02');
  assert.equal(empty.average, null);
  assert.equal(empty.netProfit, 0);
});

test('load refuses anything tampered with', () => {
  let state = must(sell(shop([[1000, 5, 700], [500, 5, 200]]), [[1, 2]]));
  state = must(Core.createReturn(state, 1001, [{ index: 0, qty: 1 }], NOW));
  const raw = JSON.stringify(state);
  assert.deepEqual(Core.load(raw), state);
  const spoiled = [
    (s) => { s.products[0].onHand += 1; },
    (s) => { s.products[0].price = '10'; },
    (s) => { s.products[0].price = 1.5; },
    (s) => { s.products[1].barcode = '101'; },
    (s) => { s.products[0].extra = 1; },
    (s) => { delete s.products[0].name; },
    (s) => { s.products[0].name = 'x'.repeat(100); },
    (s) => { s.sales[0].total -= 1; },
    (s) => { s.sales[0].no = 1005; },
    (s) => { s.sales[0].method = 'constructor'; },
    (s) => { s.sales[0].day = '2026-02-31'; },
    (s) => { s.returns[0].lines[0].qty = 5; },
    (s) => { s.returns.push(s.returns[0]); },
    (s) => { s.movements.pop(); },
    (s) => { s.seq.sale = 1001; },
    (s) => { s.v = 2; },
    (s) => { s.products = {}; },
    (s) => { s.settings.vat = 1; },
    (s) => { s.settings.shop = 'x'.repeat(40); },
    (s) => { s.sales[0].customerId = 1; },
    (s) => { s.customers.push({ id: 5, name: 'س', phone: '', opening: 0, ts: 1, day: '2026-05-10' }); },
    (s) => { s.payments.push({ no: 1, customerId: 1, amount: 5, out: false, method: 'cash', ts: 1, day: '2026-05-10' }); }
  ];
  spoiled.forEach((change, i) => {
    const copy = JSON.parse(raw);
    change(copy);
    assert.equal(Core.load(JSON.stringify(copy)), null, `case ${i}`);
  });
  for (const text of ['', 'null', '[]', '{}', '{"v":3', raw.replace('{"v":3', '{"__proto__":{"x":1},"v":3'), undefined]) {
    assert.equal(Core.load(text), null);
  }
  assert.equal({}.x, undefined);
});

test('CSV cannot carry formulas and keeps quotes', () => {
  const csv = Core.toCsv([['=1+1', '+a', '-a', '@a', '\t=x', ' =y', 'a"b,c', -5, 'عادي']]);
  assert.equal(csv, '\uFEFF"\'=1+1","\'+a","\'-a","\'@a","\'\t=x","\' =y","a""b,c",-5,"عادي"\r\n');
});

test('barcodes stay text in Excel, and only digits get that treatment', () => {
  assert.equal(Core.toCsv([[{ code: '2000000000015' }, { code: '=1+1' }]]), '\uFEFF"=""2000000000015""","\'=1+1"\r\n');
});

test('a leading zero is not a thousands group, and broken emoji halves are dropped', () => {
  assert.equal(Core.parseMoney('0,125'), null);
  assert.equal(Core.parseMoney('0,12'), 12);
  assert.equal(Core.cleanText('شاي \uD83D 1'), 'شاي 1');
  assert.equal(Core.cleanText('شاي \u{1F375}'), 'شاي \u{1F375}');
});

test('thousands of random operations keep every number reconciled', () => {
  for (const seed of [1, 2, 3]) {
    const rnd = random(seed);
    let state = freeze(shop(Array.from({ length: 6 }, () => [rnd.int(1, 20000), rnd.int(0, 60), rnd.int(1, 15000)])));
    let now = NOW;
    let done = 0;
    let refused = 0;
    const id = () => rnd.pick(state.products).id;
    const operations = [
      () => Core.createSale(state, {
        lines: Array.from({ length: rnd.int(1, 4) }, () => ({ productId: id(), qty: rnd.int(1, 8) })),
        discount: rnd.pick([undefined, { type: 'percent', value: rnd.int(0, 11000) }, { type: 'amount', value: rnd.int(0, 20000) }]),
        method: rnd.pick(['cash', 'card', 'wallet']),
        received: rnd.int(0, 400000)
      }, now),
      () => {
        if (!state.sales.length) return { ok: false };
        const sale = rnd.pick(state.sales);
        return Core.createReturn(state, sale.no, sale.lines.map((l, index) => ({ index, qty: rnd.int(1, l.qty) })).filter(() => rnd.next() < 0.7), now);
      },
      () => Core.receivePurchase(state, { productId: id(), qty: rnd.int(0, 30), total: rnd.int(0, 300000), method: rnd.pick(['cash', 'transfer']) }, now),
      () => Core.adjustStock(state, { productId: id(), counted: rnd.int(0, 40), reason: rnd.pick(['count', 'damaged']), unitCost: rnd.int(0, 5000) }, now),
      () => Core.addExpense(state, { category: 'other', amount: rnd.int(0, 90000), note: '', method: 'cash', day: Core.dayOf(now) }, now),
      () => Core.deleteExpense(state, rnd.int(1, state.seq.expense)),
      () => Core.addCustomer(state, { name: `زبون ${rnd.int(1, 9)}`, opening: rnd.pick([undefined, rnd.int(0, 9000)]) }, now),
      () => Core.createSale(state, { lines: [{ productId: id(), qty: rnd.int(1, 5) }], method: 'credit', customerId: rnd.int(1, 9) }, now),
      () => Core.addPayment(state, { customerId: rnd.int(1, 9), amount: rnd.int(1, 30000), method: rnd.pick(['cash', 'wallet', 'credit']), out: rnd.next() < 0.3 }, now),
      () => Core.undoPayment(state, state.payments.length),
      () => Core.closeDay(state, { counted: rnd.int(0, 500000) }, now),
      () => Core.setVat(state, rnd.next() < 0.5),
      () => Core.setArchived(state, id(), rnd.next() < 0.1),
      () => Core.editProduct(state, id(), { name: 'تعديل', category: 'snacks', barcode: String(rnd.int(100, 130)), price: rnd.int(1, 20000), minStock: 3 })
    ];
    for (let i = 0; i < 2000; i += 1) {
      now += rnd.int(1, 3 * 3600 * 1000);
      const before = state;
      const result = operations[Math.min(rnd.int(0, 19), 19) % operations.length]();
      if (!result.ok) { refused += 1; assert.equal(state, before); continue; }
      state = result.state;
      Object.values(state).forEach((part) => Object.freeze(part));
      done += 1;
      const problems = Core.audit(state);
      if (problems.length) assert.fail(`seed ${seed}, step ${i}: ${problems[0]}`);
    }
    assert.ok(done > 1000 && refused > 100, `${done} done, ${refused} refused`);
    assert.deepEqual(Core.load(JSON.stringify(state)), JSON.parse(JSON.stringify(state)));
    const owed = Core.balances(state);
    for (const c of state.customers) assert.equal(Core.accountOf(state, c.id).balance, owed.get(c.id));
    const onAccount = Array.from(owed.values()).reduce((a, b) => a + b, 0) + state.payments.reduce((s, p) => s + (p.out ? -p.amount : p.amount), 0) - state.customers.reduce((s, c) => s + c.opening, 0);
    assert.equal(Core.report(state, '2026-05-10', Core.dayOf(now)).byMethod.credit, onAccount);
    // Whole life of the shop: the report agrees with the ledger.
    const all = Core.report(state, '2026-05-10', Core.dayOf(now));
    const paid = Object.values(all.byMethod).reduce((a, b) => a + b, 0);
    assert.equal(paid, all.netSales + all.vat);
    assert.equal(all.byDay.reduce((s, d) => s + d.net, 0), all.netSales);
    const value = state.products.reduce((s, p) => s + p.stockValue, 0);
    const opening = state.movements.filter((m) => m.type === 'opening').reduce((s, m) => s + m.value, 0);
    assert.equal(opening + state.purchases.reduce((s, p) => s + p.total, 0) - all.cogs - all.losses, value);
  }
});

test('buying on account: owed, returned, paid, and only then in the drawer', () => {
  let state = shop([[1000, 20, 700]]);
  rejects(state, sell(state, [[1, 2]], { method: 'credit' }), 'customer');
  rejects(state, Core.addCustomer(state, { name: '  ' }, NOW), 'name');
  state = must(Core.addCustomer(state, { name: ' أم  كريم ' }, NOW));
  rejects(state, Core.addCustomer(state, { name: 'ام كريم' }, NOW), 'name');
  const sold = sell(state, [[1, 5]], { method: 'credit', customerId: 1 });
  state = must(sold);
  assert.equal(sold.sale.change, 0);
  assert.equal(Core.balances(state).get(1), 5000);
  assert.equal(Core.report(state, TODAY, TODAY).netSales, 5000);
  assert.equal(Core.cashOfDay(state, TODAY).net, 0);
  state = must(Core.createReturn(state, 1001, [{ index: 0, qty: 1 }], NOW + 1));
  rejects(state, Core.addPayment(state, { customerId: 1, amount: 4001, method: 'cash' }, NOW), 'amount');
  rejects(state, Core.addPayment(state, { customerId: 1, amount: 100, method: 'credit' }, NOW), 'method');
  rejects(state, Core.addPayment(state, { customerId: 2, amount: 100, method: 'cash' }, NOW), 'missing');
  state = must(Core.addPayment(state, { customerId: 1, amount: 3000, method: 'cash' }, NOW + 2));
  state = must(Core.addPayment(state, { customerId: 1, amount: 1000, method: 'wallet' }, NOW + 3));
  assert.deepEqual(Core.accountOf(state, 1).rows.map((r) => r.balance), [5000, 4000, 1000, 0]);
  assert.equal(Core.cashOfDay(state, TODAY).collected, 3000);
  rejects(state, Core.addPayment(state, { customerId: 1, amount: 1, method: 'cash' }, NOW), 'amount');
  // Paid already and then returned: the shop owes the customer.
  state = must(Core.createReturn(state, 1001, [{ index: 0, qty: 1 }], NOW + 4));
  assert.equal(Core.balances(state).get(1), -1000);
  rejects(state, Core.addPayment(state, { customerId: 1, amount: 1001, method: 'cash', out: true }, NOW), 'amount');
  const back = Core.addPayment(state, { customerId: 1, amount: 1000, method: 'cash', out: true }, NOW + 5);
  assert.deepEqual(must(Core.undoPayment(must(back), back.payment.no)), state);
  state = must(back);
  assert.equal(Core.balances(state).get(1), 0);
  assert.equal(Core.cashOfDay(state, TODAY).net, 3000 - 1000);
  rejects(state, Core.undoPayment(state, 1), 'missing');
});

test('closing the day compares the drawer with the records', () => {
  let state = must(sell(shop([[1000, 20, 700]]), [[1, 3]], { method: 'cash', received: 5000 }));
  rejects(state, Core.closeDay(state, { counted: null }, NOW), 'counted');
  const closed = Core.closeDay(state, { counted: 102000 }, NOW);
  state = must(closed);
  assert.equal(closed.closing.expected, Core.DRAWER_FLOAT + 3000);
  assert.deepEqual(Core.load(JSON.stringify(state)), state);
});

test('the shopping list follows the speed of sales', () => {
  let state = shop([[1000, 100, 700], [1000, 100, 500], [1000, 100, 500]]);
  const day = (n) => new Date(2026, 4, 10 - n, 12).getTime();
  for (let n = 1; n <= 14; n += 1) state = must(Core.createSale(state, { lines: [{ productId: 1, qty: 7 }, { productId: 2, qty: 1 }], method: 'card' }, day(n)));
  const list = Core.shoppingList(state, TODAY);
  assert.deepEqual(list.map((r) => [r.product.id, r.daysLeft, r.qty, r.cost]), [[1, 0, 68, 68 * 700]]);
  assert.equal(Core.habits(state, TODAY), null);
});

test('the starting data is sound and reproducible', () => {
  const Seed = require('../seed.js');
  for (const now of [new Date(2026, 11, 24, 9, 5), new Date(2026, 11, 24, 0, 2), new Date(2026, 9, 30, 22, 0)]) {
    const state = Seed.build(now.getTime());
    assert.deepEqual(Core.audit(state), []);
    assert.equal(Core.isState(state), true);
    assert.deepEqual(Seed.build(now.getTime()), state);
    assert.ok(Array.from(Core.balances(state).values()).some((v) => v > 0));
    assert.ok(state.closings.length > 30 && Core.habits(state, Core.dayKey(now.getTime())));
  }
});

test('the shop name is cleaned and bounded', () => {
  const state = shop([]);
  assert.equal(must(Core.setShop(state, ' محل  عطا ')).settings.shop, 'محل عطا');
  rejects(state, Core.setShop(state, 'س'.repeat(29)), 'shop');
  assert.equal(must(Core.setVat(must(Core.setShop(state, 'أ')), true)).settings.shop, 'أ');
});

test('customers: old debt, phone, correction', () => {
  let state = must(Core.addCustomer(shop([]), { name: 'عم سيد', phone: ' ٠١٠ ١٢٣٤ ٥٦٧٨ ', opening: 5000 }, NOW));
  assert.equal(state.customers[0].phone, '01012345678');
  assert.deepEqual(Core.accountOf(state, 1).rows.map((r) => [r.type, r.balance]), [['opening', 5000]]);
  assert.equal(Core.report(state, TODAY, TODAY).netSales, 0);
  rejects(state, Core.addCustomer(state, { name: 'س', phone: '12' }, NOW), 'phone');
  rejects(state, Core.addCustomer(state, { name: 'س', opening: null }, NOW), 'opening');
  state = must(Core.editCustomer(state, 1, { name: 'عم سيد البواب', phone: '+966501234567' }));
  assert.equal(state.customers[0].phone, '966501234567');
  assert.equal(Core.balances(state).get(1), 5000);
});

test('the working day runs past midnight', () => {
  const late = new Date(2026, 4, 11, 0, 30).getTime();
  assert.equal(Core.dayOf(late), TODAY);
  assert.equal(Core.dayOf(new Date(2026, 4, 11, 5, 0).getTime()), '2026-05-11');
  assert.equal(Core.minuteOfDay(late), 24 * 60 + 30);
  let state = must(sell(shop([[1000, 20, 700]]), [[1, 3]], { method: 'cash', received: 3000 }));
  state = must(Core.createSale(state, { lines: [{ productId: 1, qty: 1 }], method: 'cash', received: 1000 }, late));
  state = must(Core.setFloat(state, 30000));
  const { closing } = Core.closeDay(state, { counted: 34000 }, late);
  assert.deepEqual([closing.day, closing.expected], [TODAY, 34000]);
  assert.equal(Core.report(state, TODAY, TODAY, { untilMinute: 24 * 60 }).netSales, 3000);
});

test('a new product is measured from the day it arrived', () => {
  const day = (n) => new Date(2026, 4, 10 - n, 12).getTime();
  let state = must(Core.addProduct(shop([]), { name: 'جديد', category: 'dairy', barcode: '555', price: 100, minStock: 2, openingQty: 100, openingCost: 50 }, day(1)));
  state = must(Core.createSale(state, { lines: [{ productId: 1, qty: 70 }], method: 'card' }, day(1)));
  assert.equal(Core.shoppingList(state, TODAY)[0].daysLeft, 0);
  assert.equal(Core.shoppingList(state, TODAY)[0].qty, 670);
});

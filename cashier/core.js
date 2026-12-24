/*
 * منطق المحل: فلوس ومخزون وفواتير وتقارير. من غير أي تعامل مع الصفحة.
 *
 * - Money is always an integer number of piasters. Quantities are positive integers.
 * - Every operation takes a state and returns { ok: true, state, ... } with a NEW state,
 *   or { ok: false, code, message } and leaves the given state untouched.
 * - Works as a classic script (window.Core) and through require() in Node.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Constants ---------- */

  const VERSION = 3;
  const LIMITS = Object.freeze({
    price: 100000000, // 1,000,000 EGP
    money: 1000000000, // 10,000,000 EGP: one invoice, purchase or expense
    stockValue: 1000000000000,
    qty: 10000, // one line, one purchase
    onHand: 1000000,
    lines: 100,
    name: 60,
    note: 120,
    barcode: 32,
    shop: 28,
    customer: 40,
    rows: 200000
  });
  const VAT_RATE = 14;
  const FIRST_INVOICE = 1001;

  const CATEGORIES = Object.freeze({
    grocery: 'بقالة',
    dairy: 'ألبان وجبن',
    drinks: 'مشروبات',
    snacks: 'حلويات وسناكس',
    bakery: 'مخبوزات',
    cleaning: 'منظفات'
  });
  const METHODS = Object.freeze({
    cash: 'كاش',
    card: 'فيزا',
    wallet: 'محفظة أو إنستاباي',
    credit: 'على الحساب'
  });
  /** Money that really arrives now: what an expense or a customer's payment can be paid with. */
  const PAID_METHODS = Object.freeze({ cash: METHODS.cash, card: METHODS.card, wallet: METHODS.wallet });
  const DRAWER_FLOAT = 100000; // change left in the drawer every morning, until the owner sets another amount
  const DAY_STARTS = 5; // a sale at half past midnight belongs to the evening before it
  const PURCHASE_METHODS = Object.freeze({
    cash: 'كاش من الدرج',
    transfer: 'من برّه الدرج'
  });
  const EXPENSE_CATEGORIES = Object.freeze({
    rent: 'إيجار',
    wages: 'مرتبات',
    utilities: 'كهربا ومياه',
    transport: 'نقل ومشاوير',
    supplies: 'أكياس وتغليف',
    maintenance: 'صيانة',
    other: 'حاجات تانية'
  });
  const REASONS = Object.freeze({
    count: 'العدد طلع مختلف',
    damaged: 'تالف',
    expired: 'منتهي الصلاحية',
    personal: 'استهلاك المحل'
  });
  const MOVEMENTS = Object.freeze({
    opening: 'أول كمية',
    purchase: 'وصلت بضاعة',
    sale: 'بيع',
    return: 'مرتجع',
    adjust: 'تعديل العدد'
  });

  /* ---------- Small helpers ---------- */

  const has = (object, key) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(object, key);
  const isInt = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
  const sum = (list, pick) => list.reduce((total, item) => total + pick(item), 0);
  const fail = (code, message) => ({ ok: false, code, message });

  /** round(a * b / c), half up, exact for any non-negative safe integers. */
  function mulDiv(a, b, c) {
    const doubled = 2 * a * b + c;
    if (doubled <= Number.MAX_SAFE_INTEGER) return (doubled - (doubled % (2 * c))) / (2 * c);
    const divisor = 2n * BigInt(c);
    return Number((2n * BigInt(a) * BigInt(b) + BigInt(c)) / divisor);
  }

  /** Split an integer total over weights; the parts always add up to the total exactly. */
  function allocate(total, weights) {
    const whole = sum(weights, (w) => w);
    if (whole === 0) return weights.map(() => 0);
    const parts = weights.map((weight, index) => {
      const product = BigInt(total) * BigInt(weight);
      return {
        index,
        share: Number(product / BigInt(whole)),
        rest: product % BigInt(whole)
      };
    });
    let left = total - sum(parts, (p) => p.share);
    const byRest = parts.slice().sort((x, y) => (x.rest === y.rest ? x.index - y.index : x.rest > y.rest ? -1 : 1));
    for (let i = 0; left > 0; i += 1, left -= 1) byRest[i].share += 1;
    return parts.map((p) => p.share);
  }

  /** The part of `amount` that belongs to units (before, before + qty] out of `units`. */
  function cumulativeShare(amount, units, before, qty) {
    return mulDiv(amount, before + qty, units) - mulDiv(amount, before, units);
  }

  /* ---------- Text and number input ---------- */

  function latinDigits(text) {
    return String(text)
      .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
      .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  }

  /** Trim, collapse spaces, and drop control and bidi-override characters. */
  function cleanText(text) {
    if (typeof text !== 'string') return '';
    return text
      .replace(/[\uD800-\uDFFF]/gu, '') // halves of a broken emoji
      .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
      .replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029\s]+/g, ' ')
      .trim();
  }

  /** Loose form used for searching: hamza, taa marbuta, diacritics and digits do not matter. */
  function searchKey(text) {
    return latinDigits(cleanText(text))
      .toLowerCase()
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي');
  }

  /**
   * Typed amount to piasters, or null when it is not a clean amount.
   * A comma is a decimal mark in "12,5" and a thousands mark in "1,250" or "1,250.50".
   */
  function parseMoney(input, max) {
    if (typeof input !== 'string') return null;
    let text = latinDigits(input).trim().replace(/٫/g, '.').replace(/[٬،]/g, ',');
    if (text.length > 20) return null;
    if (/^[1-9]\d{0,2}(,\d{3})+(\.\d{0,2})?$/.test(text)) text = text.replace(/,/g, '');
    else if (/^\d*,\d{0,2}$/.test(text)) text = text.replace(',', '.');
    const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(text);
    if (!match || (!match[1] && !match[2])) return null;
    const value = Number(match[1] || '0') * 100 + Number(((match[2] || '') + '00').slice(0, 2));
    return isInt(value, 0, max === undefined ? LIMITS.money : max) ? value : null;
  }

  /** Typed whole number, or null. */
  function parseQty(input, max) {
    if (typeof input !== 'string') return null;
    const text = latinDigits(input).trim();
    if (!/^\d{1,9}$/.test(text)) return null;
    const value = Number(text);
    return value <= (max === undefined ? LIMITS.qty : max) ? value : null;
  }

  /** 125050 -> "1,250.50"; piasters only appear when there are any. */
  function formatAmount(piasters) {
    const abs = Math.abs(piasters);
    const pounds = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+$)/g, ',');
    const rest = abs % 100;
    return (piasters < 0 ? '-' : '') + pounds + (rest ? '.' + String(rest).padStart(2, '0') : '');
  }

  /** Plain decimal for input fields and CSV: 125050 -> "1250.50". */
  function plainAmount(piasters) {
    return formatAmount(piasters).replace(/,/g, '');
  }

  /* ---------- Local calendar days ---------- */

  const pad = (n) => String(n).padStart(2, '0');

  function dayKey(ts) {
    const d = new Date(ts);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function dayDate(day, hours) {
    const [y, m, d] = day.split('-').map(Number);
    return new Date(y, m - 1, d, hours === undefined ? 12 : hours);
  }

  /** Moves by calendar day, so a 23 or 25 hour day never skips or repeats a date. */
  function addDays(day, count) {
    const d = dayDate(day);
    d.setDate(d.getDate() + count);
    return dayKey(d.getTime());
  }

  function isDay(day) {
    return typeof day === 'string' && /^(19|20|21)\d\d-\d\d-\d\d$/.test(day) && dayKey(dayDate(day).getTime()) === day;
  }

  function daysBetween(from, to) {
    const days = [];
    for (let day = from; day <= to && days.length < 4000; day = addDays(day, 1)) days.push(day);
    return days;
  }

  /** The working day a moment belongs to: from five in the morning to five the next morning. */
  function dayOf(ts) {
    const day = dayKey(ts);
    return new Date(ts).getHours() < DAY_STARTS ? addDays(day, -1) : day;
  }

  /** Minutes since the midnight that opened the working day, so 00:30 is 24:30. */
  const minuteOfDay = (ts) => {
    const d = new Date(ts);
    return (d.getHours() + (d.getHours() < DAY_STARTS ? 24 : 0)) * 60 + d.getMinutes();
  };

  /* ---------- State ---------- */

  function emptyState(day) {
    return {
      v: VERSION,
      seedDay: day,
      touched: false,
      guide: { sold: false, stock: false, dashboard: false, hidden: false },
      settings: { vat: false, shop: '', float: DRAWER_FLOAT },
      seq: { product: 1, sale: FIRST_INVOICE, ret: 1, purchase: 1, expense: 1, movement: 1, customer: 1, payment: 1 },
      products: [],
      sales: [],
      returns: [],
      purchases: [],
      adjustments: [],
      expenses: [],
      customers: [],
      payments: [],
      closings: [],
      movements: []
    };
  }

  /** Copy with new containers, so an operation can write freely without touching the original. */
  function fork(state) {
    return Object.assign({}, state, {
      seq: Object.assign({}, state.seq),
      products: state.products.slice(),
      movements: state.movements.slice()
    });
  }

  const findProduct = (state, id) => state.products.find((p) => p.id === id);
  const findCustomer = (state, id) => state.customers.find((c) => c.id === id);
  const findSale = (state, no) => state.sales.find((s) => s.no === no);

  /** Changes a product's stock on a forked state and writes the matching movement. */
  function move(state, productId, change) {
    const index = state.products.findIndex((p) => p.id === productId);
    const before = state.products[index];
    const after = Object.assign({}, before, {
      onHand: before.onHand + change.qty,
      stockValue: before.stockValue + change.value
    });
    state.products[index] = after;
    state.movements.push({
      no: state.seq.movement,
      productId,
      type: change.type,
      ref: change.ref,
      qty: change.qty,
      value: change.value,
      onHand: after.onHand,
      stockValue: after.stockValue,
      ts: change.now,
      day: dayOf(change.now)
    });
    state.seq.movement += 1;
  }

  /** Cost of taking `qty` units out at average cost; the last unit takes whatever value is left. */
  function costOf(product, qty) {
    return qty === product.onHand ? product.stockValue : mulDiv(product.stockValue, qty, product.onHand);
  }

  const averageCost = (product) => (product.onHand ? mulDiv(product.stockValue, 1, product.onHand) : 0);

  /** Last known unit cost, for a product that has run out. */
  function lastUnitCost(state, productId) {
    const product = findProduct(state, productId);
    if (product && product.onHand) return averageCost(product);
    for (let i = state.movements.length - 1; i >= 0; i -= 1) {
      const m = state.movements[i];
      if (m.productId === productId && m.qty !== 0) return mulDiv(Math.abs(m.value), 1, Math.abs(m.qty));
    }
    return 0;
  }

  function stockStatus(product) {
    if (product.onHand === 0) return 'out';
    return product.onHand <= product.minStock ? 'low' : 'ok';
  }

  /* ---------- Products ---------- */

  function productFields(state, input, ownId) {
    const name = cleanText(input.name);
    if (!name) return fail('name', 'اكتب اسم الصنف.');
    if (name.length > LIMITS.name) return fail('name', `الاسم طويل. آخره ${LIMITS.name} حرف.`);
    if (!has(CATEGORIES, input.category)) return fail('category', 'اختار القسم.');
    const barcode = latinDigits(cleanText(input.barcode));
    if (!/^[0-9A-Za-z-]{3,32}$/.test(barcode)) return fail('barcode', 'الباركود أرقام أو حروف إنجليزي، من 3 لـ 32.');
    const twin = state.products.find((p) => p.barcode === barcode && p.id !== ownId);
    if (twin) return fail('barcode', `الباركود ده متسجل على «${twin.name}».`);
    if (!isInt(input.price, 1, LIMITS.price)) return fail('price', 'اكتب سعر بيع صحيح، أكبر من صفر ولحد 1,000,000 ج.م.');
    if (!isInt(input.minStock, 0, LIMITS.qty)) return fail('minStock', 'اكتب الحد الأدنى رقم صحيح.');
    return { ok: true, fields: { name, category: input.category, barcode, price: input.price, minStock: input.minStock } };
  }

  /** input: name, category, barcode, price, minStock, openingQty, openingCost (per unit) */
  function addProduct(state, input, now) {
    const checked = productFields(state, input, null);
    if (!checked.ok) return checked;
    const qty = input.openingQty || 0;
    const cost = input.openingCost || 0;
    if (!isInt(qty, 0, LIMITS.qty)) return fail('openingQty', 'اكتب كمية صحيحة.');
    if (qty > 0 && !isInt(cost, 1, LIMITS.price)) return fail('openingCost', 'اكتب تكلفة الوحدة عشان نحسب المكسب صح.');
    const next = fork(state);
    const product = Object.assign({ id: next.seq.product }, checked.fields, { onHand: 0, stockValue: 0, archived: false });
    next.seq.product += 1;
    next.products.push(product);
    if (qty > 0) move(next, product.id, { type: 'opening', ref: null, qty, value: qty * cost, now });
    return { ok: true, state: next, product: findProduct(next, product.id) };
  }

  function editProduct(state, id, input) {
    const product = findProduct(state, id);
    if (!product) return fail('missing', 'الصنف ده مش موجود.');
    const checked = productFields(state, input, id);
    if (!checked.ok) return checked;
    const updated = Object.assign({}, product, checked.fields);
    return {
      ok: true,
      state: Object.assign({}, state, { products: state.products.map((p) => (p.id === id ? updated : p)) }),
      product: updated
    };
  }

  function setArchived(state, id, archived) {
    const product = findProduct(state, id);
    if (!product) return fail('missing', 'الصنف ده مش موجود.');
    const updated = Object.assign({}, product, { archived: Boolean(archived) });
    return {
      ok: true,
      state: Object.assign({}, state, { products: state.products.map((p) => (p.id === id ? updated : p)) }),
      product: updated
    };
  }

  /** A free in-store EAN-13 (prefix 200) with a valid check digit. */
  function freeBarcode(state) {
    const used = new Set(state.products.map((p) => p.barcode));
    for (let n = state.seq.product; ; n += 1) {
      const code = '200' + String(n).padStart(9, '0');
      const total = code.split('').reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
      const full = code + String((10 - (total % 10)) % 10);
      if (!used.has(full)) return full;
    }
  }

  /* ---------- Purchases and stock counts ---------- */

  /** input: productId, qty, total (whole purchase, piasters), method */
  function receivePurchase(state, input, now) {
    const product = findProduct(state, input.productId);
    if (!product) return fail('missing', 'الصنف ده مش موجود.');
    if (!isInt(input.qty, 1, LIMITS.qty)) return fail('qty', `اكتب كمية من 1 لـ ${LIMITS.qty}.`);
    if (!isInt(input.total, 1, LIMITS.money)) return fail('total', 'اكتب دفعت كام، زي 500.');
    if (!has(PURCHASE_METHODS, input.method)) return fail('method', 'اختار طريقة الدفع.');
    if (product.onHand + input.qty > LIMITS.onHand || product.stockValue + input.total > LIMITS.stockValue) {
      return fail('qty', 'الكمية دي أكبر من اللي النظام يقدر يسجله.');
    }
    const next = fork(state);
    const purchase = {
      no: next.seq.purchase,
      productId: product.id,
      name: product.name,
      qty: input.qty,
      total: input.total,
      method: input.method,
      ts: now,
      day: dayOf(now)
    };
    next.seq.purchase += 1;
    next.purchases = state.purchases.concat(purchase);
    move(next, product.id, { type: 'purchase', ref: purchase.no, qty: input.qty, value: input.total, now });
    return { ok: true, state: next, purchase };
  }

  /** input: productId, counted, reason, unitCost (only when counting up from zero), expected (optional) */
  function adjustStock(state, input, now) {
    const product = findProduct(state, input.productId);
    if (!product) return fail('missing', 'الصنف ده مش موجود.');
    if (!isInt(input.counted, 0, LIMITS.onHand)) return fail('counted', 'اكتب العدد الفعلي رقم صحيح.');
    if (!has(REASONS, input.reason)) return fail('reason', 'اختار السبب.');
    if (input.expected !== undefined && input.expected !== product.onHand) {
      return fail('changed', 'العدد اتغير وإنت بتعدّ. راجعه تاني.');
    }
    const qty = input.counted - product.onHand;
    if (qty === 0) return fail('counted', 'العدد زي المتسجل، مفيش فرق.');
    if (qty > 0 && input.reason !== 'count') return fail('reason', 'السبب ده للنقص بس. اختار «العدد طلع مختلف» للزيادة.');
    let value;
    if (qty < 0) value = 0 - costOf(product, -qty);
    else if (product.onHand > 0) value = mulDiv(product.stockValue, qty, product.onHand);
    else {
      if (!isInt(input.unitCost, 1, LIMITS.price)) return fail('unitCost', 'الصنف كان خلصان. اكتب تكلفة الوحدة.');
      value = qty * input.unitCost;
    }
    if (product.stockValue + value > LIMITS.stockValue) return fail('counted', 'الكمية دي أكبر من اللي النظام يقدر يسجله.');
    const next = fork(state);
    const no = state.adjustments.length + 1;
    const adjustment = { no, productId: product.id, reason: input.reason, qty, value, ts: now, day: dayOf(now) };
    next.adjustments = state.adjustments.concat(adjustment);
    move(next, product.id, { type: 'adjust', ref: no, qty, value, now });
    return { ok: true, state: next, adjustment };
  }

  /* ---------- Sales ---------- */

  /**
   * Prices a cart without selling it. discount: { type: 'amount' | 'percent', value }
   * where value is piasters, or hundredths of a percent (10% = 1000).
   */
  function quote(state, lines, discount) {
    if (!Array.isArray(lines) || lines.length === 0) return fail('empty', 'لسه مفيش أصناف. اختار صنف الأول.');
    if (lines.length > LIMITS.lines) return fail('lines', `الفاتورة آخرها ${LIMITS.lines} صنف.`);
    const seen = new Set();
    const priced = [];
    for (const line of lines) {
      const product = findProduct(state, line.productId);
      if (!product || product.archived) return fail('missing', 'فيه صنف في الحساب مبقاش موجود.');
      if (seen.has(product.id)) return fail('duplicate', `«${product.name}» مكرر في الحساب.`);
      seen.add(product.id);
      if (!isInt(line.qty, 1, LIMITS.qty)) return fail('qty', `كمية «${product.name}» مش صحيحة.`);
      if (line.qty > product.onHand) {
        return fail('stock', product.onHand ? `المتاح من «${product.name}» ${product.onHand} بس.` : `«${product.name}» خلص.`);
      }
      priced.push({ product, qty: line.qty, gross: product.price * line.qty });
    }
    const subtotal = sum(priced, (l) => l.gross);
    if (subtotal > LIMITS.money) return fail('total', 'إجمالي الفاتورة أكبر من المسموح.');

    const type = discount ? discount.type : 'amount';
    const value = discount ? discount.value : 0;
    if (type !== 'amount' && type !== 'percent') return fail('discount', 'نوع الخصم مش صحيح.');
    if (!isInt(value, 0, LIMITS.money)) return fail('discount', 'اكتب خصم صحيح.');
    if (type === 'percent' && value > 10000) return fail('discount', 'الخصم ميزيدش عن 100%.');
    const discountAmount = type === 'percent' ? mulDiv(subtotal, value, 10000) : value;
    if (discountAmount > subtotal) return fail('discount', 'الخصم أكبر من إجمالي الفاتورة.');

    const vatRate = state.settings.vat ? VAT_RATE : 0;
    const net = subtotal - discountAmount;
    const vat = mulDiv(net, vatRate, 100);
    const discounts = allocate(discountAmount, priced.map((l) => l.gross));
    const vats = allocate(vat, priced.map((l, i) => l.gross - discounts[i]));
    return {
      ok: true,
      lines: priced.map((l, i) => ({
        productId: l.product.id,
        name: l.product.name,
        price: l.product.price,
        qty: l.qty,
        gross: l.gross,
        discount: discounts[i],
        net: l.gross - discounts[i],
        vat: vats[i],
        cost: costOf(l.product, l.qty)
      })),
      subtotal,
      discountType: type,
      discountValue: value,
      discount: discountAmount,
      net,
      vatRate,
      vat,
      total: net + vat
    };
  }

  /** input: lines, discount, method, received (cash only), customerId (credit only), expectedTotal (optional) */
  function createSale(state, input, now) {
    const priced = quote(state, input.lines, input.discount);
    if (!priced.ok) return priced;
    if (!has(METHODS, input.method)) return fail('method', 'اختار طريقة الدفع.');
    if (input.expectedTotal !== undefined && input.expectedTotal !== priced.total) {
      return fail('changed', 'السعر اتغير. راجع الإجمالي الجديد وبيع تاني.');
    }
    const customer = input.method === 'credit' ? findCustomer(state, input.customerId) : null;
    if (input.method === 'credit' && !customer) return fail('customer', 'اختار البيعة دي على حساب مين.');
    let received = priced.total;
    if (input.method === 'cash') {
      if (!isInt(input.received, 0, LIMITS.money * 2)) return fail('received', 'اكتب المبلغ اللي استلمته.');
      if (input.received < priced.total) {
        return fail('received', `المبلغ ناقص ${formatAmount(priced.total - input.received)} ج.م.`);
      }
      received = input.received;
    }
    const next = fork(state);
    const { ok, ...totals } = priced; // eslint-disable-line no-unused-vars
    const sale = Object.assign({ no: next.seq.sale, ts: now, day: dayOf(now) }, totals, {
      method: input.method,
      received,
      change: received - priced.total,
      customerId: customer ? customer.id : null
    });
    next.seq.sale += 1;
    next.sales = state.sales.concat(sale);
    for (const line of sale.lines) {
      move(next, line.productId, { type: 'sale', ref: sale.no, qty: -line.qty, value: 0 - line.cost, now });
    }
    return { ok: true, state: next, sale };
  }

  /* ---------- Returns ---------- */

  /** Units already returned, per line of one invoice. */
  function returnedQty(state, sale) {
    const counts = sale.lines.map(() => 0);
    for (const ret of state.returns) {
      if (ret.saleNo === sale.no) for (const line of ret.lines) counts[line.index] += line.qty;
    }
    return counts;
  }

  /** 'none' | 'partial' | 'full' for every invoice that has a return: Map(saleNo -> status) */
  function returnStatuses(state) {
    const units = new Map();
    for (const ret of state.returns) units.set(ret.saleNo, (units.get(ret.saleNo) || 0) + sum(ret.lines, (l) => l.qty));
    const statuses = new Map();
    for (const sale of state.sales) {
      if (units.has(sale.no)) statuses.set(sale.no, units.get(sale.no) === sum(sale.lines, (l) => l.qty) ? 'full' : 'partial');
    }
    return statuses;
  }

  /** What would be refunded. lines: [{ index, qty }] */
  function quoteReturn(state, saleNo, lines) {
    const sale = findSale(state, saleNo);
    if (!sale) return fail('missing', 'الفاتورة دي مش موجودة.');
    if (!Array.isArray(lines) || lines.length === 0) return fail('empty', 'اختار الكمية اللي هترجع.');
    const before = returnedQty(state, sale);
    const seen = new Set();
    const refunds = [];
    for (const { index, qty } of lines) {
      const line = isInt(index, 0, sale.lines.length - 1) ? sale.lines[index] : null;
      if (!line || seen.has(index)) return fail('line', 'فيه سطر مش صحيح في المرتجع.');
      seen.add(index);
      const left = line.qty - before[index];
      if (!isInt(qty, 1, LIMITS.qty)) return fail('qty', 'اكتب كمية صحيحة.');
      if (qty > left) return fail('qty', left ? `الباقي من «${line.name}» ${left} بس.` : `«${line.name}» رجع كله قبل كده.`);
      refunds.push({
        index,
        productId: line.productId,
        name: line.name,
        qty,
        net: cumulativeShare(line.net, line.qty, before[index], qty),
        vat: cumulativeShare(line.vat, line.qty, before[index], qty),
        cost: cumulativeShare(line.cost, line.qty, before[index], qty)
      });
    }
    const net = sum(refunds, (l) => l.net);
    const vat = sum(refunds, (l) => l.vat);
    return { ok: true, lines: refunds, net, vat, total: net + vat, method: sale.method };
  }

  function createReturn(state, saleNo, lines, now) {
    const priced = quoteReturn(state, saleNo, lines);
    if (!priced.ok) return priced;
    for (const line of priced.lines) {
      const product = findProduct(state, line.productId);
      if (product.onHand + line.qty > LIMITS.onHand || product.stockValue + line.cost > LIMITS.stockValue) {
        return fail('qty', 'الكمية دي أكبر من اللي النظام يقدر يسجله.');
      }
    }
    const next = fork(state);
    const ret = {
      no: next.seq.ret,
      saleNo,
      ts: now,
      day: dayOf(now),
      lines: priced.lines,
      net: priced.net,
      vat: priced.vat,
      total: priced.total,
      method: priced.method
    };
    next.seq.ret += 1;
    next.returns = state.returns.concat(ret);
    for (const line of ret.lines) {
      move(next, line.productId, { type: 'return', ref: ret.no, qty: line.qty, value: line.cost, now });
    }
    return { ok: true, state: next, ret };
  }

  /* ---------- Customers who buy on account ---------- */

  function customerFields(state, input, ownId) {
    const name = cleanText(input.name);
    if (!name) return fail('name', 'اكتب اسم الزبون.');
    if (name.length > LIMITS.customer) return fail('name', `الاسم طويل. آخره ${LIMITS.customer} حرف.`);
    const key = searchKey(name);
    if (state.customers.some((c) => c.id !== ownId && searchKey(c.name) === key)) return fail('name', 'فيه زبون متسجل بنفس الاسم. زوّد حاجة تميّزه.');
    const phone = latinDigits(cleanText(input.phone)).replace(/[\s()+-]/g, '').replace(/^00/, '');
    if (phone && !/^(01\d{9}|[1-9]\d{7,14})$/.test(phone)) return fail('phone', 'الرقم مش مظبوط. اكتبه زي 01012345678.');
    return { ok: true, fields: { name, phone } };
  }

  /** input: name, phone (optional), opening (what they already owe, optional) */
  function addCustomer(state, input, now) {
    const checked = customerFields(state, input, null);
    if (!checked.ok) return checked;
    const opening = input.opening === undefined ? 0 : input.opening;
    if (!isInt(opening, 0, LIMITS.money)) return fail('opening', 'اكتب المبلغ رقم صحيح، أو سيبه فاضي.');
    const customer = Object.assign({ id: state.seq.customer }, checked.fields, { opening, ts: now, day: dayOf(now) });
    return {
      ok: true,
      customer,
      state: Object.assign({}, state, {
        seq: Object.assign({}, state.seq, { customer: customer.id + 1 }),
        customers: state.customers.concat(customer)
      })
    };
  }

  function editCustomer(state, id, input) {
    const customer = findCustomer(state, id);
    if (!customer) return fail('missing', 'الزبون ده مش موجود.');
    const checked = customerFields(state, input, id);
    if (!checked.ok) return checked;
    const updated = Object.assign({}, customer, checked.fields);
    return { ok: true, customer: updated, state: Object.assign({}, state, { customers: state.customers.map((c) => (c.id === id ? updated : c)) }) };
  }

  /** What a payment does to the debt: money in lowers it, money handed back raises it. */
  const effect = (payment) => (payment.out ? payment.amount : 0 - payment.amount);

  /** Everything on one customer's account, oldest first, each row with the balance after it. */
  function accountOf(state, id) {
    const owner = new Map();
    const rows = [];
    const { opening, ts, day } = findCustomer(state, id);
    if (opening) rows.push({ type: 'opening', ref: null, amount: opening, ts, day });
    for (const s of state.sales) {
      if (s.customerId !== id) continue;
      owner.set(s.no, true);
      rows.push({ type: 'sale', ref: s.no, amount: s.total, ts: s.ts, day: s.day });
    }
    for (const r of state.returns) if (owner.has(r.saleNo)) rows.push({ type: 'return', ref: r.saleNo, amount: 0 - r.total, ts: r.ts, day: r.day });
    for (const p of state.payments) if (p.customerId === id) rows.push({ type: p.out ? 'paidback' : 'payment', ref: p.no, amount: effect(p), method: p.method, ts: p.ts, day: p.day });
    rows.sort((a, b) => a.ts - b.ts);
    let balance = 0;
    for (const row of rows) { balance += row.amount; row.balance = balance; }
    return { rows, balance };
  }

  /** What each customer owes: Map(id -> piasters). Below zero means the shop owes them. */
  function balances(state) {
    const owed = new Map(state.customers.map((c) => [c.id, c.opening]));
    const owner = new Map();
    for (const s of state.sales) {
      if (s.customerId === null) continue;
      owner.set(s.no, s.customerId);
      owed.set(s.customerId, owed.get(s.customerId) + s.total);
    }
    for (const r of state.returns) if (owner.has(r.saleNo)) owed.set(owner.get(r.saleNo), owed.get(owner.get(r.saleNo)) - r.total);
    for (const p of state.payments) owed.set(p.customerId, owed.get(p.customerId) + effect(p));
    return owed;
  }

  /** input: customerId, amount, method, out (the shop hands money back instead of taking it) */
  function addPayment(state, input, now) {
    const customer = findCustomer(state, input.customerId);
    if (!customer) return fail('missing', 'الزبون ده مش موجود.');
    const { balance } = accountOf(state, customer.id);
    const out = Boolean(input.out);
    const open = out ? 0 - balance : balance;
    if (open <= 0) return fail('amount', out ? `«${customer.name}» ملوش فلوس عندك.` : `«${customer.name}» مش عليه حاجة.`);
    if (!isInt(input.amount, 1, LIMITS.money)) return fail('amount', 'اكتب دفع كام، زي 100.');
    if (input.amount > open) return fail('amount', `${out ? 'اللي ليه' : 'اللي عليه'} ${formatAmount(open)} ج.م بس.`);
    if (!has(PAID_METHODS, input.method)) return fail('method', 'اختار دفع إزاي.');
    const payment = { no: state.seq.payment, customerId: customer.id, amount: input.amount, out, method: input.method, ts: now, day: dayOf(now) };
    return {
      ok: true,
      payment,
      state: Object.assign({}, state, {
        seq: Object.assign({}, state.seq, { payment: payment.no + 1 }),
        payments: state.payments.concat(payment)
      })
    };
  }

  /** Takes back the last payment recorded, and only that one. */
  function undoPayment(state, no) {
    const last = state.payments[state.payments.length - 1];
    if (!last || last.no !== no) return fail('missing', 'اتسجل سداد تاني بعده، فمش هينفع نتراجع عنه.');
    if (state.closings.some((c) => c.ts >= last.ts)) return fail('closed', 'الدرج اتعدّ بعد السداد ده، فمش هينفع نتراجع عنه.');
    return { ok: true, state: Object.assign({}, state, { seq: Object.assign({}, state.seq, { payment: no }), payments: state.payments.slice(0, -1) }) };
  }

  /* ---------- End of the day ---------- */

  /** Records what was really in the drawer next to what should have been there. */
  function closeDay(state, input, now) {
    if (!isInt(input.counted, 0, LIMITS.money)) return fail('counted', 'عدّ الفلوس اللي في الدرج واكتبها.');
    const day = dayOf(now);
    const expected = state.settings.float + cashOfDay(state, day).net;
    const closing = { no: state.closings.length + 1, day, ts: now, expected, counted: input.counted, byOwner: Boolean(input.byOwner) };
    return { ok: true, closing, state: Object.assign({}, state, { closings: state.closings.concat(closing) }) };
  }

  /* ---------- What to buy next ---------- */

  /**
   * Units of each product sold per day, net of returns, over the `window` full days before `today`.
   * A product that arrived during the window is measured from the day it arrived.
   */
  function dailySales(state, today, window) {
    const from = addDays(today, -window);
    const until = addDays(today, -1);
    const sold = new Map();
    const count = (rows, sign) => {
      for (const row of rows) if (row.day >= from && row.day <= until) for (const l of row.lines) sold.set(l.productId, (sold.get(l.productId) || 0) + sign * l.qty);
    };
    count(state.sales, 1);
    count(state.returns, -1);
    const arrived = new Map();
    for (const m of state.movements) if (!arrived.has(m.productId)) arrived.set(m.productId, m.day);
    const speed = new Map();
    for (const [id, units] of sold) {
      const since = arrived.get(id) > from ? daysBetween(arrived.get(id), until).length || window : window;
      speed.set(id, Math.max(0, units) / since);
    }
    return speed;
  }

  /**
   * How long each product will last at the speed it sold over the last `window` full days, and how
   * much to buy to be covered for `cover` days. Most urgent first; only what is worth buying now.
   */
  function shoppingList(state, today, options) {
    const { window, cover, soon } = Object.assign({ window: 14, cover: 10, soon: 4 }, options);
    const speed = dailySales(state, today, window);
    return state.products.filter((p) => !p.archived).map((product) => {
      const perDay = speed.get(product.id) || 0;
      const daysLeft = perDay ? Math.floor(product.onHand / perDay + 1e-9) : null;
      const target = Math.max(Math.ceil(perDay * cover - 1e-9), product.minStock * 2);
      const qty = Math.max(0, target - product.onHand);
      return { product, perDay, daysLeft, qty, cost: qty * lastUnitCost(state, product.id) };
    }).filter((r) => r.qty > 0 && (stockStatus(r.product) !== 'ok' || (r.daysLeft !== null && r.daysLeft < soon)))
      .sort((a, b) => (a.daysLeft === null ? 999 : a.daysLeft) - (b.daysLeft === null ? 999 : b.daysLeft) || a.product.id - b.product.id);
  }

  /** The shop's habits over the last four full weeks, or null while there is too little to say. */
  function habits(state, today) {
    const r = report(state, addDays(today, -28), addDays(today, -1)); // four of each weekday
    if (r.invoices < 60 || !r.topProducts.length) return null;
    const week = Array.from({ length: 7 }, (_, weekday) => ({ weekday, net: 0 }));
    for (const d of r.byDay) week[dayDate(d.day).getDay()].net += d.net;
    const best = (rows, value) => rows.reduce((a, b) => (value(b) > value(a) ? b : a));
    const earner = best(r.topProducts, (p) => p.net - p.cost);
    return {
      hour: best(r.byHour, (x) => x.count).hour,
      weekday: best(week, (d) => d.net).weekday,
      earner: earner.productId,
      earned: earner.net - earner.cost
    };
  }

  /* ---------- Expenses and settings ---------- */

  /** input: category, amount, note, method, day */
  function addExpense(state, input, now) {
    if (!has(EXPENSE_CATEGORIES, input.category)) return fail('category', 'اختار نوع المصروف.');
    if (!isInt(input.amount, 1, LIMITS.money)) return fail('amount', 'اكتب مبلغ صحيح، أكبر من صفر ولحد 10,000,000 ج.م.');
    const note = cleanText(input.note);
    if (note.length > LIMITS.note) return fail('note', `الملاحظة طويلة. آخرها ${LIMITS.note} حرف.`);
    if (!has(PAID_METHODS, input.method)) return fail('method', 'اختار طريقة الدفع.');
    if (!isDay(input.day)) return fail('day', 'اختار تاريخ صحيح.');
    if (input.day > dayOf(now)) return fail('day', 'التاريخ ده لسه مجاش.');
    const expense = {
      no: state.seq.expense,
      category: input.category,
      amount: input.amount,
      note,
      method: input.method,
      ts: now,
      day: input.day
    };
    return {
      ok: true,
      expense,
      state: Object.assign({}, state, {
        seq: Object.assign({}, state.seq, { expense: state.seq.expense + 1 }),
        expenses: state.expenses.concat(expense)
      })
    };
  }

  function deleteExpense(state, no) {
    const expense = state.expenses.find((e) => e.no === no);
    if (!expense) return fail('missing', 'المصروف ده اتمسح قبل كده.');
    return { ok: true, expense, state: Object.assign({}, state, { expenses: state.expenses.filter((e) => e.no !== no) }) };
  }

  /** Undo of deleteExpense: puts the same record back in its place. */
  function restoreExpense(state, expense) {
    if (!SCHEMA.expenses.item(expense) || expense.no >= state.seq.expense) return fail('missing', 'مش قادرين نرجّع المصروف ده.');
    if (state.expenses.some((e) => e.no === expense.no)) return fail('duplicate', 'المصروف ده موجود.');
    const expenses = state.expenses.concat(expense).sort((a, b) => a.no - b.no);
    return { ok: true, state: Object.assign({}, state, { expenses }) };
  }

  function setVat(state, on) {
    return { ok: true, state: Object.assign({}, state, { settings: Object.assign({}, state.settings, { vat: Boolean(on) }) }) };
  }

  function setFloat(state, amount) {
    if (!isInt(amount, 0, LIMITS.price)) return fail('float', 'اكتب المبلغ رقم صحيح، زي 500.');
    return { ok: true, state: Object.assign({}, state, { settings: Object.assign({}, state.settings, { float: amount }) }) };
  }

  /** The name on the sign and the receipts. Empty goes back to the default. */
  function setShop(state, name) {
    const shop = cleanText(name);
    if (shop.length > LIMITS.shop) return fail('shop', `الاسم طويل على اليافطة. آخره ${LIMITS.shop} حرف.`);
    return { ok: true, state: Object.assign({}, state, { settings: Object.assign({}, state.settings, { shop }) }) };
  }

  /* ---------- Reports ---------- */

  /**
   * Totals for local days `from`..`to`, both included. With options.untilMinute the last day
   * only counts up to that minute, so a half-finished day is compared with half a day.
   */
  function report(state, from, to, options) {
    const until = options && options.untilMinute !== undefined ? options.untilMinute : null;
    const inside = (row) => row.day >= from && row.day <= to && (until === null || row.day < to || minuteOfDay(row.ts) <= until);
    const sales = state.sales.filter(inside);
    const returns = state.returns.filter(inside);
    const adjustments = state.adjustments.filter(inside);
    const expenseRows = state.expenses.filter(inside);

    const days = new Map(daysBetween(from, to).map((day) => [day, { day, net: 0, count: 0 }]));
    const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, net: 0, count: 0 }));
    const methods = { cash: 0, card: 0, wallet: 0, credit: 0 };
    const products = new Map();
    const addToProduct = (line, sign) => {
      const row = products.get(line.productId) || { productId: line.productId, qty: 0, net: 0, cost: 0 };
      row.qty += sign * line.qty;
      row.net += sign * line.net;
      row.cost += sign * line.cost;
      products.set(line.productId, row);
    };
    for (const sale of sales) {
      days.get(sale.day).net += sale.net;
      days.get(sale.day).count += 1;
      const hour = hours[new Date(sale.ts).getHours()];
      hour.net += sale.net;
      hour.count += 1;
      methods[sale.method] += sale.total;
      sale.lines.forEach((line) => addToProduct(line, 1));
    }
    for (const ret of returns) {
      days.get(ret.day).net -= ret.net;
      hours[new Date(ret.ts).getHours()].net -= ret.net;
      methods[ret.method] -= ret.total;
      ret.lines.forEach((line) => addToProduct(line, -1));
    }
    const byCategory = new Map();
    for (const e of expenseRows) byCategory.set(e.category, (byCategory.get(e.category) || 0) + e.amount);

    const lineCost = (rows) => sum(rows, (row) => sum(row.lines, (l) => l.cost));
    const netSales = sum(sales, (s) => s.net) - sum(returns, (r) => r.net);
    const cogs = lineCost(sales) - lineCost(returns);
    // A count that finds more than expected cancels an earlier shortage, so losses are net.
    const losses = 0 - sum(adjustments, (a) => a.value);
    const expenses = sum(expenseRows, (e) => e.amount);
    return {
      from,
      to,
      netSales,
      cogs,
      gross: netSales - cogs,
      losses,
      expenses,
      netProfit: netSales - cogs - losses - expenses,
      invoices: sales.length,
      average: sales.length ? Math.round(netSales / sales.length) : null,
      vat: sum(sales, (s) => s.vat) - sum(returns, (r) => r.vat),
      refunds: sum(returns, (r) => r.net),
      byDay: Array.from(days.values()),
      byHour: hours,
      byMethod: methods,
      topProducts: Array.from(products.values())
        .filter((p) => p.qty > 0)
        .sort((a, b) => b.net - a.net || a.productId - b.productId),
      expensesByCategory: Array.from(byCategory, ([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount)
    };
  }

  /** The period of `count` days that ends on `today`, and the equal period right before it. */
  function periods(today, count) {
    const from = addDays(today, 1 - count);
    return { from, to: today, previousFrom: addDays(from, -count), previousTo: addDays(from, -1) };
  }

  function cashOfDay(state, day) {
    const cash = (rows, field) => sum(rows.filter((r) => r.day === day && r.method === 'cash'), (r) => r[field]);
    const sales = cash(state.sales, 'total');
    const refunds = cash(state.returns, 'total');
    const expenses = cash(state.expenses, 'amount');
    const purchases = cash(state.purchases, 'total');
    const collected = cash(state.payments.filter((p) => !p.out), 'amount');
    const handedBack = cash(state.payments.filter((p) => p.out), 'amount');
    return { sales, collected, handedBack, refunds, expenses, purchases, net: sales + collected - handedBack - refunds - expenses - purchases };
  }

  /* ---------- Loading saved data ---------- */

  const num = (min, max) => (v) => isInt(v, min, max);
  const text = (min, max) => (v) => typeof v === 'string' && v.length >= min && v.length <= max && v === cleanText(v);
  const oneOf = (object) => (v) => has(object, v);
  const flag = (v) => v === true || v === false;
  const list = (item, min) => {
    const check = (v) => Array.isArray(v) && v.length >= (min || 0) && v.length <= LIMITS.rows && v.every((x) => item(x));
    check.item = item;
    return check;
  };
  /** Exactly these keys, nothing else: an unknown key (or "__proto__") fails the whole object. */
  const shape = (fields) => {
    const names = Object.keys(fields);
    return (v) => {
      if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
      const proto = Object.getPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) return false;
      const keys = Object.keys(v);
      return keys.length === names.length && names.every((name) => Object.prototype.hasOwnProperty.call(v, name) && fields[name](v[name]));
    };
  };
  const id = num(1, 1e9);
  const ts = num(0, 4102444800000); // up to 2100
  const amount = num(0, LIMITS.money);
  const signed = num(-LIMITS.stockValue, LIMITS.stockValue);
  const SCHEMA = {
    v: (v) => v === VERSION,
    seedDay: isDay,
    touched: flag,
    guide: shape({ sold: flag, stock: flag, dashboard: flag, hidden: flag }),
    settings: shape({ vat: flag, shop: text(0, LIMITS.shop), float: amount }),
    seq: shape({ product: id, sale: id, ret: id, purchase: id, expense: id, movement: id, customer: id, payment: id }),
    products: list(
      shape({
        id,
        name: text(1, LIMITS.name),
        category: oneOf(CATEGORIES),
        barcode: (v) => typeof v === 'string' && /^[0-9A-Za-z-]{3,32}$/.test(v),
        price: num(1, LIMITS.price),
        minStock: num(0, LIMITS.qty),
        onHand: num(0, LIMITS.onHand),
        stockValue: num(0, LIMITS.stockValue),
        archived: flag
      })
    ),
    sales: list(
      shape({
        no: id, ts, day: isDay,
        lines: list(
          shape({
            productId: id, name: text(1, LIMITS.name), price: num(1, LIMITS.price), qty: num(1, LIMITS.qty),
            gross: amount, discount: amount, net: amount, vat: amount, cost: num(0, LIMITS.stockValue)
          }), 1),
        subtotal: amount,
        discountType: oneOf({ amount: 1, percent: 1 }),
        discountValue: amount,
        discount: amount, net: amount,
        vatRate: (v) => v === 0 || v === VAT_RATE,
        vat: amount,
        total: num(0, LIMITS.money * 2),
        method: oneOf(METHODS),
        received: num(0, LIMITS.money * 2),
        change: num(0, LIMITS.money * 2),
        customerId: (v) => v === null || id(v)
      })
    ),
    returns: list(
      shape({
        no: id, saleNo: id, ts, day: isDay,
        lines: list(
          shape({
            index: num(0, LIMITS.lines), productId: id, name: text(1, LIMITS.name), qty: num(1, LIMITS.qty),
            net: amount, vat: amount, cost: num(0, LIMITS.stockValue)
          }), 1),
        net: amount, vat: amount, total: num(0, LIMITS.money * 2),
        method: oneOf(METHODS)
      })
    ),
    purchases: list(
      shape({
        no: id, productId: id, name: text(1, LIMITS.name), qty: num(1, LIMITS.qty), total: num(1, LIMITS.money),
        method: oneOf(PURCHASE_METHODS), ts, day: isDay
      })
    ),
    adjustments: list(
      shape({ no: id, productId: id, reason: oneOf(REASONS), qty: num(-LIMITS.onHand, LIMITS.onHand), value: signed, ts, day: isDay })
    ),
    expenses: list(
      shape({
        no: id, category: oneOf(EXPENSE_CATEGORIES), amount: num(1, LIMITS.money), note: text(0, LIMITS.note),
        method: oneOf(PAID_METHODS), ts, day: isDay
      })
    ),
    customers: list(shape({ id, name: text(1, LIMITS.customer), phone: (v) => v === '' || (typeof v === 'string' && /^(01\d{9}|[1-9]\d{7,14})$/.test(v)), opening: amount, ts, day: isDay })),
    payments: list(shape({ no: id, customerId: id, amount: num(1, LIMITS.money), out: flag, method: oneOf(PAID_METHODS), ts, day: isDay })),
    closings: list(shape({ no: id, day: isDay, ts, expected: signed, counted: amount, byOwner: flag })),
    movements: list(
      shape({
        no: id, productId: id, type: oneOf(MOVEMENTS), ref: (v) => v === null || id(v),
        qty: num(-LIMITS.onHand, LIMITS.onHand), value: signed,
        onHand: num(0, LIMITS.onHand), stockValue: num(0, LIMITS.stockValue), ts, day: isDay
      })
    )
  };
  const isState = shape(SCHEMA);

  /** Saved text to a trusted state, or null when anything about it is off. */
  function load(raw) {
    if (typeof raw !== 'string' || raw.length > 20000000) return null;
    try {
      const data = JSON.parse(raw);
      return isState(data) && audit(data).length === 0 ? data : null;
    } catch (error) {
      return null;
    }
  }

  /* ---------- Audit ---------- */

  /** Recomputes everything from the records. An empty list means every number reconciles. */
  function audit(state) {
    const problems = [];
    const check = (condition, message) => {
      if (!condition) problems.push(message);
    };
    const products = new Map(state.products.map((p) => [p.id, p]));
    check(products.size === state.products.length, 'duplicate product id');
    check(new Set(state.products.map((p) => p.barcode)).size === state.products.length, 'duplicate barcode');
    check(state.products.every((p) => p.id < state.seq.product), 'product counter is behind');

    // Movements rebuild every product balance step by step.
    const running = new Map(state.products.map((p) => [p.id, { qty: 0, value: 0 }]));
    const byRef = new Map();
    const totals = { opening: 0, purchase: 0, sale: 0, return: 0, adjust: 0 };
    state.movements.forEach((m, i) => {
      check(m.no === i + 1, `movement ${m.no}: out of order`);
      const balance = running.get(m.productId);
      if (!balance) return void problems.push(`movement ${m.no}: unknown product`);
      balance.qty += m.qty;
      balance.value += m.value;
      check(balance.qty === m.onHand && balance.value === m.stockValue, `movement ${m.no}: balance does not follow`);
      check(m.qty !== 0 && balance.qty >= 0 && balance.value >= 0, `movement ${m.no}: bad quantity`);
      check(balance.qty !== 0 || balance.value === 0, `movement ${m.no}: value left with no units`);
      check(m.type === 'opening' ? m.ref === null && m.qty > 0 : m.ref !== null, `movement ${m.no}: bad reference`);
      totals[m.type] += m.value;
      const key = `${m.type}:${m.ref}`;
      if (!byRef.has(key)) byRef.set(key, []);
      byRef.get(key).push(m);
    });
    check(state.seq.movement === state.movements.length + 1, 'movement counter is off');
    for (const p of state.products) {
      const balance = running.get(p.id);
      check(p.onHand === balance.qty && p.stockValue === balance.value, `product ${p.id}: stock differs from its movements`);
      check(p.onHand >= 0 && p.stockValue >= 0, `product ${p.id}: negative stock`);
    }

    /** The movements of a record must match its lines one to one. */
    let matched = 0;
    const checkMoves = (type, ref, lines) => {
      const moves = byRef.get(`${type}:${ref}`) || [];
      matched += moves.length;
      check(
        moves.length === lines.length &&
          lines.every((l, i) => moves[i].productId === l.productId && moves[i].qty === l.qty && moves[i].value === l.value),
        `${type} ${ref}: movements differ from the record`
      );
    };

    const customers = new Set(state.customers.map((c) => c.id));
    check(customers.size === state.customers.length && state.customers.every((c) => c.id < state.seq.customer), 'customer ids');
    const sales = new Map();
    state.sales.forEach((s, i) => {
      const label = `sale ${s.no}`;
      check(s.no === FIRST_INVOICE + i, `${label}: numbers are not sequential`);
      sales.set(s.no, s);
      check(s.lines.length > 0, `${label}: no lines`);
      for (const l of s.lines) {
        check(l.gross === l.price * l.qty && l.net === l.gross - l.discount && l.net >= 0 && l.discount >= 0, `${label}: line arithmetic`);
      }
      check(s.subtotal === sum(s.lines, (l) => l.gross), `${label}: subtotal`);
      check(s.discount === sum(s.lines, (l) => l.discount) && s.discount <= s.subtotal, `${label}: discount`);
      check(s.discount === (s.discountType === 'percent' ? mulDiv(s.subtotal, s.discountValue, 10000) : s.discountValue), `${label}: discount input`);
      check(s.net === s.subtotal - s.discount && s.net === sum(s.lines, (l) => l.net), `${label}: net`);
      check(s.vat === mulDiv(s.net, s.vatRate, 100) && s.vat === sum(s.lines, (l) => l.vat), `${label}: vat`);
      check(s.total === s.net + s.vat, `${label}: total`);
      check(s.change === s.received - s.total && s.change >= 0, `${label}: change`);
      check((s.method === 'credit') === (s.customerId !== null), `${label}: account`);
      check(s.customerId === null || customers.has(s.customerId), `${label}: unknown customer`);
      check(s.method === 'cash' || s.change === 0, `${label}: change without cash`);
      checkMoves('sale', s.no, s.lines.map((l) => ({ productId: l.productId, qty: -l.qty, value: -l.cost })));
    });
    check(state.seq.sale === FIRST_INVOICE + state.sales.length, 'invoice counter is off');

    const given = new Map();
    state.returns.forEach((r, i) => {
      const label = `return ${r.no}`;
      check(r.no === i + 1, `${label}: out of order`);
      const sale = sales.get(r.saleNo);
      if (!sale) return void problems.push(`${label}: unknown invoice`);
      check(r.method === sale.method, `${label}: refund method`);
      for (const l of r.lines) {
        const line = sale.lines[l.index];
        const key = `${r.saleNo}:${l.index}`;
        const before = given.get(key) || 0;
        if (!line || line.productId !== l.productId || before + l.qty > line.qty) {
          problems.push(`${label}: more than was sold`);
          continue;
        }
        given.set(key, before + l.qty);
        for (const field of ['net', 'vat', 'cost']) {
          check(l[field] === cumulativeShare(line[field], line.qty, before, l.qty), `${label}: ${field} share`);
        }
      }
      check(r.net === sum(r.lines, (l) => l.net) && r.vat === sum(r.lines, (l) => l.vat) && r.total === r.net + r.vat, `${label}: totals`);
      checkMoves('return', r.no, r.lines.map((l) => ({ productId: l.productId, qty: l.qty, value: l.cost })));
    });
    check(state.seq.ret === state.returns.length + 1, 'return counter is off');

    state.purchases.forEach((p, i) => {
      check(p.no === i + 1, `purchase ${p.no}: out of order`);
      checkMoves('purchase', p.no, [{ productId: p.productId, qty: p.qty, value: p.total }]);
    });
    check(state.seq.purchase === state.purchases.length + 1, 'purchase counter is off');
    state.adjustments.forEach((a, i) => {
      check(a.no === i + 1, `adjustment ${a.no}: out of order`);
      check(a.qty < 0 ? a.value <= 0 : a.value >= 0, `adjustment ${a.no}: sign`);
      checkMoves('adjust', a.no, [a]);
    });
    check(matched === state.movements.filter((m) => m.type !== 'opening').length, 'movement without a record');

    state.expenses.forEach((e, i) => {
      check(e.no < state.seq.expense && (i === 0 || e.no > state.expenses[i - 1].no), `expense ${e.no}: number`);
      check(e.amount > 0, `expense ${e.no}: amount`);
    });

    state.payments.forEach((p, i) => {
      check(p.no === i + 1 && customers.has(p.customerId), `payment ${p.no}: number or customer`);
    });
    check(state.seq.payment === state.payments.length + 1, 'payment counter is off');
    state.closings.forEach((c, i) => check(c.no === i + 1, `closing ${c.no}: out of order`));

    // Value is conserved: what came in, minus what went out, is what is on the shelf.
    const soldCost = sum(state.sales, (s) => sum(s.lines, (l) => l.cost));
    const restored = sum(state.returns, (r) => sum(r.lines, (l) => l.cost));
    const flow = totals.opening + sum(state.purchases, (p) => p.total) + sum(state.adjustments, (a) => a.value) + restored - soldCost;
    check(flow === sum(state.products, (p) => p.stockValue), 'inventory value is not conserved');
    return problems;
  }

  /* ---------- CSV ---------- */

  /** Text that a spreadsheet could run as a formula gets a leading apostrophe. Numbers stay numbers. */
  function csvCell(value) {
    if (typeof value === 'number') return String(value);
    // A long barcode opened in Excel turns into 2E+12 unless it is written as text. Digits only.
    if (value && typeof value === 'object') return /^\d{1,32}$/.test(value.code) ? `"=""${value.code}"""` : csvCell(String(value.code));
    let cell = String(value);
    if (/^[\s\u0000-\u001F]*[=+\-@＝＋－＠]/.test(cell) || /^[\t\r\n]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replace(/"/g, '""') + '"';
  }

  const toCsv = (rows) => '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';

  return Object.freeze({
    LIMITS, VAT_RATE, FIRST_INVOICE, CATEGORIES, METHODS, PAID_METHODS, DRAWER_FLOAT, PURCHASE_METHODS, EXPENSE_CATEGORIES, REASONS, MOVEMENTS,
    mulDiv, allocate, latinDigits, cleanText, searchKey, parseMoney, parseQty, formatAmount, plainAmount,
    dayKey, dayOf, DAY_STARTS, dayDate, addDays, daysBetween, isDay, minuteOfDay,
    emptyState, findProduct, findSale, findCustomer, averageCost, lastUnitCost, stockStatus, freeBarcode,
    addProduct, editProduct, setArchived, receivePurchase, adjustStock,
    quote, createSale, returnedQty, returnStatuses, quoteReturn, createReturn,
    addCustomer, editCustomer, accountOf, balances, addPayment, undoPayment, closeDay, dailySales, shoppingList, habits,
    addExpense, deleteExpense, restoreExpense, setVat, setShop, setFloat,
    report, periods, cashOfDay, isState, load, audit, toCsv
  });
});

/* Seller OS — app.js
   State, persistence, routing, CRUD, order flow, analytics.
   All data lives in localStorage under 'seller-os-v1'. All money in integer kyat. */

const LS_KEY = "seller-os-v1";
const LOW_STOCK_AT = 5;

const CATEGORIES = ["electronics", "accessories", "clothing", "food", "stationery", "beauty", "home", "other"];
const EXPENSE_CATEGORIES = ["rent", "stock", "delivery", "marketing", "other"];
const PAYMENTS = ["cash", "kbz", "wave", "aya"];
const STATUSES = ["pending", "paid", "delivered", "cancelled"];
const VIEWS = ["dashboard", "products", "new-order", "orders", "customers", "expenses", "analytics", "data"];

/* ---------- storage (with in-memory fallback) ---------- */
let memoryStore = null;
function lsGet() { if (memoryStore !== null) return memoryStore; /* newest state after a failed write */
  try { return window.localStorage.getItem(LS_KEY); } catch (e) { return memoryStore; }
}
function lsSet(v) {
  try { window.localStorage.setItem(LS_KEY, v); memoryStore = null; return true; } catch (e) { memoryStore = v; return false; }
}

/* ---------- helpers ---------- */
let uidCounter = 0;
function uid(prefix) {
  return prefix + "-" + Date.now().toString(36) + "-" + (++uidCounter).toString(36) + "-" + Math.floor(Math.random() * 10000).toString(36);
}
function fmt(n) {
  return Number(n || 0).toLocaleString("en-US") + " Ks";
}
function todayISO() {
  const d = new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function isoDaysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function fmtDate(iso) {
  if (!iso) return "";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1] + " " + parts[0];
}
function shortDayLabel(iso) {
  const parts = iso.split("-");
  return Number(parts[2]) + " " + MONTHS[Number(parts[1]) - 1];
}
function esc(str) {
  return String(str == null ? "" : str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function $(id) { return document.getElementById(id); }
/* Number inputs accept overflow text such as 1e999, whose Number() is
   Infinity; JSON would persist that as null and invalidate saved state.
   Return null for non-finite or unsafe values so callers can reject them. */
function nonNegIntInput(id) {
  const n = Math.round(Number($(id).value) || 0);
  return Number.isSafeInteger(n) ? Math.max(0, n) : null;
}

/* ---------- state ---------- */
let state = null;
let lang = "my";
let orderLines = [];
let toastTimer = null;

function emptyState() {
  return {
    products: [], customers: [], orders: [], expenses: [],
    seq: { order: 1001, product: 101 },
    settings: { lang: lang },
    demo: false
  };
}

function seed() {
  const s = emptyState();
  s.demo = true;
  const products = [
    { name: "Wireless Earbuds", category: "electronics", cost: 18000, price: 25000, stock: 14 },
    { name: "Phone Case", category: "accessories", cost: 3500, price: 6000, stock: 42 },
    { name: "Cotton T-Shirt", category: "clothing", cost: 8000, price: 12000, stock: 9 },
    { name: "Instant Coffee 100g", category: "food", cost: 4500, price: 7000, stock: 3 },
    { name: "Notebook A5", category: "stationery", cost: 1200, price: 2000, stock: 60 },
    { name: "Power Bank 10000mAh", category: "electronics", cost: 22000, price: 32000, stock: 6 },
    { name: "Shampoo 400ml", category: "beauty", cost: 6500, price: 9500, stock: 2 },
    { name: "Water Bottle 1L", category: "home", cost: 4000, price: 6500, stock: 25 }
  ];
  products.forEach(function (p) {
    s.products.push({
      id: uid("p"), name: p.name, category: p.category, cost: p.cost,
      price: p.price, stock: p.stock, sku: "SKU-" + (s.seq.product++)
    });
  });
  const P = {};
  s.products.forEach(function (p) { P[p.name] = p; });

  const customers = [
    { name: "Aung Kyaw", phone: "09 421 123 456", note: "Regular buyer" },
    { name: "May Thu", phone: "09 780 234 567", note: "" },
    { name: "Zaw Htet", phone: "09 430 345 678", note: "Prefers KBZPay" },
    { name: "Hnin Wai", phone: "09 250 456 789", note: "" },
    { name: "Ko Min", phone: "09 970 567 890", note: "Wholesale" },
    { name: "Su Mon", phone: "09 420 678 901", note: "" }
  ];
  customers.forEach(function (c) {
    s.customers.push({ id: uid("c"), name: c.name, phone: c.phone, note: c.note });
  });
  const C = {};
  s.customers.forEach(function (c) { C[c.name] = c; });

  function mkOrder(daysAgo, customerName, lines, payment, status) {
    const items = lines.map(function (ln) {
      const p = P[ln[0]];
      return { productId: p.id, name: p.name, category: p.category, price: p.price, cost: p.cost, qty: ln[1] };
    });
    const total = items.reduce(function (sum, it) { return sum + it.price * it.qty; }, 0);
    s.orders.push({
      id: uid("o"), number: "SO-" + (s.seq.order++), customerId: C[customerName].id,
      customerName: customerName, items: items, total: total,
      payment: payment, status: status, date: isoDaysAgo(daysAgo), createdAt: Date.now() - daysAgo * 86400000
    });
  }
  mkOrder(0, "Aung Kyaw", [["Wireless Earbuds", 1], ["Phone Case", 2]], "kbz", "paid");
  mkOrder(0, "May Thu", [["Cotton T-Shirt", 2]], "cash", "pending");
  mkOrder(1, "Zaw Htet", [["Power Bank 10000mAh", 1], ["Notebook A5", 5]], "wave", "delivered");
  mkOrder(2, "Hnin Wai", [["Instant Coffee 100g", 3], ["Water Bottle 1L", 1]], "cash", "paid");
  mkOrder(3, "Ko Min", [["Phone Case", 10], ["Notebook A5", 10]], "kbz", "paid");
  mkOrder(4, "Su Mon", [["Shampoo 400ml", 2]], "aya", "delivered");
  mkOrder(5, "Aung Kyaw", [["Water Bottle 1L", 2], ["Instant Coffee 100g", 2]], "cash", "cancelled");
  mkOrder(6, "May Thu", [["Wireless Earbuds", 1]], "wave", "delivered");
  mkOrder(8, "Zaw Htet", [["Cotton T-Shirt", 1], ["Phone Case", 1]], "kbz", "paid");
  mkOrder(9, "Hnin Wai", [["Notebook A5", 8]], "cash", "delivered");
  mkOrder(11, "Ko Min", [["Power Bank 10000mAh", 1], ["Shampoo 400ml", 1]], "kbz", "pending");
  mkOrder(13, "Su Mon", [["Instant Coffee 100g", 4], ["Water Bottle 1L", 2], ["Phone Case", 2]], "cash", "delivered");

  const expenses = [
    { title: "Shop rent", category: "rent", amount: 150000, daysAgo: 2 },
    { title: "Restock phone cases", category: "stock", amount: 120000, daysAgo: 4 },
    { title: "Delivery fees", category: "delivery", amount: 15000, daysAgo: 1 },
    { title: "Facebook ads", category: "marketing", amount: 30000, daysAgo: 6 },
    { title: "Packaging boxes", category: "other", amount: 12000, daysAgo: 8 },
    { title: "Restock coffee", category: "stock", amount: 45000, daysAgo: 10 },
    { title: "Delivery fees", category: "delivery", amount: 8000, daysAgo: 12 },
    { title: "Shop rent", category: "rent", amount: 150000, daysAgo: 20 }
  ];
  expenses.forEach(function (e) {
    s.expenses.push({ id: uid("x"), title: e.title, category: e.category, amount: e.amount, date: isoDaysAgo(e.daysAgo) });
  });
  return s;
}

/* A backup is only safe to adopt if every entry has the fields rendering
   dereferences (order.items, expense.date.slice, product.name, ...).
   Checking just the four top-level arrays let e.g. products: [null]
   through: it was saved to localStorage first, then crashed rendering on
   every load. Reject the whole file instead, leaving current data
   untouched. Fields the UI already tolerates missing (sku, phone, note,
   seq, settings) stay optional so older valid backups still import.
     Ids, status and dates must also match the shapes the app generates:
     rendering interpolates them unescaped into data-* attributes, a
     badge class and fmtDate output, so a crafted backup could otherwise
     inject markup into the page on import. */
function isRecord(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function isStr(v) { return typeof v === "string"; }
function isNum(v) { return typeof v === "number" && isFinite(v); } function isInt(v) { return Number.isInteger(v); }
function isId(v) { return typeof v === "string" && /^[A-Za-z0-9_-]+$/.test(v); }
function isDate(v) { const m = typeof v === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return false; const y = +m[1], mo = +m[2], d = +m[3]; const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]; return mo >= 1 && mo <= 12 && d >= 1 && d <= days[mo - 1]; }
function isOptStr(v) { return v == null || isStr(v); }
function hasDuplicateIds(list) {
  return new Set(list.map(function (x) { return x && x.id; })).size !== list.length;
}
function isValidState(s) {
  if (!isRecord(s)) return false;
  if (!Array.isArray(s.products) || !Array.isArray(s.orders) ||
      !Array.isArray(s.customers) || !Array.isArray(s.expenses)) return false;
  /* Ids are lookup keys for edit/delete/order actions, which assume
     uniqueness: duplicates would hit the wrong record, or several. */
  if ([s.products, s.customers, s.orders, s.expenses].some(hasDuplicateIds)) return false;
   if (hasDuplicateIds(s.orders.map(function (o) { return { id: o && o.number }; }))) return false;
   const skus = s.products.filter(function (p) { return p && p.sku; });
   if (hasDuplicateIds(skus.map(function (p) { return { id: p.sku }; }))) return false;
  if (s.seq != null && (!isRecord(s.seq) || !isNum(s.seq.order) ||
                       
      !isNum(s.seq.product))) return false;
  if (s.settings != null && (!isRecord(s.settings) ||
      (s.settings.lang != null && s.settings.lang !== "my" && s.settings.lang !== "en"))) return false;
  return s.products.every(function (p) {
    return isRecord(p) && isId(p.id) && isStr(p.name) && CATEGORIES.includes(p.category) &&
      isInt(p.cost) && p.cost >= 0 && isInt(p.price) && p.price >= 0 && isInt(p.stock) && p.stock >= 0 && isOptStr(p.sku);
  }) && s.customers.every(function (c) {
    return isRecord(c) && isId(c.id) && isStr(c.name) &&
      isOptStr(c.phone) && isOptStr(c.note);
  }) && s.orders.every(function (o) {
    return isRecord(o) && isId(o.id) && isStr(o.number) &&
      isStr(o.customerId) && isStr(o.customerName) && Array.isArray(o.items) && o.items.length > 0 &&
      isInt(o.total) && o.total >= 0 && PAYMENTS.includes(o.payment) && STATUSES.includes(o.status) && isDate(o.date) &&
      isNum(o.createdAt) && o.items.every(function (it) {
        return isRecord(it) && isStr(it.productId) && isStr(it.name) &&
          isInt(it.price) && it.price >= 0 && isInt(it.qty) && it.qty > 0 && (it.cost === undefined || (isInt(it.cost) && it.cost >= 0)) && (it.category === undefined || CATEGORIES.includes(it.category)); }) && o.total === o.items.reduce(function (sum, it) { return sum + it.price * it.qty; }, 0);
  }) && s.expenses.every(function (e) {
    return isRecord(e) && isId(e.id) && isStr(e.title) && EXPENSE_CATEGORIES.includes(e.category) &&
      isInt(e.amount) && e.amount > 0 && isDate(e.date);
  });
}
/* Older data may lack seq (or lag behind it): derive the next order /
   product numbers from existing records so a number is never reused.
   Numbers too large to increment reliably are ignored: past the
   safe-integer range ++ repeats a value, and the resulting duplicate
   order number/SKU would fail validation on the next load. Reseeding
   from ordinary records starts low and cannot collide with them. */
function ensureSeq(s) {
   if (!s.seq) s.seq = { order: 1001, product: 101 };
      const usableSeq = (n) => Number.isSafeInteger(n) && n <= 1e12;
     s.seq.order = Math.max(1001, usableSeq(Math.floor(s.seq.order)) ? Math.floor(s.seq.order) : 0);
      s.seq.product = Math.max(101, usableSeq(Math.floor(s.seq.product)) ? Math.floor(s.seq.product) : 0);
      s.orders.forEach(function (o) {
      const m = /^SO-(\d+)$/.exec(o.number);
      if (m && usableSeq(+m[1])) s.seq.order = Math.max(s.seq.order, +m[1] + 1);
   });
   s.products.forEach(function (p) {
      const m = /^SKU-(\d+)$/.exec(p.sku || "");
      if (m && usableSeq(+m[1])) s.seq.product = Math.max(s.seq.product, +m[1] + 1);
   });
}
/* Stored data that fails validation (an older schema shape, or partial
   corruption) must not be silently destroyed: init() falls back to demo
   seed data and save() overwrites LS_KEY, so keep the original payload
   under a backup key first, where it can still be recovered by hand. */
function preserveRawState(raw) {
  try { window.localStorage.setItem(LS_KEY + "-backup", raw); } catch (e) { /* storage unavailable */ }
}
function load() {
  const raw = lsGet();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!isValidState(parsed)) { preserveRawState(raw); return null; }
    ensureSeq(parsed);
    if (!parsed.settings) parsed.settings = { lang: lang };
    return parsed;
  } catch (e) { preserveRawState(raw); return null; }
}
function save() {
  state.settings.lang = lang;
  /* Warn instead of letting the caller's success toast imply the change was persisted: it will be lost on reload. */ if (!lsSet(JSON.stringify(state))) showToast(t("data.saveFailed", lang), "warn");
}

/* ---------- Iconography (inline SVG, one consistent stroke style) ----------
   The UI uses icons, never emojis. Every icon is a 24x24 outline glyph:
   stroke=currentColor, stroke-width 2, round caps/joins, no fill.
   Single source of truth: icon(name) builds the <svg>; static spots mark
   themselves with data-icon="name" and applyI18n() injects the markup. */
const ICONS = {
  dashboard: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/>',
  package: '<path d="M16.5 9.4 7.55 4.24"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  "plus-circle": '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><line x1="8" y1="7" x2="16" y2="7"/><line x1="8" y1="11" x2="16" y2="11"/><line x1="8" y1="15" x2="13" y2="15"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  "trending-down": '<polyline points="23 18 13.5 8.5 8.5 13.5 1 6"/><polyline points="17 18 23 18 23 12"/>',
  "trending-up": '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
  banknote: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2"/><path d="M6 12h.01M18 12h.01"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  menu: '<line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  edit: '<path d="M17 3a2.828 2.828 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  refresh: '<polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  "check-circle": '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  "pie-chart": '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  "file-text": '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  "credit-card": '<rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/>'
};
function icon(name) {
  return '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>";
}

/* ---------- i18n ---------- */
function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach(function (el) {
    el.textContent = t(el.getAttribute("data-i18n"), lang);
    /* Icons live beside the label: textContent wipes children, so the
       icon is (re-)injected after every language switch. */
    const ic = el.getAttribute("data-icon");
    if (ic) el.insertAdjacentHTML("afterbegin", icon(ic));
  });
  document.querySelectorAll("[data-i18n-ph], [data-i18n-aria]").forEach(function (el) {
    el.setAttribute("placeholder", t(el.getAttribute("data-i18n-ph") || el.getAttribute("data-i18n-aria"), lang));
    el.setAttribute("aria-label", t(el.getAttribute("data-i18n-ph") || el.getAttribute("data-i18n-aria"), lang));
  });
  /* Static icon slots (no label to translate): fill once, never duplicate. */
  document.querySelectorAll("[data-icon]").forEach(function (el) {
    if (!el.getAttribute("data-i18n") && !el.innerHTML) {
      el.innerHTML = icon(el.getAttribute("data-icon"));
    }
  });
  document.documentElement.lang = lang === "my" ? "my" : "en";
  $("langToggle").innerHTML = icon("globe") + "<span>" + (lang === "my" ? "English" : "မြန်မာ") + "</span>";
}

function showToast(msg, kind) { /* A warning (e.g. save failed) must stay visible, not be replaced by the success toast that follows it. */ if (kind !== "warn" && Date.now() < (showToast.warnUntil || 0)) return; if (kind === "warn") showToast.warnUntil = Date.now() + 2600;
  const toast = $("toast");
  const ic = kind === "warn" ? "alert" : "check-circle";
  toast.innerHTML = icon(ic) + "<span>" + esc(msg) + "</span>";
  toast.classList.toggle("warn", kind === "warn");
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.classList.remove("show"); }, 2600);
}

/* ---------- view routing ---------- */
let currentView = "dashboard";

/* The topbar title is not a data-i18n element, so the language toggle
   (which only runs applyI18n + renderView) used to leave it stuck in the
   old language. Keep it in one helper and call it on every render. */
function updateViewTitle() {
  const titleKey = currentView === "new-order" ? "order.newTitle" :
    currentView === "dashboard" ? "dashboard.title" :
    currentView === "products" ? "products.title" :
    currentView === "orders" ? "orders.title" :
    currentView === "customers" ? "customers.title" :
    currentView === "expenses" ? "expenses.title" :
    currentView === "analytics" ? "analytics.title" : "data.title";
  $("viewTitle").textContent = t(titleKey, lang);
}
function showView(name) {
  if (VIEWS.indexOf(name) === -1) name = "dashboard";
  currentView = name;
  VIEWS.forEach(function (v) {
    const sec = $("view-" + v);
    if (sec) sec.classList.toggle("active", v === name);
  });
  document.querySelectorAll(".nav-item").forEach(function (btn) {
    btn.classList.toggle("active", btn.getAttribute("data-view") === name);
  });
  updateViewTitle();
  document.querySelector(".sidebar").classList.remove("open");
  $("scrim").classList.remove("show");
  $("menuToggle").setAttribute("aria-expanded", "false");
  if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
  renderView(name);
}
function renderView(name) {
  if (name === "dashboard") renderDashboard();
  else if (name === "products") renderProducts();
  else if (name === "new-order") renderNewOrder();
  else if (name === "orders") renderOrders();
  else if (name === "customers") renderCustomers();
  else if (name === "expenses") renderExpenses();
  else if (name === "analytics") renderAnalytics();
}
function renderAll() {
  applyI18n();
  updateViewTitle();
  renderView(currentView);
}

/* ---------- shared lookups ---------- */
function productById(id) { return state.products.find(function (p) { return p.id === id; }); }
function customerById(id) { return state.customers.find(function (c) { return c.id === id; }); }
function activeOrders() { return state.orders.filter(function (o) { return o.status !== "cancelled"; }); }
function orderCost(o) {
  // Cost of goods sold for one order, using the cost snapshotted on each
  // item at sale time, so later cost edits or product deletion cannot
  // rewrite past profit. Legacy items fall back to the current cost (0 if deleted).
  // Stock-purchase expenses are excluded from the profit figures below: COGS already charges
  // that inventory to profit when it sells, so counting both would subtract the
  // same goods twice. They still appear in the Expenses monthly total.
  return o.items.reduce(function (s, it) {
    const p = productById(it.productId);
    return s + (isNum(it.cost) ? it.cost : p ? p.cost : 0) * it.qty;
  }, 0);
}
function monthPrefix() { return todayISO().slice(0, 7); }

/* ---------- dashboard ---------- */
function renderDashboard() {
  const today = todayISO();
  const month = monthPrefix();
  const todayRevenue = activeOrders()
    .filter(function (o) { return o.date === today; })
    .reduce(function (s, o) { return s + o.total; }, 0);
  const monthRevenue = activeOrders()
    .filter(function (o) { return o.date.slice(0, 7) === month; })
    .reduce(function (s, o) { return s + o.total; }, 0);
  const monthCogs = activeOrders()
    .filter(function (o) { return o.date.slice(0, 7) === month; })
    .reduce(function (s, o) { return s + orderCost(o); }, 0);
  const monthExpenses = state.expenses.filter(function (e) { return e.category !== "stock"; })
    .filter(function (e) { return e.date.slice(0, 7) === month; })
    .reduce(function (s, e) { return s + e.amount; }, 0);
  const pending = state.orders.filter(function (o) { return o.status === "pending"; }).length;
  const low = state.products.filter(function (p) { return p.stock <= LOW_STOCK_AT; });

  const monthProfit = monthRevenue - monthCogs - monthExpenses;
  $("stat-today-revenue").textContent = fmt(todayRevenue);
  const profitEl = $("stat-month-profit");
  profitEl.textContent = fmt(monthProfit);
  /* Profit sign is meaning, not decoration: red when losing, green when gaining. */
  profitEl.classList.toggle("negative", monthProfit < 0);
  profitEl.classList.toggle("positive", monthProfit > 0);
  $("stat-pending-orders").textContent = String(pending);
  $("stat-low-stock").textContent = String(low.length);

  // Revenue line chart — last 14 days
  const days = [];
  const rev = [];
  for (let i = 13; i >= 0; i--) {
    const d = isoDaysAgo(i);
    days.push(shortDayLabel(d));
    rev.push(activeOrders().filter(function (o) { return o.date === d; })
      .reduce(function (s, o) { return s + o.total; }, 0));
  }
  drawMultiLineChart($("chart-revenue"), days, [{ label: t("analytics.revenue", lang), values: rev, color: CHART_COLORS.gold }]);

  // Top products by revenue
  const byProduct = new Map();
  activeOrders().forEach(function (o) {
    o.items.forEach(function (it) {
      const entry = byProduct.get(it.productId) || { name: it.name, total: 0 };     
       entry.name = (productById(it.productId) || {}).name || it.name;      
         entry.total += it.price * it.qty;    
       byProduct.set(it.productId, entry);
    });
  });
  const top = Array.from(byProduct.values())
    .sort(function (a, b) { return b.total - a.total; }).slice(0, 5);
     const topEl = $("top-products-list");
  if (!top.length) {
    topEl.innerHTML = '<p class="empty">' + icon("star") + esc(t("dashboard.noTopProducts", lang)) + "</p>";
  } else {
    topEl.innerHTML = top.map(function (row, i) {
      return '<div class="list-row"><span class="rank">' + (i + 1) + '</span><span class="list-name">' + esc(row.name) +
        '</span><span class="list-value">' + fmt(row.total) + "</span></div>";
    }).join("");
  }

  // Low stock alerts
  const lowEl = $("low-stock-list");
  if (!low.length) {
    lowEl.innerHTML = '<p class="empty">' + icon("alert") + esc(t("dashboard.noLowStock", lang)) + "</p>";
  } else {
    lowEl.innerHTML = low.map(function (p) {
      return '<div class="list-row alert"><span class="list-name">' + esc(p.name) +
        '</span><span class="list-value">' + esc(t("dashboard.left", lang)) + ": " + p.stock + "</span></div>";
    }).join("");
  }

  // Recent orders
  const recent = state.orders.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).slice(0, 5);
  const recEl = $("recent-orders-list");
  if (!recent.length) {
    recEl.innerHTML = '<p class="empty">' + icon("clock") + esc(t("dashboard.noRecentOrders", lang)) + "</p>";
  } else {
    recEl.innerHTML = recent.map(function (o) {
      return '<div class="list-row"><span class="list-name">' + esc(o.number) + " · " + esc(o.customerName) +
        '</span><span class="badge st-' + o.status + '">' + esc(t("status." + o.status, lang)) + "</span>" +
        '<span class="list-value">' + fmt(o.total) + "</span></div>";
    }).join("");
  }
}

/* ---------- products ---------- */
function productOptions(selected) {
  return CATEGORIES.map(function (c) {
    return '<option value="' + c + '"' + (c === selected ? " selected" : "") + ">" + esc(t("cat." + c, lang)) + "</option>";
  }).join("");
}
function renderProducts() {
  const q = $("product-search").value.trim().toLowerCase();
  const cat = $("product-category-filter").value;
  const rows = state.products.filter(function (p) {
    const matchQ = !q || p.name.toLowerCase().indexOf(q) !== -1 || (p.sku || "").toLowerCase().indexOf(q) !== -1;
    const matchC = !cat || p.category === cat;
    return matchQ && matchC;
  });
  const body = $("product-table-body");
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="8" class="empty-cell">' + icon("package") + esc(t("products.noProducts", lang)) + "</td></tr>";
    return;
  }
  body.innerHTML = rows.map(function (p) {
    const margin = p.price > 0 ? Math.round(((p.price - p.cost) / p.price) * 100) : 0;
    return "<tr>" +
      "<td>" + esc(p.name) + "</td>" +
      "<td>" + esc(t("cat." + p.category, lang)) + "</td>" +
      "<td>" + esc(p.sku || "") + "</td>" +
      '<td class="num">' + fmt(p.cost) + "</td>" +
      '<td class="num">' + fmt(p.price) + "</td>" +
      '<td class="num ' + (p.stock <= LOW_STOCK_AT ? "low" : "") + '">' + p.stock + "</td>" +
      '<td class="num">' + margin + "%</td>" +
      '<td class="row-actions">' +
      '<button class="btn small" data-edit-product="' + esc(p.id) + '">' + icon("edit") + esc(t("common.edit", lang)) + "</button> " +
      '<button class="btn small danger" data-delete-product="' + esc(p.id) + '">' + icon("trash") + esc(t("common.delete", lang)) + "</button>" +
      "</td></tr>";
  }).join("");
}
function openProductModal(id) {
  const p = id ? productById(id) : null;
  $("product-modal-title").textContent = t(p ? "products.editTitle" : "products.addTitle", lang);
  $("pf-id").value = p ? p.id : "";
  $("pf-name").value = p ? p.name : "";
  $("pf-category").value = p ? p.category : CATEGORIES[0];
  $("pf-cost").value = p ? p.cost : "";
  $("pf-price").value = p ? p.price : "";
  $("pf-stock").value = p ? p.stock : "";
  $("pf-sku").value = p ? (p.sku || "") : "";
  openModal("product-modal");
  $("pf-name").focus();
}
function saveProduct(e) {
  e.preventDefault();
  const id = $("pf-id").value;
  const name = $("pf-name").value.trim();  if (!name) { showToast(t("common.nameRequired", lang), "warn"); $("pf-name").focus(); return; }
  const category = $("pf-category").value;
  const cost = nonNegIntInput("pf-cost");
  const price = nonNegIntInput("pf-price");
  const stock = nonNegIntInput("pf-stock");
  if (cost === null || price === null || stock === null) { showToast(t("products.invalidNumbers", lang), "warn"); return; }
  
  if (id) {
    const p = productById(id);
    if (!p) { closeModal("product-modal"); showToast(t("orders.productGone", lang), "warn"); return; } p.name = name; p.category = category; p.cost = cost; p.price = price; p.stock = stock;
     // Sync any in-progress order line, which snapshots name/price/cost when added.
     if (p) orderLines.forEach(function (l) { if (l.productId === p.id) { l.name = p.name; l.price = p.price; l.cost = p.cost; } });
  } else {
    state.products.push({
      id: uid("p"), name: name, category: category, cost: cost, price: price,
      stock: stock, sku: "SKU-" + (state.seq.product++)
    });
  }
  save();
  closeModal("product-modal");
  renderProducts();
  showToast(t("products.saved", lang));
}
function deleteProduct(id) {
  if (!confirm(t("products.deleteConfirm", lang))) return;
  state.products = state.products.filter(function (p) { return p.id !== id; }); orderLines = orderLines.filter(function (l) { return l.productId !== id; });
  save();
  renderProducts();
}

/* ---------- new order ---------- */
/* Rebuilding the selects wipes an in-progress choice (and the debounced
   resize re-render hits this too), so snapshot and restore the picks. */
function renderNewOrder() {
  const keepCust = $("order-customer").value;
  const keepProd = $("order-product").value;
  const custSel = $("order-customer");
  custSel.innerHTML = '<option value="">' + esc(t("order.selectCustomer", lang)) + "</option>" +
    state.customers.map(function (c) {
      return '<option value="' + esc(c.id) + '">' + esc(c.name) + " (" + esc(c.phone || "") + ")</option>";
    }).join("");
  if (keepCust) custSel.value = keepCust;
  const prodSel = $("order-product");
  prodSel.innerHTML = '<option value="">' + esc(t("order.selectProduct", lang)) + "</option>" +
    state.products.map(function (p) {
      return '<option value="' + esc(p.id) + '">' + esc(p.name) + " — " + fmt(p.price) +
        " (" + esc(t("products.stock", lang)) + ": " + p.stock + ")</option>";
    }).join("");
  if (keepProd) prodSel.value = keepProd;
  renderLines();
}
function renderLines() {
  const body = $("order-lines-body");
  if (!orderLines.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-cell">' + icon("receipt") + esc(t("order.noLines", lang)) + "</td></tr>";
  } else {
    body.innerHTML = orderLines.map(function (ln, i) {
      return "<tr>" +
        "<td>" + esc(ln.name) + "</td>" +
        '<td class="num">' + fmt(ln.price) + "</td>" +
        '<td class="num">' + ln.qty + "</td>" +
        '<td class="num">' + fmt(ln.price * ln.qty) + "</td>" +
        '<td><button class="btn small danger" data-remove-line="' + i + '">' + icon("trash") + esc(t("common.delete", lang)) + "</button></td></tr>";
    }).join("");
  }
  const total = orderLines.reduce(function (s, ln) { return s + ln.price * ln.qty; }, 0);
  $("order-total").textContent = fmt(total);
}
function addLine() {
  const pid = $("order-product").value;
  const qty = Math.max(1, Math.round(Number($("order-qty").value) || 1));
  if (!pid) { showToast(t("order.chooseProduct", lang), "warn"); return; }
  const p = productById(pid);
  if (!p) return;
  const existing = orderLines.find(function (ln) { return ln.productId === pid; });
  const already = existing ? existing.qty : 0;
  if (qty + already > p.stock) {
    showToast(t("order.outOfStock", lang) + " (" + esc(t("products.stock", lang)) + ": " + p.stock + ")", "warn");
    return;
  }
  if (existing) existing.qty += qty;
  else orderLines.push({ productId: pid, name: p.name, price: p.price, cost: p.cost, qty: qty });
$("order-qty").value = "1";
$("order-product").focus();
  renderLines();
}
function saveOrder() {
  if (!orderLines.length) { showToast(t("order.needProduct", lang), "warn"); return; }
  /* addLine checks stock when a line is added, but a product can be edited
     down or deleted before save; re-check so saving cannot oversell it. */
  const unavailable = orderLines.find(function (ln) {
    const p = productById(ln.productId);
    return !p || ln.qty > p.stock;
  });
  if (unavailable) { showToast(t("order.outOfStock", lang), "warn"); return; }
  let customerId = $("order-customer").value;
  let customerName = "";
  const newName = $("order-new-name").value.trim();
  if (customerId) {
    const c = customerById(customerId);
    customerName = c ? c.name : "";
  } else if (newName) {
    const nc = { id: uid("c"), name: newName, phone: $("order-new-phone").value.trim(), note: "" };
    state.customers.push(nc);
    customerId = nc.id;
    customerName = newName;
  } else {
    showToast(t("order.needCustomer", lang), "warn");
    return;
  }
  const total = orderLines.reduce(function (s, ln) { return s + ln.price * ln.qty; }, 0);
  const order = {
    id: uid("o"), number: "SO-" + (state.seq.order++), customerId: customerId,
    customerName: customerName,
    items: orderLines.map(function (ln) { return { productId: ln.productId, name: ln.name, category: (productById(ln.productId) || {}).category || "other", price: ln.price, cost: ln.cost, qty: ln.qty }; }),
    total: total, payment: $("order-payment").value, status: $("order-status").value,
    date: todayISO(), createdAt: Date.now()
  };
  orderLines.forEach(function (ln) {
    const p = productById(ln.productId);
    if (p) p.stock = Math.max(0, p.stock - ln.qty);
  });
  state.orders.push(order);
  save();
  orderLines = [];
  $("order-new-name").value = "";
  $("order-new-phone").value = "";
  $("order-qty").value = "1"; $("order-payment").value = PAYMENTS[0]; $("order-status").value = STATUSES[0]; $("order-customer").value = ""; $("order-product").value = "";
  renderNewOrder();
  showToast(t("order.saved", lang) + " " + order.number);
  showView("orders");
}

/* ---------- orders ---------- */
function renderOrders() {
  const filter = $("order-status-filter").value;
  const rows = state.orders.slice().sort(function (a, b) { return b.createdAt - a.createdAt; })
    .filter(function (o) { return !filter || o.status === filter; });
  const body = $("orders-table-body");
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="7" class="empty-cell">' + icon("receipt") + esc(t("orders.noOrders", lang)) + "</td></tr>";
    return;
  }
  body.innerHTML = rows.map(function (o) {
    const canCancel = o.status === "pending" || o.status === "paid";
    return "<tr>" +
      "<td>" + esc(o.number) + "</td>" +
      "<td>" + fmtDate(o.date) + "</td>" +
      "<td>" + esc(o.customerName) + "</td>" +
      '<td class="num">' + fmt(o.total) + "</td>" +
      "<td>" + esc(t("pay." + o.payment, lang)) + "</td>" +
      '<td><select class="status-select" data-order-status="' + esc(o.id) + '" aria-label="' + esc(t("orders.status", lang)) + " " + esc(o.number) + '">' +
      STATUSES.map(function (st) {
        return '<option value="' + st + '"' + (st === o.status ? " selected" : "") + ">" + esc(t("status." + st, lang)) + "</option>";
      }).join("") + "</select></td>" +
      '<td class="row-actions">' +
      '<button class="btn small" data-view-order="' + esc(o.id) + '">' + icon("eye") + esc(t("orders.view", lang)) + "</button> " +
      (canCancel ? '<button class="btn small danger" data-cancel-order="' + esc(o.id) + '">' + icon("x") + esc(t("orders.cancel", lang)) + "</button>" : "") +
      "</td></tr>";
  }).join("");
}
function setOrderStatus(id, status) {
  const o = state.orders.find(function (x) { return x.id === id; });
  if (!o) return;
  if (o.status === "delivered" && status !== "delivered") { renderOrders(); return; } // delivered is terminal: regressing to pending/paid would let a later cancel restore stock for goods already handed over 
   if (o.status === "cancelled" && status !== "cancelled") {
    // Restoring a cancelled order would need stock again; keep it simple: disallow.
    renderOrders();
    return;
  }
    /* Cancelling is final and returns stock, so confirm here too, as the Cancel button does: a stray dropdown change must not cancel irreversibly. */ if (status === "cancelled" && o.status !== "cancelled" && !confirm(t("orders.cancelConfirm", lang))) { renderOrders(); return; } 
     if ((status === "cancelled") !== (o.status === "cancelled")) { const delta = status === "cancelled" ? 1 : -1; o.items.forEach(function (it) { const p = productById(it.productId); if (p) p.stock = Math.max(0, p.stock + delta * it.qty); }); } o.status = status;
  save();
  showToast(t("orders.statusChanged", lang));
  renderOrders();
}
function cancelOrder(id) {
  const o = state.orders.find(function (x) { return x.id === id; });
  if (!o || o.status === "cancelled" || o.status === "delivered") return;
  if (!confirm(t("orders.cancelConfirm", lang))) return;
  o.items.forEach(function (it) {
    const p = productById(it.productId);
    if (p) p.stock += it.qty;
  });
  o.status = "cancelled";
  save();
  showToast(t("orders.cancelled", lang));
  renderOrders();
}
function viewOrder(id) {
  const o = state.orders.find(function (x) { return x.id === id; });
  if (!o) return;
  $("order-detail").innerHTML =
    '<div class="detail-head"><div><strong>' + esc(o.number) + '</strong><br>' +
    '<span class="muted">' + fmtDate(o.date) + " · " + esc(o.customerName) + "</span></div>" +
    '<span class="badge st-' + o.status + '">' + esc(t("status." + o.status, lang)) + "</span></div>" +
    '<table class="table"><thead><tr><th>' + esc(t("order.item", lang)) + "</th><th class=\"num\">" + esc(t("order.unitPrice", lang)) +
    "</th><th class=\"num\">" + esc(t("order.qty", lang)) + "</th><th class=\"num\">" + esc(t("order.lineTotal", lang)) + "</th></tr></thead><tbody>" +
    o.items.map(function (it) {
      return "<tr><td>" + esc(it.name) + '</td><td class="num">' + fmt(it.price) + '</td><td class="num">' + it.qty + '</td><td class="num">' + fmt(it.price * it.qty) + "</td></tr>";
    }).join("") + "</tbody></table>" +
    '<div class="detail-foot"><span>' + esc(t("order.payment", lang)) + ": " + esc(t("pay." + o.payment, lang)) + "</span>" +
    "<strong>" + esc(t("order.total", lang)) + ": " + fmt(o.total) + "</strong></div>";
  openModal("order-modal");
}

/* ---------- customers ---------- */
function renderCustomers() {
  const q = $("customer-search").value.trim().toLowerCase();
  const rows = state.customers.filter(function (c) {
    return !q || c.name.toLowerCase().indexOf(q) !== -1 || (c.phone || "").indexOf(q) !== -1 || (!!q.replace(/\D/g, "") && (c.phone || "").replace(/\D/g, "").indexOf(q.replace(/\D/g, "")) !== -1);
  });
  const body = $("customers-table-body");
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="6" class="empty-cell">' + icon("users") + esc(t("customers.noCustomers", lang)) + "</td></tr>";
    return;
  }
  body.innerHTML = rows.map(function (c) {
    const spent = activeOrders().filter(function (o) { return o.customerId === c.id; });
    const total = spent.reduce(function (s, o) { return s + o.total; }, 0);
    return "<tr>" +
      "<td>" + esc(c.name) + "</td>" +
      "<td>" + esc(c.phone || "") + "</td>" +
      "<td>" + esc(c.note || "") + "</td>" +
      '<td class="num">' + spent.length + "</td>" +
      '<td class="num">' + fmt(total) + "</td>" +
      '<td class="row-actions">' +
      '<button class="btn small" data-edit-customer="' + esc(c.id) + '">' + icon("edit") + esc(t("common.edit", lang)) + "</button> " +
      '<button class="btn small danger" data-delete-customer="' + esc(c.id) + '">' + icon("trash") + esc(t("common.delete", lang)) + "</button>" +
      "</td></tr>";
  }).join("");
}
function openCustomerModal(id) {
  const c = id ? customerById(id) : null;
  $("customer-modal-title").textContent = t(c ? "customers.editTitle" : "customers.addTitle", lang);
  $("cf-id").value = c ? c.id : "";
  $("cf-name").value = c ? c.name : "";
  $("cf-phone").value = c ? (c.phone || "") : "";
  $("cf-note").value = c ? (c.note || "") : "";
  openModal("customer-modal");
  $("cf-name").focus();
}
function saveCustomer(e) {
  e.preventDefault();
  const id = $("cf-id").value;
  const name = $("cf-name").value.trim(); if (!name) { showToast(t("common.nameRequired", lang), "warn"); $("cf-name").focus(); return; }
  
  if (id) {
    const c = customerById(id);
    if (!c) { closeModal("customer-modal"); renderCustomers(); showToast(t("customers.customerGone", lang), "warn"); return; }
     if (c) { c.name = name; c.phone = $("cf-phone").value.trim(); c.note = $("cf-note").value.trim(); state.orders.forEach(function (o) { if (o.customerId === c.id) o.customerName = name; }); }
  } else {
    state.customers.push({ id: uid("c"), name: name, phone: $("cf-phone").value.trim(), note: $("cf-note").value.trim() });
  }
  save();
  closeModal("customer-modal");
  renderCustomers();
}
function deleteCustomer(id) {
  if (!confirm(t("customers.deleteConfirm", lang))) return;
  state.customers = state.customers.filter(function (c) { return c.id !== id; });
  save();
  renderCustomers();
}

/* ---------- expenses ---------- */
function renderExpenses() {
  const month = monthPrefix();
  const total = state.expenses
    .filter(function (e) { return e.date.slice(0, 7) === month; })
    .reduce(function (s, e) { return s + e.amount; }, 0);
  $("expense-month-total").textContent = fmt(total);
  const rows = state.expenses.slice().reverse().sort(function (a, b) { return b.date.localeCompare(a.date); });
  const body = $("expenses-table-body");
  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-cell">' + icon("trending-down") + esc(t("expenses.noExpenses", lang)) + "</td></tr>";
    return;
  }
  body.innerHTML = rows.map(function (e) {
    return "<tr>" +
      "<td>" + esc(e.title) + "</td>" +
      "<td>" + esc(t("exp." + e.category, lang)) + "</td>" +
      '<td class="num">' + fmt(e.amount) + "</td>" +
      "<td>" + fmtDate(e.date) + "</td>" +
      '<td><button class="btn small danger" data-delete-expense="' + esc(e.id) + '">' + icon("trash") + esc(t("common.delete", lang)) + "</button></td></tr>";
  }).join("");
}
function addExpense(e) {
  e.preventDefault();
  const title = $("ef-title").value.trim();
  const amount = nonNegIntInput("ef-amount");
  /* Date inputs accept years outside 0000-9999 (e.g. 10000), which isDate rejects on reload, invalidating all saved state. */   
     if (!title || !amount || !isDate($("ef-date").value || todayISO())) { showToast(t("expenses.invalid", lang), "warn"); return; }
  state.expenses.push({
    id: uid("x"), title: title, category: $("ef-category").value,
    amount: amount, date: $("ef-date").value || todayISO()
  });
  save();
  $("ef-title").value = "";
  $("ef-amount").value = ""; $("ef-category").value = "rent"; $("ef-date").value = todayISO();
  renderExpenses();
}
function deleteExpense(id) {
  if (!confirm(t("expenses.deleteConfirm", lang))) return;
  state.expenses = state.expenses.filter(function (x) { return x.id !== id; });
  save();
  renderExpenses();
}

/* ---------- analytics ---------- */
function renderAnalytics() {
  // Last 30 days: revenue, expenses, profit
  const days = [];
  const rev = [];
  const exp = [];
  const prof = [];
  for (let i = 29; i >= 0; i--) {
    const d = isoDaysAgo(i);
    days.push(shortDayLabel(d));
    const dayOrders = activeOrders().filter(function (o) { return o.date === d; });
    const r = dayOrders.reduce(function (s, o) { return s + o.total; }, 0);
    const c = dayOrders.reduce(function (s, o) { return s + orderCost(o); }, 0);
    const x = state.expenses.filter(function (e) { return e.category !== "stock" && e.date === d; })
      .reduce(function (s, e) { return s + e.amount; }, 0);
    rev.push(r);
    exp.push(x);
    prof.push(r - c - x);
  }
  drawMultiLineChart($("chart-profit"), days, [
    { label: t("analytics.revenue", lang), values: rev, color: CHART_COLORS.gold },
    { label: t("analytics.expenses", lang), values: exp, color: CHART_COLORS.slate },
    { label: t("analytics.profit", lang), values: prof, color: CHART_COLORS.green }
  ], 240);

  // Top 5 products by qty sold
  const byQty = new Map();
  activeOrders().forEach(function (o) {
    o.items.forEach(function (it) {
             const entry = byQty.get(it.productId) || { name: it.name, qty: 0 };
      entry.name = (productById(it.productId) || {}).name || it.name; 
       entry.qty += it.qty;
      byQty.set(it.productId, entry);
    });
  });
  const top = Array.from(byQty.values())
    .sort(function (a, b) { return b.qty - a.qty; }).slice(0, 5);
  drawBarChart($("chart-top-products"), top.map(function (r) { return r.name; }), top.map(function (r) { return r.qty; }), CHART_COLORS.gold, 220);

  // Sales by category (revenue)
  const byCat = {};
  activeOrders().forEach(function (o) {
    o.items.forEach(function (it) {
      const p = productById(it.productId);
      /* Category is snapshotted on the item at sale time (like price/cost), so recategorizing or deleting the product cannot rewrite past sales; legacy items fall back to the product's current category. */       const cat = CATEGORIES.includes(it.category) ? it.category : p ? p.category : "other";
      byCat[cat] = (byCat[cat] || 0) + it.price * it.qty;
    });
  });
  const catSegs = Object.keys(byCat).map(function (c, i) {
    return { label: t("cat." + c, lang), value: byCat[c], color: DONUT_PALETTE[i % DONUT_PALETTE.length] };
  }).sort(function (a, b) { return b.value - a.value; });
  drawDonut($("chart-category"), catSegs, t("analytics.revenue", lang), t("analytics.noData", lang));

  // Sales by payment method (revenue)
  const byPay = {};
  activeOrders().forEach(function (o) {
    byPay[o.payment] = (byPay[o.payment] || 0) + o.total;
  });
  const paySegs = Object.keys(byPay).map(function (p, i) {
    return { label: t("pay." + p, lang), value: byPay[p], color: DONUT_PALETTE[i % DONUT_PALETTE.length] };
  }).sort(function (a, b) { return b.value - a.value; });
  drawDonut($("chart-payment"), paySegs, t("analytics.revenue", lang), t("analytics.noData", lang));
}

/* ---------- data ---------- */
function downloadFile(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 500);
}
function exportJSON() {
  downloadFile("seller-os-backup-" + todayISO() + ".json", JSON.stringify(state, null, 2), "application/json");
  $("data-status").textContent = t("data.exportJson", lang) + " — OK";
}
function exportCSV() {
  const header = "Order No.,Date,Customer,Items,Total (Ks),Payment,Status\n";
  const rows = state.orders.map(function (o) {
    const items = o.items.map(function (it) { return it.name + " x" + it.qty; }).join("; ");
    function q(v) { const s = String(v); const safe = typeof v === "string" && /^\s*[=+\-@]/.test(s) ? "'" + s : s; return '"' + safe.replace(/"/g, '""') + '"'; }
    return [o.number, o.date, o.customerName, items, o.total, t("pay." + o.payment, "en"), o.status]
      .map(q).join(",");
  });
  downloadFile("seller-os-orders-" + todayISO() + ".csv", "\uFEFF" + header + rows.join("\n"), "text/csv"); /* UTF-8 BOM: without it Excel on Windows reads the CSV as ANSI and garbles Burmese names. */
  $("data-status").textContent = t("data.exportCsv", lang) + " — OK";
}
function importJSON(file) {
  const reader = new FileReader();
  reader.onload = function () {
    try {
      const parsed = JSON.parse(reader.result);
      if (!isValidState(parsed)) {
        throw new Error("bad shape");
      }
      /* Import replaces all current data, like reset/clear-demo, so confirm first: picking the wrong backup file otherwise destroys it with no way back. */      if (!confirm(t("data.importConfirm", lang))) return;      state = parsed;
      orderLines = []; /* lines referenced the previous state's products */
      ensureSeq(state);
      if (!state.settings) state.settings = { lang: lang };
      lang = state.settings.lang || lang;
       fillStaticSelects();
      save();
      renderAll();
      showToast(t("data.imported", lang));
    } catch (e) {
      showToast(t("data.importError", lang), "warn");
    }
  };
  reader.readAsText(file);
}
function resetData() {
  if (!confirm(t("data.resetConfirm", lang))) return;
  state = seed();
  orderLines = [];
  save();
  renderAll();
  showToast(t("data.resetDone", lang));
}
function clearDemo() {
  if (!confirm(t("data.clearDemoConfirm", lang))) return;
  state = emptyState();
  orderLines = [];
  save();
  renderAll();
  showToast(t("data.demoCleared", lang));
}

/* ---------- modals ---------- */
let modalReturnFocus = null;
function modalFocusables(ov) {
  return Array.from(ov.querySelectorAll("button, input, select, textarea, a[href]")).filter(function (el) {
    return !el.disabled && el.type !== "hidden" && el.offsetParent !== null;
  });
}
function openModal(id) {
  modalReturnFocus = document.activeElement;
  $(id).classList.add("open");
  const first = modalFocusables($(id))[0];
  if (first) first.focus();
}
function closeModal(id) {
  $(id).classList.remove("open");
  if (modalReturnFocus && document.contains(modalReturnFocus)) modalReturnFocus.focus();
  modalReturnFocus = null;
}

/* ---------- init ---------- */
/* Rebuilding a <select>'s options resets its selection in the browser, so
   a language toggle used to silently clear every filter. Snapshot the
   selections first, rebuild, then restore what still exists. */
function fillStaticSelects() {
  const keep = {};
  ["pf-category", "product-category-filter", "order-payment", "order-status", "order-status-filter", "ef-category"].forEach(function (id) {
    keep[id] = $(id).value;
  });
  $("pf-category").innerHTML = productOptions("");
  $("product-category-filter").innerHTML =
    '<option value="">' + esc(t("products.allCategories", lang)) + "</option>" + productOptions("");
  $("order-payment").innerHTML = PAYMENTS.map(function (p) {
    return '<option value="' + p + '">' + esc(t("pay." + p, lang)) + "</option>";
  }).join("");
  $("order-status").innerHTML = STATUSES.filter(function (s) { return s !== "cancelled"; }).map(function (s) {
    return '<option value="' + s + '">' + esc(t("status." + s, lang)) + "</option>";
  }).join("");
  $("order-status-filter").innerHTML =
    '<option value="">' + esc(t("orders.allStatuses", lang)) + "</option>" +
    STATUSES.map(function (s) {
      return '<option value="' + s + '">' + esc(t("status." + s, lang)) + "</option>";
    }).join("");
  $("ef-category").innerHTML = EXPENSE_CATEGORIES.map(function (c) {
    return '<option value="' + c + '">' + esc(t("exp." + c, lang)) + "</option>";
  }).join("");
  Object.keys(keep).forEach(function (id) {
    if (keep[id]) $(id).value = keep[id];
  });
  /* Only default the expense date when the user has not picked one. */
  if (!$("ef-date").value) $("ef-date").value = todayISO();
}

function bindEvents() {
  document.querySelectorAll(".nav-item").forEach(function (btn) {
    btn.addEventListener("click", function () { showView(btn.getAttribute("data-view")); });
  });
  $("menuToggle").addEventListener("click", function () {
    const sidebar = document.querySelector(".sidebar");
    const open = !sidebar.classList.contains("open");
    sidebar.classList.toggle("open", open);
    $("scrim").classList.toggle("show", open);
    $("menuToggle").setAttribute("aria-expanded", String(open));
  });
  $("scrim").addEventListener("click", function () {
    document.querySelector(".sidebar").classList.remove("open");
    $("scrim").classList.remove("show");
    $("menuToggle").setAttribute("aria-expanded", "false");
  });
  $("langToggle").addEventListener("click", function () {
    lang = lang === "my" ? "en" : "my";
    save();
    fillStaticSelects();
    renderAll();
  });

  // Products
  $("btn-add-product").addEventListener("click", function () { openProductModal(null); });
  $("product-form").addEventListener("submit", saveProduct);
  $("product-search").addEventListener("input", renderProducts);
  $("product-category-filter").addEventListener("change", renderProducts);
  $("product-table-body").addEventListener("click", function (e) {
    const eb = e.target.closest("[data-edit-product]");
    const db = e.target.closest("[data-delete-product]");
    if (eb) openProductModal(eb.getAttribute("data-edit-product"));
    if (db) deleteProduct(db.getAttribute("data-delete-product"));
  });

  // New order
  $("btn-add-line").addEventListener("click", addLine);
  // Order quantity is not inside a form, so Enter must add the line too.
  $("order-qty").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); addLine(); } });
   
  $("order-lines-body").addEventListener("click", function (e) {
    const rb = e.target.closest("[data-remove-line]");
    if (rb) {
      orderLines.splice(Number(rb.getAttribute("data-remove-line")), 1);
      renderLines();
    }
  });
  $("btn-save-order").addEventListener("click", saveOrder);
  $("btn-clear-order").addEventListener("click", function () { $("order-customer").value = ""; $("order-product").value = ""; $("order-qty").value = "1"; $("order-payment").value = PAYMENTS[0]; $("order-status").value = STATUSES[0];
    orderLines = [];
    $("order-new-name").value = "";
    $("order-new-phone").value = "";
    renderLines();
  });

  // Orders
  $("order-status-filter").addEventListener("change", renderOrders);
  $("orders-table-body").addEventListener("click", function (e) {
    const vb = e.target.closest("[data-view-order]");
    const cb = e.target.closest("[data-cancel-order]");
    if (vb) viewOrder(vb.getAttribute("data-view-order"));
    if (cb) cancelOrder(cb.getAttribute("data-cancel-order"));
  });
  $("orders-table-body").addEventListener("change", function (e) {
    const sel = e.target.closest("[data-order-status]");
    if (sel) setOrderStatus(sel.getAttribute("data-order-status"), sel.value);
  });

  // Customers
  $("btn-add-customer").addEventListener("click", function () { openCustomerModal(null); });
  $("customer-form").addEventListener("submit", saveCustomer);
  $("customer-search").addEventListener("input", renderCustomers);
  $("customers-table-body").addEventListener("click", function (e) {
    const eb = e.target.closest("[data-edit-customer]");
    const db = e.target.closest("[data-delete-customer]");
    if (eb) openCustomerModal(eb.getAttribute("data-edit-customer"));
    if (db) deleteCustomer(db.getAttribute("data-delete-customer"));
  });

  // Expenses
  $("btn-add-expense").addEventListener("click", addExpense);
   // Expense fields are not in a form, so Enter must add the expense too.
   ["ef-title", "ef-amount"].forEach(function (id) { $(id).addEventListener("keydown", function (e) { if (e.key === "Enter") addExpense(e); }); });
  $("expenses-table-body").addEventListener("click", function (e) {
    const db = e.target.closest("[data-delete-expense]");
    if (db) deleteExpense(db.getAttribute("data-delete-expense"));
  });

  // Data
  $("btn-export-json").addEventListener("click", exportJSON);
  $("btn-export-csv").addEventListener("click", exportCSV);
  $("btn-import-json").addEventListener("click", function () { $("import-file").click(); });
  $("import-file").addEventListener("change", function (e) {
    if (e.target.files && e.target.files[0]) importJSON(e.target.files[0]);
    e.target.value = "";
  });
  $("btn-reset-data").addEventListener("click", resetData);
  $("btn-clear-demo").addEventListener("click", clearDemo);

  // Modals: close buttons + overlay click + Escape
  document.querySelectorAll("[data-close]").forEach(function (btn) {
    btn.addEventListener("click", function () { closeModal(btn.getAttribute("data-close")); });
  });
  document.querySelectorAll(".modal-overlay").forEach(function (ov) {
    ov.addEventListener("click", function (e) {
      if (e.target === ov) closeModal(ov.id);
    });
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Tab") {
      const ov = document.querySelector(".modal-overlay.open");
      if (ov) {
        const focusables = modalFocusables(ov);
        if (!focusables.length) { e.preventDefault(); return; }
        const first = focusables[0], last = focusables[focusables.length - 1];
        if (e.shiftKey && (document.activeElement === first || !ov.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && (document.activeElement === last || !ov.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
      }
    }
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-overlay.open").forEach(function (ov) { closeModal(ov.id); });
      document.querySelector(".sidebar").classList.remove("open");
      $("scrim").classList.remove("show");
      $("menuToggle").setAttribute("aria-expanded", "false");
    }
  });

  // Re-draw charts on resize (only the visible view's charts)
  let resizeTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () { renderView(currentView); }, 200);
  });
}

function init() {
  state = load();
  if (!state) {
    state = seed();
    save();
  }
  lang = (state.settings && state.settings.lang) || "my";
  fillStaticSelects();
  bindEvents();
  applyI18n();
  const hash = (location.hash || "").replace("#", "");
  showView(VIEWS.indexOf(hash) !== -1 ? hash : "dashboard");
}

document.addEventListener("DOMContentLoaded", init);
// Another tab writes the whole state to the same localStorage key.
  // Adopt its write here; otherwise this tab keeps stale state and its
  // next save silently overwrites (loses) the other tab's records.
  window.addEventListener("storage", function (e) {
    if (e.key !== LS_KEY || !e.newValue) return;
    let next;
    try { next = JSON.parse(e.newValue); } catch (err) { return; }
    if (!isValidState(next)) return;
    state = next;
    ensureSeq(state);
    if (!state.settings) state.settings = { lang: lang };
    lang = state.settings.lang || lang;
    // Refresh in-progress order lines from the adopted state, dropping
    // products that no longer exist there.
    orderLines = orderLines.filter(function (ln) {
      const p = productById(ln.productId);
      if (!p) return false;
      ln.name = p.name;
      ln.price = p.price;
      ln.cost = p.cost;
      return true;
    });
    fillStaticSelects();
    renderAll();
  });

  
// Follow hash changes after load (pasted/bookmarked link, back/forward);
// init only reads the hash once, so the view would otherwise stay stale
// while the URL names a different view.
window.addEventListener("hashchange", function () {
  const hash = (location.hash || "").replace("#", "");
  if (hash !== currentView) showView(hash);
});

  

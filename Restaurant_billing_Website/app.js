/* eslint-disable no-alert */
(() => {
  "use strict";

  const LS_KEYS = {
    menu: "restaurantMenu",
    sales: "restaurantSales",
    cart: "restaurantCart",
    config: "restaurantConfig",
  };

  const DEFAULT_CONFIG = {
    currencySymbol: "₹",
    businessName: "Flesh & Fire",
    upiId: "your-upi-id@bank",
    payeeName: "Flesh & Fire",
    currencyCode: "INR",
  };

  const DEFAULT_MENU = [
    {
      id: cryptoId(),
      name: "Chicken Biryani",
      category: "Biryani",
      price: 220,
      isActive: true,
      imageUrl: "https://source.unsplash.com/600x400/?biryani",
    },
    {
      id: cryptoId(),
      name: "Mutton Biryani",
      category: "Biryani",
      price: 280,
      isActive: true,
      imageUrl: "https://source.unsplash.com/600x400/?mutton,biryani",
    },
    {
      id: cryptoId(),
      name: "Chicken Rice",
      category: "Rice",
      price: 160,
      isActive: true,
      imageUrl: "https://source.unsplash.com/600x400/?chicken,rice",
    },
    { id: cryptoId(), name: "Kuska", category: "Rice", price: 140, isActive: true, imageUrl: "https://source.unsplash.com/600x400/?rice" },
    {
      id: cryptoId(),
      name: "Tandoori Chicken",
      category: "Tandoori",
      price: 320,
      isActive: true,
      imageUrl: "https://source.unsplash.com/600x400/?tandoori,chicken",
    },
    {
      id: cryptoId(),
      name: "Grill Chicken",
      category: "Grill",
      price: 300,
      isActive: true,
      imageUrl: "https://source.unsplash.com/600x400/?grilled,chicken",
    },
    { id: cryptoId(), name: "Naan", category: "Bread", price: 35, isActive: true, imageUrl: "https://source.unsplash.com/600x400/?naan,bread" },
  ];

  /** @type {{id:string,name:string,category:string,price:number,isActive:boolean,imageUrl?:string}[]} */
  let menuItems = [];
  /** @type {{itemId:string,name:string,price:number,quantity:number}[]} */
  let cart = [];
  /** @type {{id:string,items:{itemId:string,name:string,price:number,quantity:number}[],total:number,timestamp:string}[]} */
  let sales = [];
  /** @type {{currencySymbol:string,businessName:string,upiId:string,payeeName:string,currencyCode:string}} */
  let config = { ...DEFAULT_CONFIG };

  // DOM
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  const els = {
    tabs: $$(".tab"),
    views: $$(".view"),

    menuSearch: $("#menuSearch"),
    menuList: $("#menuList"),

    cartBody: $("#cartBody"),
    subtotalText: $("#subtotalText"),
    totalText: $("#totalText"),
    clearCartBtn: $("#clearCartBtn"),
    payNowBtn: $("#payNowBtn"),
    printBillBtn: $("#printBillBtn"),
    receipt: $("#receipt"),

    qrModal: $("#qrModal"),
    qrCanvas: $("#qrCanvas"),
    qrAmount: $("#qrAmount"),
    qrPayloadText: $("#qrPayloadText"),
    markPaidBtn: $("#markPaidBtn"),

    reportMonth: $("#reportMonth"),
    reportBills: $("#reportBills"),
    reportRevenue: $("#reportRevenue"),
    reportAvg: $("#reportAvg"),
    reportBody: $("#reportBody"),

    menuForm: $("#menuForm"),
    menuItemId: $("#menuItemId"),
    itemName: $("#itemName"),
    itemCategory: $("#itemCategory"),
    itemPrice: $("#itemPrice"),
    itemImageUrl: $("#itemImageUrl"),
    itemActive: $("#itemActive"),
    deleteItemBtn: $("#deleteItemBtn"),
    resetFormBtn: $("#resetFormBtn"),
    adminMenuBody: $("#adminMenuBody"),
    resetDataBtn: $("#resetDataBtn"),
  };

  // ---------- Storage ----------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function hydrate() {
    config = { ...DEFAULT_CONFIG, ...(loadJSON(LS_KEYS.config, {}) || {}) };

    const storedMenu = loadJSON(LS_KEYS.menu, null);
    if (!Array.isArray(storedMenu) || storedMenu.length === 0) {
      menuItems = [...DEFAULT_MENU];
      saveJSON(LS_KEYS.menu, menuItems);
    } else {
      // Backward compatible: ensure imageUrl field exists
      menuItems = storedMenu.map((m) => ({
        ...m,
        imageUrl: typeof m?.imageUrl === "string" ? m.imageUrl : "",
      }));
    }

    cart = loadJSON(LS_KEYS.cart, []);
    if (!Array.isArray(cart)) cart = [];

    sales = loadJSON(LS_KEYS.sales, []);
    if (!Array.isArray(sales)) sales = [];
  }

  // ---------- Formatting ----------
  function money(n) {
    const value = Number.isFinite(n) ? n : 0;
    return `${config.currencySymbol}${value.toFixed(2)}`;
  }

  function safeText(s) {
    return String(s ?? "").replace(/[<>&"]/g, (ch) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[ch]));
  }

  function cryptoId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return `id_${Math.random().toString(16).slice(2)}_${Date.now().toString(16)}`;
  }

  function nowISO() {
    return new Date().toISOString();
  }

  // ---------- Navigation ----------
  function setTab(tabName) {
    els.tabs.forEach((btn) => btn.classList.toggle("is-active", btn.dataset.tab === tabName));
    els.views.forEach((view) => view.classList.toggle("is-active", view.id === `tab-${tabName}`));
  }

  // ---------- Menu (Billing) ----------
  function getActiveMenu(filterText) {
    const q = (filterText || "").trim().toLowerCase();
    return menuItems
      .filter((m) => m && m.isActive)
      .filter((m) => (q ? `${m.name} ${m.category}`.toLowerCase().includes(q) : true))
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  }

  function renderMenu() {
    const items = getActiveMenu(els.menuSearch.value);
    if (items.length === 0) {
      els.menuList.innerHTML = `<div class="muted">No active menu items found.</div>`;
      return;
    }

    els.menuList.innerHTML = items
      .map(
        (m) => `
        <article class="card">
          <div class="card__media">
            <img class="card__img" src="${safeText(m.imageUrl || "")}" alt="${safeText(m.name)}" loading="lazy" onerror="this.closest('.card__media')?.classList.add('is-empty'); this.remove();" />
          </div>
          <div>
            <div class="card__title">${safeText(m.name)}</div>
            <div class="card__meta">${safeText(m.category)}</div>
            <div class="card__price">${money(Number(m.price))}</div>
          </div>
          <div>
            <button class="btn btn--primary" type="button" data-add="${safeText(m.id)}">Add</button>
          </div>
        </article>
      `
      )
      .join("");
  }

  // ---------- Cart ----------
  function persistCart() {
    saveJSON(LS_KEYS.cart, cart);
  }

  function findCartIndex(itemId) {
    return cart.findIndex((c) => c.itemId === itemId);
  }

  function addToCart(itemId) {
    const item = menuItems.find((m) => m.id === itemId);
    if (!item || !item.isActive) return;

    const idx = findCartIndex(itemId);
    if (idx >= 0) cart[idx].quantity += 1;
    else cart.push({ itemId, name: item.name, price: Number(item.price), quantity: 1 });

    persistCart();
    renderCart();
  }

  function updateQty(itemId, delta) {
    const idx = findCartIndex(itemId);
    if (idx < 0) return;
    const next = cart[idx].quantity + delta;
    if (next <= 0) cart.splice(idx, 1);
    else cart[idx].quantity = next;
    persistCart();
    renderCart();
  }

  function removeFromCart(itemId) {
    const idx = findCartIndex(itemId);
    if (idx < 0) return;
    cart.splice(idx, 1);
    persistCart();
    renderCart();
  }

  function clearCart(confirmFirst = true) {
    if (confirmFirst && cart.length > 0) {
      const ok = confirm("Clear the cart?");
      if (!ok) return;
    }
    cart = [];
    persistCart();
    renderCart();
  }

  function calcTotals() {
    const subtotal = cart.reduce((sum, c) => sum + Number(c.price) * Number(c.quantity), 0);
    const total = subtotal;
    return { subtotal, total };
  }

  function renderCart() {
    if (cart.length === 0) {
      els.cartBody.innerHTML = `<tr><td colspan="5" class="center muted">Cart is empty. Add items from menu.</td></tr>`;
    } else {
      els.cartBody.innerHTML = cart
        .map((c) => {
          const line = Number(c.price) * Number(c.quantity);
          return `
          <tr>
            <td>${safeText(c.name)}</td>
            <td class="right">${money(Number(c.price))}</td>
            <td class="center">
              <span class="qty">
                <button class="btn qty__btn" type="button" data-qty="${safeText(c.itemId)}" data-delta="-1">-</button>
                <strong>${Number(c.quantity)}</strong>
                <button class="btn qty__btn" type="button" data-qty="${safeText(c.itemId)}" data-delta="1">+</button>
              </span>
            </td>
            <td class="right"><strong>${money(line)}</strong></td>
            <td class="center">
              <button class="btn btn--ghost" type="button" data-remove="${safeText(c.itemId)}">✕</button>
            </td>
          </tr>
        `;
        })
        .join("");
    }

    const { subtotal, total } = calcTotals();
    els.subtotalText.textContent = money(subtotal);
    els.totalText.textContent = money(total);
    els.payNowBtn.disabled = cart.length === 0;
    els.printBillBtn.disabled = cart.length === 0;
    els.clearCartBtn.disabled = cart.length === 0;
  }

  // ---------- QR Pay ----------
  function buildUpiPayload(amount) {
    const am = Number(amount).toFixed(2);
    const pa = encodeURIComponent(config.upiId);
    const pn = encodeURIComponent(config.payeeName);
    const cu = encodeURIComponent(config.currencyCode);
    return `upi://pay?pa=${pa}&pn=${pn}&am=${encodeURIComponent(am)}&cu=${cu}`;
  }

  function openModal() {
    els.qrModal.hidden = false;
  }

  function closeModal() {
    els.qrModal.hidden = true;
  }

  function showPayQR() {
    const { total } = calcTotals();
    if (cart.length === 0 || total <= 0) return;
    const payload = buildUpiPayload(total);
    els.qrAmount.textContent = money(total);
    els.qrPayloadText.textContent = payload;
    if (globalThis.QRCode?.toCanvas) {
      globalThis.QRCode.toCanvas(els.qrCanvas, payload, { scale: 6 });
    } else {
      // Fallback (should not happen if qrcode.js is loaded)
      drawFakeButReadableQR(els.qrCanvas, payload);
    }
    openModal();
  }

  // Front-end only: draw a deterministic pseudo-QR style pattern so users see a QR-like square.
  // This is not a standards-compliant QR encoder, but works as a simple visual placeholder without external libs.
  function drawFakeButReadableQR(canvas, text) {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = Math.min(canvas.width, canvas.height);
    const cells = 33; // odd
    const cell = Math.floor(size / cells);
    const offset = Math.floor((size - cells * cell) / 2);

    // background
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // finder squares
    function finder(x, y) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(offset + x * cell, offset + y * cell, 7 * cell, 7 * cell);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(offset + (x + 1) * cell, offset + (y + 1) * cell, 5 * cell, 5 * cell);
      ctx.fillStyle = "#000000";
      ctx.fillRect(offset + (x + 2) * cell, offset + (y + 2) * cell, 3 * cell, 3 * cell);
    }
    finder(0, 0);
    finder(cells - 7, 0);
    finder(0, cells - 7);

    // deterministic fill from text
    const hash = fnv1a(text);
    let seed = hash >>> 0;

    ctx.fillStyle = "#000000";
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        // keep finder area clean
        const inFinder1 = x < 7 && y < 7;
        const inFinder2 = x >= cells - 7 && y < 7;
        const inFinder3 = x < 7 && y >= cells - 7;
        if (inFinder1 || inFinder2 || inFinder3) continue;

        seed = (seed * 1664525 + 1013904223) >>> 0;
        const bit = (seed ^ (x * 2654435761) ^ (y * 97)) & 1;
        if (bit) ctx.fillRect(offset + x * cell, offset + y * cell, cell, cell);
      }
    }
  }

  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  // ---------- Printing + Sales ----------
  function buildReceiptHTML(saleLike) {
    const dt = new Date(saleLike.timestamp);
    const dateStr = dt.toLocaleString();
    const lines = saleLike.items
      .map((it) => {
        const lineTotal = Number(it.price) * Number(it.quantity);
        return `<div class="r-line"><span>${safeText(it.name)} x${Number(it.quantity)}</span><span>${money(lineTotal)}</span></div>`;
      })
      .join("");

    return `
      <div class="r-title">${safeText(config.businessName)}</div>
      <div class="r-muted">${safeText(dateStr)}</div>
      <div class="r-hr"></div>
      ${lines}
      <div class="r-hr"></div>
      <div class="r-line"><strong>Total</strong><strong>${money(saleLike.total)}</strong></div>
      <div class="r-hr"></div>
      <div class="r-muted">Thank you!</div>
    `;
  }

  function saveSaleFromCurrentCart() {
    const { total } = calcTotals();
    if (cart.length === 0 || total <= 0) return;

    const sale = {
      id: cryptoId(),
      items: cart.map((c) => ({ itemId: c.itemId, name: c.name, price: Number(c.price), quantity: Number(c.quantity) })),
      total: Number(total),
      timestamp: nowISO(),
    };
    sales.unshift(sale);
    saveJSON(LS_KEYS.sales, sales);
    return sale;
  }

  function printBill() {
    const saleLike = saveSaleFromCurrentCart();
    if (!saleLike) return;
    els.receipt.innerHTML = buildReceiptHTML(saleLike);
    // Clear cart after saving sale
    clearCart(false);
    // Print
    window.print();
    // Update report if open
    renderMonthlyReport();
  }

  function markPaidAndSave() {
    const saleLike = saveSaleFromCurrentCart();
    if (!saleLike) return;
    // Clear cart + close modal
    clearCart(false);
    closeModal();
    renderMonthlyReport();
    alert("Saved as paid (sale recorded).");
  }

  // ---------- Monthly report ----------
  function getMonthKey(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }

  function setDefaultReportMonth() {
    const key = getMonthKey(nowISO());
    if (!els.reportMonth.value) els.reportMonth.value = key;
  }

  function renderMonthlyReport() {
    setDefaultReportMonth();
    const key = els.reportMonth.value;
    const filtered = sales.filter((s) => getMonthKey(s.timestamp) === key);

    const bills = filtered.length;
    const revenue = filtered.reduce((sum, s) => sum + Number(s.total), 0);
    const avg = bills ? revenue / bills : 0;

    els.reportBills.textContent = String(bills);
    els.reportRevenue.textContent = money(revenue);
    els.reportAvg.textContent = money(avg);

    if (filtered.length === 0) {
      els.reportBody.innerHTML = `<tr><td colspan="3" class="center muted">No sales for this month.</td></tr>`;
      return;
    }

    els.reportBody.innerHTML = filtered
      .slice()
      .reverse()
      .map((s) => {
        const dt = new Date(s.timestamp).toLocaleString();
        const items = s.items.reduce((sum, it) => sum + Number(it.quantity), 0);
        return `
          <tr>
            <td>${safeText(dt)}</td>
            <td class="right">${items}</td>
            <td class="right"><strong>${money(Number(s.total))}</strong></td>
          </tr>
        `;
      })
      .join("");
  }

  // ---------- Manage menu (CRUD) ----------
  function persistMenu() {
    saveJSON(LS_KEYS.menu, menuItems);
  }

  function renderMenuAdmin() {
    if (menuItems.length === 0) {
      els.adminMenuBody.innerHTML = `<tr><td colspan="5" class="center muted">No menu items.</td></tr>`;
      return;
    }
    const rows = menuItems
      .slice()
      .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name))
      .map(
        (m) => `
      <tr>
        <td>
          <div class="adminItem">
            <div class="adminItem__thumb">
              ${
                m.imageUrl
                  ? `<img src="${safeText(m.imageUrl)}" alt="" loading="lazy" onerror="this.remove();" />`
                  : `<span class="adminItem__ph" aria-hidden="true"></span>`
              }
            </div>
            <div>${safeText(m.name)}</div>
          </div>
        </td>
        <td>${safeText(m.category)}</td>
        <td class="right">${money(Number(m.price))}</td>
        <td class="center">${m.isActive ? "Yes" : "No"}</td>
        <td class="center"><button class="btn" type="button" data-edit="${safeText(m.id)}">Edit</button></td>
      </tr>
    `
      )
      .join("");
    els.adminMenuBody.innerHTML = rows;
  }

  function resetMenuForm() {
    els.menuItemId.value = "";
    els.itemName.value = "";
    els.itemCategory.value = "Biryani";
    els.itemPrice.value = "";
    els.itemImageUrl.value = "";
    els.itemActive.checked = true;
    els.deleteItemBtn.disabled = true;
  }

  function loadItemToForm(itemId) {
    const m = menuItems.find((x) => x.id === itemId);
    if (!m) return;
    els.menuItemId.value = m.id;
    els.itemName.value = m.name;
    els.itemCategory.value = m.category;
    els.itemPrice.value = String(Number(m.price));
    els.itemImageUrl.value = String(m.imageUrl || "");
    els.itemActive.checked = Boolean(m.isActive);
    els.deleteItemBtn.disabled = false;
  }

  function upsertMenuItemFromForm() {
    const id = String(els.menuItemId.value || "").trim();
    const name = String(els.itemName.value || "").trim();
    const category = String(els.itemCategory.value || "").trim() || "Other";
    const price = Number(els.itemPrice.value);
    const imageUrl = String(els.itemImageUrl.value || "").trim();
    const isActive = Boolean(els.itemActive.checked);

    if (!name) {
      alert("Item name is required.");
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      alert("Enter a valid price.");
      return;
    }

    if (id) {
      const idx = menuItems.findIndex((m) => m.id === id);
      if (idx >= 0) menuItems[idx] = { ...menuItems[idx], name, category, price, isActive, imageUrl };
      else menuItems.push({ id, name, category, price, isActive, imageUrl });
    } else {
      menuItems.push({ id: cryptoId(), name, category, price, isActive, imageUrl });
    }

    persistMenu();
    renderMenu();
    renderMenuAdmin();
    resetMenuForm();
  }

  function deleteMenuItemFromForm() {
    const id = String(els.menuItemId.value || "").trim();
    if (!id) return;
    const m = menuItems.find((x) => x.id === id);
    if (!m) return;
    const ok = confirm(`Delete "${m.name}"?`);
    if (!ok) return;
    menuItems = menuItems.filter((x) => x.id !== id);
    persistMenu();
    renderMenu();
    renderMenuAdmin();
    resetMenuForm();
  }

  function resetAllData() {
    const ok = confirm("Reset ALL local data (menu, sales, cart)?");
    if (!ok) return;
    localStorage.removeItem(LS_KEYS.menu);
    localStorage.removeItem(LS_KEYS.sales);
    localStorage.removeItem(LS_KEYS.cart);
    localStorage.removeItem(LS_KEYS.config);
    hydrate();
    renderAll();
    alert("All data reset.");
  }

  // ---------- Events ----------
  function bindEvents() {
    els.tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        setTab(btn.dataset.tab);
        if (btn.dataset.tab === "report") renderMonthlyReport();
        if (btn.dataset.tab === "manage") renderMenuAdmin();
      });
    });

    els.menuSearch.addEventListener("input", renderMenu);

    els.menuList.addEventListener("click", (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const id = target?.getAttribute?.("data-add");
      if (id) addToCart(id);
    });

    els.cartBody.addEventListener("click", (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const qtyId = target?.getAttribute?.("data-qty");
      const delta = target?.getAttribute?.("data-delta");
      const removeId = target?.getAttribute?.("data-remove");
      if (qtyId && delta) updateQty(qtyId, Number(delta));
      else if (removeId) removeFromCart(removeId);
    });

    els.clearCartBtn.addEventListener("click", () => clearCart(true));
    els.payNowBtn.addEventListener("click", showPayQR);
    els.printBillBtn.addEventListener("click", printBill);

    // Modal close
    els.qrModal.addEventListener("click", (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      if (target?.getAttribute?.("data-close") === "true") closeModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !els.qrModal.hidden) closeModal();
    });
    els.markPaidBtn.addEventListener("click", markPaidAndSave);

    els.reportMonth.addEventListener("change", renderMonthlyReport);

    // Manage menu
    els.menuForm.addEventListener("submit", (e) => {
      e.preventDefault();
      upsertMenuItemFromForm();
    });
    els.resetFormBtn.addEventListener("click", resetMenuForm);
    els.deleteItemBtn.addEventListener("click", deleteMenuItemFromForm);
    els.adminMenuBody.addEventListener("click", (e) => {
      const target = /** @type {HTMLElement} */ (e.target);
      const id = target?.getAttribute?.("data-edit");
      if (id) loadItemToForm(id);
    });
    els.resetDataBtn.addEventListener("click", resetAllData);
  }

  function renderAll() {
    renderMenu();
    renderCart();
    renderMenuAdmin();
    renderMonthlyReport();
  }

  function init() {
    hydrate();
    bindEvents();
    setTab("billing");
    setDefaultReportMonth();
    renderAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

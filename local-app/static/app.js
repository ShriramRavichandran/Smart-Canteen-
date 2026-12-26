const $ = (selector) => document.querySelector(selector);
const currency = new Intl.NumberFormat(undefined, { style: "currency", currency: "INR" });
const today = new Date();
const localDate = (date) => {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 10);
};
const todayString = localDate(today);
const firstOfMonth = `${todayString.slice(0, 7)}-01`;
let menuItems = [];
let noticeTimer;

function showNotice(message) {
  const notice = $("#notice");
  notice.textContent = message;
  notice.classList.add("visible");
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => notice.classList.remove("visible"), 3500);
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const detail = data && data.detail;
    throw new Error(typeof detail === "string" ? detail : `Request failed (${response.status}).`);
  }
  return data;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function setTab(tab) {
  document.querySelectorAll(".tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === tab));
  document.querySelectorAll(".page").forEach((page) => page.classList.toggle("active", page.id === `page-${tab}`));
  if (tab === "home") refreshHome();
  if (tab === "sales") {
    refreshMenu();
    refreshSales();
  }
  if (tab === "menu") refreshMenu();
  if (tab === "expenses") refreshExpenses();
}

function emptyMessage(message) {
  return `<div class="empty">${escapeHtml(message)}</div>`;
}

async function refreshMenu() {
  const includeInactive = $("#show-archived").checked;
  menuItems = await api(`/api/menu?include_inactive=${includeInactive}`);
  $("#menu-list").innerHTML = menuItems.length ? menuItems.map((item) => `
    <div class="list-row">
      <div class="list-main">
        <div class="list-title">${escapeHtml(item.name)}${item.active ? "" : " <span class='optional'>(archived)</span>"}</div>
        <div class="list-meta">${escapeHtml(item.category || "Uncategorized")} · ${currency.format(Number(item.price))}</div>
      </div>
      <div class="list-actions">
        ${item.active ? `<button class="button secondary small" data-edit-item="${item.id}">Edit</button><button class="button secondary small" data-archive-item="${item.id}">Archive</button>` : ""}
      </div>
    </div>
  `).join("") : emptyMessage("No menu items yet. Add your first item above.");
  renderSaleLines();
}

function renderSaleLines() {
  const activeItems = menuItems.filter((item) => item.active);
  document.querySelectorAll(".sale-item-select").forEach((select) => {
    const selected = select.value;
    select.innerHTML = `<option value="">Choose an item</option>${activeItems.map((item) =>
      `<option value="${item.id}" data-price="${Number(item.price)}">${escapeHtml(item.name)} — ${currency.format(Number(item.price))}</option>`
    ).join("")}`;
    if (activeItems.some((item) => String(item.id) === selected)) select.value = selected;
  });
  updateSaleTotal();
}

function addSaleLine() {
  const row = document.createElement("div");
  row.className = "sale-line";
  row.innerHTML = `
    <label>Menu item<select class="sale-item-select" required><option value="">Choose an item</option></select></label>
    <label>Quantity<input class="sale-quantity" type="number" min="0.01" step="0.01" value="1" required></label>
    <button class="icon-button remove-sale-line" type="button" aria-label="Remove item">×</button>
  `;
  $("#sale-lines").append(row);
  renderSaleLines();
}

function updateSaleTotal() {
  let total = 0;
  document.querySelectorAll(".sale-line").forEach((row) => {
    const option = row.querySelector(".sale-item-select").selectedOptions[0];
    const price = Number(option?.dataset.price || 0);
    const quantity = Number(row.querySelector(".sale-quantity").value || 0);
    total += price * quantity;
  });
  $("#sale-total").textContent = currency.format(total);
}

async function refreshSales() {
  const selectedDate = $("#sales-date").value;
  const query = selectedDate ? `?on=${encodeURIComponent(selectedDate)}` : "";
  const sales = await api(`/api/sales${query}`);
  $("#sales-list").innerHTML = sales.length ? sales.map((sale) => `
    <div class="list-row">
      <div class="list-main">
        <div class="list-title">${currency.format(Number(sale.total))}</div>
        <div class="list-meta">${escapeHtml(sale.sold_on)}${sale.note ? ` · ${escapeHtml(sale.note)}` : ""}</div>
      </div>
      <button class="button secondary small" data-print-sale="${sale.id}">Bill PDF</button>
    </div>
  `).join("") : emptyMessage("No sales found for this date.");
}

async function printSale(saleId) {
  const sale = await api(`/api/sales/${saleId}`);
  const rows = sale.items.map((item) => `
    <tr>
      <td>${escapeHtml(item.name)}</td>
      <td>${Number(item.quantity)}</td>
      <td>${currency.format(Number(item.unit_price))}</td>
      <td>${currency.format(Number(item.line_total))}</td>
    </tr>
  `).join("");
  $("#receipt").innerHTML = `
    <h2>Smart Canteen</h2>
    <p>Sale bill<br>${escapeHtml(sale.sold_on)} · Bill #${sale.id}</p>
    <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
    ${sale.note ? `<p>${escapeHtml(sale.note)}</p>` : ""}
    <div class="receipt-total">Total: ${currency.format(Number(sale.total))}</div>
    <p>Thank you!</p>
  `;
  document.body.classList.add("printing-receipt");
  window.print();
}

async function refreshExpenses() {
  const start = $("#expense-start").value;
  const end = $("#expense-end").value;
  const expenses = await api(`/api/expenses?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  $("#expense-list").innerHTML = expenses.length ? expenses.map((expense) => `
    <div class="list-row">
      <div class="list-main">
        <div class="list-title">${escapeHtml(expense.name)} · ${currency.format(Number(expense.amount))}</div>
        <div class="list-meta">${escapeHtml(expense.spent_on)} · ${escapeHtml(expense.category || "Uncategorized")}${expense.note ? ` · ${escapeHtml(expense.note)}` : ""}</div>
      </div>
    </div>
  `).join("") : emptyMessage("No expenses found for this date range.");
}

async function loadReport() {
  const start = $("#report-start").value;
  const end = $("#report-end").value;
  const data = await api(`/api/summary?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);
  $("#report-revenue").textContent = currency.format(Number(data.revenue));
  $("#report-expenses").textContent = currency.format(Number(data.expenses));
  $("#report-net").textContent = currency.format(Number(data.after_expenses));
  $("#report-count").textContent = data.sale_count;
  $("#daily-report").innerHTML = data.daily_sales.length ? data.daily_sales.map((day) => `
    <div class="list-row">
      <div class="list-title">${escapeHtml(day.date)}</div>
      <div class="list-actions"><span class="list-meta">${day.sale_count} sale${day.sale_count === 1 ? "" : "s"}</span><strong>${currency.format(Number(day.revenue))}</strong></div>
    </div>
  `).join("") : emptyMessage("No sales in this date range.");
}

async function refreshHome() {
  const summary = await api(`/api/summary?start=${todayString}&end=${todayString}`);
  $("#today-revenue").textContent = currency.format(Number(summary.revenue));
  $("#today-expenses").textContent = currency.format(Number(summary.expenses));
  $("#today-net").textContent = currency.format(Number(summary.after_expenses));
  $("#today-count").textContent = summary.sale_count;
  const recent = await api("/api/sales");
  $("#recent-sales").innerHTML = recent.slice(0, 5).map((sale) => `
    <div class="list-row"><div><div class="list-title">${currency.format(Number(sale.total))}</div><div class="list-meta">${escapeHtml(sale.sold_on)}</div></div><button class="button secondary small" data-print-sale="${sale.id}">Bill PDF</button></div>
  `).join("") || emptyMessage("No sales recorded yet.");
}

function resetMenuForm() {
  $("#menu-form").reset();
  $("#menu-form").elements.id.value = "";
  $("#menu-form-heading").textContent = "Add a menu item";
  $("#menu-submit").textContent = "Add item";
  $("#menu-cancel").classList.add("hidden");
}

function handleError(error) {
  showNotice(error.message || "Something went wrong.");
}

document.querySelectorAll(".tab").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.tab)));
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => setTab(button.dataset.go)));

$("#menu-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const id = form.elements.id.value;
  const body = {
    name: form.elements.name.value.trim(),
    category: form.elements.category.value.trim(),
    price: form.elements.price.value,
  };
  try {
    await api(id ? `/api/menu/${id}` : "/api/menu", { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
    resetMenuForm();
    await refreshMenu();
    showNotice(id ? "Menu item updated." : "Menu item added.");
  } catch (error) { handleError(error); }
});

$("#menu-cancel").addEventListener("click", resetMenuForm);
$("#show-archived").addEventListener("change", () => refreshMenu().catch(handleError));
$("#menu-list").addEventListener("click", async (event) => {
  const editButton = event.target.closest("[data-edit-item]");
  const archiveButton = event.target.closest("[data-archive-item]");
  if (editButton) {
    const item = menuItems.find((entry) => entry.id === Number(editButton.dataset.editItem));
    if (!item) return;
    const form = $("#menu-form");
    form.elements.id.value = item.id;
    form.elements.name.value = item.name;
    form.elements.category.value = item.category;
    form.elements.price.value = item.price;
    $("#menu-form-heading").textContent = "Edit menu item";
    $("#menu-submit").textContent = "Save changes";
    $("#menu-cancel").classList.remove("hidden");
    form.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (archiveButton && window.confirm("Archive this item? Existing bills will be kept.")) {
    try {
      await api(`/api/menu/${archiveButton.dataset.archiveItem}/archive`, { method: "POST" });
      await refreshMenu();
      showNotice("Menu item archived.");
    } catch (error) { handleError(error); }
  }
});

$("#add-sale-line").addEventListener("click", addSaleLine);
$("#sale-lines").addEventListener("input", updateSaleTotal);
$("#sale-lines").addEventListener("change", updateSaleTotal);
$("#sale-lines").addEventListener("click", (event) => {
  if (event.target.closest(".remove-sale-line")) {
    event.target.closest(".sale-line").remove();
    if (!document.querySelector(".sale-line")) addSaleLine();
    updateSaleTotal();
  }
});

$("#sale-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const lines = [...document.querySelectorAll(".sale-line")].map((row) => ({
    item_id: Number(row.querySelector(".sale-item-select").value),
    quantity: row.querySelector(".sale-quantity").value,
  }));
  if (lines.some((line) => !line.item_id)) {
    showNotice("Choose a menu item on every line.");
    return;
  }
  try {
    const result = await api("/api/sales", {
      method: "POST",
      body: JSON.stringify({
        sold_on: $("#sale-form").elements.sold_on.value,
        note: $("#sale-form").elements.note.value.trim(),
        items: lines,
      }),
    });
    $("#sale-form").elements.note.value = "";
    $("#sale-lines").replaceChildren();
    addSaleLine();
    await Promise.all([refreshSales(), refreshHome()]);
    showNotice("Sale saved.");
    await printSale(result.id);
  } catch (error) { handleError(error); }
});

$("#sales-date").addEventListener("change", () => refreshSales().catch(handleError));

$("#expense-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    spent_on: form.elements.spent_on.value,
    name: form.elements.name.value.trim(),
    category: form.elements.category.value.trim(),
    amount: form.elements.amount.value,
    note: form.elements.note.value.trim(),
  };
  try {
    await api("/api/expenses", { method: "POST", body: JSON.stringify(body) });
    form.elements.name.value = "";
    form.elements.category.value = "";
    form.elements.amount.value = "";
    form.elements.note.value = "";
    await Promise.all([refreshExpenses(), refreshHome()]);
    showNotice("Expense saved.");
  } catch (error) { handleError(error); }
});

$("#expense-start").addEventListener("change", () => refreshExpenses().catch(handleError));
$("#expense-end").addEventListener("change", () => refreshExpenses().catch(handleError));
$("#load-report").addEventListener("click", () => loadReport().catch(handleError));
$("#print-report").addEventListener("click", async () => {
  try {
    await loadReport();
    document.body.classList.add("printing-report");
    window.print();
  } catch (error) { handleError(error); }
});
$("#refresh-today").addEventListener("click", () => refreshHome().catch(handleError));
document.querySelectorAll("#recent-sales, #sales-list").forEach((list) => list.addEventListener("click", (event) => {
  const button = event.target.closest("[data-print-sale]");
  if (button) printSale(button.dataset.printSale).catch(handleError);
}));
window.addEventListener("afterprint", () => document.body.classList.remove("printing-report", "printing-receipt"));

$("#sale-form").elements.sold_on.value = todayString;
$("#sales-date").value = todayString;
$("#expense-form").elements.spent_on.value = todayString;
$("#expense-start").value = firstOfMonth;
$("#expense-end").value = todayString;
$("#report-start").value = firstOfMonth;
$("#report-end").value = todayString;

Promise.all([refreshMenu(), refreshHome(), refreshSales(), refreshExpenses(), loadReport()])
  .then(() => addSaleLine())
  .catch(handleError);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(handleError);
}

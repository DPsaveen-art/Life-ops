// Global State
window.undoStack = window.undoStack || [];
window.redoStack = window.redoStack || [];

document.addEventListener('DOMContentLoaded', () => {
    try {
        initApp();
    } catch (e) {
        console.error("initApp failed:", e);
    }
});

async function initApp() {
    console.log("Initializing App...");
    const api = window.api;
    if (!api) {
        console.error("CRITICAL: API NO LOADED. RETRYING...");
        setTimeout(initApp, 500);
        return;
    }
    // Nav Click Handlers
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => {
            const section = item.dataset.section;
            showSection(section);
            loadSectionData(section);
        });
    });

    // Form Submission Handler
    document.getElementById('generic-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const type = e.target.dataset.type;
        const id = e.target.dataset.id;
        const formData = new FormData(e.target);
        const data = Object.fromEntries(formData.entries());

        if (id) data.id = parseInt(id);

        let res;
        // Handle checkboxes and numbers
        if (type === 'bill') {
            data.amount = parseFloat(data.amount);
            data.installments = parseInt(data.installments) || 1;
            data.autopay = formData.has('autopay') ? 1 : 0;
            if (id) {
                res = await api.updateBill(data);
            } else {
                data.status = 'active';
                res = await api.createBill(data);
            }
            if (res.success) {
                showToast(id ? 'Bill updated' : 'Bill added successfully', 'success');
                closeModal();
                loadSectionData('bills');
            }
        } else if (type === 'sub') {
            data.amount = parseFloat(data.amount);
            if (id) {
                res = await api.updateSub(data);
            } else {
                data.status = 'active';
                res = await api.createSub(data);
            }
            if (res.success) {
                showToast(id ? 'Subscription updated' : 'Subscription added', 'success');
                closeModal();
                loadSectionData('subs');
            }
        } else if (type === 'renewal') {
            data.cost = parseFloat(data.cost) || 0;
            if (!id) data.status = 'active';
            res = id ? await api.updateRenewal(data) : await api.createRenewal(data);
            if (res.success) {
                showToast(id ? 'Renewal updated' : 'Renewal track added', 'success');
                closeModal();
                loadSectionData('renewals');
            }
        } else if (type === 'income') {
            data.amount = parseFloat(data.amount);
            res = id ? await api.updateIncome(data) : await api.createIncome(data);
            if (res.success) {
                showToast(id ? 'Income updated' : 'Income record added', 'success');
                closeModal();
                loadSectionData('incomes');
            }
        } else if (type === 'reminder') {
            res = id ? await api.updateReminder(data) : await api.createReminder(data);
            if (res.success) {
                showToast(id ? 'Reminder updated' : 'Reminder added', 'success');
                closeModal();
                loadSectionData('reminders');
            }
        }
    });

    // Initial Load
    loadDashboard();
}

async function loadSectionData(section) {
    if (section === 'dashboard') loadDashboard();
    else if (section === 'bills') loadBills();
    else if (section === 'subs') loadSubs();
    else if (section === 'renewals') loadRenewals();
    else if (section === 'reminders') loadReminders();
    else if (section === 'incomes') loadIncomes();
}

// --- Dashboard ---
async function loadDashboard() {
    const res = await api.getSnapshot();
    if (res.success) {
        // Income Stats
        if (res.data.incomeStats) {
            document.getElementById('stat-expected-income').innerText = formatCurrency(res.data.incomeStats.expected);
            document.getElementById('stat-received-income').innerText = formatCurrency(res.data.incomeStats.received);
        }

        document.getElementById('stat-monthly-bills').innerText = formatCurrency(res.data.monthlyBills);
        document.getElementById('stat-monthly-subs').innerText = formatCurrency(res.data.monthlySubs);
        document.getElementById('stat-annual-subs').innerText = formatCurrency(res.data.yearlySubs);
        document.getElementById('stat-due-count').innerText = res.data.next7Days.length;

        // Recurring Stats
        if (res.data.recurringStats) {
            window.lastRecurringStats = res.data.recurringStats; // Cache for filtering
            updateRecurringFilter(res.data.recurringStats.billStats);
            updateRecurringStats();
        }

        // Next 7 Days Table
        const next7Body = document.querySelector('#next7-table tbody');
        next7Body.innerHTML = res.data.next7Days.map(item => `
            <tr>
                <td><small>${item.type.toUpperCase()}</small><br><strong>${item.name || item.title}</strong></td>
                <td>${item.amount ? formatCurrency(item.amount) : '-'}</td>
                <td>${formatDate(item.due_date)}</td>
            </tr>
        `).join('') || '<tr><td colspan="3" style="text-align:center; color:var(--text-secondary);">Clear skies! Nothing due next 7 days.</td></tr>';

        // Kill List Table
        const killBody = document.querySelector('#kill-list-table tbody');
        killBody.innerHTML = res.data.killList.map(item => {
            const reason = item.notes?.toLowerCase().includes('cancel') ? 'Flagged for cancel' :
                (item.notes?.toLowerCase().includes('trial') ? 'Trial subscription' : 'Inactive / Hefty cost');
            return `
            <tr class="kill-list-item">
                <td><strong>${item.name}</strong></td>
                <td>${formatCurrency(item.amount)}</td>
                <td style="color: var(--danger); font-size: 0.8rem;">${reason}</td>
            </tr>
        `}).join('') || '<tr><td colspan="3" style="text-align:center; color:var(--text-secondary);">No subscriptions flagged for kill.</td></tr>';
    }
}

function updateRecurringFilter(billStats) {
    const filter = document.getElementById('recurring-filter');
    const currentValue = filter.value;
    filter.innerHTML = '<option value="all">All Items</option>' +
        billStats.map(b => `<option value="${b.id}">${b.name}</option>`).join('');
    filter.value = currentValue;
}

function updateRecurringStats() {
    const filterId = document.getElementById('recurring-filter').value;
    const stats = window.lastRecurringStats;
    if (!stats) return;

    let paid = stats.totalPaid;
    let remaining = stats.totalRemaining;

    if (filterId !== 'all') {
        const bill = stats.billStats.find(b => b.id.toString() === filterId);
        if (bill) {
            paid = bill.paid;
            remaining = bill.remaining;
        }
    }

    document.getElementById('stat-paid-recurring').innerText = formatCurrency(paid);
    document.getElementById('stat-remaining-recurring').innerText = formatCurrency(remaining);
}

async function showStress30() {
    const res = await api.getStress30();
    if (res.success) {
        const modal = document.getElementById('stress-modal');
        const body = document.querySelector('#stress-table tbody');
        body.innerHTML = res.data.map(item => `
            <tr>
                <td><span class="badge badge-medium">${item.type}</span></td>
                <td>${item.name}</td>
                <td>${item.amount > 0 ? formatCurrency(item.amount) : '-'}</td>
                <td>${formatDate(item.date)}</td>
            </tr>
        `).join('') || '<tr><td colspan="4" style="text-align:center;">Quiet month ahead.</td></tr>';
        modal.style.display = 'flex';
    }
}

// --- Bills Overhaul ---
async function loadBills() {
    const res = await api.listBills();
    if (res.success) {
        const recurringContainer = document.getElementById('recurring-bills-container');
        const oneTimeBody = document.querySelector('#one-time-bills-table tbody');

        recurringContainer.innerHTML = '';
        oneTimeBody.innerHTML = '';

        const recurringItems = res.data.filter(b => b.installments > 1 || b.cycle !== 'one-time');
        const oneTimeItems = res.data.filter(b => b.installments <= 1 && b.cycle === 'one-time');

        // Render Recurring Items as Excel-like cards
        for (const bill of recurringItems) {
            const paymentsRes = await api.getBillPayments(bill.id);
            if (paymentsRes.success) {
                const card = document.createElement('div');
                card.className = 'recurring-card';

                const installmentsHtml = paymentsRes.data.map(p => {
                    const statusClass = p.status === 'paid' ? 'paid' :
                        (new Date(p.due_date) < new Date() ? 'due' : 'not-due');
                    return `
                        <tr class="installment-row ${statusClass}">
                            <td style="width: 40px; text-align: center;">${p.installment_num}</td>
                            <td>${formatDate(p.due_date)}</td>
                            <td>${formatCurrency(p.amount)}</td>
                            <td class="payment-date-cell">${p.payment_date ? formatDate(p.payment_date) : '-'}</td>
                            <td class="status-cell">
                                <span class="status status-${p.status}">${p.status.toUpperCase()}</span>
                            </td>
                            <td>
                                ${p.status === 'pending' ? `<button class="btn btn-outline" style="padding: 4px 8px; font-size: 0.7rem;" onclick="markInstallmentPaid(${p.id}, ${bill.id})">💰 Paid</button>` : '✅'}
                            </td>
                        </tr>
                    `;
                }).join('');

                card.innerHTML = `
                    <div class="recurring-card-header">
                        <div class="recurring-header-title">${bill.name}</div>
                        <div style="display: flex; gap: 8px;">
                            <button class="btn btn-outline" onclick="deleteBill(${bill.id})" style="color:var(--danger); padding: 4px 12px;">Delete Series</button>
                        </div>
                    </div>
                    <div class="recurring-grid-container">
                        <table class="recurring-grid-table">
                            <thead>
                                <tr>
                                    <th>#</th>
                                    <th>Due Date</th>
                                    <th>Amount</th>
                                    <th>Paid On</th>
                                    <th>Status</th>
                                    <th>Action</th>
                                </tr>
                            </thead>
                            <tbody>${installmentsHtml}</tbody>
                        </table>
                    </div>
                `;
                recurringContainer.appendChild(card);
            }
        }

        // Render One-Time Items
        oneTimeBody.innerHTML = oneTimeItems.map(bill => `
            <tr>
                <td><strong>${bill.name}</strong><br><small>${bill.category || 'Bill'}</small></td>
                <td>${formatCurrency(bill.amount)}</td>
                <td>${formatDate(bill.due_date)}</td>
                <td><span class="badge ${bill.status === 'active' ? 'badge-medium' : 'badge-low'}">${bill.status}</span></td>
                <td>
                    <button class="btn btn-outline" onclick="editBill(${bill.id})">✏️</button>
                    ${bill.status === 'active' ? `<button class="btn btn-outline" onclick="markBillPaid(${bill.id})">💰 Paid</button>` : ''}
                    <button class="btn btn-outline" onclick="deleteBill(${bill.id})" style="color:var(--danger);">🗑️</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="5" style="text-align:center;">No one-time bills found.</td></tr>';

        // Store bills in memory for editing
        window.allBills = res.data;
    }
}

async function markInstallmentPaid(paymentId, billId) {
    const today = new Date().toISOString().split('T')[0];
    const res = await api.markPaymentPaid(paymentId, billId, today);
    if (res.success) {
        pushUndo({ type: 'mark-paid', paymentId, billId, date: today });
        showToast('Installment marked as paid', 'success');
        loadBills();
        loadDashboard();
    }
}

async function markInstallmentPaidWithDate(paymentId, billId) {
    const paymentDate = prompt("Enter payment date (YYYY-MM-DD) or leave blank for today:", new Date().toISOString().split('T')[0]);
    if (paymentDate === null) return; // Cancel

    const res = await api.markPaymentPaid(paymentId, billId, paymentDate);
    if (res.success) {
        pushUndo({ type: 'mark-paid', paymentId, billId, date: paymentDate });
        showToast('Installment marked as paid', 'success');
        loadBills();
        loadDashboard();
    }
}

async function markBillPaid(id) {
    const res = await api.markBillPaid(id);
    if (res.success) {
        pushUndo({ type: 'bill-paid', id });
        showToast('Bill marked as paid', 'success');
        loadBills();
        loadDashboard();
    }
}

async function editBill(id) {
    const bill = window.allBills?.find(b => b.id === id);
    if (bill) {
        openModal('bill', bill);
    }
}

async function deleteBill(id) {
    if (confirm('Delete this bill and all its records?')) {
        const res = await api.deleteBill(id);
        if (res.success) {
            pushUndo({ type: 'delete-bill', id });
            showToast('Item deleted', 'info');
            loadBills();
            loadDashboard();
        }
    }
}

// --- Incomes ---
async function loadIncomes() {
    const res = await api.listIncomes();
    if (res.success) {
        const body = document.querySelector('#incomes-table tbody');
        body.innerHTML = res.data.map(inc => `
            <tr>
                <td><strong>${inc.source}</strong></td>
                <td>${formatCurrency(inc.amount)}</td>
                <td>${formatDate(inc.expected_date)}</td>
                <td><span class="badge ${inc.status === 'received' ? 'badge-medium' : 'badge-low'}">${inc.status}</span></td>
                <td>
                    <button class="btn btn-outline" onclick="editIncome(${inc.id})">✏️</button>
                    ${inc.status === 'expected' ? `<button class="btn btn-outline" onclick="markIncomeReceived(${inc.id})">✔️ Received</button>` : ''}
                    <button class="btn btn-outline" onclick="deleteIncome(${inc.id})">🗑️</button>
                </td>
            </tr>
        `).join('') || '<tr><td colspan="5" style="text-align:center;">No income records found.</td></tr>';
        window.allIncomes = res.data;
    }
}

async function markIncomeReceived(id) {
    const res = await api.markIncomeReceived(id);
    if (res.success) {
        showToast('Income marked as received', 'success');
        loadIncomes();
        loadDashboard();
    }
}

async function editIncome(id) {
    const inc = window.allIncomes?.find(i => i.id === id);
    if (inc) {
        openModal('income', inc);
    }
}

async function deleteIncome(id) {
    if (confirm('Delete this income record?')) {
        const res = await api.deleteIncome(id);
        if (res.success) {
            showToast('Income deleted', 'info');
            loadIncomes();
        }
    }
}

// --- Subscriptions ---
async function loadSubs() {
    const res = await api.listSubs();
    if (res.success) {
        const body = document.querySelector('#subs-table tbody');
        body.innerHTML = res.data.map(sub => `
            <tr>
                <td><strong>${sub.name}</strong><br><small>${sub.category}</small></td>
                <td>${formatCurrency(sub.amount)}</td>
                <td>${sub.cycle}</td>
                <td>${formatDate(sub.next_charge_date)}</td>
                <td><span class="badge ${sub.status === 'active' ? 'badge-medium' : 'badge-low'}">${sub.status}</span></td>
                <td>
                    <button class="btn btn-outline" onclick="editSub(${sub.id})">✏️</button>
                    ${sub.status === 'active' ? `<button class="btn btn-outline" onclick="cancelSub(${sub.id})" style="color:var(--danger);">🚫 Cancel</button>` : ''}
                    <button class="btn btn-outline" onclick="deleteSub(${sub.id})">🗑️</button>
                </td>
            </tr>
        `).join('');
        window.allSubs = res.data;
    }
}

async function editSub(id) {
    const sub = window.allSubs?.find(s => s.id === id);
    if (sub) {
        openModal('sub', sub);
    }
}

async function cancelSub(id) {
    if (confirm('Mark this subscription as canceled?')) {
        const res = await api.cancelSub(id);
        if (res.success) {
            showToast('Subscription canceled', 'info');
            loadSubs();
        }
    }
}

async function deleteSub(id) {
    if (confirm('Delete this subscription permanentely?')) {
        const res = await api.deleteSub(id);
        if (res.success) {
            showToast('Subscription removed', 'info');
            loadSubs();
        }
    }
}

// --- Renewals ---
async function loadRenewals() {
    const res = await api.listRenewals();
    if (res.success) {
        const body = document.querySelector('#renewals-table tbody');
        body.innerHTML = res.data.map(r => `
            <tr>
                <td><strong>${r.name}</strong></td>
                <td>${formatDate(r.renewal_date)}</td>
                <td>${r.category}</td>
                <td>${formatCurrency(r.cost)}</td>
                <td><span class="badge ${r.status === 'active' ? 'badge-high' : 'badge-low'}">${r.status}</span></td>
                <td>
                    <button class="btn btn-outline" onclick="editRenewal(${r.id})">✏️</button>
                    ${r.status === 'active' ? `<button class="btn btn-outline" onclick="markRenewed(${r.id})">✅ Renewed</button>` : ''}
                </td>
            </tr>
        `).join('');
        window.allRenewals = res.data;
    }
}

async function editRenewal(id) {
    const r = window.allRenewals?.find(ren => ren.id === id);
    if (r) {
        openModal('renewal', r);
    }
}

async function markRenewed(id) {
    const res = await api.markRenewed(id);
    if (res.success) {
        showToast('Marked as renewed', 'success');
        loadRenewals();
    }
}

// --- Reminders ---
async function loadReminders() {
    const res = await api.listReminders();
    if (res.success) {
        const body = document.querySelector('#reminders-table tbody');
        body.innerHTML = res.data.map(r => `
            <tr>
                <td><strong>${r.title}</strong><br><small>${r.notes}</small></td>
                <td>${formatDate(r.due_date)}</td>
                <td><span class="badge badge-${r.priority}">${r.priority}</span></td>
                <td>
                    <button class="btn btn-outline" onclick="editReminder(${r.id})">✏️</button>
                    <button class="btn btn-outline" onclick="markReminderDone(${r.id})">✔️ Done</button>
                </td>
            </tr>
        `).join('');
        window.allReminders = res.data;
    }
}

async function editReminder(id) {
    const r = window.allReminders?.find(rem => rem.id === id);
    if (r) {
        openModal('reminder', r);
    }
}

async function markReminderDone(id) {
    const res = await api.markReminderDone(id);
    if (res.success) {
        showToast('Reminder completed', 'success');
        loadReminders();
    }
}

// --- Settings & Backup ---
async function exportBackup() {
    const res = await api.exportBackup();
    if (res.success) showToast('Backup saved to: ' + res.path, 'success');
}

async function importBackup() {
    if (confirm('Warning: This will overwrite your current database and restart the app. Continue?')) {
        await api.importBackup();
    }
}

function exportCSV() {
    showToast('CSV Export triggered (Not fully implemented in this demo)', 'info');
}

// --- Search Filter ---
function filterTable(type) {
    const input = document.querySelector(`#${type} .search-bar`);
    const filter = input.value.toLowerCase();
    const rows = document.querySelectorAll(`#${type}-table tbody tr`);

    rows.forEach(row => {
        const text = row.innerText.toLowerCase();
        row.style.display = text.includes(filter) ? '' : 'none';
    });
}
// --- Undo / Redo ---
function pushUndo(action) {
    window.undoStack.push(action);
    if (window.undoStack.length > 50) window.undoStack.shift();
    window.redoStack = []; // Clear redo on new action
    updateUndoRedoButtons();
}

function updateUndoRedoButtons() {
    const undoBtn = document.getElementById('undo-btn');
    const redoBtn = document.getElementById('redo-btn');
    if (undoBtn) undoBtn.disabled = window.undoStack.length === 0;
    if (redoBtn) redoBtn.disabled = window.redoStack.length === 0;
}

async function undo() {
    if (!window.undoStack || window.undoStack.length === 0) return;
    const action = window.undoStack.pop();
    window.redoStack.push(action);
    showToast(`Undoing: ${action.type}... (Beta)`, 'info');
    updateUndoRedoButtons();
}

async function redo() {
    if (!window.redoStack || window.redoStack.length === 0) return;
    const action = window.redoStack.pop();
    window.undoStack.push(action);
    showToast(`Redoing: ${action.type}... (Beta)`, 'info');
    updateUndoRedoButtons();
}

// Add Keyboard Shortcuts
window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key === 'z') { e.preventDefault(); undo(); }
    if (e.ctrlKey && e.key === 'y') { e.preventDefault(); redo(); }
});

// Attach to window for global access
window.undo = undo;
window.redo = redo;
window.editBill = editBill;
window.editSub = editSub;
window.editIncome = editIncome;
window.editRenewal = editRenewal;
window.editReminder = editReminder;
window.markInstallmentPaid = markInstallmentPaid;
window.markInstallmentPaidWithDate = markInstallmentPaidWithDate;
window.markBillPaid = markBillPaid;
window.deleteBill = deleteBill;
window.markIncomeReceived = markIncomeReceived;
window.deleteIncome = deleteIncome;
window.cancelSub = cancelSub;
window.deleteSub = deleteSub;
window.markRenewed = markRenewed;
window.markReminderDone = markReminderDone;
window.filterTable = filterTable;
window.showStress30 = showStress30;
window.loadDashboard = loadDashboard;
window.pushUndo = pushUndo;
window.initApp = initApp;
window.loadSectionData = loadSectionData;
window.loadBills = loadBills;
window.loadIncomes = loadIncomes;
window.loadSubs = loadSubs;
window.loadRenewals = loadRenewals;
window.loadReminders = loadReminders;

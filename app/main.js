const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { db, logActivity } = require('./database/db');

let mainWindow;

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1200,
        height: 800,
        webPreferences: {
            nodeIntegration: true,
            contextIsolation: false,
        },
        title: "Life Ops OS",
        icon: path.join(__dirname, '../ui/assets/icon.png') // Path for icon if exists
    });

    mainWindow.loadFile(path.join(__dirname, '../ui/index.html'));

    // mainWindow.webContents.openDevTools();

    mainWindow.on('closed', function () {
        mainWindow = null;
    });
}

app.on('ready', createWindow);

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});

app.on('activate', function () {
    if (mainWindow === null) createWindow();
});

// Helper for Database queries
const query = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
            if (err) reject(err);
            else resolve(rows);
        });
    });
};

const run = (sql, params = []) => {
    return new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
            if (err) reject(err);
            else resolve({ id: this.lastID, changes: this.changes });
        });
    });
};

// --- IPC HANDLERS ---

// Bills
ipcMain.on('bills:list', async (event) => {
    try {
        const rows = await query(`
            SELECT b.*, 
            (SELECT COUNT(*) FROM bill_payments WHERE bill_id = b.id AND status = 'paid') as paid_installments
            FROM bills b 
            ORDER BY due_date ASC
        `);
        event.reply('bills:list-res', { success: true, data: rows });
    } catch (err) {
        event.reply('bills:list-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:create', async (event, data) => {
    try {
        const sql = `INSERT INTO bills (name, amount, cycle, due_date, category, notes, status, autopay, installments) 
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`;
        const res = await run(sql, [data.name, data.amount, data.cycle, data.due_date, data.category, data.notes, data.status, data.autopay, data.installments || 1]);

        const billId = res.id;
        const installmentsCount = data.installments || 1;

        // Generate installments
        if (installmentsCount > 0) {
            let currentDate = new Date(data.due_date);
            for (let i = 1; i <= installmentsCount; i++) {
                const insertPaymentSql = `INSERT INTO bill_payments (bill_id, amount, due_date, installment_num, status) VALUES (?, ?, ?, ?, ?)`;
                await run(insertPaymentSql, [billId, data.amount, currentDate.toISOString().split('T')[0], i, 'pending']);

                // Advance date for next installment
                if (data.cycle === 'monthly') currentDate.setMonth(currentDate.getMonth() + 1);
                else if (data.cycle === 'weekly') currentDate.setDate(currentDate.getDate() + 7);
                else if (data.cycle === 'yearly') currentDate.setFullYear(currentDate.getFullYear() + 1);
                else if (data.cycle === 'one-time' && i < installmentsCount) {
                    // One-time with multiple installments doesn't make much sense in auto-gen, 
                    // but we'll just keep the same date if it happens.
                }
            }
        }

        await logActivity('bill', billId, 'created');
        event.reply('bills:create-res', { success: true, id: billId });
    } catch (err) {
        event.reply('bills:create-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:update', async (event, data) => {
    try {
        const sql = `UPDATE bills SET name=?, amount=?, cycle=?, due_date=?, category=?, notes=?, autopay=?, installments=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [data.name, data.amount, data.cycle, data.due_date, data.category, data.notes, data.autopay, data.installments, data.id]);
        await logActivity('bill', data.id, 'updated');
        event.reply('bills:update-res', { success: true });
    } catch (err) {
        event.reply('bills:update-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:delete', async (event, id) => {
    try {
        await run("DELETE FROM bills WHERE id=?", [id]);
        await run("DELETE FROM bill_payments WHERE bill_id=?", [id]);
        await logActivity('bill', id, 'deleted');
        event.reply('bills:delete-res', { success: true });
    } catch (err) {
        event.reply('bills:delete-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:getPayments', async (event, billId) => {
    try {
        const rows = await query("SELECT * FROM bill_payments WHERE bill_id = ? ORDER BY installment_num ASC", [billId]);
        event.reply('bills:getPayments-res', { success: true, data: rows });
    } catch (err) {
        event.reply('bills:getPayments-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:markPaymentPaid', async (event, paymentId, billId, paymentDate) => {
    try {
        const date = paymentDate || new Date().toISOString().split('T')[0];
        // We use 'payment_date' for the actual date paid, and 'paid_at' for the system timestamp
        const now = new Date().toISOString();
        await run("UPDATE bill_payments SET status='paid', paid_at=?, payment_date=? WHERE id=?", [now, date, paymentId]);

        // Find next pending installment to update the main bill due date
        const nextInstallments = await query("SELECT due_date FROM bill_payments WHERE bill_id = ? AND status = 'pending' ORDER BY installment_num ASC LIMIT 1", [billId]);

        if (nextInstallments.length > 0) {
            await run("UPDATE bills SET due_date = ? WHERE id = ?", [nextInstallments[0].due_date, billId]);
        } else {
            await run("UPDATE bills SET status = 'paid' WHERE id = ?", [billId]);
        }

        await logActivity('bill_payment', paymentId, 'paid');
        event.reply('bills:markPaymentPaid-res', { success: true });
    } catch (err) {
        event.reply('bills:markPaymentPaid-res', { success: false, error: err.message });
    }
});

ipcMain.on('bills:markPaid', async (event, id) => {
    // Keep this for backward compatibility or simple one-click for one-time bills
    try {
        const [bill] = await query("SELECT * FROM bills WHERE id=?", [id]);
        if (!bill) throw new Error("Bill not found");

        if (bill.installments > 1 || bill.cycle !== 'one-time') {
            // Find first pending installment and mark it paid instead
            const [pending] = await query("SELECT id FROM bill_payments WHERE bill_id = ? AND status = 'pending' ORDER BY installment_num ASC LIMIT 1", [id]);
            if (pending) {
                // Reuse the internal logic of markPaymentPaid
                const now = new Date().toISOString();
                await run("UPDATE bill_payments SET status='paid', paid_at=? WHERE id=?", [now, pending.id]);

                const nextInstallments = await query("SELECT due_date FROM bill_payments WHERE bill_id = ? AND status = 'pending' ORDER BY installment_num ASC LIMIT 1", [id]);
                if (nextInstallments.length > 0) {
                    await run("UPDATE bills SET due_date = ? WHERE id = ?", [nextInstallments[0].due_date, id]);
                } else {
                    await run("UPDATE bills SET status = 'paid' WHERE id = ?", [id]);
                }
                await logActivity('bill_payment', pending.id, 'paid');
            }
        } else {
            // Original logic for one-time Simple bills
            const sql = `UPDATE bills SET status='paid', updated_at=CURRENT_TIMESTAMP WHERE id=?`;
            await run(sql, [id]);
            await logActivity('bill', id, 'paid');
        }

        event.reply('bills:markPaid-res', { success: true });
    } catch (err) {
        event.reply('bills:markPaid-res', { success: false, error: err.message });
    }
});

// Subscriptions
ipcMain.on('subs:list', async (event) => {
    try {
        const rows = await query("SELECT * FROM subscriptions ORDER BY next_charge_date ASC");
        event.reply('subs:list-res', { success: true, data: rows });
    } catch (err) {
        event.reply('subs:list-res', { success: false, error: err.message });
    }
});

ipcMain.on('subs:create', async (event, data) => {
    try {
        const sql = `INSERT INTO subscriptions (name, amount, cycle, next_charge_date, category, notes, status, cancel_url) 
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`;
        const res = await run(sql, [data.name, data.amount, data.cycle, data.next_charge_date, data.category, data.notes, data.status, data.cancel_url]);
        await logActivity('subscription', res.id, 'created');
        event.reply('subs:create-res', { success: true, id: res.id });
    } catch (err) {
        event.reply('subs:create-res', { success: false, error: err.message });
    }
});

ipcMain.on('subs:update', async (event, data) => {
    try {
        const sql = `UPDATE subscriptions SET name=?, amount=?, cycle=?, next_charge_date=?, category=?, notes=?, cancel_url=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [data.name, data.amount, data.cycle, data.next_charge_date, data.category, data.notes, data.cancel_url, data.id]);
        await logActivity('subscription', data.id, 'updated');
        event.reply('subs:update-res', { success: true });
    } catch (err) {
        event.reply('subs:update-res', { success: false, error: err.message });
    }
});

ipcMain.on('subs:delete', async (event, id) => {
    try {
        await run("DELETE FROM subscriptions WHERE id=?", [id]);
        await logActivity('subscription', id, 'deleted');
        event.reply('subs:delete-res', { success: true });
    } catch (err) {
        event.reply('subs:delete-res', { success: false, error: err.message });
    }
});

ipcMain.on('subs:cancel', async (event, id) => {
    try {
        await run("UPDATE subscriptions SET status='canceled', updated_at=CURRENT_TIMESTAMP WHERE id=?", [id]);
        await logActivity('subscription', id, 'canceled');
        event.reply('subs:cancel-res', { success: true });
    } catch (err) {
        event.reply('subs:cancel-res', { success: false, error: err.message });
    }
});

// Renewals
ipcMain.on('renewals:list', async (event) => {
    try {
        const rows = await query("SELECT * FROM renewals ORDER BY renewal_date ASC");
        event.reply('renewals:list-res', { success: true, data: rows });
    } catch (err) {
        event.reply('renewals:list-res', { success: false, error: err.message });
    }
});

ipcMain.on('renewals:create', async (event, data) => {
    try {
        const sql = `INSERT INTO renewals (name, renewal_date, category, notes, status, cost) 
                     VALUES (?, ?, ?, ?, ?, ?)`;
        const res = await run(sql, [data.name, data.renewal_date, data.category, data.notes, data.status, data.cost]);
        await logActivity('renewal', res.id, 'created');
        event.reply('renewals:create-res', { success: true, id: res.id });
    } catch (err) {
        event.reply('renewals:create-res', { success: false, error: err.message });
    }
});

ipcMain.on('renewals:update', async (event, data) => {
    try {
        const sql = `UPDATE renewals SET name=?, renewal_date=?, category=?, notes=?, cost=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [data.name, data.renewal_date, data.category, data.notes, data.cost, data.id]);
        await logActivity('renewal', data.id, 'updated');
        event.reply('renewals:update-res', { success: true });
    } catch (err) {
        event.reply('renewals:update-res', { success: false, error: err.message });
    }
});

ipcMain.on('renewals:markRenewed', async (event, id) => {
    try {
        await run("UPDATE renewals SET status='renewed', updated_at=CURRENT_TIMESTAMP WHERE id=?", [id]);
        await logActivity('renewal', id, 'renewed');
        event.reply('renewals:markRenewed-res', { success: true });
    } catch (err) {
        event.reply('renewals:markRenewed-res', { success: false, error: err.message });
    }
});

// Reminders
ipcMain.on('reminders:list', async (event) => {
    try {
        const rows = await query("SELECT * FROM reminders WHERE status='open' ORDER BY due_date ASC");
        event.reply('reminders:list-res', { success: true, data: rows });
    } catch (err) {
        event.reply('reminders:list-res', { success: false, error: err.message });
    }
});

ipcMain.on('reminders:create', async (event, data) => {
    try {
        const sql = `INSERT INTO reminders (title, due_date, priority, notes) VALUES (?, ?, ?, ?)`;
        const res = await run(sql, [data.title, data.due_date, data.priority, data.notes]);
        await logActivity('reminder', res.id, 'created');
        event.reply('reminders:create-res', { success: true, id: res.id });
    } catch (err) {
        event.reply('reminders:create-res', { success: false, error: err.message });
    }
});

ipcMain.on('reminders:update', async (event, data) => {
    try {
        const sql = `UPDATE reminders SET title=?, due_date=?, priority=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [data.title, data.due_date, data.priority, data.notes, data.id]);
        await logActivity('reminder', data.id, 'updated');
        event.reply('reminders:update-res', { success: true });
    } catch (err) {
        event.reply('reminders:update-res', { success: false, error: err.message });
    }
});

ipcMain.on('reminders:markDone', async (event, id) => {
    try {
        await run("UPDATE reminders SET status='done' WHERE id=?", [id]);
        await logActivity('reminder', id, 'done');
        event.reply('reminders:markDone-res', { success: true });
    } catch (err) {
        event.reply('reminders:markDone-res', { success: false, error: err.message });
    }
});

// Incomes
ipcMain.on('incomes:list', async (event) => {
    try {
        const rows = await query("SELECT * FROM incomes ORDER BY expected_date ASC");
        event.reply('incomes:list-res', { success: true, data: rows });
    } catch (err) {
        event.reply('incomes:list-res', { success: false, error: err.message });
    }
});

ipcMain.on('incomes:create', async (event, data) => {
    try {
        const sql = `INSERT INTO incomes (source, amount, expected_date, status, notes) VALUES (?, ?, ?, ?, ?)`;
        const res = await run(sql, [data.source, data.amount, data.expected_date, data.status || 'expected', data.notes]);
        await logActivity('income', res.id, 'created');
        event.reply('incomes:create-res', { success: true, id: res.id });
    } catch (err) {
        event.reply('incomes:create-res', { success: false, error: err.message });
    }
});

ipcMain.on('incomes:update', async (event, data) => {
    try {
        const sql = `UPDATE incomes SET source=?, amount=?, expected_date=?, status=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [data.source, data.amount, data.expected_date, data.status, data.notes, data.id]);
        await logActivity('income', data.id, 'updated');
        event.reply('incomes:update-res', { success: true });
    } catch (err) {
        event.reply('incomes:update-res', { success: false, error: err.message });
    }
});

ipcMain.on('incomes:delete', async (event, id) => {
    try {
        await run("DELETE FROM incomes WHERE id=?", [id]);
        await logActivity('income', id, 'deleted');
        event.reply('incomes:delete-res', { success: true });
    } catch (err) {
        event.reply('incomes:delete-res', { success: false, error: err.message });
    }
});

ipcMain.on('incomes:markReceived', async (event, id) => {
    try {
        const now = new Date().toISOString();
        const sql = `UPDATE incomes SET status='received', received_at=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`;
        await run(sql, [now, id]);
        await logActivity('income', id, 'received');
        event.reply('incomes:markReceived-res', { success: true });
    } catch (err) {
        event.reply('incomes:markReceived-res', { success: false, error: err.message });
    }
});

// Dashboard
ipcMain.on('dashboard:snapshot', async (event) => {
    try {
        const bills = await query("SELECT * FROM bills WHERE status='active' OR installments > 1");
        const subs = await query("SELECT * FROM subscriptions WHERE status='active'");
        const renewals = await query("SELECT * FROM renewals WHERE status='active'");
        const reminders = await query("SELECT * FROM reminders WHERE status='open'");

        // Recurring Stats
        const recurringBills = bills.filter(b => b.installments > 1 || b.cycle !== 'one-time');
        const recurringPayments = await query("SELECT * FROM bill_payments");

        let totalPaidRecurring = 0;
        let totalRemainingRecurring = 0;

        // Map payments to bills for easier processing if needed, but we can also just sum
        recurringPayments.forEach(p => {
            if (p.status === 'paid') totalPaidRecurring += p.amount;
            else totalRemainingRecurring += p.amount;
        });

        const billStats = recurringBills.map(b => {
            const payments = recurringPayments.filter(p => p.bill_id === b.id);
            const paid = payments.filter(p => p.status === 'paid').reduce((sum, p) => sum + p.amount, 0);
            const remaining = payments.filter(p => p.status === 'pending').reduce((sum, p) => sum + p.amount, 0);
            return {
                id: b.id,
                name: b.name,
                paid,
                remaining
            };
        });

        let monthlyBills = 0;
        bills.forEach(b => {
            if (b.status !== 'active') return;
            if (b.cycle === 'monthly') monthlyBills += b.amount;
            else if (b.cycle === 'weekly') monthlyBills += (b.amount * 4);
            else if (b.cycle === 'yearly') monthlyBills += (b.amount / 12);
        });

        let monthlySubs = 0;
        let yearlySubs = 0;
        subs.forEach(s => {
            let mAmount = 0;
            if (s.cycle === 'monthly') mAmount = s.amount;
            else if (s.cycle === 'weekly') mAmount = (s.amount * 4);
            else if (s.cycle === 'yearly') mAmount = (s.amount / 12);

            monthlySubs += mAmount;
            yearlySubs += (mAmount * 12);
        });

        // Next 7 days
        const now = new Date();
        const next7 = new Date();
        next7.setDate(now.getDate() + 7);
        const next7Str = next7.toISOString().split('T')[0];
        const nowStr = now.toISOString().split('T')[0];

        const next7Items = [
            ...bills.filter(b => b.status === 'active' && b.due_date >= nowStr && b.due_date <= next7Str).map(b => ({ ...b, type: 'bill' })),
            ...subs.filter(s => s.next_charge_date >= nowStr && s.next_charge_date <= next7Str).map(s => ({ ...s, type: 'subscription', due_date: s.next_charge_date })),
            ...renewals.filter(r => r.renewal_date >= nowStr && r.renewal_date <= next7Str).map(r => ({ ...r, type: 'renewal', due_date: r.renewal_date })),
            ...reminders.filter(r => r.due_date >= nowStr && r.due_date <= next7Str).map(r => ({ ...r, type: 'reminder' }))
        ].sort((a, b) => a.due_date.localeCompare(b.due_date));

        // Kill List Logic
        const sixtyDaysAgo = new Date();
        sixtyDaysAgo.setDate(now.getDate() - 60);
        const sixtyDaysAgoStr = sixtyDaysAgo.toISOString().split('T')[0];

        const killList = subs.filter(s => {
            const isTrial = (s.notes || '').toLowerCase().includes('trial') || (s.category || '').toLowerCase().includes('trial');
            const needsCancel = (s.notes || '').toLowerCase().includes('cancel');
            const oldAndHefty = s.amount > 0 && s.updated_at < sixtyDaysAgoStr;
            return isTrial || needsCancel || oldAndHefty;
        });

        // Income Stats
        const incomes = await query("SELECT * FROM incomes");
        let expectedIncome = 0;
        let receivedIncome = 0;
        incomes.forEach(inc => {
            if (inc.status === 'received') receivedIncome += inc.amount;
            else expectedIncome += inc.amount;
        });

        event.reply('dashboard:snapshot-res', {
            success: true,
            data: {
                monthlyBills,
                monthlySubs,
                yearlySubs,
                next7Days: next7Items,
                killList,
                recurringStats: {
                    totalPaid: totalPaidRecurring,
                    totalRemaining: totalRemainingRecurring,
                    billStats
                },
                incomeStats: {
                    expected: expectedIncome,
                    received: receivedIncome
                }
            }
        });
    } catch (err) {
        event.reply('dashboard:snapshot-res', { success: false, error: err.message });
    }
});

ipcMain.on('dashboard:stress30', async (event) => {
    try {
        const now = new Date();
        const next30 = new Date();
        next30.setDate(now.getDate() + 30);
        const next30Str = next30.toISOString().split('T')[0];
        const nowStr = now.toISOString().split('T')[0];

        const bills = await query("SELECT * FROM bills WHERE status='active' AND due_date >= ? AND due_date <= ?", [nowStr, next30Str]);
        const subs = await query("SELECT * FROM subscriptions WHERE status='active' AND next_charge_date >= ? AND next_charge_date <= ?", [nowStr, next30Str]);
        const renewals = await query("SELECT * FROM renewals WHERE status='active' AND renewal_date >= ? AND renewal_date <= ?", [nowStr, next30Str]);
        const reminders = await query("SELECT * FROM reminders WHERE status='open' AND due_date >= ? AND due_date <= ?", [nowStr, next30Str]);

        const stressItems = [
            ...bills.map(b => ({ type: 'Bill', name: b.name, amount: b.amount, date: b.due_date, status: b.status })),
            ...subs.map(s => ({ type: 'Subscription', name: s.name, amount: s.amount, date: s.next_charge_date, status: s.status })),
            ...renewals.map(r => ({ type: 'Renewal', name: r.name, amount: r.cost, date: r.renewal_date, status: r.status })),
            ...reminders.map(r => ({ type: 'Reminder', name: r.title, amount: 0, date: r.due_date, status: r.status }))
        ].sort((a, b) => a.date.localeCompare(b.date));

        event.reply('dashboard:stress30-res', { success: true, data: stressItems });
    } catch (err) {
        event.reply('dashboard:stress30-res', { success: false, error: err.message });
    }
});

// Backup/Restore
ipcMain.on('backup:export', async (event) => {
    const { filePath } = await dialog.showSaveDialog({
        title: 'Export Database Backup',
        defaultPath: 'life_ops_os_backup.sqlite',
        filters: [{ name: 'SQLite Database', extensions: ['sqlite'] }]
    });

    if (filePath) {
        try {
            const dbSource = path.join(__dirname, 'database', 'life_ops_os.sqlite');
            fs.copyFileSync(dbSource, filePath);
            event.reply('backup:export-res', { success: true, path: filePath });
        } catch (err) {
            event.reply('backup:export-res', { success: false, error: err.message });
        }
    }
});

ipcMain.on('backup:import', async (event) => {
    const { filePaths } = await dialog.showOpenDialog({
        title: 'Import Database Backup',
        filters: [{ name: 'SQLite Database', extensions: ['sqlite'] }],
        properties: ['openFile']
    });

    if (filePaths && filePaths.length > 0) {
        try {
            const dbDest = path.join(__dirname, 'database', 'life_ops_os.sqlite');
            // Close DB first? SQLite might lock it. For simplicity in this offline app, we might need a restart or just overwrite if not busy.
            // Better way is to close current connection, overwrite, and then notify.
            db.close(() => {
                fs.copyFileSync(filePaths[0], dbDest);
                app.relaunch();
                app.exit();
            });
        } catch (err) {
            event.reply('backup:import-res', { success: false, error: err.message });
        }
    }
});

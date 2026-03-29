// api.js
(function () {
    let electron;
    try {
        electron = require('electron');
    } catch (e) {
        console.error("Failed to require electron. IPC will not work.", e);
    }

    const ipcRenderer = electron ? electron.ipcRenderer : null;

    const api = {
        send: (channel, ...args) => {
            if (!ipcRenderer) {
                console.error(`IPC not available for channel ${channel}`);
                return Promise.resolve({ success: false, error: "IPC not available" });
            }
            return new Promise((resolve) => {
                const replyChannel = `${channel}-res`;
                const listener = (event, res) => {
                    ipcRenderer.removeListener(replyChannel, listener);
                    resolve(res);
                };
                ipcRenderer.on(replyChannel, listener);
                ipcRenderer.send(channel, ...args);
            });
        },

        // Bills
        listBills: () => api.send('bills:list'),
        createBill: (data) => api.send('bills:create', data),
        updateBill: (data) => api.send('bills:update', data),
        deleteBill: (id) => api.send('bills:delete', id),
        markBillPaid: (id) => api.send('bills:markPaid', id),
        getBillPayments: (billId) => api.send('bills:getPayments', billId),
        markPaymentPaid: (paymentId, billId, paymentDate) => api.send('bills:markPaymentPaid', paymentId, billId, paymentDate),

        // Subs
        listSubs: () => api.send('subs:list'),
        createSub: (data) => api.send('subs:create', data),
        updateSub: (data) => api.send('subs:update', data),
        deleteSub: (id) => api.send('subs:delete', id),
        cancelSub: (id) => api.send('subs:cancel', id),

        // Renewals
        listRenewals: () => api.send('renewals:list'),
        createRenewal: (data) => api.send('renewals:create', data),
        markRenewed: (id) => api.send('renewals:markRenewed', id),

        // Reminders
        listReminders: () => api.send('reminders:list'),
        createReminder: (data) => api.send('reminders:create', data),
        updateReminder: (data) => api.send('reminders:update', data),
        markReminderDone: (id) => api.send('reminders:markDone', id),

        // Incomes
        listIncomes: () => api.send('incomes:list'),
        createIncome: (data) => api.send('incomes:create', data),
        updateIncome: (data) => api.send('incomes:update', data),
        deleteIncome: (id) => api.send('incomes:delete', id),
        markIncomeReceived: (id) => api.send('incomes:markReceived', id),

        // Dashboard
        getSnapshot: () => api.send('dashboard:snapshot'),
        getStress30: () => api.send('dashboard:stress30'),

        // Backup
        exportBackup: () => api.send('backup:export'),
        importBackup: () => api.send('backup:import')
    };

    window.api = api;
})();

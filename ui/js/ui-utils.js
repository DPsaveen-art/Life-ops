function showSection(sectionId) {
    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));

    const targetSection = document.getElementById(sectionId);
    const targetNavItem = document.querySelector(`.nav-item[data-section="${sectionId}"]`);

    if (targetSection) targetSection.classList.add('active');
    if (targetNavItem) targetNavItem.classList.add('active');
}

function showFinanceSubSection(subId) {
    const parent = document.getElementById('bills');
    parent.querySelectorAll('.sub-section').forEach(s => s.classList.remove('active'));
    parent.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));

    document.getElementById(`bills-${subId}`).classList.add('active');
    event.currentTarget.classList.add('active');
}

function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    const icon = type === 'success' ? '✅' : (type === 'danger' ? '❌' : 'ℹ️');
    toast.innerHTML = `<span>${icon}</span> ${message}`;

    container.appendChild(toast);
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(100%)';
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function openModal(type, data = null) {
    const modal = document.getElementById('form-modal');
    const overlay = document.getElementById('modal-overlay');
    const title = document.getElementById('modal-title');
    const fields = document.getElementById('form-fields');
    const form = document.getElementById('generic-form');

    fields.innerHTML = '';
    title.innerText = (data ? 'Edit ' : 'Add New ') + type.charAt(0).toUpperCase() + type.slice(1);
    overlay.style.display = 'flex';

    form.dataset.type = type;
    if (data && data.id) {
        form.dataset.id = data.id;
    } else {
        delete form.dataset.id;
    }

    if (type === 'bill') {
        fields.innerHTML = `
            <div class="form-group"><label>Name</label><input type="text" name="name" class="form-control" value="${data?.name || ''}" required></div>
            <div class="form-group"><label>Amount</label><input type="number" step="0.01" name="amount" class="form-control" value="${data?.amount || ''}" required></div>
            <div class="form-group"><label>Cycle</label>
                <select name="cycle" class="form-control">
                    <option value="monthly" ${data?.cycle === 'monthly' ? 'selected' : ''}>Monthly</option>
                    <option value="weekly" ${data?.cycle === 'weekly' ? 'selected' : ''}>Weekly</option>
                    <option value="yearly" ${data?.cycle === 'yearly' ? 'selected' : ''}>Yearly</option>
                    <option value="one-time" ${data?.cycle === 'one-time' ? 'selected' : ''}>One-Time</option>
                </select>
            </div>
            <div class="form-group"><label>Due Date</label><input type="date" name="due_date" class="form-control" value="${data?.due_date || ''}" required></div>
            <div class="form-group"><label>Installments</label><input type="number" name="installments" class="form-control" value="${data?.installments || 1}" min="1"></div>
            <div class="form-group"><label>Category</label><input type="text" name="category" class="form-control" value="${data?.category || ''}"></div>
            <div class="form-group"><label>Notes</label><textarea name="notes" class="form-control">${data?.notes || ''}</textarea></div>
            <div class="form-group"><label><input type="checkbox" name="autopay" ${data?.autopay ? 'checked' : ''}> Autopay Enabled</label></div>
        `;
    } else if (type === 'sub') {
        fields.innerHTML = `
            <div class="form-group"><label>Subscription Name</label><input type="text" name="name" class="form-control" value="${data?.name || ''}" required></div>
            <div class="form-group"><label>Amount</label><input type="number" step="0.01" name="amount" class="form-control" value="${data?.amount || ''}" required></div>
            <div class="form-group"><label>Cycle</label>
                <select name="cycle" class="form-control">
                    <option value="monthly" ${data?.cycle === 'monthly' ? 'selected' : ''}>Monthly</option>
                    <option value="weekly" ${data?.cycle === 'weekly' ? 'selected' : ''}>Weekly</option>
                    <option value="yearly" ${data?.cycle === 'yearly' ? 'selected' : ''}>Yearly</option>
                </select>
            </div>
            <div class="form-group"><label>Next Charge Date</label><input type="date" name="next_charge_date" class="form-control" value="${data?.next_charge_date || ''}" required></div>
            <div class="form-group"><label>Category</label><input type="text" name="category" class="form-control" value="${data?.category || ''}"></div>
            <div class="form-group"><label>Cancel URL</label><input type="text" name="cancel_url" class="form-control" value="${data?.cancel_url || ''}"></div>
            <div class="form-group"><label>Notes</label><textarea name="notes" class="form-control">${data?.notes || ''}</textarea></div>
        `;
    } else if (type === 'renewal') {
        fields.innerHTML = `
            <div class="form-group"><label>Item Name</label><input type="text" name="name" class="form-control" value="${data?.name || ''}" required></div>
            <div class="form-group"><label>Renewal Date</label><input type="date" name="renewal_date" class="form-control" value="${data?.renewal_date || ''}" required></div>
            <div class="form-group"><label>Category (e.g. Passport, Domain)</label><input type="text" name="category" class="form-control" value="${data?.category || ''}"></div>
            <div class="form-group"><label>Renewal Cost</label><input type="number" step="0.01" name="cost" class="form-control" value="${data?.cost || ''}"></div>
            <div class="form-group"><label>Notes</label><textarea name="notes" class="form-control">${data?.notes || ''}</textarea></div>
        `;
    } else if (type === 'reminder') {
        fields.innerHTML = `
            <div class="form-group"><label>Reminder Title</label><input type="text" name="title" class="form-control" value="${data?.title || ''}" required></div>
            <div class="form-group"><label>Due Date</label><input type="date" name="due_date" class="form-control" value="${data?.due_date || ''}" required></div>
            <div class="form-group"><label>Priority</label>
                <select name="priority" class="form-control">
                    <option value="low" ${data?.priority === 'low' ? 'selected' : ''}>Low</option>
                    <option value="medium" ${data?.priority === 'medium' || !data ? 'selected' : ''}>Medium</option>
                    <option value="high" ${data?.priority === 'high' ? 'selected' : ''}>High</option>
                </select>
            </div>
            <div class="form-group"><label>Notes</label><textarea name="notes" class="form-control">${data?.notes || ''}</textarea></div>
        `;
    } else if (type === 'income') {
        fields.innerHTML = `
            <div class="form-group"><label>Source</label><input type="text" name="source" class="form-control" value="${data?.source || ''}" required></div>
            <div class="form-group"><label>Amount</label><input type="number" step="0.01" name="amount" class="form-control" value="${data?.amount || ''}" required></div>
            <div class="form-group"><label>Expected Date</label><input type="date" name="expected_date" class="form-control" value="${data?.expected_date || ''}" required></div>
            <div class="form-group"><label>Status</label>
                <select name="status" class="form-control">
                    <option value="expected" ${data?.status === 'expected' ? 'selected' : ''}>Expected</option>
                    <option value="received" ${data?.status === 'received' ? 'selected' : ''}>Received</option>
                </select>
            </div>
            <div class="form-group"><label>Notes</label><textarea name="notes" class="form-control">${data?.notes || ''}</textarea></div>
        `;
    }
}

function closeModal() {
    document.getElementById('modal-overlay').style.display = 'none';
    const form = document.getElementById('generic-form');
    form.reset();
    delete form.dataset.id;
}

function formatDate(dateStr) {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr);
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatCurrency(amount) {
    return new Intl.NumberFormat('en-LK', { style: 'currency', currency: 'LKR' }).format(amount);
}

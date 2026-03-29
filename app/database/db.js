const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, 'life_ops_os.sqlite');

// Ensure database directory exists
const dbDir = path.dirname(dbPath);
if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
}

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database:', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initializeDatabase();
    }
});

function initializeDatabase() {
    db.serialize(() => {
        // 1) Bills Table
        db.run(`CREATE TABLE IF NOT EXISTS bills (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            cycle TEXT NOT NULL DEFAULT 'monthly',
            due_date TEXT NOT NULL,
            category TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            autopay INTEGER NOT NULL DEFAULT 0,
            installments INTEGER NOT NULL DEFAULT 1,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`, (err) => {
            if (!err) {
                // Check if installments column exists (for backward compatibility if user already has the db)
                db.all("PRAGMA table_info(bills)", (err, columns) => {
                    if (!err) {
                        const hasInstallments = columns.some(c => c.name === 'installments');
                        if (!hasInstallments) {
                            db.run("ALTER TABLE bills ADD COLUMN installments INTEGER NOT NULL DEFAULT 1");
                        }
                    }
                });
            }
        });

        // 2) Bill Payments Table (Installments)
        db.run(`CREATE TABLE IF NOT EXISTS bill_payments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            bill_id INTEGER NOT NULL,
            amount REAL NOT NULL,
            due_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            installment_num INTEGER NOT NULL,
            paid_at TEXT,
            payment_date TEXT, -- The actual date it was paid
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(bill_id) REFERENCES bills(id) ON DELETE CASCADE
        )`, (err) => {
            if (!err) {
                db.all("PRAGMA table_info(bill_payments)", (err, columns) => {
                    if (!err) {
                        const hasPaymentDate = columns.some(c => c.name === 'payment_date');
                        if (!hasPaymentDate) {
                            db.run("ALTER TABLE bill_payments ADD COLUMN payment_date TEXT");
                        }
                    }
                });
            }
        });

        // 3) Incomes Table
        db.run(`CREATE TABLE IF NOT EXISTS incomes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            source TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            expected_date TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'expected',
            notes TEXT DEFAULT '',
            received_at TEXT,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);

        // 4) Subscriptions Table
        db.run(`CREATE TABLE IF NOT EXISTS subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            amount REAL NOT NULL DEFAULT 0,
            cycle TEXT NOT NULL DEFAULT 'monthly',
            next_charge_date TEXT NOT NULL,
            category TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            cancel_url TEXT DEFAULT '',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);

        // 4) Renewals Table
        db.run(`CREATE TABLE IF NOT EXISTS renewals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            renewal_date TEXT NOT NULL,
            category TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            cost REAL NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);

        // 5) Reminders Table
        db.run(`CREATE TABLE IF NOT EXISTS reminders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            due_date TEXT NOT NULL,
            priority TEXT DEFAULT 'medium',
            notes TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'open',
            created_at TEXT DEFAULT CURRENT_TIMESTAMP,
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);

        // 6) Activity Log Table
        db.run(`CREATE TABLE IF NOT EXISTS activity_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_id INTEGER NOT NULL,
            action TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        )`);
    });
}

function logActivity(entity_type, entity_id, action) {
    return new Promise((resolve, reject) => {
        const stmt = db.prepare(`INSERT INTO activity_log (entity_type, entity_id, action) VALUES (?, ?, ?)`);
        stmt.run(entity_type, entity_id, action, function (err) {
            if (err) reject(err);
            else resolve(this.lastID);
        });
        stmt.finalize();
    });
}

module.exports = {
    db,
    logActivity
};

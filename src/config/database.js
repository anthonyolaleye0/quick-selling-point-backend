// backend/src/config/database.js
const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, '../../database.sqlite');
const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        db.run('PRAGMA foreign_keys = ON;', (pragmaErr) => {
            if (pragmaErr) {
                console.error('Error enabling foreign keys', pragmaErr.message);
            } else {
                createTables();
            }
        });
    }
});

function createTables() {
    db.serialize(() => {
        // Categories Table
        db.run(`CREATE TABLE IF NOT EXISTS categories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL
        )`);

        // Products Table
        db.run(`CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            sku TEXT UNIQUE,
            name TEXT NOT NULL,
            category_id INTEGER,
            cost_price REAL,
            retail_price REAL,
            stock_count INTEGER,
            is_vatable INTEGER DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL
        )`, () => {
            db.run(`ALTER TABLE products ADD COLUMN created_at DATETIME DEFAULT CURRENT_TIMESTAMP`, () => {});
        });

        // Users Table (Added for User Administration & RBAC)
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT DEFAULT 'Cashier',
            is_active INTEGER DEFAULT 1,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`, () => {
            // Seed a default Admin user if none exists
            db.get(`SELECT COUNT(*) as count FROM users`, [], (err, row) => {
                if (!err && row && row.count === 0) {
                    const seedQuery = `INSERT INTO users (name, email, password_hash, role, is_active) VALUES (?, ?, ?, ?, ?)`;
                    db.run(seedQuery, ['Store Admin', 'admin@quicksellingpoint.com', 'admin123', 'Admin', 1], (seedErr) => {
                        if (!seedErr) {
                            console.log('✅ Default Admin account seeded: admin@quicksellingpoint.com / admin123');
                        }
                    });
                }
            });
        });

        // Audit Logs Table (Added for Activity Tracking)
        db.run(`CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            action_type TEXT NOT NULL,
            description TEXT NOT NULL,
            ip_address TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )`);

        // Restock History Table
        db.run(`CREATE TABLE IF NOT EXISTS restock_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            product_id INTEGER NOT NULL,
            quantity_added INTEGER NOT NULL,
            cost_price REAL NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
        )`);

        // Customers Table
        db.run(`CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT,
            email TEXT,
            loyalty_points INTEGER DEFAULT 0
        )`);

        // Transactions Table
        db.run(`CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            receipt_no TEXT UNIQUE,
            cashier_id INTEGER,
            customer_id INTEGER,
            subtotal REAL,
            vat_amount REAL,
            discount REAL,
            grand_total REAL,
            payment_method TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
            FOREIGN KEY (cashier_id) REFERENCES users(id) ON DELETE SET NULL
        )`);

        // Transaction Items Table
        db.run(`CREATE TABLE IF NOT EXISTS transaction_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            quantity INTEGER NOT NULL,
            unit_price REAL NOT NULL,
            total_price REAL NOT NULL,
            FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
        )`);

        // Transaction Splits Table
        db.run(`CREATE TABLE IF NOT EXISTS transaction_splits (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            transaction_id INTEGER NOT NULL,
            payment_method TEXT NOT NULL,
            amount REAL NOT NULL,
            FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
        )`);

        // Expenses Table
        db.run(`CREATE TABLE IF NOT EXISTS expenses (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL,
            description TEXT,
            amount REAL NOT NULL,
            expense_date TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);

        // Parked Sales Table
        db.run(`CREATE TABLE IF NOT EXISTS parked_sales (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            reference_note TEXT NOT NULL,
            customer_id INTEGER,
            cart_items TEXT NOT NULL,
            subtotal REAL NOT NULL,
            vat_amount REAL NOT NULL,
            grand_total REAL NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
        )`);

        // Cash Shifts Table
        db.run(`CREATE TABLE IF NOT EXISTS cash_shifts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cashier_id INTEGER NOT NULL,
            cashier_name TEXT NOT NULL,
            opening_float REAL NOT NULL DEFAULT 0.0,
            expected_cash REAL NOT NULL DEFAULT 0.0,
            actual_counted_cash REAL,
            cash_difference REAL DEFAULT 0.0,
            total_cash_sales REAL DEFAULT 0.0,
            total_transfer_sales REAL DEFAULT 0.0,
            total_card_sales REAL DEFAULT 0.0,
            total_cash_drops REAL DEFAULT 0.0,
            status TEXT DEFAULT 'OPEN',
            opened_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            closed_at DATETIME,
            notes TEXT,
            FOREIGN KEY (cashier_id) REFERENCES users(id) ON DELETE RESTRICT
        )`);

        // Shift Audit Logs Table (Added for Shift & Drawer Audit Trail)
        db.run(`CREATE TABLE IF NOT EXISTS shift_audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shift_id INTEGER NOT NULL,
            user_id INTEGER NOT NULL,
            action_type TEXT NOT NULL,
            details TEXT NOT NULL,
            amount REAL DEFAULT 0,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (shift_id) REFERENCES cash_shifts(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
        )`);
    });
}

module.exports = db;
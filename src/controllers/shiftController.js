// backend/src/controllers/shiftController.js
const db = require('../config/database');

// Helper wrapper to query database using Promises for cleaner async/await flow
const dbQuery = {
    get: (sql, params = []) => new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
    }),
    all: (sql, params = []) => new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
    }),
    run: (sql, params = []) => new Promise(function(resolve, reject) {
        db.run(sql, params, function(err) { err ? reject(err) : resolve(this); });
    })
};

// 1. Open a new cash shift & log to both Audit Trails
exports.openShift = async (req, res) => {
    try {
        const { cashier_id = 1, cashier_name = 'Babatola', opening_float = 0.0 } = req.body;

        const activeRow = await dbQuery.get(
            `SELECT id FROM cash_shifts WHERE cashier_id = ? AND status = 'OPEN'`,
            [cashier_id]
        );

        if (activeRow) {
            return res.status(400).json({ error: 'Cashier already has an active open shift.' });
        }

        const openedAt = new Date().toISOString();

        const result = await dbQuery.run(
            `INSERT INTO cash_shifts (cashier_id, cashier_name, opening_float, status, opened_at) VALUES (?, ?, ?, 'OPEN', ?)`,
            [cashier_id, cashier_name, opening_float, openedAt]
        );

        const shiftId = result.lastID;
        const descriptionText = `Shift opened with opening float of ₦${Number(opening_float).toFixed(2)} (Cashier: ${cashier_name})`;

        // Record Audit Log in shift-specific log with exact openedAt timestamp
        await dbQuery.run(
            `INSERT INTO shift_audit_logs (shift_id, user_id, action_type, details, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
            [shiftId, cashier_id, 'OPEN_SHIFT', descriptionText, opening_float, openedAt]
        );

        // Record Audit Log in main global audit_logs table with exact openedAt timestamp
        await dbQuery.run(
            `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`,
            [cashier_id, 'OPEN_SHIFT', descriptionText, req.ip || '127.0.0.1', openedAt]
        );

        res.status(201).json({ message: 'Shift opened successfully', shift_id: shiftId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// 1b. Record Cash Drop / Drawer Payout
exports.logCashDrop = async (req, res) => {
    try {
        const { shift_id, user_id = 1, amount, reason } = req.body;

        if (!shift_id || !amount) {
            return res.status(400).json({ error: 'Shift ID and drop amount are required.' });
        }

        await dbQuery.run(
            `UPDATE cash_shifts SET total_cash_drops = COALESCE(total_cash_drops, 0) + ? WHERE id = ?`,
            [amount, shift_id]
        );

        const dropTime = new Date().toISOString();
        const dropReason = reason || 'Cash drop / drawer payout';
        const descriptionText = `Recorded cash drop of ₦${Number(amount).toFixed(2)} for shift #${shift_id}. Reason: ${dropReason}`;

        // Record in shift-specific log with exact dropTime timestamp
        await dbQuery.run(
            `INSERT INTO shift_audit_logs (shift_id, user_id, action_type, details, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
            [shift_id, user_id, 'CASH_DROP', dropReason, amount, dropTime]
        );

        // Record in main global audit_logs table with exact dropTime timestamp
        await dbQuery.run(
            `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`,
            [user_id, 'CASH_DROP', descriptionText, req.ip || '127.0.0.1', dropTime]
        );

        res.status(200).json({ message: 'Cash drop logged successfully to audit trail.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// 1c. Get Audit Trail for a specific shift
exports.getShiftAuditTrail = async (req, res) => {
    try {
        const { shift_id } = req.params;
        const logs = await dbQuery.all(
            `SELECT sal.*, u.name as user_name 
             FROM shift_audit_logs sal 
             LEFT JOIN users u ON sal.user_id = u.id 
             WHERE sal.shift_id = ? 
             ORDER BY sal.created_at DESC`,
            [shift_id]
        );
        res.json(logs);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// 2. Get active shift status & live X-Report metrics (including split cash legs)
exports.getActiveShift = async (req, res) => {
    try {
        const cashierId = req.params.cashier_id;

        const shift = await dbQuery.get(
            `SELECT * FROM cash_shifts WHERE cashier_id = ? AND status = 'OPEN'`,
            [cashierId]
        );

        if (!shift) return res.json({ active: false });

        const transactions = await dbQuery.all(
            `SELECT id, payment_method, grand_total FROM transactions WHERE cashier_id = ? AND created_at >= ?`,
            [cashierId, shift.opened_at]
        );

        const splitLegs = await dbQuery.all(
            `SELECT ts.transaction_id, ts.payment_method, ts.amount 
             FROM transaction_splits ts
             JOIN transactions t ON ts.transaction_id = t.id
             WHERE t.cashier_id = ? AND t.created_at >= ?`,
            [cashierId, shift.opened_at]
        );

        let cashSales = 0;
        let transferSales = 0;
        let cardSales = 0;
        let splitSalesTotal = 0;

        transactions.forEach(tx => {
            const method = (tx.payment_method || '').toLowerCase();
            if (method === 'split') return;
            if (method.includes('cash')) cashSales += tx.grand_total;
            else if (method.includes('transfer') || method.includes('bank')) transferSales += tx.grand_total;
            else if (method.includes('card') || method.includes('pos')) cardSales += tx.grand_total;
        });

        splitLegs.forEach(split => {
            splitSalesTotal += split.amount;
            const method = (split.payment_method || '').toLowerCase();
            if (method.includes('cash')) {
                cashSales += split.amount;
            } else if (method.includes('transfer') || method.includes('bank')) {
                transferSales += split.amount;
            } else if (method.includes('card') || method.includes('pos')) {
                cardSales += split.amount;
            }
        });

        const expectedCashDrawer = shift.opening_float + cashSales - (shift.total_cash_drops || 0);

        res.json({
            active: true,
            shift_id: shift.id,
            opening_float: shift.opening_float,
            opened_at: shift.opened_at,
            cash_sales: cashSales,
            transfer_sales: transferSales,
            card_sales: cardSales,
            split_sales: splitSalesTotal,
            expected_cash_drawer: expectedCashDrawer
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// 3. Get all shifts history & Z-Reports
exports.getAllShifts = async (req, res) => {
    try {
        const rows = await dbQuery.all(`SELECT * FROM cash_shifts ORDER BY id DESC`, []);
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

// 4. Close shift & generate Z-Report (accounting for cash split legs) and log to Audit Trail
exports.closeShiftZReport = async (req, res) => {
    try {
        const { shift_id, actual_counted_cash, notes } = req.body;

        if (actual_counted_cash === undefined) {
            return res.status(400).json({ error: 'Actual counted cash is required for closing.' });
        }

        const shift = await dbQuery.get(`SELECT * FROM cash_shifts WHERE id = ? AND status = 'OPEN'`, [shift_id]);
        if (!shift) return res.status(404).json({ error: 'Active shift not found.' });

        const transactions = await dbQuery.all(
            `SELECT id, payment_method, grand_total FROM transactions WHERE cashier_id = ? AND created_at >= ?`,
            [shift.cashier_id, shift.opened_at]
        );

        const splitLegs = await dbQuery.all(
            `SELECT ts.transaction_id, ts.payment_method, ts.amount 
             FROM transaction_splits ts
             JOIN transactions t ON ts.transaction_id = t.id
             WHERE t.cashier_id = ? AND t.created_at >= ?`,
            [shift.cashier_id, shift.opened_at]
        );

        let cashSales = 0;
        let transferSales = 0;
        let cardSales = 0;

        transactions.forEach(tx => {
            const method = (tx.payment_method || '').toLowerCase();
            if (method === 'split') return;
            if (method.includes('cash')) cashSales += tx.grand_total;
            else if (method.includes('transfer') || method.includes('bank')) transferSales += tx.grand_total;
            else if (method.includes('card') || method.includes('pos')) cardSales += tx.grand_total;
        });

        splitLegs.forEach(split => {
            const method = (split.payment_method || '').toLowerCase();
            if (method.includes('cash')) cashSales += split.amount;
            else if (method.includes('transfer') || method.includes('bank')) transferSales += split.amount;
            else if (method.includes('card') || method.includes('pos')) cardSales += split.amount;
        });

        const expectedCash = shift.opening_float + cashSales - (shift.total_cash_drops || 0);
        const cashDifference = Number(actual_counted_cash) - expectedCash;
        const closedAt = new Date().toISOString();

        await dbQuery.run(
            `UPDATE cash_shifts SET 
                total_cash_sales = ?, 
                total_transfer_sales = ?, 
                total_card_sales = ?, 
                expected_cash = ?, 
                actual_counted_cash = ?, 
                cash_difference = ?, 
                status = 'CLOSED', 
                closed_at = ?, 
                notes = ? 
             WHERE id = ?`,
            [cashSales, transferSales, cardSales, expectedCash, actual_counted_cash, cashDifference, closedAt, notes || '', shift_id]
        );

        // Record Audit Log for Closing Shift & Variance
        const varianceText = cashDifference !== 0 
            ? `Shift closed with variance of ₦${cashDifference.toFixed(2)}` 
            : `Shift closed balanced perfectly.`;
        
        const descriptionText = `Closed shift #${shift_id}. Counted Cash: ₦${Number(actual_counted_cash).toFixed(2)}. ${varianceText}. Notes: ${notes || 'None'}`;

        // Record in shift-specific log with exact closedAt timestamp
        await dbQuery.run(
            `INSERT INTO shift_audit_logs (shift_id, user_id, action_type, details, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
            [shift_id, shift.cashier_id, 'CLOSE_SHIFT', varianceText, actual_counted_cash, closedAt]
        );

        // Record in main global audit_logs table with exact closedAt timestamp
        await dbQuery.run(
            `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`,
            [shift.cashier_id, 'CLOSE_SHIFT', descriptionText, req.ip || '127.0.0.1', closedAt]
        );

        res.json({
            message: 'Z-Report generated and shift locked successfully.',
            summary: {
                expected_cash: expectedCash,
                actual_counted: Number(actual_counted_cash),
                difference: cashDifference,
                total_sales: cashSales + transferSales + cardSales
            }
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};
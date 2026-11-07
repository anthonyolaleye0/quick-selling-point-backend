const db = require('../config/database');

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

const logAudit = async (userId, actionType, description, ipAddress) => {
    try {
        const timestamp = new Date().toISOString();
        const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`;
        await dbQuery.run(query, [userId || null, actionType, description, ipAddress || '127.0.0.1', timestamp]);
    } catch (err) {
        console.error('Error writing to audit_logs:', err.message);
    }
};

// 1. Get All Sales Report
exports.getAllSales = async (req, res) => {
    try {
        const query = `
            SELECT t.*, u.name as cashier_name, c.name as customer_name 
            FROM transactions t
            LEFT JOIN users u ON t.cashier_id = u.id
            LEFT JOIN customers c ON t.customer_id = c.id
            ORDER BY t.created_at DESC
        `;
        const rows = await dbQuery.all(query, []);
        const userId = req.headers['x-user-id'] || req.user?.id || 1;
        await logAudit(userId, 'VIEW_SALES_REPORT', 'Viewed all sales transaction records', req.ip);
        res.json(rows);
    } catch (err) {
        console.error('getAllSales error:', err.message);
        res.status(500).json({ error: err.message });
    }
};

// 2. Get Transaction Receipt Details
exports.getTransactionReceipt = async (req, res) => {
    try {
        const { id } = req.params;
        const isNumeric = /^\d+$/.test(id);
        const query = isNumeric 
            ? `SELECT t.*, u.name as cashier_name, c.name as customer_name FROM transactions t LEFT JOIN users u ON t.cashier_id = u.id LEFT JOIN customers c ON t.customer_id = c.id WHERE t.id = ?`
            : `SELECT t.*, u.name as cashier_name, c.name as customer_name FROM transactions t LEFT JOIN users u ON t.cashier_id = u.id LEFT JOIN customers c ON t.customer_id = c.id WHERE t.receipt_no = ?`;

        const transaction = await dbQuery.get(query, [id]);
        if (!transaction) return res.status(404).json({ error: 'Transaction not found' });

        const items = await dbQuery.all(`
            SELECT ti.*, p.name as product_name, p.sku 
            FROM transaction_items ti 
            JOIN products p ON ti.product_id = p.id 
            WHERE ti.transaction_id = ?
        `, [transaction.id]);

        const userId = req.headers['x-user-id'] || req.user?.id || 1;
        await logAudit(userId, 'VIEW_RECEIPT', `Viewed/Reprinted receipt: ${transaction.receipt_no || transaction.id}`, req.ip);

        res.json({ ...transaction, items });
    } catch (err) {
        console.error('getTransactionReceipt error:', err.message);
        res.status(500).json({ error: err.message });
    }
};

// 3. Get Business Analysis Report (P&L, Top Products, OpEx, VAT metrics)
exports.getBusinessAnalysisReport = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const start = startDate ? `${startDate} 00:00:00` : '1970-01-01 00:00:00';
        const end = endDate ? `${endDate} 23:59:59` : '2999-12-31 23:59:59';

        // Revenue
        let revenue = 0;
        try {
            const revSummary = await dbQuery.get(`
                SELECT COALESCE(SUM(ti.total_price), 0) as revenue
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                WHERE t.created_at BETWEEN ? AND ?
            `, [start, end]);
            revenue = revSummary?.revenue || 0;
        } catch (e) {
            revenue = 0;
        }

        if (revenue === 0) {
            try {
                const transSummary = await dbQuery.get(`
                    SELECT COALESCE(SUM(grand_total), 0) as revenue FROM transactions WHERE created_at BETWEEN ? AND ?
                `, [start, end]);
                revenue = transSummary?.revenue || 0;
            } catch (e) {}
        }

        // Output VAT & Vatable Sales
        let totalOutputVat = 0;
        let totalTaxableSales = 0;
        try {
            const vatSummary = await dbQuery.get(`
                SELECT COALESCE(SUM(ti.total_price), 0) as vatable_revenue
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE t.created_at BETWEEN ? AND ? AND COALESCE(p.is_vatable, 1) = 1
            `, [start, end]);
            totalTaxableSales = vatSummary?.vatable_revenue || 0;
            totalOutputVat = totalTaxableSales * (7.5 / 107.5);
        } catch (e) {
            totalOutputVat = 0;
            totalTaxableSales = 0;
        }

        // Cost of Sales (COGS)
        let costOfSales = 0;
        try {
            const cogsSummary = await dbQuery.get(`
                SELECT COALESCE(SUM(ti.quantity * COALESCE(p.cost_price, 0)), 0) as cost_of_sales
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE t.created_at BETWEEN ? AND ?
            `, [start, end]);
            costOfSales = cogsSummary?.cost_of_sales || 0;
        } catch (e) {
            costOfSales = 0;
        }

        // Total OpEx & Expense Breakdown
        let totalOpex = 0;
        let expenseBreakdown = [];
        try {
            const opexSummary = await dbQuery.get(`
                SELECT COALESCE(SUM(amount), 0) as total_opex
                FROM expenses
                WHERE expense_date BETWEEN ? AND ?
            `, [startDate || '1970-01-01', endDate || '2999-12-31']);
            totalOpex = opexSummary?.total_opex || 0;

            expenseBreakdown = await dbQuery.all(`
                SELECT expense_date, category, description, amount
                FROM expenses
                WHERE expense_date BETWEEN ? AND ?
                ORDER BY expense_date DESC
            `, [startDate || '1970-01-01', endDate || '2999-12-31']);
        } catch (e) {
            totalOpex = 0;
            expenseBreakdown = [];
        }

        // Top 5 Products
        let topProducts = [];
        try {
            topProducts = await dbQuery.all(`
                SELECT p.name, SUM(ti.quantity) as units_sold, SUM(ti.total_price) as revenue
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE t.created_at BETWEEN ? AND ?
                GROUP BY p.id
                ORDER BY revenue DESC
                LIMIT 5
            `, [start, end]);
        } catch (e) {
            topProducts = [];
        }

        // Vatable Cost & Input VAT on Vatable Goods Sold
        let totalVatableCost = 0;
        try {
            const vatableCostSummary = await dbQuery.get(`
                SELECT COALESCE(SUM(ti.quantity * COALESCE(p.cost_price, 0)), 0) as total_vatable_cost
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE t.created_at BETWEEN ? AND ? AND COALESCE(p.is_vatable, 1) = 1
            `, [start, end]);
            totalVatableCost = vatableCostSummary?.total_vatable_cost || 0;
        } catch (e) {
            totalVatableCost = 0;
        }

        const grossProfit = revenue - costOfSales;
        const netProfit = grossProfit - totalOpex;
        const inputVatOnGoodsSold = totalVatableCost * (7.5 / 107.5); // Input VAT matched to vatable cost base

        const userId = req.headers['x-user-id'] || req.user?.id || 1;
        await logAudit(userId, 'VIEW_BUSINESS_ANALYSIS', `Generated business analysis report from ${startDate} to ${endDate}`, req.ip);

        res.json({
            revenue,
            cost_of_sales: costOfSales,
            gross_profit: grossProfit,
            total_opex: totalOpex,
            net_profit: netProfit,
            total_output_vat: totalOutputVat,
            total_vatable_cost: totalVatableCost,
            input_vat_on_goods_sold: inputVatOnGoodsSold,
            top_products: topProducts,
            expense_breakdown: expenseBreakdown
        });
    } catch (err) {
        console.error('getBusinessAnalysisReport CRITICAL error:', err.message);
        res.status(500).json({ error: err.message });
    }
};

// 4. Get VAT Schedule Report for CSV Export (Includes Cost & Input VAT on Vatable + Non-Vatable Schedule)
exports.getVatScheduleReport = async (req, res) => {
    try {
        const { startDate, endDate } = req.query;
        const start = startDate ? `${startDate} 00:00:00` : '1970-01-01 00:00:00';
        const end = endDate ? `${endDate} 23:59:59` : '2999-12-31 23:59:59';

        // Vatable Entries with Cost Price and Input VAT calculated per transaction
        const vatableEntries = await dbQuery.all(`
            SELECT t.id, t.receipt_no, t.created_at as transaction_date, c.name as customer_name,
                   COALESCE(SUM(CASE WHEN COALESCE(p.is_vatable, 1) = 1 THEN ti.total_price ELSE 0 END), 0) as vatable_amount,
                   COALESCE(SUM(CASE WHEN COALESCE(p.is_vatable, 1) = 1 THEN ti.total_price * 7.5 / 107.5 ELSE 0 END), 0) as vat_amount,
                   COALESCE(SUM(CASE WHEN COALESCE(p.is_vatable, 1) = 1 THEN ti.quantity * COALESCE(p.cost_price, 0) ELSE 0 END), 0) as vatable_cost,
                   COALESCE(SUM(CASE WHEN COALESCE(p.is_vatable, 1) = 1 THEN (ti.quantity * COALESCE(p.cost_price, 0)) * 7.5 / 107.5 ELSE 0 END), 0) as input_vat_amount,
                   t.grand_total as gross_amount
            FROM transactions t
            LEFT JOIN customers c ON t.customer_id = c.id
            JOIN transaction_items ti ON ti.transaction_id = t.id
            JOIN products p ON ti.product_id = p.id
            WHERE t.created_at BETWEEN ? AND ?
            GROUP BY t.id
            HAVING vatable_amount > 0
        `, [start, end]).catch(() => []);

        // Non-Vatable Entries Schedule
        const nonVatableEntries = await dbQuery.all(`
            SELECT t.id, t.receipt_no, t.created_at as transaction_date, c.name as customer_name,
                   COALESCE(SUM(ti.total_price), t.grand_total) as non_vatable_amount,
                   COALESCE(SUM(ti.quantity * COALESCE(p.cost_price, 0)), 0) as non_vatable_cost,
                   t.grand_total as gross_amount
            FROM transactions t
            LEFT JOIN customers c ON t.customer_id = c.id
            LEFT JOIN transaction_items ti ON ti.transaction_id = t.id
            LEFT JOIN products p ON ti.product_id = p.id
            WHERE t.created_at BETWEEN ? AND ? 
            AND t.id NOT IN (
                SELECT DISTINCT ti_sub.transaction_id 
                FROM transaction_items ti_sub 
                JOIN products p_sub ON ti_sub.product_id = p_sub.id 
                WHERE COALESCE(p_sub.is_vatable, 1) = 1
            )
            GROUP BY t.id
        `, [start, end]).catch(() => []);

        const vatableSummary = await dbQuery.get(`
            SELECT 
                COALESCE(SUM(ti.total_price), 0) as total_taxable_sales,
                COALESCE(SUM(ti.total_price * 7.5 / 107.5), 0) as total_output_vat
            FROM transaction_items ti
            JOIN transactions t ON ti.transaction_id = t.id
            JOIN products p ON ti.product_id = p.id
            WHERE t.created_at BETWEEN ? AND ? AND COALESCE(p.is_vatable, 1) = 1
        `, [start, end]).catch(() => ({ total_taxable_sales: 0, total_output_vat: 0 }));

        let totalVatableCost = 0;
        try {
            const vatableCost = await dbQuery.get(`
                SELECT COALESCE(SUM(ti.quantity * COALESCE(p.cost_price, 0)), 0) as total_vatable_cost
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE t.created_at BETWEEN ? AND ? AND COALESCE(p.is_vatable, 1) = 1
            `, [start, end]);
            totalVatableCost = vatableCost?.total_vatable_cost || 0;
        } catch (e) {
            totalVatableCost = 0;
        }

        const totalInputVat = totalVatableCost * (7.5 / 107.5);

        const totalGrossSummary = await dbQuery.get(`
            SELECT COALESCE(SUM(grand_total), 0) as total_gross FROM transactions WHERE created_at BETWEEN ? AND ?
        `, [start, end]).catch(() => ({ total_gross: 0 }));

        res.json({
            vatable_entries: vatableEntries,
            non_vatable_entries: nonVatableEntries,
            total_taxable_sales: vatableSummary.total_taxable_sales,
            total_output_vat: vatableSummary.total_output_vat,
            total_vatable_cost: totalVatableCost,
            total_input_vat: totalInputVat,
            total_gross: totalGrossSummary.total_gross
        });
    } catch (err) {
        console.error('getVatScheduleReport error:', err.message);
        res.status(500).json({ error: err.message });
    }
};
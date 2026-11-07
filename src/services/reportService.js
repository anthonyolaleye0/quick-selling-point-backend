// backend/src/services/reportService.js
const db = require('../config/database');

const reportService = {
    getAllSales: () => {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT t.id, t.receipt_no, t.customer_id, c.name as customer_name, t.grand_total, t.payment_method, t.created_at 
                FROM transactions t 
                LEFT JOIN customers c ON t.customer_id = c.id 
                ORDER BY t.id DESC
            `;
            db.all(query, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    getTransactionReceipt: (transactionId) => {
        return new Promise((resolve, reject) => {
            const txQuery = `
                SELECT t.*, c.name as customer_name, c.phone as customer_phone 
                FROM transactions t 
                LEFT JOIN customers c ON t.customer_id = c.id 
                WHERE t.id = ? OR t.receipt_no = ?
            `;
            
            db.get(txQuery, [transactionId, transactionId], (err, transaction) => {
                if (err) return reject(err);
                if (!transaction) return reject(new Error('Transaction not found.'));

                const itemsQuery = `
                    SELECT ti.*, p.name as product_name, p.sku 
                    FROM transaction_items ti 
                    JOIN products p ON ti.product_id = p.id 
                    WHERE ti.transaction_id = ?
                `;
                
                db.all(itemsQuery, [transaction.id], (err, items) => {
                    if (err) return reject(err);

                    const splitsQuery = `
                        SELECT payment_method as method, amount 
                        FROM transaction_splits 
                        WHERE transaction_id = ?
                    `;

                    db.all(splitsQuery, [transaction.id], (err, splitDetails) => {
                        if (err) return reject(err);

                        resolve({
                            ...transaction,
                            receiptNo: transaction.receipt_no,
                            items: items || [],
                            split_details: splitDetails || []
                        });
                    });
                });
            });
        });
    },

    getBusinessAnalysisReport: (startDate, endDate) => {
        return new Promise((resolve, reject) => {
            const revenueQuery = `
                SELECT COALESCE(SUM(grand_total), 0) AS total_revenue 
                FROM transactions 
                WHERE date(created_at) BETWEEN ? AND ?
            `;

            const cogsQuery = `
                SELECT COALESCE(SUM(ti.quantity * COALESCE(p.cost_price, 0)), 0) AS total_cost_of_sales 
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE date(t.created_at) BETWEEN ? AND ?
            `;

            const opexQuery = `
                SELECT COALESCE(SUM(amount), 0) AS total_opex 
                FROM expenses 
                WHERE date(expense_date) BETWEEN ? AND ?
            `;

            const topProductsQuery = `
                SELECT 
                    p.id, 
                    p.name, 
                    SUM(ti.quantity) AS units_sold, 
                    SUM(ti.quantity * ti.unit_price) AS revenue
                FROM transaction_items ti
                JOIN transactions t ON ti.transaction_id = t.id
                JOIN products p ON ti.product_id = p.id
                WHERE date(t.created_at) BETWEEN ? AND ?
                GROUP BY p.id, p.name
                ORDER BY revenue DESC
                LIMIT 5
            `;

            const expenseListQuery = `
                SELECT expense_date, category, description, amount 
                FROM expenses 
                WHERE date(expense_date) BETWEEN ? AND ? 
                ORDER BY expense_date DESC
            `;

            const txQuery = `
                SELECT t.id, t.grand_total, t.created_at 
                FROM transactions t 
                WHERE date(t.created_at) BETWEEN ? AND ?
            `;

            db.get(revenueQuery, [startDate, endDate], (err, revRow) => {
                if (err) return reject(err);
                const revenue = revRow ? revRow.total_revenue : 0;

                db.get(cogsQuery, [startDate, endDate], (err, cogsRow) => {
                    if (err) return reject(err);
                    const costOfSales = cogsRow ? cogsRow.total_cost_of_sales : 0;
                    const grossProfit = revenue - costOfSales;

                    db.get(opexQuery, [startDate, endDate], (err, opexRow) => {
                        if (err) return reject(err);
                        const totalOpex = opexRow ? opexRow.total_opex : 0;
                        const netProfit = grossProfit - totalOpex;

                        db.all(txQuery, [startDate, endDate], (err, txRows) => {
                            if (err) return reject(err);

                            const txIds = txRows.map(r => r.id);
                            if (txIds.length === 0) {
                                return resolve({
                                    period: { startDate, endDate },
                                    revenue,
                                    cost_of_sales: costOfSales,
                                    gross_profit: grossProfit,
                                    total_opex: totalOpex,
                                    net_profit: netProfit,
                                    total_vatable_cost: 0,
                                    input_vat_on_goods_sold: 0,
                                    total_output_vat: 0,
                                    top_products: [],
                                    expense_breakdown: []
                                });
                            }

                            const placeholders = txIds.map(() => '?').join(',');
                            const itemsCheckQuery = `
                                SELECT ti.transaction_id, ti.quantity, COALESCE(p.cost_price, 0) as cost_price, 
                                       COALESCE(p.is_vatable, 1) as is_vatable, ti.unit_price
                                FROM transaction_items ti
                                JOIN products p ON ti.product_id = p.id
                                WHERE ti.transaction_id IN (${placeholders})
                            `;

                            db.all(itemsCheckQuery, txIds, (err, allItems) => {
                                if (err) return reject(err);

                                const itemsByTx = {};
                                allItems.forEach(item => {
                                    if (!itemsByTx[item.transaction_id]) itemsByTx[item.transaction_id] = [];
                                    itemsByTx[item.transaction_id].push(item);
                                });

                                let totalOutputVat = 0;
                                let vatableCogs = 0;

                                txRows.forEach(tx => {
                                    const txItems = itemsByTx[tx.id] || [];
                                    const hasVatableItems = txItems.some(i => i.is_vatable === 1 || i.is_vatable === true);
                                    
                                    if (hasVatableItems) {
                                        const gross = tx.grand_total || 0;
                                        const vatableAmount = gross / 1.075;
                                        const vatCharge = gross - vatableAmount;
                                        totalOutputVat += vatCharge;
                                    }

                                    // Accumulate cost price specifically for VATable items sold
                                    txItems.forEach(i => {
                                        if (i.is_vatable === 1 || i.is_vatable === true) {
                                            vatableCogs += (i.quantity * i.cost_price);
                                        }
                                    });
                                });

                                // Input VAT on Goods Sold = 7.5% of the Cost Price of VATable Items sold
                                const inputVatOnGoodsSold = vatableCogs * 0.075;

                                db.all(topProductsQuery, [startDate, endDate], (err, topProducts) => {
                                    if (err) return reject(err);

                                    db.all(expenseListQuery, [startDate, endDate], (err, expenseBreakdown) => {
                                        if (err) return reject(err);

                                        resolve({
                                            period: { startDate, endDate },
                                            revenue,
                                            cost_of_sales: costOfSales,
                                            gross_profit: grossProfit,
                                            total_opex: totalOpex,
                                            net_profit: netProfit,
                                            total_vatable_cost: Number(vatableCogs.toFixed(2)),
                                            input_vat_on_goods_sold: Number(inputVatOnGoodsSold.toFixed(2)),
                                            total_output_vat: Number(totalOutputVat.toFixed(2)),
                                            top_products: topProducts || [],
                                            expense_breakdown: expenseBreakdown || []
                                        });
                                    });
                                });
                            });
                        });
                    });
                });
            });
        });
    },

    getVatSchedule: (startDate, endDate) => {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT t.id, t.receipt_no, t.grand_total, t.created_at, c.name as customer_name
                FROM transactions t
                LEFT JOIN customers c ON t.customer_id = c.id
                WHERE date(t.created_at) BETWEEN ? AND ?
                ORDER BY t.created_at DESC
            `;

            db.all(query, [startDate, endDate], (err, rows) => {
                if (err) return reject(err);

                if (rows.length === 0) {
                    return resolve({
                        period: { startDate, endDate },
                        total_taxable_sales: 0,
                        total_non_vatable_sales: 0,
                        total_output_vat: 0,
                        total_vatable_cost: 0,
                        total_input_vat: 0,
                        total_gross: 0,
                        vatable_entries: [],
                        non_vatable_entries: [],
                        transactions: []
                    });
                }

                const txIds = rows.map(r => r.id);
                const placeholders = txIds.map(() => '?').join(',');
                const itemsQuery = `
                    SELECT ti.transaction_id, ti.quantity, COALESCE(p.cost_price, 0) as cost_price, 
                           COALESCE(p.is_vatable, 1) as is_vatable, (ti.quantity * ti.unit_price) as line_total
                    FROM transaction_items ti
                    JOIN products p ON ti.product_id = p.id
                    WHERE ti.transaction_id IN (${placeholders})
                `;

                db.all(itemsQuery, txIds, (err, allItems) => {
                    if (err) return reject(err);

                    const itemsByTx = {};
                    allItems.forEach(item => {
                        if (!itemsByTx[item.transaction_id]) itemsByTx[item.transaction_id] = [];
                        itemsByTx[item.transaction_id].push(item);
                    });

                    const vatableEntries = [];
                    const nonVatableEntries = [];

                    rows.forEach(row => {
                        const txItems = itemsByTx[row.id] || [];
                        const hasVatable = txItems.some(i => i.is_vatable === 1 || i.is_vatable === true);
                        const gross = row.grand_total || 0;
                        const formattedDate = row.created_at?.split('T')[0] || row.created_at;
                        const customerName = row.customer_name || 'Walk-in Customer';

                        // Calculate total purchase/cost price of vatable items in this transaction
                        let txVatableCost = 0;
                        txItems.forEach(i => {
                            if (i.is_vatable === 1 || i.is_vatable === true) {
                                txVatableCost += (i.quantity * i.cost_price);
                            }
                        });
                        const txInputVat = txVatableCost * 0.075;

                        if (hasVatable) {
                            const vatableAmount = gross / 1.075;
                            const vatCharge = gross - vatableAmount;
                            vatableEntries.push({
                                ...row,
                                transaction_date: formattedDate,
                                customer_name: customerName,
                                vatable_amount: Number(vatableAmount.toFixed(2)),
                                vat_amount: Number(vatCharge.toFixed(2)),
                                vatable_cost: Number(txVatableCost.toFixed(2)),
                                input_vat_amount: Number(txInputVat.toFixed(2)),
                                gross_amount: Number(gross.toFixed(2))
                            });
                        } else {
                            nonVatableEntries.push({
                                ...row,
                                transaction_date: formattedDate,
                                customer_name: customerName,
                                non_vatable_amount: Number(gross.toFixed(2)),
                                gross_amount: Number(gross.toFixed(2))
                            });
                        }
                    });

                    const totalVatable = vatableEntries.reduce((sum, r) => sum + r.vatable_amount, 0);
                    const totalOutputVat = vatableEntries.reduce((sum, r) => sum + r.vat_amount, 0);
                    const totalVatableCost = vatableEntries.reduce((sum, r) => sum + r.vatable_cost, 0);
                    const totalInputVat = vatableEntries.reduce((sum, r) => sum + r.input_vat_amount, 0);
                    const totalNonVatable = nonVatableEntries.reduce((sum, r) => sum + r.non_vatable_amount, 0);
                    const totalGross = rows.reduce((sum, r) => sum + (r.grand_total || 0), 0);

                    resolve({
                        period: { startDate, endDate },
                        total_taxable_sales: Number(totalVatable.toFixed(2)),
                        total_non_vatable_sales: Number(totalNonVatable.toFixed(2)),
                        total_output_vat: Number(totalOutputVat.toFixed(2)),
                        total_vatable_cost: Number(totalVatableCost.toFixed(2)),
                        total_input_vat: Number(totalInputVat.toFixed(2)),
                        total_gross: Number(totalGross.toFixed(2)),
                        vatable_entries: vatableEntries,
                        non_vatable_entries: nonVatableEntries,
                        transactions: vatableEntries
                    });
                });
            });
        });
    }
};

module.exports = reportService;
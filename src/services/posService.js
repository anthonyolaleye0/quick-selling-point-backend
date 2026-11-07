// backend/src/services/posService.js
const db = require('../config/database');

const posService = {
    getAllAvailableProducts: () => {
        return new Promise((resolve, reject) => {
            db.all(`SELECT * FROM products WHERE stock_count > 0`, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    getAllProducts: () => {
        return new Promise((resolve, reject) => {
            db.all(`SELECT * FROM products`, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    completeCheckout: (checkoutData) => {
        const { 
            cashier_id, 
            customer_id, 
            items, 
            subtotal, 
            vat_amount, 
            discount, 
            points_redeemed, 
            grand_total, 
            payment_method,
            receipt_no,
            split_details,
            splitDetails 
        } = checkoutData;

        const finalReceiptNo = receipt_no || `REC-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
        const effectiveSplits = split_details || splitDetails;

        if (payment_method === 'Split' && Array.isArray(effectiveSplits)) {
            const totalSplitAmount = effectiveSplits.reduce((sum, item) => sum + Number(item.amount || 0), 0);
            if (Math.abs(totalSplitAmount - grand_total) > 0.01) {
                return Promise.reject(new Error('Split payment total does not match grand total.'));
            }
        }

        return new Promise((resolve, reject) => {
            db.serialize(() => {
                db.get(`SELECT id FROM transactions WHERE receipt_no = ?`, [finalReceiptNo], (checkErr, existingTx) => {
                    if (checkErr) return reject(checkErr);
                    
                    if (existingTx) {
                        return resolve({ transactionId: existingTx.id, receiptNo: finalReceiptNo });
                    }

                    const txQuery = `
                        INSERT INTO transactions (receipt_no, cashier_id, customer_id, subtotal, vat_amount, discount, grand_total, payment_method) 
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    `;
                    
                    db.run(
                        txQuery, 
                        [finalReceiptNo, cashier_id || 1, customer_id || null, subtotal, vat_amount, discount || 0, grand_total, payment_method], 
                        function(err) {
                            if (err && err.message.includes('SQLITE_CONSTRAINT')) {
                                db.get(`SELECT id FROM transactions WHERE receipt_no = ?`, [finalReceiptNo], (retryErr, retryTx) => {
                                    if (retryErr || !retryTx) return reject(err);
                                    return resolve({ transactionId: retryTx.id, receiptNo: finalReceiptNo });
                                });
                                return;
                            }
                            if (err) return reject(err);

                            const transactionId = this.lastID;
                            let completedUpdates = 0;
                            let itemsProcessed = 0;
                            let stockError = false;
                            let itemError = false;

                            if (payment_method === 'Split' && Array.isArray(effectiveSplits)) {
                                const stmtSplit = db.prepare(`INSERT INTO transaction_splits (transaction_id, payment_method, amount) VALUES (?, ?, ?)`);
                                effectiveSplits.forEach(split => {
                                    if (Number(split.amount) > 0) {
                                        stmtSplit.run(transactionId, split.method || split.payment_method, Number(split.amount));
                                    }
                                });
                                stmtSplit.finalize();
                            }

                            const processLoyaltyUpdates = () => {
                                if (!customer_id) {
                                    return resolve({ transactionId, receiptNo: finalReceiptNo });
                                }

                                const earnedPoints = Math.floor(grand_total / 1000);
                                const redeemedPts = Number(points_redeemed) || 0;

                                db.run(
                                    `UPDATE customers SET loyalty_points = COALESCE(loyalty_points, 0) - ? + ? WHERE id = ?`, 
                                    [redeemedPts, earnedPoints, customer_id], 
                                    (loyaltyErr) => {
                                        if (loyaltyErr) {
                                            console.error('Error updating loyalty points:', loyaltyErr);
                                        }
                                        resolve({ transactionId, receiptNo: finalReceiptNo });
                                    }
                                );
                            };

                            const updateStockForProduct = (item, productId) => {
                                db.run(`UPDATE products SET stock_count = stock_count - ? WHERE id = ?`, [item.quantity || 1, productId], (updateErr) => {
                                    if (updateErr) stockError = true;
                                    completedUpdates++;

                                    if (completedUpdates === items.length && stockError) {
                                        return reject(new Error('Failed to update product stock levels.'));
                                    }
                                });
                            };

                            items.forEach(item => {
                                let productId = item.id || item.product_id || item.productId || item._id;
                                if (!productId && item.sku) {
                                    db.get(`SELECT id FROM products WHERE sku = ?`, [item.sku], (skuErr, prodRow) => {
                                        if (!skuErr && prodRow) {
                                            updateStockForProduct(item, prodRow.id);
                                        } else {
                                            completedUpdates++;
                                        }
                                    });
                                } else if (productId) {
                                    updateStockForProduct(item, productId);
                                } else {
                                    completedUpdates++;
                                }
                            });

                            items.forEach(item => {
                                const resolveAndInsert = (productId) => {
                                    if (!productId) {
                                        console.error('Missing product ID and SKU for item payload:', item);
                                        itemError = true;
                                        itemsProcessed++;
                                        checkCompletion();
                                        return;
                                    }

                                    const itemQuery = `
                                        INSERT INTO transaction_items (transaction_id, product_id, quantity, unit_price, total_price)
                                        VALUES (?, ?, ?, ?, ?)
                                    `;
                                    const unitPrice = item.retail_price || item.price || item.unit_price || 0;
                                    const itemTotal = (item.quantity || 1) * unitPrice;

                                    db.run(itemQuery, [transactionId, productId, item.quantity || 1, unitPrice, itemTotal], (insErr) => {
                                        if (insErr) {
                                            console.error('Line item insert error:', insErr.message);
                                            itemError = true;
                                        }
                                        itemsProcessed++;
                                        checkCompletion();
                                    });
                                };

                                const checkCompletion = () => {
                                    if (itemsProcessed === items.length) {
                                        if (itemError) {
                                            return reject(new Error('Failed to save transaction line items.'));
                                        }
                                        processLoyaltyUpdates();
                                    }
                                };

                                let productId = item.id || item.product_id || item.productId || item._id;

                                if (!productId && item.sku) {
                                    db.get(`SELECT id FROM products WHERE sku = ?`, [item.sku], (skuErr, prodRow) => {
                                        if (skuErr || !prodRow) {
                                            console.error(`Failed to find product by SKU: ${item.sku}`);
                                            itemError = true;
                                            itemsProcessed++;
                                            checkCompletion();
                                            return;
                                        }
                                        resolveAndInsert(prodRow.id);
                                    });
                                } else {
                                    resolveAndInsert(productId);
                                }
                            });
                        }
                    );
                });
            });
        });
    },

    getTransactionReceipt: (transactionId) => {
        return new Promise((resolve, reject) => {
            const txQuery = `
                SELECT T1.*, T2.name as customer_name 
                FROM transactions T1 
                LEFT JOIN customers T2 ON T1.customer_id = T2.id 
                WHERE T1.id = ?
            `;
            
            db.get(txQuery, [transactionId], (err, transaction) => {
                if (err) return reject(err);
                if (!transaction) return reject(new Error('Transaction not found.'));

                const itemsQuery = `
                    SELECT I.quantity, I.unit_price, I.total_price, P.name, P.sku 
                    FROM transaction_items I
                    JOIN products P ON I.product_id = P.id
                    WHERE I.transaction_id = ?
                `;

                db.all(itemsQuery, [transaction.id], (itemErr, items) => {
                    if (itemErr) return reject(itemErr);

                    const splitsQuery = `SELECT payment_method, amount FROM transaction_splits WHERE transaction_id = ?`;
                    db.all(splitsQuery, [transaction.id], (splitErr, splits) => {
                        if (splitErr) return reject(splitErr);

                        const formattedSplits = splits.map(s => ({ 
                            method: s.payment_method, 
                            amount: s.amount 
                        }));

                        let splitNarration = transaction.payment_method;
                        if ((transaction.payment_method || '').toLowerCase() === 'split' && formattedSplits.length > 0) {
                            splitNarration = formattedSplits
                                .map(s => `${s.method}: ₦${Number(s.amount).toLocaleString()}`)
                                .join(' | ');
                        }

                        resolve({
                            receiptNo: transaction.receipt_no || `REC-${transaction.id}`,
                            date: transaction.created_at,
                            cashierId: transaction.cashier_id,
                            customerName: transaction.customer_name || 'Walk-in Customer',
                            paymentMethod: transaction.payment_method,
                            splitDetails: formattedSplits,
                            splitNarration: splitNarration,
                            subtotal: transaction.subtotal,
                            vatAmount: transaction.vat_amount,
                            discount: transaction.discount,
                            grandTotal: transaction.grand_total,
                            items: items.map(i => ({
                                name: i.name,
                                sku: i.sku,
                                quantity: i.quantity,
                                retail_price: i.unit_price,
                                total_price: i.total_price
                            }))
                        });
                    });
                });
            });
        });
    },

    redeemCustomerPoints: (customer_id, points_to_redeem) => {
        return new Promise((resolve, reject) => {
            const monetaryValue = points_to_redeem * 10;

            db.get(`SELECT loyalty_points FROM customers WHERE id = ?`, [customer_id], (err, row) => {
                if (err) return reject(err);
                if (!row || row.loyalty_points < points_to_redeem) {
                    return reject(new Error('Insufficient loyalty points balance.'));
                }

                db.run(
                    `UPDATE customers SET loyalty_points = loyalty_points - ? WHERE id = ?`,
                    [points_to_redeem, customer_id],
                    (updateErr) => {
                        if (updateErr) return reject(updateErr);
                        resolve({ monetaryValue, points_to_redeem });
                    }
                );
            });
        });
    }
};

module.exports = posService;
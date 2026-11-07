// backend/src/services/inventoryService.js
const db = require('../config/database');

const inventoryService = {
    getAllProducts: () => {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT p.*, c.name AS category 
                FROM products p 
                LEFT JOIN categories c ON p.category_id = c.id 
                ORDER BY p.id DESC
            `;
            db.all(query, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    getAllCategories: () => {
        return new Promise((resolve, reject) => {
            db.all(`SELECT * FROM categories`, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    createCategory: (name) => {
        return new Promise((resolve, reject) => {
            db.run(`INSERT INTO categories (name) VALUES (?)`, [name], function(err) {
                if (err) return reject(new Error('Category already exists or invalid.'));
                resolve(this.lastID);
            });
        });
    },

    updateCategory: (id, name) => {
        return new Promise((resolve, reject) => {
            db.run(`UPDATE categories SET name = ? WHERE id = ?`, [name, id], function(err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    },

    addProduct: (productData) => {
        return new Promise((resolve, reject) => {
            const { 
                sku, 
                name, 
                category,       // string name sent from frontend form (e.g. 'Hair')
                category_id, 
                cost_price, 
                retail_price, 
                stock_count, 
                stock_quantity, 
                is_vatable 
            } = productData;

            const finalSku = sku || `SKU-${Date.now()}`;
            const finalStock = Number(stock_count !== undefined ? stock_count : (stock_quantity || 0));
            const finalCostPrice = Number(cost_price || 0);
            const finalRetailPrice = Number(retail_price || 0);
            const vatableValue = is_vatable ? 1 : 0;

            // Helper to resolve string category name into a valid foreign key category_id
            const resolveCategory = () => {
                if (category_id) return Promise.resolve(category_id);
                if (!category) return Promise.resolve(null);

                return new Promise((resCat, rejCat) => {
                    db.get(`SELECT id FROM categories WHERE name = ?`, [category], (err, row) => {
                        if (err) return rejCat(err);
                        if (row) {
                            resCat(row.id);
                        } else {
                            db.run(`INSERT INTO categories (name) VALUES (?)`, [category], function(err2) {
                                if (err2) return rejCat(err2);
                                resCat(this.lastID);
                            });
                        }
                    });
                });
            };

            resolveCategory().then(resolvedCatId => {
                db.serialize(() => {
                    db.run('BEGIN TRANSACTION', (beginErr) => {
                        if (beginErr) return reject(beginErr);

                        const productQuery = `
                            INSERT INTO products (sku, name, category_id, cost_price, retail_price, stock_count, is_vatable) 
                            VALUES (?, ?, ?, ?, ?, ?, ?)
                        `;

                        db.run(
                            productQuery, 
                            [finalSku, name, resolvedCatId, finalCostPrice, finalRetailPrice, finalStock, vatableValue], 
                            function(err) {
                                if (err) {
                                    db.run('ROLLBACK');
                                    return reject(err);
                                }

                                const productId = this.lastID;

                                // Automatically log initial stock into restock_history if quantity > 0
                                const insertHistory = () => {
                                    if (finalStock > 0) {
                                        const historyQuery = `
                                            INSERT INTO restock_history (product_id, quantity_added, cost_price) 
                                            VALUES (?, ?, ?)
                                        `;
                                        db.run(historyQuery, [productId, finalStock, finalCostPrice], (histErr) => {
                                            if (histErr) {
                                                db.run('ROLLBACK');
                                                return reject(histErr);
                                            }
                                            commitTransaction(productId);
                                        });
                                    } else {
                                        commitTransaction(productId);
                                    }
                                };

                                const commitTransaction = (prodId) => {
                                    db.run('COMMIT', (commitErr) => {
                                        if (commitErr) {
                                            db.run('ROLLBACK');
                                            return reject(commitErr);
                                        }
                                        resolve(prodId);
                                    });
                                };

                                insertHistory();
                            }
                        );
                    });
                });
            }).catch(reject);
        });
    },

    restockItem: (id, add_quantity, cost_price) => {
        return new Promise((resolve, reject) => {
            db.serialize(() => {
                db.run('BEGIN TRANSACTION', (beginErr) => {
                    if (beginErr) return reject(beginErr);

                    // 1. Log the restock batch into restock_history table
                    const historyQuery = `
                        INSERT INTO restock_history (product_id, quantity_added, cost_price) 
                        VALUES (?, ?, ?)
                    `;

                    db.run(historyQuery, [id, Number(add_quantity), Number(cost_price)], function(histErr) {
                        if (histErr) {
                            db.run('ROLLBACK');
                            return reject(histErr);
                        }

                        // 2. Update product's active stock count and current cost price
                        const productQuery = `
                            UPDATE products 
                            SET stock_count = stock_count + ?, cost_price = ? 
                            WHERE id = ?
                        `;

                        db.run(productQuery, [Number(add_quantity), Number(cost_price), id], function(prodErr) {
                            if (prodErr) {
                                db.run('ROLLBACK');
                                return reject(prodErr);
                            }

                            // 3. Commit transaction if both statements succeed
                            db.run('COMMIT', (commitErr) => {
                                if (commitErr) {
                                    db.run('ROLLBACK');
                                    return reject(commitErr);
                                }
                                resolve(this.changes);
                            });
                        });
                    });
                });
            });
        });
    },

    // Fetch stock restock audit logs directly from restock_history
    getRestockHistory: () => {
        return new Promise((resolve, reject) => {
            const query = `
                SELECT 
                    'restock_' || rh.id AS id,
                    rh.created_at,
                    p.name AS product_name,
                    p.sku,
                    rh.quantity_added,
                    rh.cost_price
                FROM restock_history rh
                JOIN products p ON rh.product_id = p.id
                ORDER BY rh.created_at DESC
            `;

            db.all(query, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    // Update product retail selling price due to cost fluctuations
    updateRetailPrice: (id, retail_price) => {
        return new Promise((resolve, reject) => {
            const query = `UPDATE products SET retail_price = ? WHERE id = ?`;
            db.run(query, [Number(retail_price), id], function(err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }
};

module.exports = inventoryService;
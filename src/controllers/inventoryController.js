// backend/src/controllers/inventoryController.js
const inventoryService = require('../services/inventoryService');
const db = require('../config/database');

// Helper wrapper for async audit log insertion
const logAudit = (userId, actionType, description, ipAddress, createdAt) => {
    return new Promise((resolve, reject) => {
        const query = `INSERT INTO audit_logs (user_id, action_type, description, ip_address, created_at) VALUES (?, ?, ?, ?, ?)`;
        db.run(query, [userId || 1, actionType, description, ipAddress || '127.0.0.1', createdAt], (err) => {
            if (err) console.error('Failed to record inventory audit log:', err.message);
            resolve();
        });
    });
};

const inventoryController = {
    getProducts: async (req, res) => {
        try {
            const products = await inventoryService.getAllProducts();
            res.json(products);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    getCategories: async (req, res) => {
        try {
            const categories = await inventoryService.getAllCategories();
            res.json(categories);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    addCategory: async (req, res) => {
        const { name } = req.body;
        if (!name) {
            return res.status(400).json({ error: 'Category name is required.' });
        }

        try {
            const categoryId = await inventoryService.createCategory(name);
            res.json({ success: true, categoryId, name });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    updateCategory: async (req, res) => {
        const { id } = req.params;
        const { name } = req.body;

        try {
            await inventoryService.updateCategory(id, name);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    addProduct: async (req, res) => {
        try {
            console.log("Received product data:", req.body);
            const productId = await inventoryService.addProduct(req.body);
            
            const timestamp = new Date().toISOString();
            const userId = req.body.user_id || 1;
            const descriptionText = `Created new product: "${req.body.name}" (SKU: ${req.body.sku || 'N/A'}, Retail: ₦${Number(req.body.retail_price || 0).toFixed(2)})`;

            await logAudit(userId, 'CREATE_PRODUCT', descriptionText, req.ip, timestamp);

            res.json({ success: true, productId });
        } catch (err) {
            console.error("CRITICAL BACKEND ADD PRODUCT ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    },

    restockItem: async (req, res) => {
        const { id, quantity, add_quantity, cost_price } = req.body;
        const restockQty = quantity || add_quantity;

        if (!id || !restockQty || restockQty <= 0 || cost_price === undefined) {
            return res.status(400).json({ error: 'Invalid product ID, restock quantity, or cost price.' });
        }

        try {
            await inventoryService.restockItem(id, restockQty, cost_price);

            // Fetch product name for readable audit log
            db.get(`SELECT name FROM products WHERE id = ?`, [id], async (dbErr, product) => {
                const productName = product ? product.name : `ID #${id}`;
                const timestamp = new Date().toISOString();
                const userId = req.body.user_id || 1;
                const descriptionText = `Restocked product "${productName}" with +${restockQty} units at cost ₦${Number(cost_price).toFixed(2)}`;

                await logAudit(userId, 'RESTOCK_PRODUCT', descriptionText, req.ip, timestamp);
            });

            res.json({ success: true, message: 'Stock and cost price history updated successfully.' });
        } catch (err) {
            console.error("CRITICAL BACKEND RESTOCK ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    },

    getRestockHistory: async (req, res) => {
        try {
            const history = await inventoryService.getRestockHistory();
            res.json(history);
        } catch (err) {
            console.error("CRITICAL BACKEND FETCH RESTOCK HISTORY ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    },

    updateRetailPrice: async (req, res) => {
        const { id } = req.params;
        const { retail_price } = req.body;

        if (!id || retail_price === undefined || Number(retail_price) < 0) {
            return res.status(400).json({ error: 'Invalid product ID or retail price.' });
        }

        try {
            await inventoryService.updateRetailPrice(id, retail_price);

            db.get(`SELECT name FROM products WHERE id = ?`, [id], async (dbErr, product) => {
                const productName = product ? product.name : `ID #${id}`;
                const timestamp = new Date().toISOString();
                const userId = req.body.user_id || 1;
                const descriptionText = `Updated retail price for "${productName}" to ₦${Number(retail_price).toFixed(2)}`;

                await logAudit(userId, 'UPDATE_RETAIL_PRICE', descriptionText, req.ip, timestamp);
            });

            res.json({ success: true, message: 'Retail price updated successfully.' });
        } catch (err) {
            console.error("CRITICAL BACKEND UPDATE RETAIL PRICE ERROR:", err);
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = inventoryController;
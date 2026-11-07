const posService = require('../services/posService');
const auditService = require('../services/auditService');

// Helper to extract IP
const getIp = (req) => req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

const posController = {
    getProducts: async (req, res) => {
        try {
            const products = await posService.getAllProducts();
            res.json(products);
        } catch (err) {
            console.error('Error fetching products:', err.message);
            res.status(500).json({ error: 'Failed to fetch products' });
        }
    },

    checkout: async (req, res) => {
        const { items, cashier_id } = req.body;

        if (!items || items.length === 0) {
            return res.status(400).json({ error: 'Cart is empty' });
        }

        try {
            const result = await posService.completeCheckout(req.body);
            
            // Safe Audit Trail binding matching the audit_logs schema
            try {
                await auditService.logAction({
                    user_id: cashier_id || req.user?.id || 1,
                    action_type: 'CHECKOUT_SUCCESS',
                    description: `Completed sale checkout with receipt no: ${result.receiptNo} (Grand Total: ₦${req.body.grand_total})`,
                    ip_address: getIp(req)
                });
            } catch (auditErr) {
                console.error('Non-fatal audit log error during checkout:', auditErr.message);
            }

            res.json({ 
                success: true, 
                message: 'Checkout completed successfully!', 
                transactionId: result.transactionId,
                receiptNo: result.receiptNo 
            });
        } catch (err) {
            console.error('Checkout process failed error:', err.message);
            
            try {
                await auditService.logAction({
                    user_id: cashier_id || req.user?.id || 1,
                    action_type: 'CHECKOUT_FAILED',
                    description: `Checkout failed: ${err.message}`,
                    ip_address: getIp(req)
                });
            } catch (auditErr) {
                console.error('Audit log error on failure:', auditErr.message);
            }

            res.status(500).json({ error: err.message || 'Checkout process failed.' });
        }
    },

    getReceipt: async (req, res) => {
        // Implement or leave as required by your service
    },

    redeemPoints: async (req, res) => {
        // Implement or leave as required by your service
    },

    syncOfflineSales: async (req, res) => {
        // Implement or leave as required by your service
    }
};

module.exports = posController;
// backend/src/controllers/parkedSaleController.js
const db = require('../config/database');

// Park a sale
exports.parkSale = (req, res) => {
    const { reference_note, customer_id, items, subtotal, vat_amount, grand_total } = req.body;

    if (!items || items.length === 0) {
        return res.status(400).json({ error: 'Cannot park an empty cart.' });
    }

    const query = `
        INSERT INTO parked_sales (reference_note, customer_id, cart_items, subtotal, vat_amount, grand_total)
        VALUES (?, ?, ?, ?, ?, ?)
    `;
    
    const cartItemsJson = JSON.stringify(items);

    db.run(query, [reference_note || 'Hold Cart', customer_id || null, cartItemsJson, subtotal, vat_amount, grand_total], function(err) {
        if (err) {
            console.error('Error parking sale:', err.message);
            return res.status(500).json({ error: 'Failed to park sale.' });
        }
        res.status(201).json({ message: 'Sale parked successfully', id: this.lastID });
    });
};

// Get all parked sales
exports.getParkedSales = (req, res) => {
    const query = `SELECT * FROM parked_sales ORDER BY created_at DESC`;
    
    db.all(query, [], (err, rows) => {
        if (err) {
            console.error('Error fetching parked sales:', err.message);
            return res.status(500).json({ error: 'Failed to retrieve parked sales.' });
        }

        // Parse stored JSON string back into array for frontend use
        const formattedRows = rows.map(row => ({
            ...row,
            items: JSON.parse(row.cart_items)
        }));

        res.json(formattedRows);
    });
};

// Delete/Retrieve a parked sale
exports.deleteParkedSale = (req, res) => {
    const { id } = req.params;
    const query = `DELETE FROM parked_sales WHERE id = ?`;

    db.run(query, [id], function(err) {
        if (err) {
            console.error('Error deleting parked sale:', err.message);
            return res.status(500).json({ error: 'Failed to clear parked sale.' });
        }
        if (this.changes === 0) {
            return res.status(404).json({ error: 'Parked sale not found.' });
        }
        res.json({ message: 'Parked sale retrieved and cleared successfully.' });
    });
};
// backend/src/services/crmService.js
const db = require('../config/database');

const crmService = {
    getAllCustomers: () => {
        return new Promise((resolve, reject) => {
            const query = `SELECT id, name, phone, email, COALESCE(loyalty_points, 0) as loyalty_points FROM customers`;
            db.all(query, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    addCustomer: (customerData) => {
        const { name, phone, email } = customerData;
        const query = `INSERT INTO customers (name, phone, email, loyalty_points) VALUES (?, ?, ?, 0)`;

        return new Promise((resolve, reject) => {
            db.run(query, [name, phone, email], function(err) {
                if (err) return reject(err);
                resolve(this.lastID);
            });
        });
    },

    updateCustomer: (id, customerData) => {
        const { name, phone, email } = customerData;
        const query = `UPDATE customers SET name = ?, phone = ?, email = ? WHERE id = ?`;

        return new Promise((resolve, reject) => {
            db.run(query, [name, phone, email, id], function(err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    },

    deleteCustomer: (id) => {
        const query = `DELETE FROM customers WHERE id = ?`;

        return new Promise((resolve, reject) => {
            db.run(query, [id], function(err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }
};

module.exports = crmService;
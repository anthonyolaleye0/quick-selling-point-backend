// backend/src/services/expenseService.js
const db = require('../config/database');

const expenseService = {
    getAllExpenses: () => {
        return new Promise((resolve, reject) => {
            const query = `SELECT * FROM expenses ORDER BY expense_date DESC, id DESC`;
            db.all(query, [], (err, rows) => {
                if (err) return reject(err);
                resolve(rows);
            });
        });
    },

    addExpense: (expenseData) => {
        return new Promise((resolve, reject) => {
            const { category, description, amount, expense_date } = expenseData;
            const query = `
                INSERT INTO expenses (category, description, amount, expense_date) 
                VALUES (?, ?, ?, ?)
            `;
            const today = new Date().toISOString().split('T')[0];
            
            db.run(
                query, 
                [category, description || '', Number(amount), expense_date || today], 
                function(err) {
                    if (err) return reject(err);
                    resolve(this.lastID);
                }
            );
        });
    },

    updateExpense: (id, expenseData) => {
        return new Promise((resolve, reject) => {
            const { category, description, amount, expense_date } = expenseData;
            const query = `
                UPDATE expenses 
                SET category = ?, description = ?, amount = ?, expense_date = ?
                WHERE id = ?
            `;
            const today = new Date().toISOString().split('T')[0];
            
            db.run(
                query, 
                [category, description || '', Number(amount), expense_date || today, id], 
                function(err) {
                    if (err) return reject(err);
                    resolve(this.changes);
                }
            );
        });
    },

    deleteExpense: (id) => {
        return new Promise((resolve, reject) => {
            db.run(`DELETE FROM expenses WHERE id = ?`, [id], function(err) {
                if (err) return reject(err);
                resolve(this.changes);
            });
        });
    }
};

module.exports = expenseService;
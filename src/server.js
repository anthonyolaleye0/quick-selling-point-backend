// backend/src/server.js
const express = require('express');
const cors = require('cors');
require('dotenv').config();

console.log('Initializing database connection...');
const db = require('./config/database');

console.log('Loading route modules...');
try {
    const posRoutes = require('./routes/posRoutes');
    const inventoryRoutes = require('./routes/inventoryRoutes');
    const crmRoutes = require('./routes/crmRoutes');
    const reportRoutes = require('./routes/reportRoutes');
    const expenseRoutes = require('./routes/expenseRoutes');
    const shiftRoutes = require('./routes/shiftRoutes');
    const userRoutes = require('./routes/userRoutes');
    const auditRoutes = require('./routes/auditRoutes');
    const authRoutes = require('./routes/authRoutes');
    const calculatorRoutes = require('./routes/calculatorRoutes');

    const app = express();
    const PORT = process.env.PORT || 5000;

    app.use(cors({
        origin: ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:3000'],
        credentials: true
    }));

    app.use(express.json());

    // Mount Routes
    app.use('/api/pos', posRoutes);
    app.use('/api/inventory', inventoryRoutes);
    app.use('/api/crm', crmRoutes);
    app.use('/api/reports', reportRoutes);
    app.use('/api/expenses', expenseRoutes);
    app.use('/api/shifts', shiftRoutes);
    app.use('/api/users', userRoutes);
    app.use('/api/audit-logs', auditRoutes);
    app.use('/api/auth', authRoutes);
    app.use('/api/calculator', calculatorRoutes);

    app.get('/', (req, res) => {
        res.send('QuickSellingPoint API is running...');
    });

    app.listen(PORT, () => {
        console.log(`✅ Server successfully running and listening on port ${PORT}`);
    });

} catch (err) {
    console.error('❌ Failed to start server due to startup error:', err);
}
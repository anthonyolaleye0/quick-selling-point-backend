// backend/src/controllers/calculatorController.js
const { logActivity } = require('./auditController');

const recordCalculation = (req, res) => {
    const { expression, result, userId } = req.body;
    
    if (userId) {
        logActivity(userId, 'CALCULATOR_USE', `Calculated: ${expression} = ${result}`, req.ip);
    }
    
    res.json({ success: true, expression, result });
};

module.exports = { recordCalculation };
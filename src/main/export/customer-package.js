// Export to customer USB / folder: certificate PDF (rendered from the current
// preview) and/or a CSV into a named sub-folder the user picks.
const { dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const ctx = require('../context');
const { printCertificateToPDF } = require('./pdf');

async function exportCustomerPackage(event, { certPdfTitle, csvData, csvName, sessionName }) {
    const mainWindow = ctx.mainWindow;
    try {
        const result = await dialog.showOpenDialog(mainWindow, {
            title: 'Select Folder for Customer Export',
            properties: ['openDirectory', 'createDirectory'],
            buttonLabel: 'Export Here'
        });
        if (result.canceled || !result.filePaths.length) return { success: false, canceled: true };

        const exportDir = path.join(result.filePaths[0], sessionName || `OSCAR-Export-${new Date().toISOString().slice(0, 10)}`);
        if (!fs.existsSync(exportDir)) fs.mkdirSync(exportDir, { recursive: true });

        const files = [];

        // Save PDF certificate if requested
        if (certPdfTitle && ctx.mainWindow) {
            const pdfData = await printCertificateToPDF();
            const pdfPath = path.join(exportDir, `${certPdfTitle}.pdf`);
            fs.writeFileSync(pdfPath, pdfData);
            files.push(pdfPath);
        }

        // Save CSV if provided
        if (csvData && csvName) {
            const csvPath = path.join(exportDir, csvName.endsWith('.csv') ? csvName : `${csvName}.csv`);
            fs.writeFileSync(csvPath, csvData);
            files.push(csvPath);
        }

        console.log(`[EXPORT] Customer package saved to: ${exportDir} (${files.length} files)`);
        return { success: true, path: exportDir, files };
    } catch (err) {
        console.error('[EXPORT] Failed:', err);
        return { success: false, error: err.message };
    }
}

module.exports = { exportCustomerPackage };

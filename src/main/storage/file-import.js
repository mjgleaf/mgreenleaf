// Open a CSV or Excel file for import. Excel is converted to a CSV string so the
// renderer's PapaParse path handles both.
const { dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const XLSX = require('xlsx-js-style');

async function handleFileOpen() {
    const { canceled, filePaths } = await dialog.showOpenDialog({
        properties: ['openFile'],
        filters: [
            { name: 'Data Files', extensions: ['csv', 'xlsx', 'xls'] },
            { name: 'CSV Files', extensions: ['csv'] },
            { name: 'Excel Files', extensions: ['xlsx', 'xls'] }
        ]
    });
    if (!canceled) {
        const filePath = filePaths[0];
        const ext = path.extname(filePath).toLowerCase();

        if (ext === '.xlsx' || ext === '.xls') {
            try {
                const workbook = XLSX.readFile(filePath);
                const firstSheetName = workbook.SheetNames[0];
                const worksheet = workbook.Sheets[firstSheetName];
                // Convert to CSV string to stay compatible with renderer's PapaParse
                return XLSX.utils.sheet_to_csv(worksheet);
            } catch (err) {
                console.error('Failed to parse Excel file:', err);
                throw err;
            }
        } else {
            return fs.readFileSync(filePath, 'utf-8');
        }
    }
}

module.exports = { handleFileOpen };

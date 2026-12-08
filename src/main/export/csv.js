// CSV export. buildCsv is pure (unit-tested); handleSaveCSV adds the save dialog.
const fs = require('fs');

// Live multi-tag recordings (rows with `Tag` and `Elapsed (ms)`) are pivoted to
// one row per timestamp and one column per cell; a cell with no sample at a
// timestamp carries its last known value forward. Anything else is exported
// as a generic CSV with RFC 4180 quoting.
function buildCsv(data) {
    // Check if this is multi-tag live data (has Tag and Elapsed fields)
    const hasMultipleTags = data[0].Tag && data[0]['Elapsed (ms)'] !== undefined;

    if (hasMultipleTags) {
        // Pivot: one row per timestamp, one column per tag
        const tags = [...new Set(data.map(d => d.Tag))].sort();
        const timeGroups = new Map(); // elapsed -> { tag -> value, totalLoad }

        for (const row of data) {
            const elapsed = row['Elapsed (ms)'];
            if (!timeGroups.has(elapsed)) {
                timeGroups.set(elapsed, { totalLoad: row['Total Load'] });
            }
            const group = timeGroups.get(elapsed);
            group[row.Tag] = row.value;
            // Keep the most recent total load for this timestamp
            if (row['Total Load'] !== undefined) {
                group.totalLoad = row['Total Load'];
            }
        }

        // Build headers
        const headers = [
            'Elapsed (ms)',
            'Elapsed (sec)',
            ...tags.map(t => `Cell ${t} (lbs)`),
            'Total Load (lbs)'
        ];

        const csvRows = [headers.join(',')];

        // Sort by elapsed time
        const sortedTimes = [...timeGroups.keys()].sort((a, b) => a - b);

        // Track last known value per tag for filling gaps
        const lastKnown = {};

        for (const elapsed of sortedTimes) {
            const group = timeGroups.get(elapsed);
            const row = [
                elapsed,
                (elapsed / 1000).toFixed(2),
            ];
            for (const tag of tags) {
                if (group[tag] !== undefined) {
                    lastKnown[tag] = group[tag];
                    row.push(group[tag].toFixed(2));
                } else {
                    // Carry forward last known value
                    row.push(lastKnown[tag] !== undefined ? lastKnown[tag].toFixed(2) : '');
                }
            }
            row.push(group.totalLoad !== undefined ? group.totalLoad.toFixed(2) : '');
            csvRows.push(row.join(','));
        }

        return csvRows.join('\n');
    }

    // Generic CSV export (non-live data, imports, etc.)
    const headers = Object.keys(data[0]);
    const csvRows = [headers.join(',')];

    for (const row of data) {
        const values = headers.map(header => {
            const val = row[header];
            if (val === null || val === undefined) return '';
            const str = String(val);
            if (str.includes(',') || str.includes('"') || str.includes('\n')) {
                return `"${str.replace(/"/g, '""')}"`;
            }
            return str;
        });
        csvRows.push(values.join(','));
    }

    return csvRows.join('\n');
}

async function handleSaveCSV(event, data, defaultName) {
    const { dialog, shell } = require('electron');
    const { filePath } = await dialog.showSaveDialog({
        title: 'Export Data as CSV',
        defaultPath: `${defaultName || 'test_data'}.csv`,
        filters: [{ name: 'CSV Files', extensions: ['csv'] }]
    });

    if (filePath) {
        try {
            if (!data || data.length === 0) {
                return { success: false, error: 'No data to export' };
            }

            const csvContent = buildCsv(data);

            fs.writeFileSync(filePath, csvContent, 'utf-8');
            shell.openPath(filePath);
            return { success: true, filePath };
        } catch (error) {
            console.error('Failed to save CSV:', error);
            return { success: false, error: error.message };
        }
    }
    return { success: false, canceled: true };
}

module.exports = { buildCsv, handleSaveCSV };

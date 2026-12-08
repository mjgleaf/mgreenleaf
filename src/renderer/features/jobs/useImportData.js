import Papa from 'papaparse';
import { getElectronAPI } from '../../utils/electronAPI';
import { useJobs } from '../../app/jobs';
import { useNav } from '../../app/nav';
import { useNotify } from '../../app/notify';
import { useDialog } from '../../ui';
import { JOB_NUMBER_RE } from '../../app/recorder';

// Import a CSV / Excel file (Excel is converted to CSV by the main process)
// as a new data set. Goes to the current job, or asks for a job number.
export function useImportData() {
  const jobs = useJobs();
  const nav = useNav();
  const notify = useNotify();
  const dialog = useDialog();

  return async (target = null) => {
    let content;
    try { content = await getElectronAPI().openFile(); } catch (e) { notify.error('Could not open the file', e?.message); return; }
    if (!content) return;
    const parsed = Papa.parse(content, { header: true, dynamicTyping: true, skipEmptyLines: true });
    if (!parsed.data?.length) { notify.error('No rows found', 'The file has no data rows under a header row.'); return; }

    const sp = target || jobs.spJob;
    let num = sp?.QuoteNum;
    if (!num) {
      num = await dialog.prompt({
        title: 'Which job is this data for?', label: 'HWI job number', placeholder: 'HWI-26-001',
        message: `${parsed.data.length.toLocaleString()} rows read from the file.`,
        validate: v => JOB_NUMBER_RE.test(v.trim()) ? null : 'Use the format HWI-XX-XXX', confirmLabel: 'Import',
      });
      if (!num) return;
      num = num.trim().toUpperCase();
    }
    const meta = sp ? { customer: sp.Customer, leadCompany: sp.LeadCompany, poDate: sp.PODate, poNumber: sp.PONumber } : {};
    jobs.addDataSet(parsed.data, num, meta);
    notify.ok(`Imported into ${num}`, `${parsed.data.length.toLocaleString()} rows added as a new data set.`);
    nav.go('review');
  };
}

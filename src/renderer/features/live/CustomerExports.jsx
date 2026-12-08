import { useRef, useState } from 'react';
import { Button, Card, Modal, Badge, useDialog } from '../../ui';
import { useRecorder } from '../../app/recorder';
import { useNotify } from '../../app/notify';
import { useTagNames } from '../../app/settings';
import { getElectronAPI } from '../../utils/electronAPI';
import { getTagDisplayName } from '../../utils/tagNames';
import { printElementToPDF, saveChartImage, safeName } from '../../utils/print';
import { reportStats, customerCsv } from './reportStats';
import logo from '../../logo.png';

const today = () => new Date().toISOString().slice(0, 10);

// Save & export panel shown under a stopped Customer Center recording.
export default function CustomerExports() {
  const rec = useRecorder();
  const notify = useNotify();
  const dialog = useDialog();
  const [report, setReport] = useState(false);
  const A = rec.tests.A;
  if (A.recording || !A.rows.length) return null;

  const rows = A.rows;
  const name = rec.sessionName || '';
  const tags = A.tags.slice(0, A.cellCount).filter(Boolean);
  const api = getElectronAPI();

  const saveToRecordings = async () => {
    const res = await api.saveSession({
      name: name || `Session ${new Date().toLocaleString()}`, data: rows,
      meta: { cellCount: A.cellCount, tags, peakValues: { ...A.peaks }, markers: A.markers, duration: rows[rows.length - 1]['Elapsed (ms)'] || 0, totalSamples: rows.length },
    });
    if (res?.success) {
      // Saved properly: the crash-recovery copies are no longer needed.
      api.clearAutosave?.();
      api.clearRecovery?.();
      notify.ok('Saved to Recordings');
    } else notify.error('Could not save the recording', res?.error);
  };
  const csv = async () => {
    const res = await api.saveCSV(rows, name || `customer-data-${today()}`);
    if (res?.success) notify.ok('CSV saved');
  };
  const folder = async () => {
    const n = safeName(name) || `Load-Test-${today()}`;
    const res = await api.exportCustomerPackage({ csvData: customerCsv(rows, tags), csvName: `${n}-data.csv`, sessionName: n });
    if (res?.success) notify.ok('Exported', res.path);
    else if (!res?.canceled) notify.error('Export failed', res?.error);
  };
  const image = () => {
    const ok = saveChartImage(document.querySelector('.live .chart-card'), `${safeName(name) || 'graph'}-${today()}.png`);
    if (ok) notify.ok('Graph image saved', 'Look in your Downloads folder.');
  };
  const clear = async () => {
    const ok = await dialog.confirm({ title: 'Clear this recording?', danger: true, confirmLabel: 'Clear',
      message: rec.loadedSession ? 'It stays in Recordings; this only clears the screen.' : 'If you have not saved it to Recordings or exported it, it will be lost.' });
    if (ok) rec.clearA();
  };

  return (
    <Card title={<span className="o-row">Save &amp; export {rec.loadedSession && <Badge tone="brand">Opened from Recordings</Badge>}</span>} style={{ marginTop: 14 }}>
      <div className="o-row wrap">
        {!rec.loadedSession && <Button variant="primary" icon="save" onClick={saveToRecordings}>Save to Recordings</Button>}
        <Button icon="file" onClick={() => setReport(true)}>PDF report</Button>
        <Button icon="download" onClick={csv}>CSV file</Button>
        <Button icon="image" onClick={image}>Graph image</Button>
        <Button icon="folder" onClick={folder}>Export to folder / USB</Button>
        <div className="o-spacer" />
        <Button variant="ghost" icon="trash" onClick={clear}>Clear</Button>
      </div>
      <div className="o-muted" style={{ fontSize: 12, marginTop: 10 }}>
        {rows.length.toLocaleString()} samples · {Math.round((rows[rows.length - 1].timestamp - rows[0].timestamp) / 6000) / 10} min
      </div>
      {report && <ReportModal onClose={() => setReport(false)} name={name} rows={rows} tags={tags} />}
    </Card>
  );
}

function ReportModal({ onClose, name, rows, tags }) {
  const ref = useRef(null);
  const { tagNames } = useTagNames();
  const notify = useNotify();
  const [busy, setBusy] = useState(false);
  const s = reportStats(rows, tags);
  // Report time is fixed when the dialog opens (v1's ID changed every minute).
  const [at] = useState(() => new Date());
  const id = `RPT-${at.getFullYear()}${String(at.getMonth() + 1).padStart(2, '0')}${String(at.getDate()).padStart(2, '0')}-${String(at.getHours()).padStart(2, '0')}${String(at.getMinutes()).padStart(2, '0')}${String(at.getSeconds()).padStart(2, '0')}`;
  const n1 = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const n3 = (v) => (Number(v) || 0).toLocaleString(undefined, { minimumFractionDigits: 3, maximumFractionDigits: 3 });

  const save = async () => {
    setBusy(true);
    const res = await printElementToPDF(ref.current, `${safeName(name) || 'Load-Test-Report'}`);
    setBusy(false);
    if (res?.success) notify.ok('PDF report saved');
    else if (res && !res.canceled && res.error) notify.error('PDF failed', res.error);
  };

  return (
    <Modal title="Load test report" icon="file" size="wide" onClose={onClose}
      footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" icon="download" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save as PDF'}</Button></>}>
      <div className="paper-wrap">
        <div ref={ref} className="paper report">
          <div className="rp-head">
            <div>
              <img src={logo} alt="Hydro-Wates" style={{ height: 34 }} />
              <div className="rp-small">8100 Lockheed Ave. Houston, TX 77061 · (713) 643-9990</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="rp-title">Load Test Report</div>
              <div className="rp-small">{at.toLocaleDateString()} {at.toLocaleTimeString()}<br />Report ID {id}</div>
            </div>
          </div>
          <div className="rp-tiles">
            <div><span>Session</span><b>{name || 'Unnamed session'}</b></div>
            <div><span>Started</span><b>{new Date(s.start).toLocaleString()}</b></div>
            <div><span>Duration</span><b>{(s.durationMs / 60000).toFixed(1)} min</b></div>
            <div><span>Samples</span><b>{s.samples.toLocaleString()}</b></div>
          </div>
          <h4>Load cell summary</h4>
          <table className="rp-table">
            <thead><tr><th>Load cell</th><th>Average (lbs)</th><th>Min (lbs)</th><th>Max (lbs)</th><th>Peak (lbs)</th><th>Samples</th></tr></thead>
            <tbody>
              {s.cells.map(c => (
                <tr key={c.tag}>
                  <td><b>{getTagDisplayName(c.tag, tagNames)}</b>{tagNames[c.tag] ? <span className="rp-small"> ({c.tag})</span> : null}</td>
                  <td>{n1(c.avg)}</td><td>{n1(c.min)}</td><td>{n1(c.max)}</td><td className="rp-peak">{n1(Math.abs(c.peak))}</td><td>{c.samples.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="rp-totals">
            <div><span>Average total load</span><b>{n1(s.avgTotal)} lbs</b><em>{n3(s.avgTotal / 2000)} short tons · {n3(s.avgTotal * 0.00045359237)} metric t</em></div>
            <div className="gold"><span>Peak total load (simultaneous)</span><b>{n1(s.peakTotal)} lbs</b><em>{n3(s.peakTotal / 2000)} short tons · {n3(s.peakTotal * 0.00045359237)} metric t</em></div>
          </div>
          <div className="rp-foot">Generated by OSCAR · Hydro-Wates · www.hydrowates.com — This report is for reference only. Refer to the official certificate for certified results.</div>
        </div>
      </div>
    </Modal>
  );
}

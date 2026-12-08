// The printed certificate document (2 pages: details + graphs/photos).
//
// The layout JSX below is carried over from v1 with minimal changes — it is the
// customer-facing output and its spacing is tuned for Chromium's printToPDF with
// the native repeating header/footer (see src/main/export/pdf.js). Changes:
//   • the customer signature comes from certData (it used to vanish),
//   • page-2 graph axis labels follow the display units,
//   • page 2 honours the graphs/photos order from sectionOrder.
import { useRef, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Legend, ResponsiveContainer } from 'recharts';
import logo from '../../logo.png';
import { DEFAULT_SECTION_ORDER, MAIN_SECTIONS } from './certModel';
import './certPaper.css';

export const CERT_DISCLAIMER_TEXT = 'Scofield Group, LLC is not a Class Certified Surveyor nor OSHA Part 1919 Accredited Agency and makes no claim of equipment structural conformance as a result of load testing services performed.';

const MAX_CHART_POINTS = 500;

function toRechartsData(chartData) {
    if (!chartData?.labels) return [];
    const total = chartData.labels.length;
    const step = total > MAX_CHART_POINTS ? Math.ceil(total / MAX_CHART_POINTS) : 1;
    const result = [];
    for (let i = 0; i < total; i += step) {
        const point = { time: parseFloat(chartData.labels[i]) };
        chartData.datasets.forEach(ds => {
            point[ds.label] = ds.data[i];
        });
        result.push(point);
    }
    return result;
}

const certPalette = ['#1a3a6c', '#3fb950', '#2188ff', '#f85149', '#dbab09', '#8957e5'];

function CertChart({ stats, yAxisLabel, xAxisLabel, isPrint }) {
    const rechartsData = toRechartsData(stats.chartData);
    // Larger, darker axis text so it stays legible on the printed page.
    const fontSize = isPrint ? 9 : 11;
    const axisColor = '#111';
    return (
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <LineChart data={rechartsData}>
                <CartesianGrid strokeDasharray="3 3" stroke={isPrint ? '#cfcfcf' : 'rgba(33,51,77,0.5)'} />
                <XAxis
                    dataKey="time"
                    type="number"
                    domain={[0, 'dataMax']}
                    stroke="#555"
                    label={{ value: xAxisLabel, position: 'insideBottom', offset: -5, fontSize: fontSize + 1, fontWeight: 'bold', fill: axisColor }}
                    tick={{ fontSize, fill: axisColor }}
                    tickFormatter={v => v.toFixed(1)}
                />
                <YAxis
                    stroke="#555"
                    label={{ value: yAxisLabel, angle: -90, position: 'insideLeft', fontSize: fontSize + 1, fontWeight: 'bold', fill: axisColor }}
                    tick={{ fontSize, fill: axisColor }}
                    domain={[0, 'auto']}
                />
                {stats.chartData.datasets.length > 1 && (
                    <Legend wrapperStyle={{ fontSize: 8, fontWeight: 'bold' }} />
                )}
                {stats.chartData.datasets.map((ds, i) => (
                    <Line
                        key={ds.label}
                        type="monotone"
                        dataKey={ds.label}
                        stroke={certPalette[i % certPalette.length]}
                        dot={false}
                        activeDot={false}
                        strokeWidth={2}
                        isAnimationActive={false}
                    />
                ))}
            </LineChart>
        </ResponsiveContainer>
    );
}

// Screen-only copies of the PDF's native header/footer bands (hidden in print).
function PreviewHeaderBand() {
  return (
    <div className="cert-header no-print">
      <div className="logo-group">
        <img src={logo} alt="Hydro-Wates Logo" className="cert-logo" style={{ height: '42px', objectFit: 'contain', marginBottom: '2px' }} />
      </div>
      <div className="header-info">
        <strong>Providing Proof-Load Testing Services</strong><br />
        to the Maritime, Petroleum, &amp; Heavy<br />
        Construction Industries - Worldwide
      </div>
      <div className="contact-info">
        <strong>8100 Lockheed Avenue</strong><br />
        Houston, Texas 77061<br />
        Tel: (713) 643-9990
      </div>
    </div>
  );
}

function PreviewFooterBand({ page, of }) {
  return (
    <div className="no-print" style={{ marginTop: '6px' }}>
      <div style={{ fontSize: '0.68rem', color: '#444', fontStyle: 'italic', textAlign: 'center', lineHeight: '1.2', borderTop: '0.5px solid #ccc', paddingTop: '6px' }}>
        {CERT_DISCLAIMER_TEXT}
      </div>
      <div style={{ fontSize: '0.62rem', color: '#666', textAlign: 'center', marginTop: '3px', letterSpacing: '0.3px' }}>
        Page {page} of {of}
      </div>
    </div>
  );
}

function HeaderSection() {
  let content = null;
  content = (
      <>
          <div className="cert-header">
              <div className="logo-group">
                  <img src={logo} alt="Hydro-Wates Logo" className="cert-logo" style={{ height: '42px', objectFit: 'contain', marginBottom: '2px' }} />
              </div>
              <div className="header-info">
                  <strong>Providing Proof-Load Testing Services</strong><br />
                  to the Maritime, Petroleum, & Heavy<br />
                  Construction Industries - Worldwide
              </div>
              <div className="contact-info">
                  <strong>8100 Lockheed Avenue</strong><br />
                  Houston, Texas 77061<br />
                  Tel: (713) 643-9990
              </div>
          </div>
          <h1 className="cert-title">PROOF-LOAD TEST CERTIFICATE</h1>
      </>
  );
  return content;
}

function InfoGrid({ formData }) {
  let content = null;
  content = (
      <div className="cert-grid-main">
          <div className="cert-box">
              <div className="label-top">SOLD TO:</div>
              <div className="content-multiline">{formData.soldTo}</div>
          </div>
          <div className="cert-box">
              <div className="label-top">TEST FACILITY & LOCATION:</div>
              <div className="content-multiline">{formData.facilityLocation}</div>
          </div>
          <div className="cert-row-5">
              <div className="cert-box"><div className="label-top">Customer P.O.</div><div className="content-center">{formData.customerPO}</div></div>
              <div className="cert-box"><div className="label-top">Buyer</div><div className="content-center">{formData.buyer}</div></div>
              <div className="cert-box"><div className="label-top">HWI Project Ref.</div><div className="content-center">{formData.projectRef}</div></div>
              <div className="cert-box"><div className="label-top">Test Date</div><div className="content-center">{formData.testDate}</div></div>
              <div className="cert-box"><div className="label-top">Project Mgr.</div><div className="content-center">{formData.projectMgr}</div></div>
              <div className="cert-box"><div className="label-top">Certificate No.</div><div className="content-center">{formData.certNo}</div></div>
          </div>
          <div className="cert-row-6" style={{ flexDirection: 'column', border: 'none', borderTop: '1.5px solid #000', marginTop: '8px' }}>
              <div className="cert-row-5" style={{ borderBottom: '1px solid #000', backgroundColor: '#f9f9f9' }}>
                  <div className="cert-box"><div className="label-top">Instrument</div></div>
                  <div className="cert-box"><div className="label-top">Capacity</div></div>
                  <div className="cert-box"><div className="label-top">Serial No.</div></div>
                  <div className="cert-box"><div className="label-top">Data Link</div></div>
                  <div className="cert-box"><div className="label-top">Accuracy</div></div>
              </div>
              {formData.instruments?.map((inst, i) => (
                  <div key={i} className="cert-row-5" style={{ borderBottom: i < formData.instruments.length - 1 ? '1px solid #000' : 'none' }}>
                      <div className="cert-box"><div className="content-center">{inst.instrument}</div></div>
                      <div className="cert-box"><div className="content-center">{inst.capacity}</div></div>
                      <div className="cert-box"><div className="content-center">{inst.serialNo}</div></div>
                      <div className="cert-box"><div className="content-center">{inst.dataLink}</div></div>
                      <div className="cert-box"><div className="content-center">{inst.accuracy}</div></div>
                  </div>
              ))}
          </div>
          {(formData.referenceStandards?.trim() || formData.procedureSummary?.trim()) && (
              <div style={{ gridColumn: '1 / -1', borderTop: '1.5px solid #000', marginTop: '6px', paddingTop: '4px' }}>
                  {formData.referenceStandards?.trim() && (
                      <div style={{ fontSize: '0.75rem', marginBottom: '4px' }}>
                          <strong>Reference Standards:</strong> {formData.referenceStandards}
                      </div>
                  )}
                  {formData.procedureSummary?.trim() && (
                      <div style={{ fontSize: '0.75rem' }}>
                          <strong>Procedure Summary:</strong>
                          <div style={{ fontSize: '0.62rem', fontStyle: 'italic', lineHeight: '1.2', marginTop: '2px' }}>
                              {formData.procedureSummary}
                          </div>
                      </div>
                  )}
              </div>
          )}
      </div>
  );
  return content;
}

export function TestTable({ formData, certLayout, testSchema }) {
  let content = null;
  if (certLayout === 'steel-weight') {
      const swRows = (formData.steelWeightTests || []).slice(0, parseInt(formData.numTests));
      const anyLoadCell = swRows.some(t => t.useLoadCell);
      const anyTime = swRows.some(t => t.localTime && String(t.localTime).trim());
      const colSpan = 7 + (anyLoadCell ? 1 : 0) + (anyTime ? 1 : 0);
      content = (
          <table className="cert-table">
              <thead>
                  <tr>
                      <th style={{ width: '32px' }}>Item</th>
                      <th>Equipment / Description</th>
                      <th style={{ width: '52px' }}>Type</th>
                      <th style={{ width: '78px' }}>SWL</th>
                      <th style={{ width: '78px' }}>Test Load</th>
                      {anyLoadCell && <th style={{ width: '82px', fontSize: '0.65rem' }}>Load Cell Reading</th>}
                      {anyTime && <th style={{ width: '55px' }}>Time</th>}
                      <th style={{ width: '60px' }}>Duration</th>
                      <th style={{ width: '42px' }}>Accept</th>
                  </tr>
              </thead>
              <tbody>
                  <tr>
                      <td colSpan={colSpan} className="text-left" style={{ paddingBottom: '8px' }}>
                          <div style={{ marginBottom: '4px', fontSize: '0.75rem' }}>
                              <strong style={{ color: '#555' }}>Test Type:</strong> Steel Weight Load Test
                          </div>
                      </td>
                  </tr>
                  {swRows.map((test, index) => (
                          <tr key={index}>
                              <td style={{ verticalAlign: 'top', paddingTop: '8px' }}>{index + 1}</td>
                              <td className="text-left" style={{ paddingTop: '8px', paddingBottom: '8px' }}>
                                  <div className="font-bold" style={{ fontSize: '0.82rem', color: '#1a3a6c', borderBottom: '1px solid #1a3a6c', paddingBottom: '1px', marginBottom: '4px', lineHeight: '1.15' }}>
                                      {test.equipmentTested || 'Equipment under test'}
                                  </div>
                                  {test.description && (
                                      <div style={{ fontSize: '0.7rem', marginTop: '2px', fontStyle: 'italic', lineHeight: '1.25' }}>
                                          {test.description}
                                      </div>
                                  )}
                                  {test.useLoadCell && (test.loadCellSerial || test.loadCellCapacity) && (
                                      <div style={{ fontSize: '0.65rem', marginTop: '2px', color: '#555' }}>
                                          <strong>Load Cell:</strong>
                                          {test.loadCellSerial ? ` S/N ${test.loadCellSerial}` : ''}
                                          {test.loadCellCapacity ? ` | Cap. ${test.loadCellCapacity}` : ''}
                                      </div>
                                  )}
                              </td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.loadType}</td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.8rem' }}>{test.swl || '--'}</td>
                              <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.82rem' }}>{test.testLoad || '--'}</td>
                              {anyLoadCell && (
                                  <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.82rem' }}>
                                      {test.useLoadCell && test.loadCellReading ? test.loadCellReading : '--'}
                                  </td>
                              )}
                              {anyTime && (
                                  <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.localTime}</td>
                              )}
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.testDuration}</td>
                              <td className="accept-val" style={{ color: test.accept === 'YES' ? '#006600' : '#cc0000', verticalAlign: 'middle', paddingTop: '8px' }}>{test.accept}</td>
                          </tr>
                      ))}
              </tbody>
          </table>
      );
  } else if (certLayout === 'gangway') {
      const gwRows = (formData.gangwayTests || []).slice(0, parseInt(formData.numTests));
      const anyTime = gwRows.some(t => t.localTime && String(t.localTime).trim());
      const anyDeflection = gwRows.some(t =>
          (t.deflectionBefore !== '' && t.deflectionBefore != null) ||
          (t.deflectionAfter !== '' && t.deflectionAfter != null)
      );
      const anyPermSet = gwRows.some(t =>
          t.deflectionRecovered !== '' && t.deflectionRecovered != null
      );
      const colSpan = 9 + (anyTime ? 1 : 0) + (anyDeflection ? 1 : 0) + (anyPermSet ? 1 : 0);
      content = (
          <table className="cert-table">
              <thead>
                  <tr>
                      <th style={{ width: '32px' }}>Item</th>
                      <th>Equipment / Description</th>
                      <th style={{ width: '52px' }}>Type</th>
                      <th style={{ width: '78px' }}>SWL</th>
                      <th style={{ width: '78px' }}>Test Load</th>
                      <th style={{ width: '70px', fontSize: '0.65rem' }}>FM Before</th>
                      <th style={{ width: '70px', fontSize: '0.65rem' }}>FM @ Load</th>
                      <th style={{ width: '60px', fontSize: '0.65rem' }}>Δ Flow</th>
                      {anyDeflection && <th style={{ width: '70px', fontSize: '0.65rem' }}>Deflection</th>}
                      {anyPermSet && <th style={{ width: '70px', fontSize: '0.65rem' }}>Perm. Set</th>}
                      {anyTime && <th style={{ width: '55px' }}>Time</th>}
                      <th style={{ width: '60px' }}>Duration</th>
                      <th style={{ width: '42px' }}>Accept</th>
                  </tr>
              </thead>
              <tbody>
                  <tr>
                      <td colSpan={colSpan} className="text-left" style={{ paddingBottom: '8px' }}>
                          <div style={{ marginBottom: '4px', fontSize: '0.75rem' }}>
                              <strong style={{ color: '#555' }}>Test Type:</strong> Accommodation Ladder / Gangway Load Test (Flow Meter Method)
                          </div>
                          {(formData.vesselName || formData.vesselClass) && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '15px', rowGap: '2px', marginBottom: '4px', fontSize: '0.75rem' }}>
                                  {formData.vesselName && <div><strong style={{ color: '#555' }}>Vessel Name:</strong> {formData.vesselName}</div>}
                                  {formData.vesselClass && <div><strong style={{ color: '#555' }}>Vessel Class:</strong> {formData.vesselClass}</div>}
                              </div>
                          )}
                      </td>
                  </tr>
                  {gwRows.map((test, index) => {
                      const before = parseFloat(test.flowMeterBefore);
                      const atLoad = parseFloat(test.flowMeterAtLoad);
                      const delta = (!isNaN(before) && !isNaN(atLoad)) ? (atLoad - before) : null;
                      const units = test.flowMeterUnits || '';
                      const dBefore = parseFloat(test.deflectionBefore);
                      const dAfter = parseFloat(test.deflectionAfter);
                      const dRecovered = parseFloat(test.deflectionRecovered);
                      const deflectionDelta = (!isNaN(dBefore) && !isNaN(dAfter)) ? (dAfter - dBefore) : null;
                      const permSet = (!isNaN(dBefore) && !isNaN(dRecovered)) ? (dRecovered - dBefore) : null;
                      const deflUnits = test.deflectionUnits || '';
                      return (
                          <tr key={index}>
                              <td style={{ verticalAlign: 'top', paddingTop: '8px' }}>{index + 1}</td>
                              <td className="text-left" style={{ paddingTop: '8px', paddingBottom: '8px' }}>
                                  <div className="font-bold" style={{ fontSize: '0.82rem', color: '#1a3a6c', borderBottom: '1px solid #1a3a6c', paddingBottom: '1px', marginBottom: '4px', lineHeight: '1.15' }}>
                                      {test.equipmentTested || 'Equipment under test'}
                                  </div>
                                  {test.description && (
                                      <div style={{ fontSize: '0.7rem', marginTop: '2px', fontStyle: 'italic', lineHeight: '1.25' }}>
                                          {test.description}
                                      </div>
                                  )}
                              </td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.loadType}</td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.8rem' }}>{test.swl || '--'}</td>
                              <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.82rem' }}>{test.testLoad || '--'}</td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>
                                  {test.flowMeterBefore !== '' && test.flowMeterBefore != null ? `${test.flowMeterBefore} ${units}` : '--'}
                              </td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>
                                  {test.flowMeterAtLoad !== '' && test.flowMeterAtLoad != null ? `${test.flowMeterAtLoad} ${units}` : '--'}
                              </td>
                              <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>
                                  {delta !== null ? `${delta.toFixed(2)} ${units}` : '--'}
                              </td>
                              {anyDeflection && (
                                  <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>
                                      {deflectionDelta !== null ? `${deflectionDelta.toFixed(3)} ${deflUnits}` : '--'}
                                  </td>
                              )}
                              {anyPermSet && (
                                  <td className="force-val" style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem', color: permSet !== null && Math.abs(permSet) > 0.001 ? '#cc0000' : 'inherit' }}>
                                      {permSet !== null ? `${permSet.toFixed(3)} ${deflUnits}` : '--'}
                                  </td>
                              )}
                              {anyTime && (
                                  <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.localTime}</td>
                              )}
                              <td style={{ verticalAlign: 'middle', paddingTop: '8px', fontSize: '0.78rem' }}>{test.testDuration}</td>
                              <td className="accept-val" style={{ color: test.accept === 'YES' ? '#006600' : '#cc0000', verticalAlign: 'middle', paddingTop: '8px' }}>{test.accept}</td>
                          </tr>
                      );
                  })}
              </tbody>
          </table>
      );
  } else if (certLayout === 'spreader-beam') {
      const globalPP = parseInt(formData.numPickPoints) || 2;
      const activeTests = formData.spreaderTests.slice(0, parseInt(formData.numTests));
      const numPP = Math.max(globalPP, ...activeTests.map(t => (t.pickPointStart || 0) + (t.numPickPoints ?? globalPP)));
      const ppColWidth = numPP >= 5 ? '58px' : numPP >= 3 ? '70px' : '85px';
      const ppFontSize = numPP >= 5 ? '0.58rem' : '0.65rem';
      const valFontSize = numPP >= 5 ? '0.75rem' : '0.85rem';
      content = (
          <table className="cert-table" style={{ tableLayout: 'fixed', width: '100%' }}>
              <thead>
                  <tr>
                      <th style={{ width: '28px' }}>Item</th>
                      <th>Description</th>
                      <th style={{ width: '45px', fontSize: '0.6rem' }}>Time</th>
                      <th style={{ width: '50px', fontSize: '0.6rem' }}>Dur.</th>
                      {formData.pickPoints.slice(0, numPP).map((pp, i) => (
                          <th key={i} style={{ width: ppColWidth, fontSize: ppFontSize }}>{pp.label || `PP ${i+1}`}</th>
                      ))}
                      <th style={{ width: numPP >= 5 ? '65px' : '80px', fontSize: ppFontSize }}>Total</th>
                      <th style={{ width: '38px', fontSize: '0.6rem' }}>Accept</th>
                  </tr>
              </thead>
              <tbody>
                  <tr>
                      <td colSpan={5 + numPP} className="text-left" style={{ paddingBottom: '4px', paddingTop: '4px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '12px', rowGap: '1px', fontSize: '0.7rem' }}>
                              <div><strong style={{ color: '#555' }}>Beam Manufacturer:</strong> {formData.beamManufacturer || formData.equipmentManufacturer || 'N/A'}</div>
                              <div><strong style={{ color: '#555' }}>Beam S/N:</strong> {formData.beamSerial || formData.equipmentSerial || 'N/A'}</div>
                              {formData.beamLength && formData.beamLength !== 'N/A' && <div><strong style={{ color: '#555' }}>Length:</strong> {formData.beamLength}</div>}
                              <div><strong style={{ color: '#555' }}>Beam WLL:</strong> {formData.beamWll || formData.equipmentWll || 'N/A'}</div>
                              <div><strong style={{ color: '#555' }}>Target Test Load:</strong> {formData.targetLoad || 'N/A'}</div>
                          </div>
                      </td>
                  </tr>
                  {formData.spreaderTests
                      .slice(0, parseInt(formData.numTests))
                      .map((test, index) => (
                          <tr key={index}>
                              <td style={{ verticalAlign: 'top', paddingTop: '6px', fontSize: '0.8rem' }}>{index + 1}</td>
                              <td className="text-left" style={{ paddingTop: '6px', paddingBottom: '4px', overflow: 'hidden' }}>
                                  <div className="font-bold" style={{ fontSize: '0.82rem', color: '#1a3a6c', borderBottom: '1px solid #1a3a6c', paddingBottom: '1px', marginBottom: '2px', lineHeight: '1.15' }}>
                                      {test.itemDescription || formData.equipmentTested || 'Spreader Beam Load Test'}
                                  </div>
                                  <div style={{ fontSize: '0.65rem', marginTop: '1px', lineHeight: '1.2' }}>
                                      <strong>Type:</strong> {test.loadType} | <strong>TEST LOAD:</strong> {test.wllPercentage || '100%'} WLL
                                  </div>
                              </td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '6px', fontSize: '0.72rem' }}>{test.localTime}</td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '6px', fontSize: '0.72rem' }}>{test.testDuration}</td>
                              {Array.from({ length: numPP }, (_, ppIdx) => {
                                  const testPPCount = test.numPickPoints ?? globalPP;
                                  const start = test.pickPointStart || 0;
                                  const inUse = ppIdx >= start && ppIdx < start + testPPCount;
                                  const ppd = inUse ? test.pickPointData[ppIdx - start] : null;
                                  return (
                                      <td key={ppIdx} className="force-val" style={{ fontSize: valFontSize, verticalAlign: 'middle', paddingTop: '6px', color: inUse ? undefined : '#999' }}>
                                          {inUse ? (ppd?.measuredForce ? `${Number(String(ppd.measuredForce).replace(/,/g, '')).toLocaleString()} lbs` : '--') : '—'}
                                      </td>
                                  );
                              })}
                              <td className="force-val" style={{ fontSize: valFontSize, fontWeight: 700, verticalAlign: 'middle', paddingTop: '6px' }}>
                                  {(() => {
                                      const testPPCount = test.numPickPoints ?? globalPP;
                                      const total = test.pickPointData.slice(0, testPPCount).reduce((sum, ppd) => {
                                          const val = parseFloat(String(ppd?.measuredForce || '').replace(/,/g, ''));
                                          return sum + (isNaN(val) ? 0 : val);
                                      }, 0);
                                      return total > 0 ? `${total.toLocaleString()} lbs` : '--';
                                  })()}
                              </td>
                              <td className="accept-val" style={{ color: test.accept === 'YES' ? '#006600' : '#cc0000', verticalAlign: 'middle', paddingTop: '6px', fontSize: '0.78rem' }}>{test.accept}</td>
                          </tr>
                      ))}
              </tbody>
          </table>
      );
  } else if (certLayout === 'dynamic' && testSchema) {
      const dynRows = (formData.dynamicTests || []).slice(0, parseInt(formData.numTests));
      const lo = testSchema.layout || {};
      const isDetailed = lo.rowStyle === 'detailed';
      const isExpanded = lo.descriptionPlacement === 'expanded';
      const testLabel = lo.testLabel || 'Item';
      const titleCol = (testSchema.columns || []).find(c => c.role === 'title');
      // Fallback for schemas that imply the description (per-test
      // `description` + descriptionPlacement) instead of marking a
      // role:'subtitle' column — otherwise it never prints. The row
      // title fallback is editor-only: in print the groupBy band
      // already shows the equipment name.
      const subtitleCol = (testSchema.columns || []).find(c => c.role === 'subtitle')
          || ((lo.descriptionPlacement || dynRows.some(t => t && t.description)) ? { key: 'description', label: 'Description' } : null);
      const tableCols = (testSchema.columns || []).filter(c => c.role !== 'title' && c.role !== 'subtitle');
      const conditionalVisible = {};
      tableCols.forEach(col => {
          if (col.showIf === 'any') {
              conditionalVisible[col.key] = dynRows.some(t => t[col.key] && String(t[col.key]).trim());
          } else {
              conditionalVisible[col.key] = true;
          }
      });
      const visibleCols = tableCols.filter(c => conditionalVisible[c.key]);
      const groupTableCols = [];
      (testSchema.groups || []).forEach(group => {
          const anyToggled = dynRows.some(t => t[group.toggleKey]);
          if (anyToggled) {
              (group.fields || []).filter(f => f.addToTable).forEach(f => {
                  groupTableCols.push({ ...f, _groupKey: group.key });
              });
          }
      });
      // The title/description column only earns its place when the
      // schema has a role:'title' column. Without one (equipment name
      // in the groupBy band, description in its own expanded row or
      // the inline Details column) it rendered as a wide blank cell
      // on every test row.
      const hasTitleCell = !!titleCol;
      const totalCols = 1 + (hasTitleCell ? 1 : 0) + visibleCols.length + groupTableCols.length;
      const baseFontSize = isDetailed ? '0.82rem' : '0.78rem';
      const cellPad = isDetailed ? '10px' : '6px';

      const groupByKey = lo.groupBy || null;
      let lastGroupVal = null;

      const renderDataCell = (col, test) => {
          const val = test[col.key];
          const display = val != null && String(val).trim() ? String(val) : '--';
          const isForce = col.format === 'force';
          const isAccept = col.format === 'accept';
          return (
              <td key={col.key}
                  className={isForce ? 'force-val' : isAccept ? 'accept-val' : ''}
                  style={{
                      verticalAlign: 'middle', paddingTop: cellPad, fontSize: baseFontSize,
                      color: isAccept ? (val === 'YES' ? '#006600' : '#cc0000') : undefined
                  }}>
                  {display}
              </td>
          );
      };

      content = (
          <table className="cert-table">
              <thead>
                  <tr>
                      <th style={{ width: '32px' }}>{testLabel}</th>
                      {hasTitleCell && <th>{titleCol?.label || 'Equipment / Description'}</th>}
                      {!isExpanded && subtitleCol && <th style={{ fontSize: '0.65rem' }}>Details</th>}
                      {visibleCols.map(col => (
                          <th key={col.key} style={{ width: col.width || '78px', fontSize: col.width && parseInt(col.width) < 60 ? '0.65rem' : undefined }}>{col.label}</th>
                      ))}
                      {groupTableCols.map(col => (
                          <th key={col.key} style={{ width: col.tableWidth || '82px', fontSize: '0.65rem' }}>{col.tableLabel || col.label}</th>
                      ))}
                  </tr>
              </thead>
              <tbody>
                  <tr>
                      <td colSpan={totalCols + (!isExpanded && subtitleCol ? 1 : 0)} className="text-left" style={{ paddingBottom: '8px' }}>
                          <div style={{ marginBottom: '4px', fontSize: '0.75rem' }}>
                              <strong style={{ color: '#555' }}>Test Type:</strong> {testSchema.testType || 'Load Test'}
                          </div>
                          {(testSchema.headerFields || []).length > 0 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '15px', rowGap: '2px', fontSize: '0.75rem' }}>
                                  {testSchema.headerFields.map(hf => (
                                      formData[hf.key] ? <div key={hf.key}><strong style={{ color: '#555' }}>{hf.label}:</strong> {formData[hf.key]}</div> : null
                                  ))}
                              </div>
                          )}
                      </td>
                  </tr>
                  {dynRows.map((test, index) => {
                      const rows = [];
                      if (groupByKey && test[groupByKey] !== lastGroupVal) {
                          lastGroupVal = test[groupByKey];
                          rows.push(
                              <tr key={`grp-${index}`}>
                                  <td colSpan={totalCols + (!isExpanded && subtitleCol ? 1 : 0)}
                                      style={{ background: '#1a3a6c', color: '#fff', fontWeight: 700, fontSize: '0.75rem', padding: '4px 8px', letterSpacing: '0.5px' }}>
                                      {lastGroupVal}
                                  </td>
                              </tr>
                          );
                      }
                      rows.push(
                          <tr key={index}>
                              <td style={{ verticalAlign: 'top', paddingTop: cellPad }}>{index + 1}</td>
                              {hasTitleCell && (
                              <td className="text-left" style={{ paddingTop: cellPad, paddingBottom: cellPad }}>
                                  {titleCol && (
                                      <div className="font-bold" style={{ fontSize: isDetailed ? '0.88rem' : '0.82rem', color: '#1a3a6c', borderBottom: '1px solid #1a3a6c', paddingBottom: '1px', marginBottom: isExpanded ? '2px' : '4px', lineHeight: '1.15' }}>
                                          {test[titleCol.key] || 'Equipment under test'}
                                      </div>
                                  )}
                                  {!isExpanded && subtitleCol && test[subtitleCol.key] && (
                                      <div style={{ fontSize: '0.7rem', marginTop: '2px', fontStyle: 'italic', lineHeight: '1.25' }}>
                                          {test[subtitleCol.key]}
                                      </div>
                                  )}
                              </td>
                              )}
                              {!isExpanded && subtitleCol && (
                                  <td className="text-left" style={{ verticalAlign: 'top', paddingTop: cellPad, fontSize: '0.68rem', fontStyle: 'italic', lineHeight: '1.25', maxWidth: '180px' }}>
                                      {test[subtitleCol.key] || ''}
                                  </td>
                              )}
                              {visibleCols.map(col => renderDataCell(col, test))}
                              {groupTableCols.map(col => {
                                  const group = (testSchema.groups || []).find(g => g.key === col._groupKey);
                                  const toggled = group && test[group.toggleKey];
                                  return (
                                      <td key={col.key} className="force-val" style={{ verticalAlign: 'middle', paddingTop: cellPad, fontSize: baseFontSize }}>
                                          {toggled && test[col.key] ? test[col.key] : '--'}
                                      </td>
                                  );
                              })}
                          </tr>
                      );
                      if (isExpanded && subtitleCol && test[subtitleCol.key]) {
                          rows.push(
                              <tr key={`desc-${index}`}>
                                  <td></td>
                                  <td colSpan={totalCols + (!isExpanded && subtitleCol ? 1 : 0) - 1} className="text-left"
                                      style={{ paddingTop: '2px', paddingBottom: cellPad, fontSize: '0.7rem', fontStyle: 'italic', lineHeight: '1.3', borderBottom: '0.5px solid #ddd' }}>
                                      {test[subtitleCol.key]}
                                  </td>
                              </tr>
                          );
                      }
                      return rows;
                  })}
                  {lo.showSummary && lo.summaryColumns?.length > 0 && (
                      <tr style={{ borderTop: '2px solid #1a3a6c', fontWeight: 700 }}>
                          <td colSpan={hasTitleCell ? 2 : 1} className="text-left" style={{ fontSize: baseFontSize, color: '#1a3a6c' }}>SUMMARY</td>
                          {!isExpanded && subtitleCol && <td></td>}
                          {visibleCols.map(col => {
                              const sc = lo.summaryColumns.find(s => s.key === col.key);
                              if (!sc) return <td key={col.key}></td>;
                              let val;
                              const nums = dynRows.map(t => parseFloat(String(t[col.key] || '').replace(/,/g, ''))).filter(n => !isNaN(n));
                              if (sc.operation === 'sum') val = nums.reduce((a, b) => a + b, 0);
                              else if (sc.operation === 'max') val = nums.length ? Math.max(...nums) : 0;
                              else if (sc.operation === 'count') val = dynRows.length;
                              else val = nums.reduce((a, b) => a + b, 0);
                              return (
                                  <td key={col.key} className="force-val" style={{ fontSize: baseFontSize, color: '#1a3a6c' }}>
                                      {sc.label ? `${sc.label}: ` : ''}{val != null ? val.toLocaleString() : '--'}
                                  </td>
                              );
                          })}
                          {groupTableCols.map(col => <td key={col.key}></td>)}
                      </tr>
                  )}
              </tbody>
          </table>
      );
  } else {
      content = (
          <table className="cert-table">
              <thead>
                  <tr>
                      <th style={{ width: '34px' }}>Item</th>
                      <th>Item Description</th>
                      <th style={{ width: '62px' }}>Local Time</th>
                      <th style={{ width: '62px' }}>Test Dur.</th>
                      {(formData.hooks || []).map((hook, hIdx) => (
                          <th key={hIdx} style={{ width: '80px', fontSize: '0.65rem' }}>{hook.name || `Hook ${hIdx + 1}`}</th>
                      ))}
                      <th style={{ width: '85px', fontSize: '0.65rem' }}>Total</th>
                      <th style={{ width: '48px' }}>Accept</th>
                  </tr>
              </thead>
              <tbody>
                  <tr>
                      <td colSpan={4 + (formData.hooks || []).length + 2} className="text-left" style={{ paddingBottom: '4px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: '15px', rowGap: '2px', marginBottom: '2px', fontSize: '0.75rem' }}>
                              <div><strong style={{ color: '#555' }}>Crane Manufacturer:</strong> {formData.equipmentManufacturer || 'N/A'}</div>
                              <div><strong style={{ color: '#555' }}>Crane S/N:</strong> {formData.equipmentSerial || 'N/A'}</div>
                              <div><strong style={{ color: '#555' }}>Crane WLL:</strong> {formData.equipmentWll || 'N/A'}</div>
                              <div><strong style={{ color: '#555' }}>Target Test Load:</strong> {formData.targetLoad || 'N/A'}</div>
                          </div>
                      </td>
                  </tr>
                  {formData.tests
                      .slice(0, parseInt(formData.numTests))
                      .map((test, index) => (
                          <tr key={index}>
                              <td style={{ verticalAlign: 'top', paddingTop: '3px' }}>{index + 1}</td>
                              <td className="text-left" style={{ paddingTop: '3px', paddingBottom: '3px' }}>
                                  <div className="font-bold" style={{ fontSize: '0.8rem', color: '#1a3a6c', borderBottom: '1px solid #1a3a6c', paddingBottom: '1px', marginBottom: '2px', lineHeight: '1.2' }}>
                                      {test.itemDescription || formData.equipmentTested}
                                  </div>
                                  <div style={{ fontSize: '0.68rem', marginTop: '1px' }}>
                                      <strong>Type:</strong> {test.loadType} | <strong>TEST LOAD:</strong> {test.wllPercentage || '100%'} WLL
                                  </div>
                              </td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '3px', fontSize: '0.75rem' }}>{test.localTime}</td>
                              <td style={{ verticalAlign: 'middle', paddingTop: '3px', fontSize: '0.75rem' }}>{test.testDuration}</td>
                              {(formData.hooks || []).map((hook, hIdx) => {
                                  const force = test.hookData && test.hookData[hIdx]?.measuredForce;
                                  const num = parseFloat(String(force || '').replace(/,/g, ''));
                                  return (
                                      <td key={hIdx} className="force-val" style={{ fontSize: '0.8rem', verticalAlign: 'middle', paddingTop: '3px' }}>
                                          {force && String(force).trim() ? `${isNaN(num) ? force : num.toLocaleString()} lbs` : '--'}
                                      </td>
                                  );
                              })}
                              <td className="force-val" style={{ fontSize: '0.8rem', fontWeight: 700, verticalAlign: 'middle', paddingTop: '3px' }}>
                                  {(() => {
                                      const total = (formData.hooks || []).reduce((sum, _, hIdx) => {
                                          const raw = test.hookData && test.hookData[hIdx]?.measuredForce;
                                          const val = parseFloat(String(raw || '').replace(/,/g, ''));
                                          return sum + (isNaN(val) ? 0 : val);
                                      }, 0);
                                      return total > 0 ? `${total.toLocaleString()} lbs` : '--';
                                  })()}
                              </td>
                              <td className="accept-val" style={{ color: test.accept === 'YES' ? '#006600' : '#cc0000', verticalAlign: 'middle', paddingTop: '3px' }}>{test.accept}</td>
                          </tr>
                      ))}
              </tbody>
          </table>
      );
  }
  return content;
}

function FooterSection({ formData }) {
  let content = null;
  content = (
      <>
          <div className="cert-footer-grid" style={{ marginTop: '3px' }}>
              <div className="cert-box">
                  <div className="label-top">Project Manager:</div>
                  <div className="content-val">{formData.projectMgr}</div>
              </div>
              <div className="cert-box">
                  <div className="label-top">Date:</div>
                  <div className="content-val">{formData.testDate}</div>
              </div>
              <div className="cert-box signature-row">
                  <div className="label-top">Signature:</div>
                  <div className="signature-font">{formData.projectMgr}</div>
              </div>
              <div className="cert-box">
                  <div className="label-top">Test Results:</div>
                  <div className="content-val font-bold">{formData.testResults}</div>
              </div>
          </div>
          {/* Customer Signature */}
          {formData.customerSignature && (
              <div style={{ marginTop: '8px', display: 'flex', alignItems: 'flex-end', gap: '16px', borderTop: '0.5px solid #eee', paddingTop: '8px' }}>
                  <div style={{ flex: 1 }}>
                      <div style={{ fontSize: '0.65rem', color: '#888', marginBottom: '2px' }}>Customer Acknowledgement:</div>
                      <img src={formData.customerSignature} alt="Customer Signature" style={{ maxHeight: '60px', maxWidth: '250px' }} />
                  </div>
                  <div style={{ fontSize: '0.65rem', color: '#888' }}>
                      Date: {formData.customerSignedAt ? new Date(formData.customerSignedAt).toLocaleDateString() : new Date().toLocaleDateString()}
                  </div>
              </div>
          )}
      </>
  );
  return content;
}

const SECTION_LABELS = { header: 'Header', infoGrid: 'Details', testTable: 'Test table', footer: 'Signature' };

/** Page 1 sections, drag-reorderable on screen when onReorder is given. */
function MainPage({ formData, certLayout, testSchema, hasPage2, onReorder }) {
  const drag = useRef(null);
  const [overId, setOverId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const order = (formData.sectionOrder || DEFAULT_SECTION_ORDER).filter(id => MAIN_SECTIONS.includes(id));

  const end = () => {
    if (drag.current && overId && drag.current !== overId && onReorder) {
      const full = [...(formData.sectionOrder || DEFAULT_SECTION_ORDER)];
      const from = full.indexOf(drag.current), to = full.indexOf(overId);
      if (from > -1 && to > -1) { full.splice(from, 1); full.splice(to, 0, drag.current); onReorder(full); }
    }
    drag.current = null; setOverId(null); setDragId(null);
  };

  const render = (id) => {
    switch (id) {
      case 'header': return <HeaderSection />;
      case 'infoGrid': return <InfoGrid formData={formData} />;
      case 'testTable': return <TestTable formData={formData} certLayout={certLayout} testSchema={testSchema} />;
      case 'footer': return <FooterSection formData={formData} />;
      default: return null;
    }
  };

  return (
    <div className="cert-main-page">
      {order.map(id => (
        <div key={id} data-section={id}
          className={`cert-section-wrapper${dragId === id ? ' dragging' : ''}`}
          draggable={!!onReorder}
          onDragStart={() => { drag.current = id; setDragId(id); }}
          onDragOver={(e) => { e.preventDefault(); setOverId(id); }}
          onDragEnd={end}>
          {onReorder && <div className="cert-drag-handle no-print" title={`Drag to reorder: ${SECTION_LABELS[id]}`}>⋮⋮</div>}
          {overId === id && dragId && dragId !== id && <div className="cert-drop-indicator no-print" />}
          {render(id)}
        </div>
      ))}
      <PreviewFooterBand page={1} of={hasPage2 ? 2 : 1} />
    </div>
  );
}

function PageTwo({ formData, allChartStats, dataSets, aiLayoutOverrides, displayUnit, xUnit }) {
  const remainingSections = (formData.sectionOrder || ['header', 'infoGrid', 'testTable', 'footer', 'graphs', 'photos'])
      .filter(id => ['graphs', 'photos'].includes(id));
  const hasRemaining = remainingSections.some(id => {
      if (id === 'graphs') return allChartStats.length > 0;
      if (id === 'photos') return formData.photos && formData.photos.length > 0;
      return false;
  });
  if (!hasRemaining) return null;

  const chartCount = allChartStats.length;
  const photos = formData.photos || [];
  const photoCount = photos.length;
  const hasGraphs = chartCount > 0;
  const hasPhotos = photoCount > 0;
  const lo = aiLayoutOverrides; // AI layout overrides (if any)
      // Graphs/photos follow the saved section order (v1 always drew graphs first).
      const photosFirst = remainingSections.indexOf('photos') > -1 && remainingSections.indexOf('photos') < remainingSections.indexOf('graphs');
      const graphsOrder = photosFirst ? 2 : 1;
      const photosOrder = photosFirst ? 1 : 2;

  // --- Compute default layout ---
  // Page-2 usable height in px. Lowered from the old full-page value
  // because the repeating PDF header/footer now reserve top/bottom margin.
  const USABLE_PX = 800;
  const CHART_OVERHEAD = 22;
  const PHOTO_OVERHEAD = 28;
  const totalOverhead = (hasGraphs ? chartCount * CHART_OVERHEAD : 0) + (hasPhotos ? PHOTO_OVERHEAD : 0);
  const contentPx = USABLE_PX - totalOverhead;
  // Bias the page-2 split toward photos: give photos a larger share of
  // the space and cap graph height lower, so graphs are more compact and
  // photos render noticeably bigger.
  const defPhotoWeight = !hasPhotos ? 0 : photoCount === 1 ? 1.1 : photoCount === 2 ? 1.5 : photoCount <= 4 ? 1.9 : photoCount <= 6 ? 2.4 : 2.8;
  const defUnits = chartCount + defPhotoWeight;
  const defUnitPx = defUnits > 0 ? contentPx / defUnits : contentPx;
  const defChartH = hasGraphs ? Math.max(70, Math.min(260, Math.floor(defUnitPx))) : 0;
  const defPhotoCols = photoCount <= 2 ? photoCount : photoCount <= 4 ? 2 : 3;
  const defPhotoRows = hasPhotos ? Math.ceil(photoCount / defPhotoCols) : 0;
  const defPhotoTotalPx = hasPhotos ? Math.max(100, Math.floor(defUnitPx * defPhotoWeight)) : 0;
  const defPhotoItemH = hasPhotos ? Math.max(70, Math.floor((defPhotoTotalPx - (defPhotoRows - 1) * 6) / defPhotoRows)) : 0;

  // --- Apply AI overrides or use defaults ---
  // Charts are kept at a UNIFORM height so multiple load-test graphs
  // render at the same size. We still honor the AI's overall space
  // budget (sum of its chartHeights) but distribute it evenly.
  const aiHeights = Array.isArray(lo?.chartHeights) && lo.chartHeights.length
      ? lo.chartHeights
      : null;
  const uniformChartH = aiHeights
      ? Math.round(aiHeights.reduce((a, b) => a + b, 0) / aiHeights.length)
      : defChartH;
  const chartHeights = allChartStats.map(() => uniformChartH);
  const photoCols = lo?.photoCols ?? defPhotoCols;
  const photoItemHeight = lo?.photoHeight ?? defPhotoItemH;
  // Photos-only page 2: build fixed-height rows that exactly fill the
  // printed page. Heights must be explicit pixels — fr/flex sizing has
  // no definite container height in print and breaks across pages.
  const photosFillPage = hasPhotos && !hasGraphs;
  const PHOTO_GAP = 8;
  const PHOTO_CONTENT_W = 760;
  const photoBudget = USABLE_PX - PHOTO_OVERHEAD;
  const pickRowCount = (count) => {
      if (count <= 1) return 1;
      // Score each row count by how large photos render, assuming
      // typical 3:4 portrait site photos, discounted by empty cell space.
      let best = 1, bestScore = 0;
      for (let r = 1; r <= Math.min(count, 5); r++) {
          const perRow = Math.ceil(count / r);
          const cellW = (PHOTO_CONTENT_W - (perRow - 1) * PHOTO_GAP) / perRow;
          const cellH = (photoBudget - (r - 1) * PHOTO_GAP) / r;
          const w = Math.min(cellW, cellH * 0.75);
          const h = Math.min(cellH, w / 0.75);
          const fill = (w * h) / (cellW * cellH);
          const score = w * h * fill;
          if (score > bestScore) { best = r; bestScore = score; }
      }
      return best;
  };
  const fillRowCount = photosFillPage ? pickRowCount(photoCount) : 1;
  const fillRowH = Math.floor((photoBudget - (fillRowCount - 1) * PHOTO_GAP) / fillRowCount);
  const fillRows = [];
  if (photosFillPage) {
      const base = Math.floor(photoCount / fillRowCount);
      let extra = photoCount % fillRowCount;
      let idx = 0;
      for (let r = 0; r < fillRowCount; r++) {
          const take = base + (extra > 0 ? 1 : 0);
          if (extra > 0) extra--;
          fillRows.push(photos.slice(idx, idx + take));
          idx += take;
      }
  }
  const pageBreaks = lo?.graphPageBreaks || formData.graphPageBreaks || {};
  const graphSpacing = lo?.graphSpacing ?? (chartCount >= 4 ? 3 : 6);

  // Photos sharing the page with graphs: size photo rows to absorb the
  // leftover page height (explicit px — print has no definite flex height).
  const mixedCols = photoCount === 1 ? 1 : photoCols;
  const mixedRows = hasPhotos ? Math.ceil(photoCount / mixedCols) : 0;
  const chartsPx = hasGraphs ? chartCount * (uniformChartH + CHART_OVERHEAD) + (chartCount - 1) * graphSpacing : 0;
  const mixedPhotoArea = Math.max(0, USABLE_PX - PHOTO_OVERHEAD - chartsPx - (hasGraphs ? 6 : 0));
  const mixedItemH = hasPhotos && !photosFillPage
      ? Math.max(photoItemHeight, Math.floor((mixedPhotoArea - (mixedRows - 1) * 6) / mixedRows))
      : photoItemHeight;

  return (
      <div className="certificate-paper cert-page-2" style={{ paddingLeft: '44px', pageBreakBefore: 'always', breakBefore: 'page', display: 'flex', flexDirection: 'column', minHeight: '275mm' }}>
          <PreviewHeaderBand />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              {/* Graphs */}
              {hasGraphs && allChartStats.map((stats, idx) => {
                  const h = chartHeights[idx] ?? defChartH;
                  const shouldBreak = pageBreaks[idx] || false;
                  return (
                      <div key={idx} className="cert-chart-section" style={{
                          pageBreakInside: 'avoid',
                          breakInside: 'avoid',
                          pageBreakBefore: shouldBreak ? 'always' : 'auto',
                          breakBefore: shouldBreak ? 'page' : 'auto',
                          marginTop: idx === 0 ? 0 : graphSpacing,
                          marginBottom: 0,
                          padding: '3px 4px',
                          flex: hasPhotos ? '0 0 auto' : `1 1 ${h}px`,
                                  order: graphsOrder,
                          minHeight: `${Math.min(h, 80)}px`
                      }}>
                          <div className="cert-chart-header" style={{ fontSize: chartCount >= 3 ? '0.6rem' : '0.7rem', marginBottom: '2px', paddingBottom: '2px' }}>
                              {chartCount > 1 ? `LOAD TEST GRAPH #${idx + 1} (${dataSets[idx]?.name || 'N/A'})` : (dataSets[idx]?.name || 'LOAD TEST GRAPH')}
                          </div>
                          <div className="cert-chart-container" style={{ height: `${h}px` }}>
                              <CertChart
                                  stats={stats}
                                  yAxisLabel={dataSets[idx]?.yAxisLabel || `Weight (${displayUnit === 'tons' ? 'tons' : 'lbs'})`}
                                  xAxisLabel={`Elapsed Time (${xUnit === 'hour' ? 'hr' : 'min'})`}
                                  isPrint={true}
                              />
                          </div>
                      </div>
                  );
              })}

              {/* Photos-only page: fixed-height rows sized to fill the printed page */}
              {photosFillPage && (
                  <div className="cert-photos-section" style={{ marginTop: 0, padding: '4px 4px 6px', flex: '0 0 auto', order: photosOrder }}>
                      <div className="cert-photos-header" style={{ fontSize: '0.65rem', marginBottom: '4px', paddingBottom: '2px' }}>SITE PHOTOS</div>
                      {fillRows.map((rowPhotos, r) => (
                          <div key={r} style={{ display: 'flex', gap: `${PHOTO_GAP}px`, height: `${fillRowH}px`, marginTop: r > 0 ? `${PHOTO_GAP}px` : 0 }}>
                              {rowPhotos.map((photo, i) => (
                                  <div key={i} style={{ flex: 1, overflow: 'hidden', border: '0.75px solid #000' }}>
                                      <img src={photo} alt={`Site photo ${r * rowPhotos.length + i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#f9f9f9', display: 'block' }} />
                                  </div>
                              ))}
                          </div>
                      ))}
                  </div>
              )}
              {/* Photos sharing the page with graphs — compact adaptive grid */}
              {hasPhotos && !photosFillPage && (
                  <div className="cert-photos-section" style={{
                      marginTop: hasGraphs ? '6px' : 0,
                      padding: '4px 4px 6px',
                      flex: '0 0 auto',
                              order: photosOrder
                  }}>
                      <div className="cert-photos-header" style={{ fontSize: '0.65rem', marginBottom: '4px', paddingBottom: '2px' }}>SITE PHOTOS</div>
                      <div style={{
                          display: 'grid',
                          gridTemplateColumns: photoCount === 1 ? '1fr' : `repeat(${photoCols}, 1fr)`,
                          gap: '6px',
                          justifyItems: photoCount === 1 ? 'center' : 'stretch'
                      }}>
                          {photos.map((photo, index) => (
                              <div key={index} style={{
                                  overflow: 'hidden',
                                  border: '0.75px solid #000',
                                  height: `${mixedItemH}px`,
                                  maxWidth: photoCount === 1 ? '60%' : '100%'
                              }}>
                                  <img src={photo} alt={`Site photo ${index + 1}`} style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#f9f9f9', display: 'block' }} />
                              </div>
                          ))}
                      </div>
                  </div>
              )}
          </div>

          {/* Screen-only footer (disclaimer + page number); the printed
              copy comes from the repeating native PDF footer. */}
          <div style={{ marginTop: 'auto' }}>
              <PreviewFooterBand page={2} of={2} />
          </div>
      </div>
  );
}

/**
 * The whole certificate. `allChartStats` comes from certChartStats(); the paper
 * is white with black text in both themes, like the PDF.
 */
export default function CertDocument({ formData, certLayout, testSchema, dataSets = [], allChartStats = [], aiLayoutOverrides = null, displayUnit = 'lbs', xUnit = 'min', onReorder }) {
  const sections = formData.sectionOrder || DEFAULT_SECTION_ORDER;
  const hasPage2 = sections.some(id => (id === 'graphs' && allChartStats.length > 0) || (id === 'photos' && formData.photos?.length > 0));
  return (
    <div className="cert-doc">
      <div className="certificate-paper" style={{ paddingLeft: '44px' }}>
        <MainPage formData={formData} certLayout={certLayout} testSchema={testSchema} hasPage2={hasPage2} onReorder={onReorder} />
      </div>
      <PageTwo formData={formData} allChartStats={allChartStats} dataSets={dataSets} aiLayoutOverrides={aiLayoutOverrides} displayUnit={displayUnit} xUnit={xUnit} />
    </div>
  );
}

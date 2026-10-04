import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const th = 'padding:6px 8px;border:1px solid #e2e8f0;text-align:left;font-size:11px;background:#f1f5f9;';
const td = 'padding:6px 8px;border:1px solid #e2e8f0;font-size:11px;';
const dates = (r) => r.start_date === r.end_date ? r.start_date : `${r.start_date} → ${r.end_date}`;
const move = (r) => `${r.from_station}${r.previous_station ? ` → ${r.previous_station}` : ''} → ${r.to_station}${r.returned_early ? ' (returned early)' : ''}`;
const scope = (s) => s === 'in_battalion' ? 'In Battalion' : 'Out of Battalion';

const table = (title, heads, rows) => `
  <h3 style="font-size:13px;margin:18px 0 6px;text-transform:uppercase;letter-spacing:.05em;">${title}</h3>
  <table style="width:100%;border-collapse:collapse;">
    <thead><tr>${heads.map(h => `<th style="${th}">${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td style="${td}">${esc(c)}</td>`).join('')}</tr>`).join('') : `<tr><td style="${td}" colspan="${heads.length}">None in this period</td></tr>`}</tbody>
  </table>`;

const stationRows = (d) => d.by_station.map(s => [s.station, s.received, s.received_hours, s.sent, s.sent_hours, s.received_hours - s.sent_hours]);
const reasonRows = (d) => d.by_reason.map(r => [r.reason, r.count, r.in_battalion, r.out_of_battalion, r.days, r.hours]);
const personnelRows = (d) => d.by_personnel.map(p => [p.name, p.home_station, p.stations.join(', '), p.details, p.days, p.hours]);
const recordRows = (d) => d.records.map(r => [dates(r), r.personnel_name, move(r), scope(r.scope), r.reason, r.days, r.hours, r.created_by]);

const STATION_H = ['Station', 'Received', 'Hours In', 'Sent Out', 'Hours Out', 'Net Hours'];
const REASON_H = ['Reason', 'Details', 'In Batt.', 'Out of Batt.', 'Days', 'Hours'];
const PERSONNEL_H = ['Name', 'Home', 'Filled In At', 'Details', 'Days', 'Hours'];
const RECORD_H = ['Dates', 'Personnel', 'Move', 'Scope', 'Reason', 'Days', 'Hours', 'By'];

export const fillInPrintHtml = (d) => `
  <div class="stats-grid" style="grid-template-columns: repeat(6, 1fr);">
    <div class="stat-box"><div class="value" style="color:#14b8a6;">${d.total_details || 0}</div><div class="label">Details</div></div>
    <div class="stat-box"><div class="value">${d.unique_personnel || 0}</div><div class="label">Personnel</div></div>
    <div class="stat-box"><div class="value">${d.total_days || 0}</div><div class="label">Fill-In Days</div></div>
    <div class="stat-box"><div class="value" style="color:#14b8a6;">${d.total_hours || 0}</div><div class="label">Fill-In Hours</div></div>
    <div class="stat-box"><div class="value" style="color:#3b82f6;">${d.in_battalion || 0}</div><div class="label">In Battalion</div></div>
    <div class="stat-box"><div class="value" style="color:#a855f7;">${d.out_of_battalion || 0}</div><div class="label">Out of Battalion</div></div>
  </div>
  <p style="font-size:10px;color:#64748b;">Hours = fill-in days × ${d.hours_per_day} h. Re-routes: ${d.reroutes || 0} · Returns: ${d.returns || 0}</p>
  ${table('By Station', STATION_H, stationRows(d))}
  ${table('By Reason', REASON_H, reasonRows(d))}
  ${table('By Personnel', PERSONNEL_H, personnelRows(d))}
  ${table('Detail Records', RECORD_H, recordRows(d))}
`;

export const fillInCsv = (d) => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const line = (arr) => arr.map(q).join(',');
  const out = ['FILL-IN / DETAIL SUMMARY', line(['Period', `${d.start_date} to ${d.end_date}`]), line(['Generated', new Date().toLocaleString()]),
    line(['Details', d.total_details]), line(['Personnel', d.unique_personnel]), line(['Fill-In Days', d.total_days]), line(['Fill-In Hours', d.total_hours]),
    line(['In Battalion', d.in_battalion]), line(['Out of Battalion', d.out_of_battalion]), line(['Re-routes', d.reroutes]), line(['Returns', d.returns]), ''];
  [['BY STATION', STATION_H, stationRows(d)], ['BY REASON', REASON_H, reasonRows(d)], ['BY PERSONNEL', PERSONNEL_H, personnelRows(d)], ['DETAIL RECORDS', RECORD_H, recordRows(d)]]
    .forEach(([title, heads, rows]) => { out.push(title, line(heads), ...rows.map(line), ''); });
  return out.join('\n');
};

export const fillInPdf = (d, tenantName) => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 18;
  doc.setFontSize(18); doc.setTextColor(40);
  doc.text('Fill-In / Detail Summary', pageWidth / 2, y, { align: 'center' }); y += 7;
  doc.setFontSize(10); doc.setTextColor(100);
  doc.text(`${tenantName || ''}  |  ${d.start_date} to ${d.end_date}  |  Generated ${new Date().toLocaleDateString()}`, pageWidth / 2, y, { align: 'center' }); y += 8;

  autoTable(doc, {
    startY: y,
    head: [['Details', 'Personnel', 'Fill-In Days', 'Fill-In Hours', 'In Battalion', 'Out of Battalion', 'Re-routes', 'Returns']],
    body: [[d.total_details, d.unique_personnel, d.total_days, d.total_hours, d.in_battalion, d.out_of_battalion, d.reroutes, d.returns]],
    theme: 'grid', styles: { fontSize: 9, halign: 'center' }, headStyles: { fillColor: [20, 184, 166] }, margin: { left: 14, right: 14 }
  });
  y = doc.lastAutoTable.finalY + 8;

  [['By Station', STATION_H, stationRows(d)], ['By Reason', REASON_H, reasonRows(d)], ['By Personnel', PERSONNEL_H, personnelRows(d)], ['Detail Records', RECORD_H, recordRows(d)]]
    .forEach(([title, heads, rows]) => {
      if (y + 20 > doc.internal.pageSize.getHeight() - 15) { doc.addPage(); y = 18; }
      doc.setFontSize(11); doc.setTextColor(40); doc.text(title, 14, y); y += 3;
      autoTable(doc, {
        startY: y, head: [heads], body: rows.length ? rows : [['None in this period', ...heads.slice(1).map(() => '')]],
        theme: 'striped', styles: { fontSize: 8 }, headStyles: { fillColor: [71, 85, 105] }, margin: { left: 14, right: 14 }
      });
      y = doc.lastAutoTable.finalY + 8;
    });
  doc.save(`fill-in-summary-${d.start_date}-to-${d.end_date}.pdf`);
};

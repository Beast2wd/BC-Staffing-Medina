import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const range = (d) => `${d.start_date || '-'} → ${d.end_date || 'ongoing'}`;
const departed = (a) => `${a.departure_date || '-'}${a.departure_time ? ` @ ${a.departure_time}` : ''}`;
const returned = (a) => a.return_date ? `${a.return_date}${a.return_time ? ` @ ${a.return_time}` : ''}` : 'Still out';

const th = 'padding:6px 8px;border:1px solid #e2e8f0;text-align:left;font-size:11px;background:#f1f5f9;';
const td = 'padding:6px 8px;border:1px solid #e2e8f0;font-size:11px;';

const sectionHtml = (section, color) => {
  if (!section) return '';
  const stats = [
    ['Deployments', section.total_deployments],
    ['Personnel Deployed', section.unique_personnel],
    ['Deployment Days', section.total_deployment_days],
    ['Backfill OT Shifts', section.total_backfill_shifts],
    ['Backfill OT Hours', section.total_backfill_hours],
  ];
  return `
    <div class="section" style="page-break-inside:avoid;margin-top:18px;">
      <h2 style="color:${color};border-bottom:2px solid ${color};padding-bottom:4px;">${esc(section.deployment_type)} Deployment Summary</h2>
      <div class="stats-grid" style="grid-template-columns: repeat(5, 1fr);">
        ${stats.map(([l, v]) => `<div class="stat-box"><div class="value" style="color:${color};">${v || 0}</div><div class="label">${l}</div></div>`).join('')}
      </div>

      <h3 style="margin:14px 0 6px;font-size:13px;text-transform:uppercase;">Apparatus Sent Out</h3>
      ${section.apparatus?.length ? `
        <table style="width:100%;border-collapse:collapse;">
          <thead><tr><th style="${th}">Apparatus</th><th style="${th}">Incident / Location</th><th style="${th}">Departed Home Base</th><th style="${th}">Returned</th><th style="${th}">Notes</th></tr></thead>
          <tbody>${section.apparatus.map(a => `<tr>
            <td style="${td}font-weight:bold;">${esc(a.apparatus_name)}</td><td style="${td}">${esc(a.location || '-')}</td>
            <td style="${td}">${esc(departed(a))}</td><td style="${td}">${esc(returned(a))}</td><td style="${td}">${esc(a.notes || '-')}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<p style="color:#666;font-size:11px;font-style:italic;">No apparatus recorded for this period</p>'}

      <h3 style="margin:14px 0 6px;font-size:13px;text-transform:uppercase;">Deployed Personnel &amp; Overtime Backfill</h3>
      ${section.deployments?.length ? section.deployments.map(d => `
        <div style="border:1px solid #e2e8f0;border-radius:6px;margin-bottom:10px;page-break-inside:avoid;">
          <div style="display:flex;justify-content:space-between;padding:6px 10px;background:#f8fafc;font-size:12px;">
            <span><strong>${esc(d.personnel_name)}</strong> &middot; ${esc(d.location || 'No location')} &middot; ${esc(range(d))}</span>
            <span>Backfill: <strong>${d.backfill_hours || 0} hrs</strong> (${d.backfill_shifts || 0} shift${d.backfill_shifts === 1 ? '' : 's'})</span>
          </div>
          ${d.backfills?.length ? `
            <table style="width:100%;border-collapse:collapse;">
              <thead><tr><th style="${th}">Backfill Personnel</th><th style="${th}">Rank</th><th style="${th}">OT Date</th><th style="${th}text-align:right;">Hours</th><th style="${th}">Station</th></tr></thead>
              <tbody>${d.backfills.map(b => `<tr>
                <td style="${td}">${esc(b.personnel_name)}</td><td style="${td}">${esc(b.rank)}</td><td style="${td}">${esc(b.date)}</td>
                <td style="${td}text-align:right;">${b.hours}</td><td style="${td}">${esc(b.station_name)}</td>
              </tr>`).join('')}</tbody>
            </table>` : '<p style="padding:6px 10px;color:#666;font-size:11px;font-style:italic;margin:0;">No overtime backfill recorded</p>'}
        </div>`).join('') : `<p style="color:#666;font-size:11px;font-style:italic;">No ${esc(section.deployment_type)} deployments in this period</p>`}
    </div>`;
};

export const deploymentPrintHtml = (reportData) => `
  <div class="stats-grid" style="grid-template-columns: repeat(4, 1fr);">
    <div class="stat-box"><div class="value">${reportData.total_deployments || 0}</div><div class="label">Total Deployments</div></div>
    <div class="stat-box"><div class="value" style="color:#f97316;">${reportData.tifmas_deployments || 0}</div><div class="label">TIFMAS</div></div>
    <div class="stat-box"><div class="value" style="color:#3b82f6;">${reportData.emtf_deployments || 0}</div><div class="label">EMTF</div></div>
    <div class="stat-box"><div class="value" style="color:#22c55e;">${reportData.unique_personnel_deployed || 0}</div><div class="label">Personnel Deployed</div></div>
  </div>
  ${sectionHtml(reportData.tifmas, '#f97316')}
  ${sectionHtml(reportData.emtf, '#3b82f6')}
`;

export const deploymentCsv = (reportData) => {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [];
  lines.push(['Deployment Type', 'Deployed Personnel', 'Incident / Location', 'Deploy Start', 'Deploy End', 'Backfill Personnel', 'Rank', 'OT Date', 'OT Hours', 'Station'].map(q).join(','));
  [reportData.tifmas, reportData.emtf].filter(Boolean).forEach(section => {
    section.deployments.forEach(d => {
      if (!d.backfills?.length) {
        lines.push([section.deployment_type, d.personnel_name, d.location, d.start_date, d.end_date || 'ongoing', '(no backfill recorded)', '', '', '', ''].map(q).join(','));
      }
      (d.backfills || []).forEach(b => lines.push([section.deployment_type, d.personnel_name, d.location, d.start_date, d.end_date || 'ongoing', b.personnel_name, b.rank, b.date, b.hours, b.station_name].map(q).join(',')));
    });
  });
  lines.push('');
  lines.push(['Deployment Type', 'Apparatus', 'Incident / Location', 'Departed Home Base', 'Returned', 'Notes'].map(q).join(','));
  [reportData.tifmas, reportData.emtf].filter(Boolean).forEach(section => {
    section.apparatus.forEach(a => lines.push([section.deployment_type, a.apparatus_name, a.location, departed(a), returned(a), a.notes].map(q).join(',')));
  });
  lines.push('');
  lines.push(['Deployment Type', 'Deployments', 'Personnel Deployed', 'Deployment Days', 'Backfill OT Shifts', 'Backfill OT Hours'].map(q).join(','));
  [reportData.tifmas, reportData.emtf].filter(Boolean).forEach(s => lines.push([s.deployment_type, s.total_deployments, s.unique_personnel, s.total_deployment_days, s.total_backfill_shifts, s.total_backfill_hours].map(q).join(',')));
  return lines.join('\n');
};

export const deploymentPdf = (reportData, tenantName) => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 18;

  doc.setFontSize(18); doc.setTextColor(40);
  doc.text('Deployment Summary Report', pageWidth / 2, y, { align: 'center' }); y += 7;
  doc.setFontSize(10); doc.setTextColor(100);
  doc.text(`${tenantName || ''}  |  ${reportData.start_date} to ${reportData.end_date}  |  Generated ${new Date().toLocaleDateString()}`, pageWidth / 2, y, { align: 'center' }); y += 10;

  const ensureRoom = (needed) => { if (y + needed > doc.internal.pageSize.getHeight() - 15) { doc.addPage(); y = 18; } };

  [[reportData.tifmas, [249, 115, 22]], [reportData.emtf, [59, 130, 246]]].forEach(([section, rgb]) => {
    if (!section) return;
    ensureRoom(40);
    doc.setFontSize(14); doc.setTextColor(...rgb);
    doc.text(`${section.deployment_type} Deployment Summary`, 14, y); y += 2;
    doc.setDrawColor(...rgb); doc.line(14, y, pageWidth - 14, y); y += 6;

    autoTable(doc, {
      startY: y,
      head: [['Deployments', 'Personnel Deployed', 'Deployment Days', 'Backfill OT Shifts', 'Backfill OT Hours']],
      body: [[section.total_deployments, section.unique_personnel, section.total_deployment_days, section.total_backfill_shifts, section.total_backfill_hours]],
      theme: 'grid', styles: { fontSize: 9, halign: 'center' }, headStyles: { fillColor: rgb },
      margin: { left: 14, right: 14 }
    });
    y = doc.lastAutoTable.finalY + 8;

    ensureRoom(20);
    doc.setFontSize(11); doc.setTextColor(40); doc.text('Apparatus Sent Out', 14, y); y += 3;
    autoTable(doc, {
      startY: y,
      head: [['Apparatus', 'Incident / Location', 'Departed Home Base', 'Returned', 'Notes']],
      body: section.apparatus.length ? section.apparatus.map(a => [a.apparatus_name, a.location || '-', departed(a), returned(a), a.notes || '-']) : [['No apparatus recorded for this period', '', '', '', '']],
      theme: 'striped', styles: { fontSize: 8 }, headStyles: { fillColor: [71, 85, 105] }, margin: { left: 14, right: 14 }
    });
    y = doc.lastAutoTable.finalY + 8;

    ensureRoom(20);
    doc.setFontSize(11); doc.setTextColor(40); doc.text('Deployed Personnel & Overtime Backfill', 14, y); y += 3;
    const body = [];
    section.deployments.forEach(d => {
      body.push([{ content: `${d.personnel_name}  |  ${d.location || 'No location'}  |  ${range(d)}  |  Backfill: ${d.backfill_hours || 0} hrs (${d.backfill_shifts || 0} shifts)`, colSpan: 5, styles: { fontStyle: 'bold', fillColor: [241, 245, 249] } }]);
      if (d.backfills?.length) d.backfills.forEach(b => body.push([b.personnel_name, b.rank, b.date, String(b.hours), b.station_name]));
      else body.push([{ content: 'No overtime backfill recorded', colSpan: 5, styles: { textColor: [120, 120, 120], fontStyle: 'italic' } }]);
    });
    autoTable(doc, {
      startY: y,
      head: [['Backfill Personnel', 'Rank', 'OT Date', 'Hours', 'Station']],
      body: body.length ? body : [[{ content: `No ${section.deployment_type} deployments in this period`, colSpan: 5, styles: { fontStyle: 'italic' } }]],
      theme: 'grid', styles: { fontSize: 8 }, headStyles: { fillColor: rgb }, margin: { left: 14, right: 14 }
    });
    y = doc.lastAutoTable.finalY + 12;
  });

  doc.save(`deployment-summary-${reportData.start_date}-to-${reportData.end_date}.pdf`);
};

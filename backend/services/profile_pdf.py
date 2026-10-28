"""One-page member profile summary PDF (balances, assignment, service, upcoming, overtime)."""
import io
from datetime import datetime

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

W = letter[0] - 0.9 * inch
H1 = ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=16, leading=19)
H2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=9.5, leading=12, textColor=colors.white)
B = ParagraphStyle("b", fontName="Helvetica", fontSize=8.5, leading=10.5)
S = ParagraphStyle("s", fontName="Helvetica", fontSize=7.5, leading=9, textColor=colors.HexColor("#555555"))
BIG = ParagraphStyle("big", fontName="Helvetica-Bold", fontSize=18, leading=20)
GRID = TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4), ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)])


def head(text):
    return Table([[Paragraph(text, H2)]], colWidths=[W], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#1f2937")), ("LEFTPADDING", (0, 0), (-1, -1), 5), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)]))


def kv(rows):
    return Table([[Paragraph(f"<b>{k}</b>", B), Paragraph(str(v if v not in (None, "") else "—"), B)] for k, v in rows], colWidths=[1.5 * inch, W / 2 - 1.6 * inch], style=GRID)


def build_profile_pdf(d: dict) -> bytes:
    u, a, s, bal, up, ot = d["user"], d["assignment"], d["service"], d.get("balances"), d["upcoming"], d["overtime"]
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.45 * inch, rightMargin=0.45 * inch, topMargin=0.4 * inch, bottomMargin=0.4 * inch)
    el = []
    st = a.get("station") or {}
    bat = a.get("battalion") or {}
    sub = " · ".join(x for x in [u.get("rank"), f"Station {st.get('station_number')}" if st else None, f"{a.get('shift')} Shift" if a.get("shift") else None, bat.get("name") or (f"Battalion {bat.get('battalion_number')}" if bat else None)] if x)
    el.append(Table([[Paragraph(f"{u.get('name')}", H1), Paragraph(f"Member profile summary<br/>Printed {datetime.now().strftime('%b %d, %Y %H:%M')}", S)]], colWidths=[W * 0.65, W * 0.35], style=TableStyle([("ALIGN", (1, 0), (1, 0), "RIGHT"), ("VALIGN", (0, 0), (-1, -1), "TOP")])))
    el.append(Paragraph(f"{sub} · Payroll #{u.get('payroll_number')} · {u.get('phone') or 'no phone'} · {u.get('email') or 'no email'}", S))
    el.append(Spacer(1, 6))

    el.append(head(f"BENEFIT TIME — leave year {bal['year'] if bal else ''} ({bal['year_start']} → {bal['year_end']})" if bal else "BENEFIT TIME"))
    if bal:
        cells = []
        for k, label in (("vacation", "Vacation"), ("sick", "Sick"), ("holiday", "Holiday")):
            b = bal[k]
            cells.append([Paragraph(f"<b>{label}</b>", B), Paragraph(f"{b['remaining']}", BIG), Paragraph(f"shifts left · {b['used']} of {b['annual']} used<br/>hours balance {float(b.get('hours_balance') or 0):.1f}" + (f" · {b['annual_hours']} hrs/yr" if b.get("annual_hours") else ""), S)])
        el.append(Table([[Table([[x] for x in c], colWidths=[W / 3 - 8], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0)])) for c in cells]], colWidths=[W / 3] * 3, style=GRID))
    else:
        el.append(Paragraph("No personnel record linked — benefit time unavailable.", B))
    el.append(Spacer(1, 6))

    today = a.get("today")
    left = kv([("Station", f"Station {st.get('station_number')}" + (f" — {st['name']}" if st.get("name") and st["name"] != f"Station {st.get('station_number')}" else "") if st else None), ("Address", st.get("address")), ("Shift", f"{a.get('shift')} Shift" if a.get("shift") else None), ("Battalion", bat.get("name") or (f"Battalion {bat.get('battalion_number')}" if bat else None)),
               ("Riding today", f"{today['apparatus']}" + (f" · seat {today['position']}" if today.get("position") else "") if today else "Not on an apparatus today")])
    right = kv([("Hire date", s.get("hire_date")), ("Years of service", f"{s['years_of_service']} yrs" if s.get("years_of_service") is not None else None), ("Personnel type", (s.get("personnel_type") or "").title() or None), ("Certifications", ", ".join(s.get("certifications") or []) or "None on file")])
    el.append(Table([[head("ASSIGNMENT"), head("SERVICE")]], colWidths=[W / 2, W / 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Table([[left, right]], colWidths=[W / 2, W / 2], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 6))

    el.append(head("UPCOMING — approved leave, overtime, fill-ins and shift trades"))
    rows = [[Paragraph("<b>Date</b>", B), Paragraph("<b>Item</b>", B), Paragraph("<b>Details</b>", B)]]
    items = [(l["start_date"], f"{l['leave_type'].title()} leave", f"{l['start_date']}" + (f" → {l['end_date']}" if l["end_date"] != l["start_date"] else "") + f" · {l.get('hours')} hrs" + (" · PENDING" if l.get("status") == "pending" else "")) for l in up.get("leave", [])]
    items += [(o["date"], "Overtime", f"{o.get('hours')} hrs" + (f" · Station {o['station_number']}" if o.get("station_number") else "")) for o in up.get("overtime", [])]
    items += [(f["start_date"], f"Fill-in · Station {f.get('to_station_number')}", f"{f['start_date']}" + (f" → {f['end_date']}" if f["end_date"] != f["start_date"] else "") + (f" · {f['reason']}" if f.get("reason") else "")) for f in up.get("fill_ins", [])]
    items += [(t["date"] or "TBD", "Shift trade", (f"You work for {t['other']}" if t["i_work"] else f"{t['other']} works for you") + (f" · approved by {t['approved_by']}" if t.get("approved_by") else "")) for t in up.get("trades", [])]
    for dt, item, det in sorted(items, key=lambda x: (x[0] == "TBD", x[0])) or [("—", "Nothing scheduled", "")]:
        rows.append([Paragraph(dt, B), Paragraph(item, B), Paragraph(det, B)])
    el.append(Table(rows, colWidths=[1.1 * inch, 1.9 * inch, W - 3.0 * inch], style=GRID))
    el.append(Spacer(1, 6))

    el.append(head(f"OVERTIME — {ot.get('hours_this_year', 0)} hrs / {ot.get('shifts_this_year', 0)} shifts this leave year · {ot.get('lifetime_hours', 0)} lifetime hrs"))
    rec = ot.get("recent") or []
    if rec:
        el.append(Table([[Paragraph("<b>Date</b>", B), Paragraph("<b>Hours</b>", B), Paragraph("<b>Station</b>", B)]] + [[Paragraph(o["date"], B), Paragraph(f"{o.get('hours')}", B), Paragraph(f"Station {o['station_number']}" if o.get("station_number") else "—", B)] for o in rec[:8]],
                        colWidths=[1.1 * inch, 1.0 * inch, W - 2.1 * inch], style=GRID))
    else:
        el.append(Paragraph("No overtime worked yet.", B))
    el.append(Spacer(1, 8))
    el.append(Paragraph("Balances reflect approved leave only. Pending requests are not deducted until an officer approves them. Keep this copy for your records.", S))
    doc.build(el)
    return buf.getvalue()

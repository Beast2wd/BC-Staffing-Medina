"""One-page brush / wildland tactical worksheet PDF (command post clipboard copy) built from the board's brush state."""
import io
from datetime import datetime, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from services.hazmat_worksheet import B, GRID, S, T, TZ, box, check, clock, head

BENCH = [("recon", "Recon done"), ("life", "Life safety addressed"), ("anchor", "Anchor point established"), ("flanks", "All flanks contained"), ("mopup", "Mop-up done"), ("customer", "Customer OK")]
CHECKLIST = [("iap", "IAP communicated"), ("staging", "Staging area established"), ("preplans", "Pre-plans / IRPG used"), ("weather", "Weather updates to all personnel"),
             ("boundaries", "Division boundaries communicated"), ("lookouts", "Lookouts / patrol downwind"), ("complexity", "Incident complexity analysis done"),
             ("origin", "Protect area of origin"), ("redflag", "Red-flag tactical pause (1330–1630)"), ("briefings", "Frequent briefings"), ("logistics", "Logistical support"), ("projection", "30-minute projection")]
BRIEFING = [("situation", "Situation"), ("mission", "Mission / Execution"), ("communication", "Communication"), ("service", "Service / Support"), ("risk", "Risk Management"), ("questions", "Questions / Concerns")]
WATCH_OUTS = ["Small fires or deceptively quiet areas of large fires", "Light fuels — grass, herbs, light brush", "Unexpected shift in wind direction or speed", "Fire responding to topography and running uphill"]
DANGER = [("Relative humidity", ">45%", "35–45%", "20–35%", "<20%"), ("Wind", "Calm", "<10 mph", "10–20 mph", ">20 mph"), ("Slope", "Flat", "<15%", "15–30%", ">30%"), ("Flame length", "<2'", "2–4'", "4–8'", ">8'")]
DANGER_BG = [colors.HexColor("#bbf7d0"), colors.HexColor("#fef08a"), colors.HexColor("#fdba74"), colors.HexColor("#fca5a5")]
PAD0 = TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])
SIDE = TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])


def _wrap(title, inner, w):
    return Table([[head(title, w - 2)]] + [[inner]], colWidths=[w - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))


def build_brush_worksheet(inc: dict, tz_min: int = 0) -> bytes:
    TZ["off"] = tz_min
    b = inc.get("brush") or {}
    checks, brief, bm = b.get("checklist") or {}, b.get("briefing") or {}, {x["key"]: x for x in inc.get("benchmarks") or []}
    W = 7.5 * inch
    half = W / 2
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.4 * inch, bottomMargin=0.35 * inch, title=f"Brush / Wildland Tactical Worksheet — #{inc.get('number', '')}")
    el = [Table([[Paragraph("BRUSH / WILDLAND TACTICAL WORKSHEET", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('incident_type', '')} · {inc.get('date', '')}<br/>{inc.get('address', '')}<br/>IC: {inc.get('ic_name') or '—'} · Board opened {clock(inc.get('created_at'))}", B),
                 Paragraph(f"<b>Strategy: {(inc.get('strategy') or 'not set').upper()}</b> · Priority: {inc.get('priority_focus') or '—'}<br/>LCES · anchor &amp; flank · base actions on current and expected fire behavior", B)]],
                colWidths=[2.9 * inch, 2.5 * inch, 2.1 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, colors.HexColor("#c2410c")), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])), Spacer(1, 4)]
    # 1 watch-outs
    el.append(head("1 · IC WATCH OUT", W))
    el.append(Table([[Paragraph(f"<b>{i + 1}.</b> {w}", B) for i, w in enumerate(WATCH_OUTS)]], colWidths=[W / 4] * 4, style=GRID))
    el.append(Spacer(1, 3))
    # 2 benchmarks + 3 checklist
    bench_t = Table([[head("2 · BENCHMARKS", half - 2)]] + [[check(bm.get(BENCH[i][0]), BENCH[i][1]), check(bm.get(BENCH[i + 3][0]), BENCH[i + 3][1])] for i in range(3)],
                    colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    chk_t = Table([[head("3 · WILDLAND CHECKLIST", half - 2)]] + [[check(checks.get(CHECKLIST[i][0]), CHECKLIST[i][1]), check(checks.get(CHECKLIST[i + 6][0]), CHECKLIST[i + 6][1])] for i in range(6)],
                  colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    el.append(Table([[bench_t, chk_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    # 4 weather + 5 fire danger
    wx_rows = [[Paragraph(x, S) for x in ("Time", "Temp", "RH", "Wind", "Upcoming change")]]
    for w in (b.get("weather_log") or [])[-6:]:
        wx_rows.append([Paragraph(clock(w.get("at")), B), Paragraph(w.get("temp") or "", B), Paragraph(w.get("rh") or "", B), Paragraph(w.get("wind") or "", B), Paragraph(w.get("change") or w.get("condition") or "", B)])
    while len(wx_rows) < 7:
        wx_rows.append([Paragraph("&nbsp;", B), "", "", "", ""])
    wx_t = _wrap("4 · WEATHER / WIND LOG (every 30 min)", Table(wx_rows, colWidths=[0.5 * inch, 0.5 * inch, 0.45 * inch, 0.9 * inch, (half - 2) - 2.35 * inch], style=GRID), half)
    dg_rows = [[Paragraph("Fire danger", S)] + [Paragraph(f"<b>{x}</b>", S) for x in ("Low", "Moderate", "High", "Extreme")]] + [[Paragraph(r[0], S)] + [Paragraph(v, B) for v in r[1:]] for r in DANGER]
    dg_style = TableStyle(GRID.getCommands() + [("BACKGROUND", (i + 1, 0), (i + 1, -1), DANGER_BG[i]) for i in range(4)])
    dg_t = _wrap("5 · FIRE DANGER QUICK REFERENCE", Table(dg_rows, colWidths=[(half - 2) * 0.28] + [(half - 2) * 0.18] * 4, style=dg_style), half)
    el.append(Table([[wx_t, dg_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    # 6 briefing
    el.append(head("6 · BRIEFING NOTES", W))
    el.append(Table([[box(lbl, brief.get(k), W / 3) for k, lbl in BRIEFING[:3]], [box(lbl, brief.get(k), W / 3) for k, lbl in BRIEFING[3:]]], colWidths=[W / 3] * 3, style=PAD0))
    el.append(Spacer(1, 3))
    # 7 sectors + 8 log
    units, groups = inc.get("units") or [], sorted(inc.get("groups") or [], key=lambda g: g.get("order", 0))[:8]
    sec_rows = [[Paragraph(x, S) for x in ("Division / group", "Officer", "Assigned units")]]
    for g in groups:
        sec_rows.append([Paragraph(g["name"], B), Paragraph(g.get("supervisor") or "", B), Paragraph(", ".join(u["name"] for u in units if u.get("group_id") == g["id"] and u.get("status") != "released"), B)])
    sec_t = _wrap("7 · DIVISIONS &amp; RESOURCES", Table(sec_rows, colWidths=[1.25 * inch, 0.9 * inch, (half - 2) - 2.15 * inch], style=GRID), half)
    log_rows = [[Paragraph(x, S) for x in ("Time", "Tactical progress log")]]
    for t in [x for x in inc.get("timeline") or [] if x.get("type") in ("alarm", "par", "benchmark", "mayday", "assign", "command", "strategy", "note")][-9:]:
        log_rows.append([Paragraph(clock(t.get("at")), B), Paragraph((t.get("text") or "")[:110], B)])
    while len(log_rows) < 6:
        log_rows.append([Paragraph("&nbsp;", B), ""])
    log_t = _wrap("8 · TACTICAL PROGRESS LOG (chronology)", Table(log_rows, colWidths=[0.5 * inch, (half - 2) - 0.5 * inch], style=GRID), half)
    el.append(Table([[sec_t, log_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    el.append(Paragraph(f"BC Staffing 360 Command · printed {datetime.now(timezone(timedelta(minutes=tz_min))).strftime('%b %d, %Y %H:%M')} · Lookouts · Communications · Escape routes · Safety zones · <font name='ZapfDingbats' color='#15803d'>4</font> complete  <font name='ZapfDingbats' color='#6b7280'>o</font> open", S))
    doc.build(el)
    return buf.getvalue()

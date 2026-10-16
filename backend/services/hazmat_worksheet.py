"""One-page hazmat tactical worksheet PDF (command post clipboard copy) built from the board's hazmat state."""
import io
from datetime import datetime, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ZONES = [("hot", "Hot zone (exclusion)"), ("warm", "Warm zone (decon corridor)"), ("cold", "Cold zone (support)")]
PPE = [("A", "Level A — vapor-protective + SCBA"), ("B", "Level B — splash-protective + SCBA"), ("C", "Level C — splash + APR"), ("D", "Level D — work uniform / turnouts")]
TACTICS = [("dike", "Diking / damming / diversion"), ("vapor", "Vapor suppression"), ("remote", "Remote valve shut-off"), ("absorb", "Absorption / containment"),
           ("plug", "Plug / patch / overpack"), ("transfer", "Product transfer"), ("valve", "Direct valve / flange"), ("neutral", "Neutralization")]
NOTIFY = [("chemtrec", "CHEMTREC 1-800-424-9300"), ("nrc", "National Response Center 1-800-424-8802"), ("state", "State / local environmental"), ("epa", "EPA"),
          ("facility", "Shipper / carrier / facility"), ("le", "Law enforcement"), ("hospital", "Receiving hospital"), ("poison", "Poison control 1-800-222-1222")]
BENCH = [("isolate", "Site isolated & zones set"), ("identify", "Product identified"), ("assess", "Hazard / risk assessed"), ("ppe", "PPE level selected"),
         ("notify", "Notifications made"), ("control", "Release controlled"), ("decon", "Decon operational"), ("turnover", "Scene turned over")]

H = ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=8.2, leading=9.5, textColor=colors.white)
B = ParagraphStyle("b", fontName="Helvetica", fontSize=7.4, leading=8.6)
S = ParagraphStyle("s", fontName="Helvetica", fontSize=6.6, leading=7.8, textColor=colors.HexColor("#444444"))
T = ParagraphStyle("t", fontName="Helvetica-Bold", fontSize=13, leading=15)
GOLD = colors.HexColor("#b45309")
GRID = TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 3), ("RIGHTPADDING", (0, 0), (-1, -1), 3), ("TOPPADDING", (0, 0), (-1, -1), 2), ("BOTTOMPADDING", (0, 0), (-1, -1), 2)])


TZ = {"off": 0}  # minutes east of UTC for the requesting device, set per build


def clock(iso):
    try:
        return datetime.fromisoformat(iso).astimezone(timezone(timedelta(minutes=TZ["off"]))).strftime("%H:%M") if iso else ""
    except ValueError:
        return ""


def box(label, value, w):
    return Table([[Paragraph(label, S)], [Paragraph(value or "&nbsp;", B)]], colWidths=[w], style=GRID)


def head(text, span):
    return Table([[Paragraph(text, H)]], colWidths=[span], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), GOLD), ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5), ("LEFTPADDING", (0, 0), (-1, -1), 3)]))


def check(done, label):
    stamp = f" <font color='#6b7280'>{clock(done.get('at'))}</font>" if isinstance(done, dict) and done.get("at") else ""
    mark = "<font name='ZapfDingbats' color='#15803d'>4</font> " if done else "<font name='ZapfDingbats' color='#6b7280'>o</font> "
    return Paragraph(mark + label + stamp, B)


def build_hazmat_worksheet(inc: dict, tz_min: int = 0) -> bytes:
    TZ["off"] = tz_min
    h = inc.get("hazmat") or {}
    m, z, c = h.get("material") or {}, h.get("zones") or {}, h.get("comms") or {}
    checks, notes, bm = (h.get("tactics") or {}).get("checks") or {}, c.get("notifications") or {}, inc.get("benchmarks") or {}
    W = 7.5 * inch
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.4 * inch, bottomMargin=0.35 * inch, title=f"Hazmat Tactical Worksheet — #{inc.get('number', '')}")
    el = []
    lvl = {"I": "LEVEL I — MINOR", "II": "LEVEL II — MODERATE", "III": "LEVEL III — SEVERE"}.get(m.get("level"), "Severity level: ____")
    el.append(Table([[Paragraph("HAZMAT TACTICAL WORKSHEET", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('incident_type', '')} · {inc.get('date', '')}<br/>{inc.get('address', '')}<br/>IC: {inc.get('ic_name') or '—'} · Board opened {clock(inc.get('created_at'))}", B), Paragraph(f"<b>{lvl}</b><br/>Approach upwind / uphill · isolate &amp; deny entry · identify before committing", B)]],
                    colWidths=[2.6 * inch, 2.7 * inch, 2.2 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, GOLD), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])))
    el.append(Spacer(1, 4))
    # material + zones
    q = W / 4
    el.append(head("1 · MATERIAL ID &amp; RISK", W))
    pad0 = TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])
    el.append(Table([[box("Product / UN #", m.get("product"), q * 2), box("ERG guide", m.get("guide"), q), box("Placards / labels / NFPA 704", m.get("placards"), q)]], colWidths=[q * 2, q, q], style=pad0))
    el.append(Table([[box("Container", m.get("container"), q), box("Physical state", m.get("state"), q), box("Quantity / release", m.get("quantity"), q), box("Source of info", m.get("source"), q)]], colWidths=[q] * 4, style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    el.append(head("2 · SITE MANAGEMENT — CONTROL ZONES &amp; PROTECTIVE ACTIONS", W))
    zone_cells = [check(z.get(k), lbl) for k, lbl in ZONES]
    el.append(Table([zone_cells], colWidths=[W / 3] * 3, style=GRID))
    el.append(Table([[box("Wind / plume direction", z.get("wind"), q), box("Initial isolation distance", z.get("isolation"), q), box("Protective action distance", z.get("protective"), q), box("Command post (upwind / uphill)", z.get("cp"), q)]], colWidths=[q] * 4, style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    # PPE + tactics side by side
    half = W / 2
    ppe_rows = [[Paragraph(f"<b>{k}</b> {lbl}", B), Paragraph((h.get("ppe") or {}).get(k, {}) and h["ppe"][k].get("team") or "", B)] for k, lbl in PPE]
    ppe_t = Table([[head("3 · PPE SELECTION &amp; ASSIGNED TEAMS", half - 2)]] + ppe_rows, colWidths=[half * 0.62 - 1, half * 0.38 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    tac_rows = [[check(checks.get(TACTICS[i][0]), TACTICS[i][1]), check(checks.get(TACTICS[i + 4][0]), TACTICS[i + 4][1])] for i in range(4)]
    tac_t = Table([[head("4 · TACTICS — DEFENSIVE | OFFENSIVE (technicians)", half - 2)]] + tac_rows + [[Paragraph(f"<b>Decon plan:</b> {(h.get('tactics') or {}).get('decon_plan') or '________________________________'}", B), ""]],
                  colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("SPAN", (0, -1), (-1, -1)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    el.append(Table([[ppe_t, tac_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    # comms + notifications
    el.append(head("5 · COMMS &amp; NOTIFICATIONS", W))
    el.append(Table([[box("Command ch.", c.get("command"), q * 0.6), box("Tactical ch.", c.get("tactical"), q * 0.6), box("Entry ch.", c.get("entry"), q * 0.6), box("Evacuation signal", c.get("evac_signal"), q * 1.1), box("Nearest medical facility", c.get("hospital"), q * 1.1)]],
                    colWidths=[q * 0.6, q * 0.6, q * 0.6, q * 1.1, q * 1.1], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Table([[check(notes.get(NOTIFY[i][0]), NOTIFY[i][1]) for i in range(0, 4)], [check(notes.get(NOTIFY[i][0]), NOTIFY[i][1]) for i in range(4, 8)]], colWidths=[q] * 4, style=GRID))
    el.append(Spacer(1, 3))
    # entry log
    el.append(head("6 · ENTRY LOG — buddy system, backup team ready, pre / post-entry vitals", W))
    rows = [[Paragraph(x, S) for x in ("Entry team", "PPE", "Task", "In", "Out", "Hot zone", "Decon done", "Total in suit", "Air", "Vitals")]]
    for e in (h.get("entries") or [])[:6]:
        hot = tot = ""
        if e.get("exited_at"):
            hot = f"{round((datetime.fromisoformat(e['exited_at']) - datetime.fromisoformat(e['entered_at'])).total_seconds() / 60)} min"
        if e.get("decon_at"):
            tot = f"{round((datetime.fromisoformat(e['decon_at']) - datetime.fromisoformat(e['entered_at'])).total_seconds() / 60)} min"
        rows.append([Paragraph(e.get("team", ""), B), Paragraph(e.get("ppe", ""), B), Paragraph(e.get("task") or "", B), Paragraph(clock(e.get("entered_at")), B), Paragraph(clock(e.get("exited_at")) or "in", B), Paragraph(hot, B), Paragraph(clock(e.get("decon_at")), B), Paragraph(tot, B), Paragraph(f"{e.get('air_min', '')} min", B),
                     Paragraph(("pre ✓ " if e.get("pre_vitals") else "pre — ") + ("post ✓" if e.get("post_vitals") else "post —"), B)])
    while len(rows) < 5:
        rows.append([Paragraph("&nbsp;", B)] + [""] * 9)
    el.append(Table(rows, colWidths=[1.45 * inch, 0.45 * inch, 1.25 * inch, 0.5 * inch, 0.5 * inch, 0.6 * inch, 0.65 * inch, 0.7 * inch, 0.5 * inch, 0.9 * inch], style=GRID))
    el.append(Spacer(1, 3))
    # benchmarks + weather
    bench_t = Table([[head("7 · BENCHMARKS (Eight-Step)", half - 2)]] + [[check(bm.get(BENCH[i][0]), BENCH[i][1]), check(bm.get(BENCH[i + 4][0]), BENCH[i + 4][1])] for i in range(4)],
                    colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    wx_rows = [[Paragraph(x, S) for x in ("Time", "Temp", "RH", "Wind", "Change")]]
    for w in (h.get("weather_log") or [])[-4:]:
        wx_rows.append([Paragraph(clock(w.get("at")), B), Paragraph(w.get("temp") or "", B), Paragraph(w.get("rh") or "", B), Paragraph(w.get("wind") or "", B), Paragraph(w.get("change") or w.get("condition") or "", B)])
    while len(wx_rows) < 5:
        wx_rows.append([Paragraph("&nbsp;", B), "", "", "", ""])
    wx_t = Table([[head("8 · WEATHER / WIND LOG (every 30 min)", half - 2)]] + [[Table(wx_rows, colWidths=[0.5 * inch, 0.5 * inch, 0.45 * inch, 0.9 * inch, (half - 2) - 2.35 * inch], style=GRID)]], colWidths=[half - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))
    el.append(Table([[bench_t, wx_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    el.append(Paragraph(f"BC Staffing 360 Command · printed {datetime.now(timezone(timedelta(minutes=tz_min))).strftime('%b %d, %Y %H:%M')} · Eight-Step: site management → identify → assess → PPE → coordinate → objectives → decon → terminate · <font name='ZapfDingbats' color='#15803d'>4</font> complete  <font name='ZapfDingbats' color='#6b7280'>o</font> open", S))
    doc.build(el)
    return buf.getvalue()

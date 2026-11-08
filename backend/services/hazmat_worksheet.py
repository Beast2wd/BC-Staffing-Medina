"""One-page hazmat tactical worksheet PDF (command post clipboard copy) built from the board's hazmat state."""
import io
from datetime import datetime, timedelta, timezone

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

# Hazmat Group organization — FOG-style positions (shared with the API; wording is ours)
HAZMAT_POSITIONS = {"hmgs": "Hazmat Group Supervisor", "entry": "Entry Team Leader", "backup": "Backup Team", "decon": "Decon Leader",
                    "research": "Research / Science", "hmso": "Hazmat Safety Officer", "access": "Access Control"}

ZONES = [("hot", "Hot zone (exclusion)"), ("warm", "Warm zone (decon corridor)"), ("cold", "Cold zone (support)")]
PPE = [("A", "Level A — vapor-protective + SCBA"), ("B", "Level B — splash-protective + SCBA"), ("C", "Level C — splash + APR"), ("D", "Level D — work uniform / turnouts")]
TACTICS = [("dike", "Diking / damming / diversion"), ("vapor", "Vapor suppression"), ("remote", "Remote valve shut-off"), ("absorb", "Absorption / containment"),
           ("plug", "Plug / patch / overpack"), ("transfer", "Product transfer"), ("valve", "Direct valve / flange"), ("neutral", "Neutralization")]
NOTIFY = [("chemtrec", "CHEMTREC 1-800-424-9300"), ("nrc", "National Response Center 1-800-424-8802"), ("state", "State / local environmental"), ("epa", "EPA"),
          ("facility", "Shipper / carrier / facility"), ("le", "Law enforcement"), ("hospital", "Receiving hospital"), ("poison", "Poison control 1-800-222-1222")]
TERMINATION = [("turnover", "Turnover briefing"), ("debrief", "Debrief"), ("docs", "Documentation")]

BENCH = [("isolate", "Site management & control"), ("identify", "Identify the problem"), ("assess", "Hazard & risk assessment"), ("rit", "RIT established"), ("ppe", "Select PPE"),
         ("notify", "Information & resource coordination"), ("control", "Implement response objectives"), ("decon", "Decontamination"), ("terminate", "Termination"), ("turnover", "Scene turned over")]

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


POSITION_LABELS = (("operations", "Ops"), ("safety", "Safety"), ("accountability", "Accountability"), ("pio", "PIO/Liaison"))


def positions_line(inc: dict) -> str:
    """ICS expansion staff beside the IC (Operations / Safety / Accountability / PIO-Liaison) — only the filled slots."""
    pos = inc.get("ics_positions") or {}
    parts = [f"{label}: <b>{pos[k]['name']}</b> {clock(pos[k].get('since'))}" for k, label in POSITION_LABELS if pos.get(k, {}).get("name")]
    return " · ".join(parts)


def ic_line(inc: dict) -> str:
    """Current Incident Commander = the unit holding command (transfers tracked on the board); the board opener is shown separately."""
    cu = inc.get("command_unit") or {}
    if cu.get("name"):
        line = f"IC: <b>{cu['name']}</b>" + (f" (command since {clock(cu.get('since'))})" if cu.get("since") else "") + f" · Opened by {inc.get('ic_name') or '—'} {clock(inc.get('created_at'))}"
    else:
        line = f"IC: <b>{inc.get('ic_name') or '—'}</b> · Board opened {clock(inc.get('created_at'))}"
    staff = positions_line(inc)
    return line + (f"<br/>{staff}" if staff else "")


def box(label, value, w):
    return Table([[Paragraph(label, S)], [Paragraph(value or "&nbsp;", B)]], colWidths=[w], style=GRID)


def head(text, span):
    return Table([[Paragraph(text, H)]], colWidths=[span], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), GOLD), ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5), ("LEFTPADDING", (0, 0), (-1, -1), 3)]))


def order_bench(bench: list, order) -> list:
    """Department benchmark order (keys) applied to a worksheet's benchmark tuples; a stale order (different key set) falls back to default."""
    if not order or set(order) != {b[0] for b in bench}:
        return list(bench)
    by = {b[0]: b for b in bench}
    return [by[k] for k in order if k in by] + [b for b in bench if b[0] not in order]


def bench_rows(bm: dict, bench: list) -> list:
    """Two-column benchmark grid, left column first; odd counts leave the last right cell blank."""
    rows = (len(bench) + 1) // 2
    blank = Paragraph("", B)
    return [[check(bm.get(bench[i][0]), bench[i][1]), check(bm.get(bench[i + rows][0]), bench[i + rows][1]) if i + rows < len(bench) else blank] for i in range(rows)]


def vitals_cell(e: dict) -> str:
    def part(phase):
        v = e.get(f"{phase}_vitals")
        if not v:
            return f"{phase} —"
        n = len(v.get("members") or [])
        flagged = sum(1 for m in v.get("members") or [] if m.get("flags"))
        return f"{phase} ✓" + (f" ({n})" if n else "") + (f" <font color='#b91c1c'>{flagged} flag</font>" if flagged else "")
    return part("pre") + " " + part("post")


def vitals_rows(h: dict) -> list:
    """Per-member baseline vitals under the entry log; out-of-range values in red."""
    rows = []
    for e in (h.get("entries") or [])[:6]:
        for phase in ("pre", "post"):
            for m in ((e.get(f"{phase}_vitals") or {}).get("members") or []):
                flags = m.get("flags") or []
                red = lambda label, val: Paragraph(f"<font color='#b91c1c'><b>{val}</b></font>" if any(f.startswith(label) for f in flags) else str(val), B)  # noqa: E731
                rows.append([Paragraph(e.get("team", ""), B), Paragraph(phase, B), Paragraph(m.get("name") or "", B), red("BP", m.get("bp") or ""), red("pulse", m.get("pulse") if m.get("pulse") is not None else ""),
                             Paragraph(str(m.get("resp")) if m.get("resp") is not None else "", B), red("temp", f"{m['temp']:g}" if m.get("temp") is not None else ""), red("SpO2", f"{m['spo2']}%" if m.get("spo2") is not None else ""),
                             Paragraph(f"<font color='#b91c1c'>{', '.join(flags)}</font>" if flags else "ok", B)])
    return rows



def check(done, label):
    stamp = f" <font color='#6b7280'>{clock(done.get('at'))}</font>" if isinstance(done, dict) and done.get("at") else ""
    agency = f" <font color='#6b7280'>→ {done['agency']}</font>" if isinstance(done, dict) and done.get("agency") else ""
    mark = "<font name='ZapfDingbats' color='#15803d'>4</font> " if done else "<font name='ZapfDingbats' color='#6b7280'>o</font> "
    return Paragraph(mark + label + stamp + agency, B)


def build_hazmat_worksheet(inc: dict, tz_min: int = 0, erg: dict | None = None) -> bytes:
    """`erg` = {"info": lookup(), "distances": {...}, "guide": guide_text()} — when given, page 2 carries the ERG guide summary + decon log."""
    TZ["off"] = tz_min
    h = inc.get("hazmat") or {}
    m, z, c = h.get("material") or {}, h.get("zones") or {}, h.get("comms") or {}
    checks, notes, bm = (h.get("tactics") or {}).get("checks") or {}, c.get("notifications") or {}, {x["key"]: x for x in inc.get("benchmarks") or []}
    W = 7.5 * inch
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.4 * inch, bottomMargin=0.35 * inch, title=f"Hazmat Tactical Worksheet — #{inc.get('number', '')}")
    el = []
    lvl = {"I": "LEVEL I — MINOR", "II": "LEVEL II — MODERATE", "III": "LEVEL III — SEVERE"}.get(m.get("level"), "Severity level: ____")
    el.append(Table([[Paragraph("HAZMAT TACTICAL WORKSHEET", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('incident_type', '')} · {inc.get('date', '')}<br/>{inc.get('address', '')}<br/>{ic_line(inc)}", B), Paragraph(f"<b>{lvl}</b><br/>Approach upwind / uphill · isolate &amp; deny entry · identify before committing", B)]],
                    colWidths=[2.6 * inch, 2.7 * inch, 2.2 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, GOLD), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])))
    el.append(Spacer(1, 4))
    # material + zones
    q = W / 4
    el.append(head("1 · MATERIAL ID &amp; RISK", W))
    pad0 = TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])
    el.append(Table([[box("Product / UN #", m.get("product"), q * 2), box("ERG guide", m.get("guide"), q), box("Placards / labels / NFPA 704", m.get("placards"), q)]], colWidths=[q * 2, q, q], style=pad0))
    n = h.get("niosh")
    if n and not n.get("missing"):
        el.append(Table([[box(f"{n.get('source') or 'NIOSH'} · LEL", n.get("lel") or "—", q), box("UEL", n.get("uel") or "—", q), box("IDLH", n.get("idlh") or "—", q), box(f"Flash point · {n.get('name', '')[:22]}", n.get("flp") or "—", q)]], colWidths=[q] * 4, style=pad0))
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
    tac_t = Table([[head("4 · TACTICS — DEFENSIVE | OFFENSIVE (technicians)", half - 2)]] + tac_rows,
                  colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    el.append(Table([[ppe_t, tac_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    # response objectives + decon plan
    tac = h.get("tactics") or {}
    el.append(head("4B · INCIDENT RESPONSE OBJECTIVES &amp; DECON PLAN / SETUP", W))
    el.append(Table([[box("Response objectives (IC)", (tac.get("objectives") or "").replace("\n", "<br/>"), half), box("Decon plan / setup", (tac.get("decon_plan") or "").replace("\n", "<br/>") + f"<br/><font color='#6b7280'>Decon timer: warn {int(float(tac.get('decon_warn') or 0) or 10)} min · overdue {int(float(tac.get('decon_alert') or 0) or 15)} min out of hot zone</font>", half)]],
                    colWidths=[half, half], style=pad0))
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
                     Paragraph(vitals_cell(e), B)])
    while len(rows) < 5:
        rows.append([Paragraph("&nbsp;", B)] + [""] * 9)
    el.append(Table(rows, colWidths=[1.45 * inch, 0.45 * inch, 1.25 * inch, 0.5 * inch, 0.5 * inch, 0.6 * inch, 0.65 * inch, 0.7 * inch, 0.5 * inch, 0.9 * inch], style=GRID))
    vit = vitals_rows(h)
    if vit:
        el.append(Table([[Paragraph(x, S) for x in ("Team", "Phase", "Member", "BP", "Pulse", "Resp", "Temp", "SpO2", "Flags")]] + vit, colWidths=[1.3 * inch, 0.5 * inch, 1.4 * inch, 0.7 * inch, 0.5 * inch, 0.5 * inch, 0.5 * inch, 0.5 * inch, W - 5.9 * inch], style=GRID))
    holds = h.get("rehab_holds") or []
    if holds:
        el.append(Table([[Paragraph("<b>REHAB HOLDS — held from entry:</b> " + " &nbsp;·&nbsp; ".join(
            f"<font color='{'#6b7280' if r.get('released_at') else '#b91c1c'}'>{r['name']}</font> ({r.get('reason') or 'IC hold'}; held {clock(r.get('at'))} by {r.get('by', '')}" + (f"; released {clock(r['released_at'])}" if r.get("released_at") else "; STILL HELD") + ")" for r in holds), B)]],
            colWidths=[W], style=GRID))
    el.append(Spacer(1, 3))
    # Hazmat Group organization (FOG-style positions) — who holds each position and checklist progress
    pos = h.get("positions") or {}
    chk = h.get("checks") or {}
    if pos or any(chk.values()):
        cells = []
        for k, lbl in HAZMAT_POSITIONS.items():
            p, done = pos.get(k), len(chk.get(k) or {})
            holder = f"{p['name']} {clock(p.get('since'))}" if p else "<font color='#6b7280'>— unfilled —</font>"
            cells.append(Paragraph(f"<b>{lbl}</b><br/>{holder}" + (f"<br/><font color='#15803d'>{done} checklist items done</font>" if done else ""), B))
        el.append(Table([[head("HAZMAT GROUP — POSITIONS (FOG)", W)]] + [cells[:4], cells[4:] + [""] * (4 - len(cells[4:]))], colWidths=[W / 4] * 4,
                        style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 2)])))
        el.append(Spacer(1, 3))
    # benchmarks + weather
    term = h.get("termination") or {}
    term_row = [[Paragraph("<b>Termination:</b> " + " &nbsp; ".join(("<font name='ZapfDingbats' color='#15803d'>4</font> " if term.get(k) else "<font name='ZapfDingbats' color='#6b7280'>o</font> ") + lbl for k, lbl in TERMINATION), S), ""]]
    bench_t = Table([[head("7 · BENCHMARKS (Eight-Step)", half - 2)]] + bench_rows(bm, order_bench(BENCH, inc.get("_bench_order"))) + term_row,
                    colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("SPAN", (0, -1), (-1, -1)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    wx_rows = [[Paragraph(x, S) for x in ("Time", "Temp", "RH", "Wind", "Change")]]
    for w in (h.get("weather_log") or [])[-4:]:
        wx_rows.append([Paragraph(clock(w.get("at")), B), Paragraph(w.get("temp") or "", B), Paragraph(w.get("rh") or "", B), Paragraph(w.get("wind") or "", B), Paragraph(w.get("change") or w.get("condition") or "", B)])
    while len(wx_rows) < 5:
        wx_rows.append([Paragraph("&nbsp;", B), "", "", "", ""])
    wx_t = Table([[head("8 · WEATHER / WIND LOG (every 30 min)", half - 2)]] + [[Table(wx_rows, colWidths=[0.5 * inch, 0.5 * inch, 0.45 * inch, 0.9 * inch, (half - 2) - 2.35 * inch], style=GRID)]], colWidths=[half - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))
    el.append(Table([[bench_t, wx_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    el.append(Paragraph(f"BC Staffing 360 Command · printed {datetime.now(timezone(timedelta(minutes=tz_min))).strftime('%b %d, %Y %H:%M')} · Eight-Step: site management → identify → assess → PPE → coordinate → objectives → decon → terminate · <font name='ZapfDingbats' color='#15803d'>4</font> complete  <font name='ZapfDingbats' color='#6b7280'>o</font> open" + (" · page 2: ERG guide summary &amp; decon log" if erg is not None else ""), S))
    if erg is not None:
        el.append(PageBreak())
        el.extend(erg_page(inc, h, erg, W))
    doc.build(el)
    return buf.getvalue()


SUB = ParagraphStyle("sub", parent=S, fontName="Helvetica-Bold", textColor=colors.HexColor("#92400e"))
BUL = ParagraphStyle("bul", parent=B, fontSize=7.1, leading=8.2, leftIndent=6, bulletIndent=0)


def _bullets(items: list, limit: int = 9) -> list:
    out = [Paragraph(t, BUL, bulletText="•") for t in items[:limit]]
    if len(items) > limit:
        out.append(Paragraph(f"… {len(items) - limit} more — see the full guide", S))
    return out


def erg_page(inc: dict, h: dict, erg: dict, W: float) -> list:
    """Page 2 — ERG orange-page summary (hazards / public safety / response) + Table 1 distances + decon log."""
    m, info, dist, guide = h.get("material") or {}, erg.get("info") or {}, erg.get("distances") or {}, erg.get("guide") or []
    title = f"GUIDE {info.get('guide')} — {info.get('guide_title', '')}" if info else "ERG GUIDE — product not identified"
    out = [Table([[Paragraph("ERG GUIDE SUMMARY &amp; DECON LOG — page 2", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('address', '')}<br/><b>{m.get('product') or (info.get('names') or ['—'])[0]}</b>" + (f" · UN {m.get('un')}" if m.get('un') else "") + (f" · {info.get('note')}" if info.get('note') else "") + f"<br/>{title} · {info.get('edition', 'ERG 2024')} — summary only; the full orange page governs", B)]],
                   colWidths=[3.1 * inch, W - 3.1 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, GOLD), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])), Spacer(1, 4)]
    if dist:
        sm, lg = dist.get("small") or {}, dist.get("large") or {}
        fmt = lambda d: f"isolate {d.get('isolate', '—')} · protect {d.get('day', '—')} day / {d.get('night', '—')} night" if d else "—"
        t3 = "<br/>".join(f"<b>{t.get('container', '')}</b>: isolate {t.get('isolate', '—')} · day {t['day'].get('low')} / {t['day'].get('moderate')} / {t['day'].get('high')} · night {t['night'].get('low')} / {t['night'].get('moderate')} / {t['night'].get('high')} (low / moderate / high wind)" for t in (dist.get("table3") or [])[:4] if isinstance(t, dict))
        out.append(Table([[Paragraph("<b>TABLE 1 — SMALL SPILL</b><br/>" + fmt(sm), B), Paragraph("<b>TABLE 1 — LARGE SPILL</b><br/>" + fmt(lg), B), Paragraph("<b>TABLE 3 (large / TIH)</b><br/>" + (t3 or "—"), B)]],
                         colWidths=[W / 4, W / 4, W / 2], style=GRID))
        out.append(Spacer(1, 4))
    if guide:
        cols = {"POTENTIAL HAZARDS": [], "PUBLIC SAFETY": [], "EMERGENCY RESPONSE": []}
        for sec, sub, items in guide:
            col = cols.setdefault(sec, [])
            col.append(Paragraph(sub or sec, SUB))
            col.extend(_bullets(items, 7 if sec == "EMERGENCY RESPONSE" else 9))
        heads = [Table([[Paragraph(k, H)]], colWidths=[W / 3 - 2], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), GOLD), ("LEFTPADDING", (0, 0), (-1, -1), 3)])) for k in cols]
        out.append(Table([heads, [cols[k] for k in cols]], colWidths=[W / 3] * 3, style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 1), ("RIGHTPADDING", (0, 0), (-1, -1), 1), ("TOPPADDING", (0, 0), (-1, -1), 1), ("BOTTOMPADDING", (0, 0), (-1, -1), 1)])))
    else:
        out.append(Paragraph("Identify the product (UN number) on the board to pull the ERG guide summary here.", B))
    out.append(Spacer(1, 5))
    # decon log
    out.append(head("DECON LOG — corridor, plan, entry teams through decon", W))
    out.append(Paragraph(f"<b>Decon plan:</b> {(h.get('tactics') or {}).get('decon_plan') or '________________________________'} &nbsp;&nbsp; <b>Warm zone / corridor:</b> {(h.get('zones') or {}).get('warm') or '—'}", B))
    rows = [[Paragraph(x, S) for x in ("Team", "PPE", "Task", "In hot", "Out hot", "Hot-zone time", "Decon complete", "Total suit time", "Notes")]]
    for e in h.get("entries") or []:
        hot = tot = ""
        if e.get("exited_at"):
            hot = f"{round((datetime.fromisoformat(e['exited_at']) - datetime.fromisoformat(e['entered_at'])).total_seconds() / 60)} min"
        if e.get("decon_at"):
            tot = f"{round((datetime.fromisoformat(e['decon_at']) - datetime.fromisoformat(e['entered_at'])).total_seconds() / 60)} min"
        rows.append([Paragraph(e.get("team", ""), B), Paragraph(e.get("ppe", ""), B), Paragraph(e.get("task") or "", B), Paragraph(clock(e.get("entered_at")), B), Paragraph(clock(e.get("exited_at")) or "in", B), Paragraph(hot, B), Paragraph(clock(e.get("decon_at")) or ("pending" if e.get("exited_at") else ""), B), Paragraph(tot, B), Paragraph(e.get("notes") or "", B)])
    while len(rows) < 7:
        rows.append([Paragraph("&nbsp;", B)] + [""] * 8)
    out.append(Table(rows, colWidths=[0.9 * inch, 0.6 * inch, 1.4 * inch, 0.55 * inch, 0.55 * inch, 0.75 * inch, 0.85 * inch, 0.8 * inch, W - 6.4 * inch], style=GRID))
    out.append(Spacer(1, 3))
    out.append(Paragraph("Decon done = decon complete tapped on the board (records hot-zone and total suit time). Source: ERG 2024 orange pages (PHMSA / PubChem mirror) and NOAA CAMEO green-page distances.", S))
    return out

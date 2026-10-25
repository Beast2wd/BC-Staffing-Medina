"""One-page structure fire tactical worksheet PDF (command post clipboard copy) built from the live board."""
import io
from datetime import datetime, timedelta, timezone
from typing import Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from services.hazmat_worksheet import B, GRID, S, T, TZ, bench_rows, order_bench, box, check, clock, head, ic_line

BENCH = [("360", "360° complete"), ("rit", "RIT established"), ("supply", "Water supply established"), ("utilities", "Utilities secured"), ("water", "Water on fire"),
         ("primary", "Primary all clear"), ("secondary", "Secondary all clear"), ("control", "Under control"), ("loss", "Loss stopped")]
STRATEGIES = ("offensive", "defensive", "transitional")
PRIORITIES = ["Rescue", "Exposure", "Confine", "Extinguish", "Overhaul", "Ventilate", "Salvage"]
RED = colors.HexColor("#b91c1c")
SIDE = TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])
PAD0 = TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])


def _wrap(title, inner, w):
    return Table([[head(title, w - 2)]] + [[inner]], colWidths=[w - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))


def _pad(rows, n, cols):
    while len(rows) < n:
        rows.append([Paragraph("&nbsp;", B)] + [""] * (cols - 1))
    return rows


def _elapsed(inc):
    start = inc.get("started_at") or inc.get("created_at")
    end = inc.get("ended_at")
    try:
        t0 = datetime.fromisoformat(start)
        t1 = datetime.fromisoformat(end) if end else datetime.now(timezone.utc)
        return f"{int((t1 - t0).total_seconds() // 60)} min"
    except (TypeError, ValueError):
        return "—"


def _sketch(png: Optional[bytes], w: float, h: float):
    if not png:
        # blank plot with A/B/C/D side labels so the IC can sketch on paper
        t = Table([[Paragraph("<b>C</b>", S)], [Paragraph("<b>B</b>&nbsp;" + "&nbsp;" * 110 + "<b>D</b>", S)], [Paragraph("<b>A</b> (address side)", S)]], colWidths=[w], rowHeights=[12, h - 24, 12],
                  style=TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 1), (0, 1), "MIDDLE"), ("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#9ca3af"))]))
        return t
    img = Image(io.BytesIO(png))
    scale = min(w / img.imageWidth, h / img.imageHeight)
    img.drawWidth, img.drawHeight = img.imageWidth * scale, img.imageHeight * scale
    return Table([[img]], colWidths=[w], rowHeights=[h], style=TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#9ca3af"))]))


def build_structure_worksheet(inc: dict, tz_min: int = 0, sketch_png: Optional[bytes] = None) -> bytes:
    TZ["off"] = tz_min
    bm = {x["key"]: x for x in inc.get("benchmarks") or []}
    units = [u for u in inc.get("units") or [] if u.get("status") != "released"]
    groups = sorted(inc.get("groups") or [], key=lambda g: g.get("order", 0))
    W = 7.5 * inch
    half = W / 2
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.4 * inch, bottomMargin=0.35 * inch, title=f"Structure Fire Tactical Worksheet — #{inc.get('number', '')}")
    strat = (inc.get("strategy") or "").lower()
    el = [Table([[Paragraph("STRUCTURE FIRE TACTICAL WORKSHEET", T),
                  Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('incident_type', '')} · {inc.get('date', '')} · Alarm {inc.get('alarm_level') or 1}<br/>{inc.get('address', '')}<br/>{ic_line(inc)}", B),
                  Paragraph(f"<b>Strategy: {strat.upper() or 'NOT SET'}</b> · Priority: {inc.get('priority_focus') or '—'}<br/>Elapsed {_elapsed(inc)} · PAR every {inc.get('par_interval_min') or '—'} min<br/>CP: {inc.get('command_post') or '—'} · TAC: {inc.get('tactical_channel') or '—'}", B)]],
                colWidths=[2.8 * inch, 2.7 * inch, 2.0 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, RED), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])), Spacer(1, 4)]
    # 1 strategy & priorities | 2 benchmarks
    hist = inc.get("strategy_history") or []
    s_cells = []
    for s_ in STRATEGIES:
        at = next((h.get("at") for h in reversed(hist) if (h.get("to") or "").lower() == s_), None)
        s_cells.append(check({"at": at} if strat == s_ else None, s_.capitalize()))
    pri_cells = [Paragraph(("<b><u>" + p + "</u></b>") if p == inc.get("priority_focus") else p, S) for p in PRIORITIES]
    tot = sum(len(p) + 1 for p in PRIORITIES)
    pri_w = [(half - 2) * (len(p) + 1) / tot for p in PRIORITIES]
    sh = ", ".join(f"{(h.get('from') or 'start').capitalize()} → {(h.get('to') or '').capitalize()} {clock(h.get('at'))}" for h in hist[-4:]) or "no changes"
    strat_t = Table([[head("1 · STRATEGY &amp; PRIORITIES (RECEO-VS)", half - 2)], [Table([s_cells], colWidths=[(half - 2) / 3] * 3, style=GRID)], [Table([pri_cells], colWidths=pri_w, style=GRID)], [Paragraph(f"Strategy changes: {sh}", S)]],
                    colWidths=[half - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0), ("BOTTOMPADDING", (0, 1), (-1, -1), 1)]))
    bench_t = Table([[head("2 · BENCHMARKS", half - 2)]] + bench_rows(bm, order_bench(BENCH, inc.get("_bench_order"))),
                    colWidths=[half / 2 - 1, half / 2 - 1], style=TableStyle([("SPAN", (0, 0), (-1, 0)), ("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.5)]))
    el.append(Table([[strat_t, bench_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    # 3 sketch | 4 assignments
    sk_h = 3.0 * inch
    sketch_t = _wrap("3 · SKETCH / PLOT" + ("" if sketch_png else " (draw here)"), _sketch(sketch_png, half - 2, sk_h), half)
    cu = (inc.get("command_unit") or {}).get("name")
    as_rows = [[Paragraph(x, S) for x in ("Division / group", "Officer", "Units · task")]]
    if cu:
        as_rows.append([Paragraph("<b>Command</b>", B), Paragraph(cu, B), Paragraph(", ".join((inc.get("command_unit") or {}).get("crew") or []) or "—", B)])
    for g in groups[:13]:
        gu = [u for u in units if u.get("group_id") == g["id"]]
        as_rows.append([Paragraph(g["name"] + (f" <font color='#b91c1c'>(RIT act. {clock(g['activated_at'])})</font>" if g.get("activated_at") else ""), B), Paragraph(g.get("supervisor") or "", B),
                        Paragraph(", ".join(u["name"] + (f" · {u['task']}" if u.get("task") else "") for u in gu) or "", B)])
    assign_t = _wrap("4 · ASSIGNMENTS", Table(_pad(as_rows, 14, 3), colWidths=[1.15 * inch, 0.8 * inch, (half - 2) - 1.95 * inch], style=GRID), half)
    el.append(Table([[sketch_t, assign_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    # 5 PAR | 6 mayday & safety
    par_rows = [[Paragraph(x, S) for x in ("Started", "Done", "Result", "Units")]]
    for r in (inc.get("par_runs") or [])[-5:]:
        missed = [x["name"] for x in r.get("units", []) if x.get("status") == "missed"]
        res = ("<font color='#b91c1c'><b>MISSED: " + ", ".join(missed) + "</b></font>") if missed else ("Complete" if r.get("completed_at") else "<b>IN PROGRESS</b>")
        par_rows.append([Paragraph(clock(r.get("started_at")), B), Paragraph(clock(r.get("completed_at")), B), Paragraph(res, B), Paragraph(str(len(r.get("units", []))), B)])
    par_t = _wrap("5 · PAR LOG", Table(_pad(par_rows, 5, 4), colWidths=[0.55 * inch, 0.55 * inch, (half - 2) - 1.6 * inch, 0.5 * inch], style=GRID), half)
    md = inc.get("mayday") or {}
    md_lines = []
    for m in ([md] if md.get("active") else []) + list(reversed(inc.get("mayday_history") or []))[:2]:
        md_lines.append(f"<b>{'ACTIVE ' if m.get('active') else ''}MAYDAY {clock(m.get('declared_at'))}</b> — {m.get('unit_name') or m.get('member') or '?'}" + (f" ({m['member']})" if m.get("member") and m.get("unit_name") else "") + (f", last {m['last_group']}" if m.get("last_group") else "") + (f" · RIT: {', '.join(m['rit_units'])}" if m.get("rit_units") else "") + (f" · cleared {clock(m['cleared_at'])} {m.get('resolution') or ''}" if m.get("cleared_at") else ""))
    wx = ((inc.get("weather") or {}).get("weather_log") or [])[-1:]
    wx_s = ("Weather " + clock(wx[0].get("at")) + ": " + " · ".join(str(v) for k, v in wx[0].items() if v and k in ("temp", "rh", "wind", "condition", "change"))) if wx else "Weather: not logged"
    tap = f"Tapped out {clock(inc['tapped_out_at'])}" if inc.get("tapped_out_at") else ""
    safety_t = _wrap("6 · MAYDAY / SAFETY", Table([[Paragraph("<br/>".join(md_lines) or "No mayday declared", B)], [Paragraph(wx_s + (f" · {tap}" if tap else ""), B)], [Paragraph("Utilities: gas ____ electric ____ water ____ · Vent: ____ · Secondary egress: ____", S)]], colWidths=[half - 2], style=GRID), half)
    el.append(Table([[par_t, safety_t]], colWidths=[half, half], style=SIDE))
    el.append(Spacer(1, 3))
    # 7 progress log
    log_rows = [[Paragraph(x, S) for x in ("Time", "Tactical progress log (chronology)")]]
    for t in [x for x in inc.get("timeline") or [] if x.get("type") in ("alarm", "par", "benchmark", "mayday", "command", "strategy", "note", "assign", "priority")][-12:]:
        log_rows.append([Paragraph(clock(t.get("at")), B), Paragraph((t.get("text") or "")[:150], B)])
    el.append(_wrap("7 · PROGRESS LOG", Table(_pad(log_rows, 9, 2), colWidths=[0.55 * inch, W - 2 - 0.55 * inch], style=GRID), W))
    el.append(Spacer(1, 3))
    el.append(Paragraph(f"BC Staffing 360 Command · printed {datetime.now(timezone(timedelta(minutes=tz_min))).strftime('%b %d, %Y %H:%M')} · Risk a lot to save a lot · risk little to save little · risk nothing for what is already lost · <font name='ZapfDingbats' color='#15803d'>4</font> complete  <font name='ZapfDingbats' color='#6b7280'>o</font> open", S))
    doc.build(el)
    return buf.getvalue()

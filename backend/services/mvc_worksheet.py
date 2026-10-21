"""One-page vehicle extrication tactical worksheet PDF (command post clipboard copy) built from the board's MVC state."""
import io
from datetime import datetime, timedelta, timezone
from typing import Optional

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from services.hazmat_worksheet import B, GRID, H, S, T, TZ, box, check, clock

BLUE = colors.HexColor("#1d4ed8")
BENCH = [("sizeup", "On scene / size-up", "< 2 min"), ("stabilized", "Vehicle stabilized", "< 5 min"), ("access", "Patient access achieved", "< 5 min"),
         ("disentangle", "Disentanglement done", "< 20 / 30 min"), ("extricated", "All patients extricated", ""), ("control", "Under control / terminated", "")]
HAZARDS = [("blocking", "Apparatus blocking / traffic control (workspace shielded)"), ("line", "Charged protection line (1¾\" or dry chem)"), ("battery", "12V battery disconnected"),
           ("hv", "High-voltage isolated (EV / hybrid)"), ("stab", "Vehicle stabilized (4-point crib / chocks / struts)"), ("srs", "SRS / airbag checked (peel & peek)"),
           ("glass", "Glass management completed"), ("fuel", "Fuel / fluid leaks controlled"), ("tools", "Tool staging area (tarp, tools idled)")]
PAD0 = TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)])


def head(text, span):
    return Table([[Paragraph(text, H)]], colWidths=[span], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), BLUE), ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5), ("LEFTPADDING", (0, 0), (-1, -1), 3)]))


def mins_between(a, b):
    try:
        return f"{round((datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() / 60)} min"
    except (TypeError, ValueError):
        return ""


def build_mvc_worksheet(inc: dict, tz_min: int = 0, sheets: Optional[list] = None) -> bytes:
    """`sheets` = [(vehicle dict, rescue sheet dict | None)] — when given, page 2 carries the vehicle rescue sheets for the cutting crew."""
    TZ["off"] = tz_min
    m = inc.get("mvc") or {}
    vehicles, patients, hz, bl, lz = m.get("vehicles") or [], m.get("patients") or [], m.get("hazards") or {}, m.get("blocking") or {}, m.get("lz") or {}
    bm = {b["key"]: b for b in inc.get("benchmarks") or []}
    groups = {g["id"]: g for g in inc.get("groups") or []}
    W = 7.5 * inch
    q = W / 4
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter, leftMargin=0.5 * inch, rightMargin=0.5 * inch, topMargin=0.4 * inch, bottomMargin=0.35 * inch, title=f"Vehicle Extrication Tactical Worksheet — #{inc.get('number', '')}")
    el = []
    trapped = [p for p in patients if p.get("entrapped") and not p.get("extricated_at")]
    status = f"<b>{len(trapped)} STILL ENTRAPPED</b>" if trapped else "<b>No one entrapped</b>" if patients else "<b>Patients: ____</b>"
    el.append(Table([[Paragraph("VEHICLE EXTRICATION TACTICAL WORKSHEET", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('incident_type', '')} · {inc.get('date', '')}<br/>{inc.get('address', '')}<br/>IC: {inc.get('ic_name') or '—'} · Dispatch / board {clock(inc.get('created_at'))}", B),
                      Paragraph(f"{status}<br/>Vehicles: {len(vehicles) or '____'} · Patients: {len(patients) or '____'}<br/>Golden 20: disentangle within 20 min of arrival", B)]],
                    colWidths=[2.9 * inch, 2.6 * inch, 2.0 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, BLUE), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])))
    el.append(Spacer(1, 4))
    # 1 benchmarks + 2 hazards side by side
    half = W / 2
    bench_rows = [[check(bm.get(k), f"{lbl} <font color='#6b7280'>{tgt}</font>" if tgt else lbl)] for k, lbl, tgt in BENCH]
    bench_t = Table([[head("1 · TIME &amp; BENCHMARK TRACKING", half - 2)]] + bench_rows, colWidths=[half - 2], style=TableStyle([("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.8), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.8)]))
    ov = m.get("hazard_override")
    haz_rows = [[check(hz.get(k), lbl)] for k, lbl in HAZARDS]
    for past in (m.get("override_log") or [])[-2:]:
        haz_rows.append([Paragraph(f"<font color='#b91c1c'>Override {clock(past.get('at'))}–{clock(past.get('withdrawn_at'))} {past.get('by', '')} — {past.get('reason') or 'no reason given'}</font>", B)])
    if ov:
        haz_rows.append([Paragraph(f"<font color='#b91c1c'><b>EMERGENCY OVERRIDE</b> {clock(ov.get('at'))} {ov.get('by', '')} — {ov.get('reason') or 'no reason given'}</font>", B)])
    haz_t = Table([[head("2 · SAFETY &amp; HAZARD CHECKLIST (verify before cutting)", half - 2)]] + haz_rows, colWidths=[half - 2], style=TableStyle([("GRID", (0, 1), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("LEFTPADDING", (0, 0), (-1, -1), 2), ("TOPPADDING", (0, 1), (-1, -1), 1.3), ("BOTTOMPADDING", (0, 1), (-1, -1), 1.3)]))
    el.append(Table([[bench_t, haz_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    # 3 vehicles
    el.append(head("3 · VEHICLE TRACKING", W))
    rows = [[Paragraph(x, S) for x in ("Veh #", "Type", "Position", "Stabilization method", "Notes / hazards")]]
    for v in vehicles[:4]:
        hv = " <font color='#b91c1c'><b>HV</b></font>" if v.get("type") in ("EV", "Hybrid") else ""
        rows.append([Paragraph(v.get("label", ""), B), Paragraph((v.get("type") or "") + hv + (f"<br/>{v['make_model']}" if v.get("make_model") else ""), B), Paragraph(v.get("position") or "", B), Paragraph(v.get("stabilization") or "", B), Paragraph(v.get("notes") or "", B)])
    while len(rows) < 4:
        rows.append([Paragraph(f"V{len(rows)}", B), "", "", "", ""])
    el.append(Table(rows, colWidths=[0.5 * inch, 1.1 * inch, 1.3 * inch, 2.0 * inch, W - 4.9 * inch], style=GRID))
    el.append(Spacer(1, 3))
    # 4 patients
    el.append(head("4 · PATIENT TRACKING — entrapment clock, triage, extrication plan, transport", W))
    rows = [[Paragraph(x, S) for x in ("Pt", "Veh", "Location", "Condition", "Tag", "Extrication plan", "Trapped", "Extricated", "Time", "Transport")]]
    for p in patients[:6]:
        tag = p.get("triage") or ""
        tag_color = {"R": "#dc2626", "Y": "#ca8a04", "G": "#16a34a", "B": "#111111"}.get(tag, "#444444")
        clock_txt = mins_between(p.get("entrapped_at") or p.get("at"), p["extricated_at"]) if p.get("extricated_at") else ("running" if p.get("entrapped") else "")
        tx = (clock(p.get("transported_at")) + " " + (p.get("transport_unit") or "") + (" → " + p["destination"] if p.get("destination") else "")).strip() if p.get("transported_at") else ""
        rows.append([Paragraph(p.get("label", ""), B), Paragraph(p.get("vehicle") or "", B), Paragraph(p.get("location") or "", B), Paragraph(p.get("condition") or "", B), Paragraph(f"<font color='{tag_color}'><b>{tag}</b></font>", B),
                     Paragraph(p.get("plan") or "", B), Paragraph(clock(p.get("entrapped_at")) if p.get("entrapped") else "no", B), Paragraph(clock(p.get("extricated_at")), B), Paragraph(clock_txt, B), Paragraph(tx, B)])
    while len(rows) < 5:
        rows.append([Paragraph(f"P{len(rows)}", B)] + [""] * 9)
    el.append(Table(rows, colWidths=[0.35 * inch, 0.4 * inch, 0.9 * inch, 1.4 * inch, 0.35 * inch, 1.2 * inch, 0.6 * inch, 0.65 * inch, 0.55 * inch, W - 6.4 * inch], style=GRID))
    el.append(Spacer(1, 3))
    # 5 blocking + LZ
    el.append(head("5 · BLOCKING PLAN &amp; AIR MEDICAL / LZ", W))
    el.append(Table([[box("Blocking plan", bl.get("plan"), q), box("Blocking apparatus", bl.get("apparatus"), q), box("Upstream warning / taper", bl.get("upstream"), q), box("Traffic notes", bl.get("notes"), q)]], colWidths=[q] * 4, style=PAD0))
    el.append(Table([[box("Air medical requested", {"Y": "YES", "N": "No"}.get(lz.get("requested"), ""), q * 0.7), box("LZ location", lz.get("location"), q * 1.3), box("LZ contact / channel", lz.get("contact"), q), box("Aircraft / ETA", " ".join(x for x in [lz.get("unit"), lz.get("eta")] if x), q)]], colWidths=[q * 0.7, q * 1.3, q, q], style=PAD0))
    el.append(Spacer(1, 3))
    # 6 sectors + 7 log
    units = inc.get("units") or []
    sec_rows = [[Paragraph(x, S) for x in ("Sector / group", "Officer", "Assigned units")]]
    for g in sorted(groups.values(), key=lambda g: g.get("order", 0))[:8]:
        names = ", ".join(u["name"] for u in units if u.get("group_id") == g["id"] and u.get("status") not in ("released",))
        sec_rows.append([Paragraph(g["name"], B), Paragraph(g.get("supervisor") or "", B), Paragraph(names, B)])
    sec_t = Table([[head("6 · ASSIGNED SECTORS &amp; RESOURCES", half - 2)]] + [[Table(sec_rows, colWidths=[1.25 * inch, 0.9 * inch, (half - 2) - 2.15 * inch], style=GRID)]], colWidths=[half - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))
    log_rows = [[Paragraph(x, S) for x in ("Time", "Tactical progress log")]]
    for t in [x for x in inc.get("timeline") or [] if x.get("type") in ("alarm", "par", "benchmark", "mayday", "assign", "command", "strategy")][-9:]:
        log_rows.append([Paragraph(clock(t.get("at")), B), Paragraph((t.get("text") or "")[:110], B)])
    while len(log_rows) < 6:
        log_rows.append([Paragraph("&nbsp;", B), ""])
    log_t = Table([[head("7 · TACTICAL PROGRESS LOG (chronology)", half - 2)]] + [[Table(log_rows, colWidths=[0.5 * inch, (half - 2) - 0.5 * inch], style=GRID)]], colWidths=[half - 2], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 1), (-1, -1), 0)]))
    el.append(Table([[sec_t, log_t]], colWidths=[half, half], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0)])))
    el.append(Spacer(1, 3))
    el.append(Paragraph(f"BC Staffing 360 Command · printed {datetime.now(timezone(timedelta(minutes=tz_min))).strftime('%b %d, %Y %H:%M')} · Block → protect → stabilize → isolate power → peel &amp; peek → glass → cut · <font name='ZapfDingbats' color='#15803d'>4</font> complete  <font name='ZapfDingbats' color='#6b7280'>o</font> open" + (" · page 2: vehicle rescue sheets" if sheets else ""), S))
    if sheets:
        el.append(PageBreak())
        el.extend(rescue_page(inc, sheets, W))
    doc.build(el)
    return buf.getvalue()


ORANGE = colors.HexColor("#c2410c")
RB = ParagraphStyle("rb", parent=B, fontSize=7.8, leading=9.2)


def _cell(label, value, w, tone=None):
    if isinstance(value, list):
        value = "<br/>".join(f"• {v}" for v in value if v) or "—"
    return Table([[Paragraph(f"<font color='{tone or '#6b7280'}'><b>{label.upper()}</b></font>", S)], [Paragraph(str(value or "—"), RB)]], colWidths=[w],
                 style=TableStyle([("BOX", (0, 0), (-1, -1), 0.4, colors.HexColor("#9ca3af")), ("TOPPADDING", (0, 0), (-1, -1), 1.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2), ("LEFTPADDING", (0, 0), (-1, -1), 3), ("VALIGN", (0, 0), (-1, -1), "TOP")]))


def rescue_page(inc: dict, sheets: list, W: float) -> list:
    """Page 2 — one block per vehicle: HV battery / cables / disconnect, shutdown steps, 12V, SRS, no-cut zones, struts, structure, fuel."""
    out = [Table([[Paragraph("VEHICLE RESCUE SHEETS — cutting crew copy", T), Paragraph(f"<b>#{inc.get('number', '')}</b> · {inc.get('address', '')}<br/>AI size-up aid — <b>verify with the manufacturer's Emergency Response Guide</b> and the labels on the vehicle. Treat every orange cable as live; peel &amp; peek before every cut.", B)]],
                   colWidths=[3.2 * inch, W - 3.2 * inch], style=TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, 0), 1.2, ORANGE), ("BOTTOMPADDING", (0, 0), (-1, -1), 4)])), Spacer(1, 4)]
    half, third = W / 2, W / 3
    for v, sh in sheets:
        title = f"{v.get('label', '')} · {v.get('make_model') or v.get('type') or 'vehicle'}"
        if not sh:
            out.append(Table([[Paragraph(title, H)]], colWidths=[W], style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), colors.HexColor("#6b7280")), ("LEFTPADDING", (0, 0), (-1, -1), 3)])))
            out.append(Paragraph("No rescue sheet looked up yet — on the board, tap <b>Hazards</b> on this vehicle, then reprint.", B))
            out.append(Spacer(1, 5))
            continue
        pt = (sh.get("powertrain") or "Unknown")
        hv = pt.lower() not in ("ice", "unknown", "")
        out.append(Table([[Paragraph(f"{title} — {sh.get('vehicle', '')}", H), Paragraph(f"<b>{pt.upper()}{' · HIGH VOLTAGE' if hv else ''}</b> · confidence {sh.get('confidence') or '—'}", H)]], colWidths=[W * 0.62, W * 0.38],
                         style=TableStyle([("BACKGROUND", (0, 0), (-1, -1), ORANGE if hv else colors.HexColor("#1d4ed8")), ("LEFTPADDING", (0, 0), (-1, -1), 3), ("ALIGN", (1, 0), (1, 0), "RIGHT")])))
        rows = []
        if hv:
            rows.append([_cell("HV battery location", sh.get("hv_battery_location"), third, "#c2410c"), _cell("HV cable routing — do not cut", sh.get("hv_cable_routing"), third, "#c2410c"), _cell("Service disconnect / cut loop", sh.get("service_disconnect"), third, "#c2410c")])
        rows.append([_cell("Shutdown steps", sh.get("shutdown_steps"), half, "#1d4ed8"), _cell("No-cut zones", sh.get("no_cut_zones"), half, "#b91c1c")])
        rows.append([_cell("Airbags / inflators", sh.get("airbags"), half, "#b91c1c"), Table([[_cell("12V battery", sh.get("battery_12v"), half)], [_cell("Pretensioners", sh.get("pretensioners"), half)]], colWidths=[half], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))])
        rows.append([_cell("Gas struts / bumper shocks", sh.get("gas_struts"), third), _cell("Stabilization / structure", sh.get("stabilization_notes"), third), _cell("Fuel system", sh.get("fuel_system"), third)])
        if sh.get("notes"):
            rows.append([_cell("Notes", sh.get("notes"), W)])
        for r in rows:
            n = len(r)
            out.append(Table([r], colWidths=[W / n] * n if n > 1 else [W], style=TableStyle([("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP")])))
        out.append(Spacer(1, 6))
    return out

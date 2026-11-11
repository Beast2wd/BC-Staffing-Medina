"""Builds the competitor breakdown worksheet (Station Boss vs BC Staffing 360) → frontend/public/competitor-stationboss.pdf"""
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle, KeepTogether

OUT = Path("/app/frontend/public/competitor-stationboss.pdf")
RED, INK, GRAY, LINE = colors.HexColor("#b91c1c"), colors.HexColor("#111827"), colors.HexColor("#4b5563"), colors.HexColor("#e5e7eb")
GREEN_BG, AMBER_BG, RED_BG, NEUTRAL_BG = colors.HexColor("#dcfce7"), colors.HexColor("#fef3c7"), colors.HexColor("#fee2e2"), colors.HexColor("#f3f4f6")

H1 = ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=RED, spaceAfter=2)
H2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=13, leading=16, textColor=INK, spaceBefore=12, spaceAfter=5)
P = ParagraphStyle("p", fontName="Helvetica", fontSize=9.3, leading=12)
SM = ParagraphStyle("sm", parent=P, fontSize=8.3, leading=10.5, textColor=GRAY)
TH = ParagraphStyle("th", parent=P, fontName="Helvetica-Bold", fontSize=8.8, textColor=colors.white)
TD = ParagraphStyle("td", parent=P, fontSize=8.6, leading=10.8)
TDB = ParagraphStyle("tdb", parent=TD, fontName="Helvetica-Bold")
CHK = ParagraphStyle("chk", parent=P, fontName="ZapfDingbats", fontSize=9)
BOX = "q"

COMPARE = [
    ("Shift scheduling / staffing", "Generic rotations, availability", "48/96 tours, min-staffing alerts, apparatus seating w/ Day-2 carry-over, fill-ins/details, part-time & volunteer availability, leave projections", "We're better", GREEN_BG),
    ("Leave management", "Basic time-off", "Sick/Vac/Holiday/Military/Bereavement/Maternity/FMLA/Training rules, balances, approvals, calendar, trades, Special Leave", "We're far better", GREEN_BG),
    ("Overtime", "Basic", "Availability, hiring lists, fair rotation, broadcasts", "We're better", GREEN_BG),
    ("Deployments", "None", "TIFMAS / EMTF tracking, certifications, rotations", "Only us", GREEN_BG),
    ("Tactical command boards", "None (Dispatch Console for active calls, not an IC board)", "Structure / Hazmat / Wildland / Vehicle Rescue worksheets, PAR, Divisions, ICS positions, QR landing, Chief voice", "Only us", GREEN_BG),
    ("Hazmat / ERG / NIOSH", "Preplan hazmat data only", "ERG, NIOSH Pocket Guide, PubChem, CAMEO, Hazmat Group roles & checklists", "Only us", GREEN_BG),
    ("Wildland", "None", "Topo/aerial map, NIFC perimeters, FIRMS heat, LCES markers, live crews, offline tiles", "Only us", GREEN_BG),
    ("Offline", "Incident report form only", "Command app shell + map tiles", "We're better", GREEN_BG),
    ("Personnel records", "Yes", "Yes (profile, PDF, ranks, stations)", "Even", NEUTRAL_BG),
    ("Role-based access / multi-tenant", "Yes", "Yes", "Even", NEUTRAL_BG),
    ("Resource GPS tracking", "Yes (unit AVL)", "Crew sharing while board is open; no background tracking", "Gap (partial)", AMBER_BG),
    ("Mass alert / messaging", "SMS / push / email mass notify, station chat", "In-app notifications; SMS pending Twilio decision", "Gap", AMBER_BG),
    ("Dispatch alerting (CAD to phones)", "Yes, with who's responding", "None", "Gap", AMBER_BG),
    ("Station display boards", "Yes (TV dashboard)", "None", "Gap - easy win", AMBER_BG),
    ("Daily logs / station logbook", "Yes", "Partial (tactical timeline only)", "Gap - easy win", AMBER_BG),
    ("Truck checks / checklists", "Yes", "Hazmat role checklists only", "Gap - medium", AMBER_BG),
    ("Training records & cert expiry", "Yes", "Certs only inside Deployment module", "Gap - medium", AMBER_BG),
    ("Preplans", "Yes, offline", "None (address geocode + map only)", "Gap - medium", AMBER_BG),
    ("Equipment / SCBA / hose / pump tests, maintenance, hydrants, inventory, medical supplies", "Yes", "None", "Gap - large (asset RMS)", RED_BG),
    ("NERIS incident reporting, ePCR, fire investigation", "Yes - their core", "None", "Gap - large, regulated", RED_BG),
    ("Inspections, permits, cost recovery, dues, accounting, meetings, events, website builder, eForms, report builder", "Yes", "Reports & Analytics only", "Gap - back office", RED_BG),
    ("Pricing", "Published $150-$550/mo by headcount + incidents, 14-day trial, no contract", "None published", "Gap - commercial", AMBER_BG),
    ("Trust signals", "3,000 customers, logos, testimonials, 99.9% uptime", "Launching", "Gap (time will fix)", NEUTRAL_BG),
]

TIER1 = [
    ("Station Display Board", "TV/kiosk URL per station: today's worksheet, who's riding what, open seats, leave, weather, incident banner when a board opens. All data already live via WebSocket.", "1-2 days"),
    ("Mass Alert / Messaging", "Department- and shift-wide broadcasts with read receipts; ties into the Twilio replacement (email via Resend + PWA push).", "2-3 days"),
    ("Daily Station Log", "Per-shift logbook (events, visitors, maintenance notes, apparatus OOS) auto-seeded with roster, leave and incidents.", "1-2 days"),
    ("Truck Checks & Checklists", "Reuse the Hazmat checklist engine: admin-defined daily/weekly rig checks, pass/fail, defect photo, OOS flag on the worksheet.", "2-3 days"),
    ("Publish pricing + free trial", "Landing page pricing section priced to undercut Station Boss for staffing-heavy departments.", "1 day"),
]
TIER2 = [
    ("Training Records & Cert Expiry", "Hours, CE credits, certificate uploads, expiry alerts; ISO-friendly.", "3-4 days"),
    ("Preplans", "Building cards with hydrants, Knox box, hazards, contacts, drawings; auto-pop on the tactical board when the address matches.", "4-5 days"),
    ("Equipment & Apparatus Maintenance", "SCBA / hose / ladder / pump test records with NFPA interval reminders.", "3-4 days"),
    ("Hydrant map", "Hydrant layer on the existing map.", "1-2 days"),
    ("Background GPS (parked)", "Companion tracker now, native app later. Crew-based vs their unit-based AVL.", "TBD"),
]
TIER3 = [
    ("NERIS incident reporting", "Option A (recommended first): integrate - export incident timeline + ICS 201/214 into the department's NERIS RMS. Option B: build a NERIS module later.", "Decide"),
    ("ePCR, accounting, dues, permits, cost recovery, website builder", "Skip - low value for career/combination BCs, far from our strength.", "Skip"),
]


def table(headers, rows, widths, shade_col=None):
    data = [[Paragraph(h, TH) for h in headers]]
    style = [("BACKGROUND", (0, 0), (-1, 0), INK), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -1), 0.3, LINE),
             ("TOPPADDING", (0, 0), (-1, -1), 3.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5), ("LEFTPADDING", (0, 0), (-1, -1), 4), ("RIGHTPADDING", (0, 0), (-1, -1), 4)]
    for i, r in enumerate(rows, start=1):
        cells = list(r)
        bg = cells.pop() if shade_col is not None else None
        data.append([Paragraph(c, TDB if j == 0 else TD) for j, c in enumerate(cells)])
        if bg is not None:
            style.append(("BACKGROUND", (shade_col, i), (shade_col, i), bg))
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle(style))
    return t


def tier(title, blurb, rows):
    data = [["", Paragraph(f"<b>{n}</b><br/>{d}", TD), Paragraph(e, TD)] for n, d, e in rows]
    t = Table(data, colWidths=[0.22 * inch, 8.28 * inch, 1.1 * inch])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -2), 0.3, LINE), ("TOPPADDING", (0, 0), (-1, -1), 4), ("BOTTOMPADDING", (0, 0), (-1, -1), 4), ("BOX", (0, 0), (0, -1), 0.8, INK), ("INNERGRID", (0, 0), (0, -1), 0.8, INK)]))
    return KeepTogether([Paragraph(title, H2), Paragraph(blurb, SM), Spacer(1, 4), t])


def build():
    doc = SimpleDocTemplate(str(OUT), pagesize=landscape(letter), leftMargin=0.6 * inch, rightMargin=0.6 * inch, topMargin=0.55 * inch, bottomMargin=0.55 * inch,
                            title="Competitor Breakdown - Station Boss vs BC Staffing 360", author="BC Staffing 360")
    story = [
        Paragraph("Competitor Breakdown: Station Boss vs BC Staffing 360", H1),
        Paragraph("Source: stationboss.net (home, features, pricing). Station Boss is a wide all-in-one Fire RMS (~40 modules, NERIS reporting at the core, $150-$550/mo). "
                  "BC Staffing 360 is deep on staffing, leave and the fireground. Green = we lead, grey = even, amber = gap we can close quickly, red = large or strategic gap.", SM),
        Spacer(1, 8),
        table(["Area", "Station Boss", "BC Staffing 360", "Verdict"], COMPARE, [2.1 * inch, 2.6 * inch, 3.5 * inch, 1.4 * inch], shade_col=3),
        PageBreak(),
        Paragraph("Can we match them - and beat them?", H1),
        Paragraph("Yes, but not by cloning 40 modules. Tick the items to build, note owner / target date in the margin.", SM),
        tier("Tier 1 - Build now (cheap, closes the most visible holes)", "Recommended order: Display Board, Mass Alerts (with Twilio replacement), Daily Log, Truck Checks, Pricing.", TIER1),
        tier("Tier 2 - Build next (strengthens our niche)", "Each wires into command or staffing so it beats the stand-alone version.", TIER2),
        tier("Tier 3 - Strategic, decide deliberately", "", TIER3),
        Spacer(1, 10),
        Paragraph("Positioning", H2),
        Paragraph("Station Boss sells to small / volunteer departments as a records system. BC Staffing 360 sells to <b>career and combination departments as the operations layer</b>: "
                  "<i>\"Station Boss files the report. BC Staffing 360 runs the shift and the fireground.\"</i> Everything they have that touches a shift or a scene, we do deeper; "
                  "everything they have for the back office, we can integrate with.", P),
        Spacer(1, 8),
        Paragraph("Notes / decisions: ________________________________________________________________________________________________________", SM),
        Spacer(1, 6),
        Paragraph("______________________________________________________________________________________________________________________________", SM),
    ]
    doc.build(story)
    print(OUT, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    build()

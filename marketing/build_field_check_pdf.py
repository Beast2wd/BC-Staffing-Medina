"""Builds the printable iPhone/iPad field-check guide → frontend/public/field-check-ipad.pdf (served at /field-check-ipad.pdf)."""
import re
from pathlib import Path

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import inch
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

APP_URL = re.search(r"REACT_APP_BACKEND_URL=(\S+)", Path("/app/frontend/.env").read_text()).group(1).rstrip("/")
OUT = Path("/app/frontend/public/field-check-ipad.pdf")

H1 = ParagraphStyle("h1", fontName="Helvetica-Bold", fontSize=20, leading=24, textColor=colors.HexColor("#b91c1c"), spaceAfter=2)
H2 = ParagraphStyle("h2", fontName="Helvetica-Bold", fontSize=12.5, leading=15, textColor=colors.HexColor("#111827"), spaceBefore=10, spaceAfter=4)
P = ParagraphStyle("p", fontName="Helvetica", fontSize=9.6, leading=12.5, alignment=TA_LEFT)
SM = ParagraphStyle("sm", parent=P, fontSize=8.5, leading=11, textColor=colors.HexColor("#4b5563"))
STEP = ParagraphStyle("step", parent=P, leftIndent=0)
BOX = "☐"


def steps(rows):
    """rows: (action, expected) → checkbox table"""
    data = [[Paragraph(BOX, P), Paragraph(a, STEP), Paragraph(f"<b>Pass when:</b> {e}" if e else "", SM)] for a, e in rows]
    t = Table(data, colWidths=[0.3 * inch, 3.9 * inch, 3.0 * inch])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LINEBELOW", (0, 0), (-1, -2), 0.3, colors.HexColor("#e5e7eb")),
                           ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3), ("LEFTPADDING", (0, 0), (-1, -1), 2)]))
    return t


def build():
    doc = SimpleDocTemplate(str(OUT), pagesize=letter, leftMargin=0.6 * inch, rightMargin=0.6 * inch, topMargin=0.55 * inch, bottomMargin=0.55 * inch,
                            title="BC Staffing 360 — iPhone / iPad Field Check", author="BC Staffing 360")
    el = [Paragraph("BC Staffing 360 — iPhone / iPad Field Check", H1),
          Paragraph(f"Command boards, live map and crew GPS. Two people, two devices (iPad = IC, iPhone = crew), about 30 minutes at the station lot or drill ground. "
                    f"Use a made-up address and delete the drill board when done. App address: <b>{APP_URL}</b>", P),
          Spacer(1, 4),
          Table([[Paragraph("<b>Tester</b> ______________________", P), Paragraph("<b>Date</b> ____________", P), Paragraph("<b>iPad model / iOS</b> ______________", P), Paragraph("<b>iPhone model / iOS</b> ______________", P)]],
                colWidths=[2.0 * inch, 1.3 * inch, 1.95 * inch, 1.95 * inch])]

    el += [Paragraph("Before you go out (5 min, on Wi-Fi)", H2), steps([
        ("Both devices: open the app address in <b>Safari</b> (not Chrome, not a link inside Mail/Messages) and sign in.", "signed in on both"),
        ("iPad: Share icon → <b>Add to Home Screen</b> → Add. Open the app from that icon from now on.", "icon on home screen; app opens full-screen"),
        ("iPhone: same — Add to Home Screen.", ""),
        ("iPad: Command → Tactical Worksheet → open a <b>Brush Fire</b> board at the drill-ground address. In the <b>Live map</b> block tap <b>Offline → 5 mi → Standard → Topo → Download</b>.", "button reads “Offline ready”"),
        ("iPhone: open the same board once so it is stored on the phone.", "board shows on the phone"),
        ("iPhone: Settings → Privacy &amp; Security → Location Services → Safari Websites → <b>While Using</b>, <b>Precise Location ON</b>.", ""),
    ])]

    el += [Paragraph("Test 1 — Map and offline (iPad, 5 min)", H2), steps([
        ("Toggle <b>Topo ↔ Aerial</b>, pinch to zoom, two-finger rotate, tap <b>Incident</b> to recenter.", "smooth; no blank tiles near the incident"),
        ("<b>Airplane Mode ON.</b> Fully close the app (swipe it away) and reopen from the home-screen icon.", "board opens, still signed in, map draws within the 5-mile area (blank beyond it is expected)"),
        ("Tap a benchmark while offline.", "toast: “No signal — change not saved”"),
        ("Airplane Mode OFF, tap the benchmark again.", "it saves and time-stamps"),
    ])]

    el += [KeepTogether([Paragraph("Test 2 — Live crew GPS (both devices, 10 min)", H2), steps([
        ("iPhone: open the board → Live map → <b>Share my location</b>. Allow location when asked.", "button says “Sharing”; screen does not dim or lock"),
        ("Walk about 100 yards.", "iPad: dot moves and leaves a trail within 15–30 s; tap the dot — accuracy under ~10 m outdoors"),
        ("<b>Lock the iPhone</b> and wait 3 minutes. Note how long until the dot grays.", "iPad: dot turns gray (stale). Unlock the phone → dot goes live again. Write the stale time: ______ s"),
        ("iPhone <b>Airplane Mode ON</b> while sharing, walk 100 yards, Airplane OFF.", "button shows “N queued” then clears; the missing stretch of trail appears on the iPad"),
        ("Battery: iPhone % at start ______ and after 30 min ______.", ""),
    ])])]

    el += [KeepTogether([Paragraph("Test 3 — Markers, PAR, voice (both devices, 5 min)", H2), steps([
        ("iPad: LCES toolbar → <b>Safety zone</b> → tap the map → label “SZ-1”. Add a <b>Lookout</b>. Remove one.", "both appear on the iPhone within seconds; the removed one disappears"),
        ("iPad: tap <b>PAR</b>.", "iPhone shows “PAR in progress — help” and can mark units"),
        ("iPad: set alarm to <b>2nd</b>.", "chime + Chief says there is no Safety Officer. If silent, tap the screen once and retry — note if the tap was needed"),
        ("iPad: tap the <b>QR</b> icon on Division A; scan it with the iPhone camera.", "iPhone lands directly in Division A view"),
        ("iPad: start another PAR.", "iPhone vibrates, chimes, shows “PAR — Division A”; Answer PAR → Division A all accounted → IC's PAR shows Division A green"),
    ])])]

    el += [Paragraph("Notes to send back", H2),
           Paragraph("Anything that did not pass (device + step) · stale time after locking the phone · whether queued pings back-filled · battery drop · whether Chief needed a tap first · any text too small for gloves or sun.", P),
           Spacer(1, 6), Table([[Paragraph("&nbsp;", P)]], colWidths=[7.2 * inch], rowHeights=[1.3 * inch], style=TableStyle([("BOX", (0, 0), (-1, -1), 0.6, colors.HexColor("#9ca3af"))])),
           Spacer(1, 6), Paragraph("Finish: delete the drill board from the incident list. Known iOS limit: GPS sharing pauses while the phone is locked or the app is in the background — that is why the stale-time note matters.", SM)]
    doc.build(el)
    print(OUT, OUT.stat().st_size, "bytes")


if __name__ == "__main__":
    build()

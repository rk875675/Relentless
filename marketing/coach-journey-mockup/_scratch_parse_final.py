import zipfile, re, sys
import xml.etree.ElementTree as ET

PATH = r"c:\Users\rkuma\Relentless\marketing\coach-journey-mockup\_scratch_final_sheet.xlsx"
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
RNS = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

z = zipfile.ZipFile(PATH)
names = z.namelist()
print("parts:", [n for n in names if n.startswith("xl/worksheets") or n in ("xl/sharedStrings.xml", "xl/styles.xml", "xl/workbook.xml")])

# shared strings
sst = []
if "xl/sharedStrings.xml" in names:
    root = ET.fromstring(z.read("xl/sharedStrings.xml"))
    for si in root.findall("m:si", NS):
        sst.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))

# styles: fill colors per cellXfs index
styles = ET.fromstring(z.read("xl/styles.xml"))
fills = []
for f in styles.find("m:fills", NS).findall("m:fill", NS):
    pf = f.find("m:patternFill", NS)
    color = None
    if pf is not None:
        fg = pf.find("m:fgColor", NS)
        if fg is not None:
            color = fg.get("rgb") or ("theme%s" % fg.get("theme") if fg.get("theme") else None)
    fills.append(color)
xfs = styles.find("m:cellXfs", NS).findall("m:xf", NS)
xf_fill = [int(x.get("fillId", 0)) for x in xfs]

wb = ET.fromstring(z.read("xl/workbook.xml"))
sheets = wb.find("m:sheets", NS).findall("m:sheet", NS)
print("sheets:", [s.get("name") for s in sheets])

def col_letters(ref):
    return re.match(r"[A-Z]+", ref).group(0)

for sh in sheets:
    rid = sh.get(RNS)
    rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
    target = None
    for r in rels:
        if r.get("Id") == rid:
            target = r.get("Target")
    path = "xl/" + target.lstrip("/").replace("xl/", "")
    ws = ET.fromstring(z.read(path))
    print("\n=== SHEET", sh.get("name"), "===")
    for row in ws.iter("{%s}row" % NS["m"]):
        out = []
        for c in row.findall("m:c", NS):
            ref = c.get("r")
            t = c.get("t")
            s = int(c.get("s", 0))
            v = c.find("m:v", NS)
            val = ""
            if t == "s" and v is not None:
                val = sst[int(v.text)]
            elif t == "inlineStr":
                val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
            elif v is not None:
                val = v.text or ""
            fill = fills[xf_fill[s]] if s < len(xf_fill) else None
            hl = ""
            if fill and fill not in ("FFFFFFFF", "none", "gray125", "theme0") and fill is not None:
                hl = "[fill=%s]" % fill
            if val or hl:
                out.append("%s%s=%s" % (ref, hl, val))
        if out:
            print(" | ".join(out))

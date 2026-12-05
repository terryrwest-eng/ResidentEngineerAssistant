"""
Drawing & Station Index Service — Per-Workspace Station & Landmark Directory.

Features:
  1. Drawing-verified Morena Conveyance North (Package B3 North, 40067-D) Station &
     Landmark Index covering:
       - Contract termini, Marian Bear Memorial Park, San Clemente Creek / SR-52
         tunnel & double-welded casing, Rose Canyon NCTD rail tunnel, I-805 crossing,
         and North City Water Reclamation Plant connection
       - All 21 street segments block-by-block + named intersections & landmarks
         along Genesee Ave, Nobel Dr, Towne Centre Dr, Executive Dr, and Judicial Dr
       - All 5 Air Release / Vacuum Vaults (AV-11..AV-15, Sheet C-181)
       - All 5 Blow-Off Vaults (BO-5..BO-9, Sheet C-178)
       - All 18 Manway Manholes (Manways #37..#54, Sheet C-187)
       - All 34 Cathodic Protection Test Stations (CTS-30..CTS-55 & ICCP-6)
       - All 111 Curb Ramps (#229..#332 across Sheets C-246..C-254 & C-270..C-276)
       - All 13 Traffic Loop Intersections (Loops #1..#314 across Sheets C-246..C-254)
     Each entry carries BOTH primary 48-inch/42-inch Forcemain stationing AND
     secondary 30-inch Brine Centrate stationing plus plan sheet numbers.
  2. Per-workspace storage in `<workspace>/station_index.json` so any Resident
     Engineer on another contract starts clean and can upload their own Plan PDFs
     (extracted via Gemini 4 Carbon Vision) or add/edit entries manually.
  3. Corridor Disambiguation Guard: bare mentions of multi-mile streets (Genesee Ave,
     Nobel Dr, Towne Centre Dr, Executive Dr) without a cross street, vault, ramp,
     or landmark NEVER guess a corridor-wide range — they flag segment disambiguation.
  4. Anti-Priming Compliance: `build_station_prompt_context()` strips all parentheses
     `(` and `)` so AI narrative prompts never prime parenthetical output.
"""

from __future__ import annotations

import json
import logging
import os
import re
import shutil
import tempfile
import uuid
from datetime import datetime, timezone
from typing import Any

from app.core.paths import data_dir, settings_file

logger = logging.getLogger(__name__)

STATION_INDEX_FILENAME = "station_index.json"


def _no_parens(text: str) -> str:
    """Remove parentheses from prompt strings to obey the Anti-Priming Rule."""
    if not text:
        return ""
    cleaned = text.replace("(", ", ").replace(")", "")
    cleaned = re.sub(r",\s*,", ",", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    return cleaned.strip(" ,")


def _entry(
    entry_id: str,
    name: str,
    category: str,
    *,
    sta_from: str = "",
    sta_to: str = "",
    brine_from: str = "",
    brine_to: str = "",
    street: str = "",
    cross_from: str = "",
    cross_to: str = "",
    sheets: str = "",
    aliases: list[str] | None = None,
    notes: str = "",
    builtin: bool = True,
) -> dict[str, Any]:
    return {
        "id": entry_id,
        "name": name,
        "category": category,  # park_tunnel | street_segment | intersection | vault | manway | cp_station | curb_ramp | traffic_loops | custom
        "sta_from": sta_from,
        "sta_to": sta_to,
        "brine_from": brine_from,
        "brine_to": brine_to,
        "street": street,
        "cross_from": cross_from,
        "cross_to": cross_to,
        "sheets": sheets,
        "aliases": aliases or [],
        "notes": notes,
        "builtin": builtin,
    }


# ─────────────────────────────────────────────────────────────────────────────
# DRAWING-VERIFIED MORENA CONVEYANCE NORTH (40067-D) BUILT-IN CATALOG
# ─────────────────────────────────────────────────────────────────────────────

def _build_mcn_entries() -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = [
        # ── 1. Parks, Tunnels, Casings & Contract Limits ─────────────────────
        _entry(
            "mcn-south-limit",
            "Southern Contract Limit North of Lehrer Dr",
            "park_tunnel",
            sta_from="Sta 368+00",
            sta_to="Sta 368+50",
            brine_from="Sta 1034+32",
            brine_to="Sta 1034+82",
            street="Genesee Ave",
            cross_from="Lehrer Dr",
            cross_to="Jamestown Point",
            sheets="C-46, C-47, C-120",
            aliases=["lehrer dr", "lehrer drive", "north of lehrer", "begin package b3"],
            notes="Begin Morena Conveyance North Package B3 alignment on Genesee Ave",
        ),
        _entry(
            "mcn-marian-bear-park",
            "Marian Bear Memorial Park",
            "park_tunnel",
            sta_from="Sta 381+00",
            sta_to="Sta 407+00",
            brine_from="Sta 1047+00",
            brine_to="Sta 1073+00",
            street="Genesee Ave",
            cross_from="Jamestown Point",
            cross_to="SR-52 North Off-Ramp",
            sheets="C-48, C-49, C-50, C-51, C-122, C-123, C-124, C-125, C-199A",
            aliases=[
                "marian bear park",
                "marian bear memorial park",
                "marian bear",
                "marion bear park",
                "marion bear memorial park",
                "marion bear",
            ],
            notes="City park corridor along Genesee Ave and San Clemente Canyon",
        ),
        _entry(
            "mcn-marian-bear-parking",
            "Marian Bear Park Parking Lot Entrance",
            "park_tunnel",
            sta_from="Sta 394+50",
            sta_to="Sta 398+73",
            brine_from="Sta 1060+82",
            brine_to="Sta 1065+05",
            street="Genesee Ave",
            cross_from="SR-52 Eastbound Ramps",
            cross_to="San Clemente Creek",
            sheets="C-50, C-178, C-219, C-246, C-270",
            aliases=[
                "marian bear parking lot",
                "marian bear driveway",
                "marian bear entrance",
                "marion bear parking lot",
            ],
            notes="Includes Blow-Off #5 at Sta 395+80.53 and Curb Ramps 232 and 233",
        ),
        _entry(
            "mcn-sr52-tunnel",
            "San Clemente Creek and SR-52 Tunnel Crossing",
            "park_tunnel",
            sta_from="Sta 390+12.78",
            sta_to="Sta 399+46.90",
            brine_from="Sta 1057+85.45",
            brine_to="Sta 1062+14.74",
            street="Genesee Ave",
            cross_from="SR-52 South",
            cross_to="SR-52 North",
            sheets="C-49, C-50, C-51, C-148, C-149, C-150, C-199A",
            aliases=[
                "san clemente creek",
                "san clemente canyon",
                "sr-52 tunnel",
                "sr 52 tunnel",
                "sr-52 crossing",
                "52 tunnel",
                "caltrans right of way",
            ],
            notes="Dual trench tunnel launch and receiving shafts across San Clemente Creek and SR-52",
        ),
        _entry(
            "mcn-sr52-north-casing",
            "SR-52 North Double-Welded Casing Zone",
            "park_tunnel",
            sta_from="Sta 400+56",
            sta_to="Sta 406+16",
            brine_from="Sta 1066+91.45",
            brine_to="Sta 1072+51.00",
            street="Genesee Ave",
            cross_from="SR-52 Westbound Ramps",
            cross_to="North of SR-52",
            sheets="C-51, C-124, C-125, WCP 90, WCP 91",
            aliases=[
                "72-inch casing",
                "72 inch casing",
                "double weld zone",
                "double welded casing",
                "phase 3b1 casing",
                "phase 3b2 casing",
            ],
            notes="72-inch WSP open-cut casing on FM and double-welded lap joint casing on 30-inch line",
        ),
        _entry(
            "mcn-rose-canyon-tunnel",
            "Rose Canyon NCTD Railroad Tunnel Crossing",
            "park_tunnel",
            sta_from="Sta 462+10.67",
            sta_to="Sta 471+18.24",
            brine_from="Sta 1128+32.28",
            brine_to="Sta 1137+43.69",
            street="Genesee Ave",
            cross_from="Centurion Square",
            cross_to="North of Rose Canyon Bridge",
            sheets="C-58, C-59, C-132, C-133, C-151, C-152, C-153, C-154, C-155, C-156, C-199B",
            aliases=[
                "rose canyon",
                "rose canyon tunnel",
                "rose canyon bridge",
                "nctd crossing",
                "railroad tunnel",
            ],
            notes="42-inch FM and 30-inch Brine tunnel under Rose Canyon and NCTD tracks",
        ),
        _entry(
            "mcn-i805-tunnel",
            "I-805 Freeway Tunnel Crossing",
            "park_tunnel",
            sta_from="Sta 565+10.06",
            sta_to="Sta 576+31.32",
            brine_from="Sta 1231+42.95",
            brine_to="Sta 1242+70.37",
            street="Executive Dr to Eastgate Mall",
            cross_from="Executive Dr East Cul-de-Sac",
            cross_to="NCWRP",
            sheets="C-71, C-72, C-73, C-145, C-146, C-147, C-157, C-158, C-159, C-160, C-161",
            aliases=[
                "i-805 tunnel",
                "i 805 tunnel",
                "805 tunnel",
                "i-805 crossing",
                "805 shaft",
            ],
            notes="84-foot west shaft at Executive Dr across I-805 to NCWRP",
        ),
        _entry(
            "mcn-ncwrp-terminus",
            "North City Water Reclamation Plant Connection",
            "park_tunnel",
            sta_from="Sta 572+00",
            sta_to="Sta 576+32.46",
            brine_from="Sta 1238+00",
            brine_to="Sta 1242+70.48",
            street="Eastgate Mall / Operation Blvd",
            cross_from="East of I-805",
            cross_to="NCWRP Tie-In",
            sheets="C-72, C-73, C-147, C-195, C-196, C-227",
            aliases=[
                "ncwrp",
                "north city water reclamation plant",
                "north city plant",
                "operation blvd",
                "eastgate mall tie-in",
            ],
            notes="Northern contract terminus, Blow-Off #9 at Sta 576+19.54, CTS-55 at Sta 576+32",
        ),

        # ── 2. Street Segments Block-by-Block (Sheets C-218..C-227) ──────────
        _entry(
            "mcn-seg-gen-lehrer-sr52",
            "Genesee Ave between Lehrer Dr and SR-52 Approach",
            "street_segment",
            sta_from="Sta 368+00",
            sta_to="Sta 388+10",
            brine_from="Sta 1034+32",
            brine_to="Sta 1054+42",
            street="Genesee Ave",
            cross_from="Lehrer Dr",
            cross_to="SR-52 Approach",
            sheets="C-47, C-48, C-49, C-218",
            aliases=["genesee lehrer", "jamestown point", "genesee south of 52"],
            notes="Includes Jamestown Point and Manway #37 at Sta 381+00",
        ),
        _entry(
            "mcn-seg-gen-sr52-corridor",
            "Genesee Ave through SR-52 On and Off Ramps",
            "street_segment",
            sta_from="Sta 388+10",
            sta_to="Sta 408+18",
            brine_from="Sta 1054+42",
            brine_to="Sta 1074+50",
            street="Genesee Ave",
            cross_from="SR-52 Eastbound Ramps",
            cross_to="SR-52 Westbound Ramps",
            sheets="C-49, C-50, C-51, C-219, C-246",
            aliases=["genesee and sr-52", "genesee and 52", "sr-52 ramps", "sr 52 on ramp", "sr 52 off ramp"],
            notes="SR-52 interchange, Traffic Loops 1 to 23, Curb Ramps 229 to 235",
        ),
        _entry(
            "mcn-seg-gen-sr52-april",
            "Genesee Ave between SR-52 and April Ct",
            "street_segment",
            sta_from="Sta 408+18",
            sta_to="Sta 417+13",
            brine_from="Sta 1074+50",
            brine_to="Sta 1083+45",
            street="Genesee Ave",
            cross_from="SR-52 North Off-Ramp",
            cross_to="April Ct",
            sheets="C-52, C-53, C-220, C-247",
            aliases=["genesee north of 52", "genesee to april", "sr-52 to april ct"],
            notes="Includes CTS-38 at Sta 409+50 and Manway #39 at Sta 416+20",
        ),
        _entry(
            "mcn-int-april-ct",
            "Genesee Ave and April Ct",
            "intersection",
            sta_from="Sta 416+80",
            sta_to="Sta 417+80",
            brine_from="Sta 1083+12",
            brine_to="Sta 1084+12",
            street="Genesee Ave",
            cross_from="April Ct",
            cross_to="April Ct",
            sheets="C-53, C-220, C-247, C-271",
            aliases=["april ct", "april court", "genesee and april", "genesee at april"],
            notes="Curb Ramps 236 to 240 and 238A",
        ),
        _entry(
            "mcn-seg-gen-april-radcliffe",
            "Genesee Ave between April Ct and Radcliffe Ln",
            "street_segment",
            sta_from="Sta 417+13",
            sta_to="Sta 424+93",
            brine_from="Sta 1083+45",
            brine_to="Sta 1091+25",
            street="Genesee Ave",
            cross_from="April Ct",
            cross_to="Radcliffe Ln",
            sheets="C-53, C-54, C-220, C-247",
            aliases=["april to radcliffe", "april ct to radcliffe", "radcliffe ln", "radcliffe lane", "genesee and radcliffe"],
            notes="Includes CTS-39 at Sta 422+00 and Curb Ramps 236 to 244A",
        ),
        _entry(
            "mcn-seg-gen-radcliffe-governor",
            "Genesee Ave between Radcliffe Ln and Governor Dr",
            "street_segment",
            sta_from="Sta 424+93",
            sta_to="Sta 433+50",
            brine_from="Sta 1091+25",
            brine_to="Sta 1099+82",
            street="Genesee Ave",
            cross_from="Radcliffe Ln",
            cross_to="Governor Dr",
            sheets="C-54, C-55, C-220, C-221",
            aliases=["radcliffe to governor", "south of governor", "genesee south of governor"],
            notes="Includes Manway #41 at Sta 433+00",
        ),
        _entry(
            "mcn-int-governor-dr",
            "Genesee Ave and Governor Dr Intersection",
            "intersection",
            sta_from="Sta 432+37",
            sta_to="Sta 435+00",
            brine_from="Sta 1098+69",
            brine_to="Sta 1101+30",
            street="Genesee Ave",
            cross_from="Governor Dr",
            cross_to="Governor Dr",
            sheets="C-55, C-181, C-221, C-248",
            aliases=[
                "governor dr",
                "governor drive",
                "genesee and governor",
                "genesee at governor",
                "governor intersection",
            ],
            notes="Shell, Mobil, 76, United Oil corners, AV-11 at Sta 434+57.05, Loops 24 to 52, Curb Ramps 245 to 252",
        ),
        _entry(
            "mcn-seg-gen-governor-calgary",
            "Genesee Ave between Governor Dr and Calgary Dr",
            "street_segment",
            sta_from="Sta 433+50",
            sta_to="Sta 447+18",
            brine_from="Sta 1099+82",
            brine_to="Sta 1113+50",
            street="Genesee Ave",
            cross_from="Governor Dr",
            cross_to="Calgary Dr",
            sheets="C-55, C-56, C-221, C-248",
            aliases=[
                "governor to calgary",
                "genesee cove",
                "calgary dr",
                "calgary drive",
                "genesee and calgary",
                "north of governor",
            ],
            notes="Includes Genesee Cove around Sta 440+00 and Curb Ramps 253 to 256",
        ),
        _entry(
            "mcn-seg-gen-calgary-luigi",
            "Genesee Ave between Calgary Dr and Luigi Terrace",
            "street_segment",
            sta_from="Sta 447+18",
            sta_to="Sta 453+48",
            brine_from="Sta 1113+50",
            brine_to="Sta 1119+80",
            street="Genesee Ave",
            cross_from="Calgary Dr",
            cross_to="Luigi Terrace",
            sheets="C-57, C-222, C-249",
            aliases=[
                "calgary to luigi",
                "luigi terrace",
                "grace city church",
                "genesee and luigi",
            ],
            notes="Includes CTS-40 at Sta 448+50, Manway #43 at Sta 451+60, CTS-41 at Sta 453+43",
        ),
        _entry(
            "mcn-seg-gen-luigi-centurion",
            "Genesee Ave between Luigi Terrace and Centurion Square",
            "street_segment",
            sta_from="Sta 453+48",
            sta_to="Sta 466+17",
            brine_from="Sta 1119+80",
            brine_to="Sta 1132+00",
            street="Genesee Ave",
            cross_from="Luigi Terrace",
            cross_to="Centurion Square / UC High",
            sheets="C-57, C-58, C-222, C-249",
            aliases=[
                "luigi to centurion",
                "university city high school",
                "uc high",
                "uc high school",
                "centurion square",
                "centurion sq",
                "genesee and centurion",
            ],
            notes="Includes Blow-Off #6 at Sta 461+85.67, Loops 53 to 80, Curb Ramps 257 to 264",
        ),
        _entry(
            "mcn-seg-gen-rosecanyon-decoro",
            "Genesee Ave between Rose Canyon Bridge and Decoro St",
            "street_segment",
            sta_from="Sta 468+50",
            sta_to="Sta 477+28",
            brine_from="Sta 1137+00",
            brine_to="Sta 1143+60",
            street="Genesee Ave",
            cross_from="Rose Canyon Bridge",
            cross_to="Decoro St",
            sheets="C-59, C-60, C-223, C-250",
            aliases=["rose canyon to decoro", "south of decoro", "north of rose canyon"],
            notes="Includes CTS-45 at Sta 470+93 and Manway #45 at Sta 476+50",
        ),
        _entry(
            "mcn-int-decoro-st",
            "Genesee Ave and Decoro St Intersection",
            "intersection",
            sta_from="Sta 476+04",
            sta_to="Sta 480+65",
            brine_from="Sta 1142+36",
            brine_to="Sta 1146+97",
            street="Genesee Ave",
            cross_from="Decoro St",
            cross_to="Decoro St",
            sheets="C-60, C-223, C-250",
            aliases=["decoro st", "decoro street", "genesee and decoro", "genesee at decoro"],
            notes="Traffic Loops 81 to 109 and Curb Ramps 265 to 268",
        ),
        _entry(
            "mcn-seg-gen-decoro-nobel",
            "Genesee Ave between Decoro St and Nobel Dr",
            "street_segment",
            sta_from="Sta 477+28",
            sta_to="Sta 490+10",
            brine_from="Sta 1143+60",
            brine_to="Sta 1156+42",
            street="Genesee Ave",
            cross_from="Decoro St",
            cross_to="Nobel Dr",
            sheets="C-60, C-61, C-223, C-224, C-250",
            aliases=["decoro to nobel", "jardin ct", "jardin court", "genesee south of nobel"],
            notes="Includes Jardin Ct around Sta 482+50 and CTS-46 at Sta 484+00",
        ),
        _entry(
            "mcn-int-genesee-nobel",
            "Genesee Ave and Nobel Dr Intersection",
            "intersection",
            sta_from="Sta 485+35",
            sta_to="Sta 492+07",
            brine_from="Sta 1151+67",
            brine_to="Sta 1158+39",
            street="Genesee Ave / Nobel Dr",
            cross_from="Genesee Ave",
            cross_to="Nobel Dr",
            sheets="C-61, C-135, C-136, C-224, C-250, C-251",
            aliases=["genesee and nobel", "nobel and genesee", "genesee at nobel"],
            notes="51 Traffic Loops 110 to 160 turning east onto Nobel Dr",
        ),
        _entry(
            "mcn-seg-nobel-gen-lombard",
            "Nobel Dr between Genesee Ave and Lombard Pl",
            "street_segment",
            sta_from="Sta 490+10",
            sta_to="Sta 497+93",
            brine_from="Sta 1156+42",
            brine_to="Sta 1164+22",
            street="Nobel Dr",
            cross_from="Genesee Ave",
            cross_to="Lombard Pl",
            sheets="C-61, C-62, C-136, C-137, C-224, C-251",
            aliases=["nobel to lombard", "lombard pl", "lombard place", "nobel and lombard"],
            notes="Includes Manway #47 at Sta 494+58.72, CTS-47 at Sta 496+75, AV-12 at Sta 497+93.18, Loops 161 to 181",
        ),
        _entry(
            "mcn-seg-nobel-lombard-towne",
            "Nobel Dr between Lombard Pl and Towne Centre Dr",
            "street_segment",
            sta_from="Sta 497+93",
            sta_to="Sta 508+88",
            brine_from="Sta 1164+22",
            brine_to="Sta 1175+20",
            street="Nobel Dr",
            cross_from="Lombard Pl",
            cross_to="Towne Centre Dr",
            sheets="C-62, C-63, C-137, C-138, C-224, C-251",
            aliases=[
                "lombard to towne centre",
                "via las ramblas",
                "avenida la bahia",
                "nobel and towne centre",
                "nobel and town centre",
            ],
            notes="Includes Via Las Ramblas, Avenida La Bahia, CTS-48 at Sta 508+59, Loops 182 to 205, Curb Ramps 269 to 286",
        ),
        _entry(
            "mcn-seg-tc-nobel-renaissance",
            "Towne Centre Dr between Nobel Dr and Renaissance Ave",
            "street_segment",
            sta_from="Sta 508+88",
            sta_to="Sta 512+88",
            brine_from="Sta 1175+20",
            brine_to="Sta 1179+20",
            street="Towne Centre Dr",
            cross_from="Nobel Dr",
            cross_to="Renaissance Ave",
            sheets="C-63, C-64, C-138, C-139, C-225, C-252",
            aliases=[
                "nobel to renaissance",
                "renaissance ave",
                "renaissance avenue",
                "towne centre and renaissance",
                "town centre and renaissance",
            ],
            notes="Includes Blow-Off #7 at Sta 512+40.64 and Traffic Loops 206 to 223",
        ),
        _entry(
            "mcn-seg-tc-renaissance-excalibur",
            "Towne Centre Dr between Renaissance Ave and Excalibur Way",
            "street_segment",
            sta_from="Sta 512+88",
            sta_to="Sta 519+18",
            brine_from="Sta 1179+20",
            brine_to="Sta 1185+50",
            street="Towne Centre Dr",
            cross_from="Renaissance Ave",
            cross_to="Excalibur Way",
            sheets="C-64, C-65, C-139, C-140, C-225, C-252, C-274",
            aliases=[
                "renaissance to excalibur",
                "excalibur way",
                "excalibur wy",
                "towne centre and excalibur",
                "town centre and excalibur",
            ],
            notes="Curb Ramps 287 to 294 on Sheet C-252 and C-274",
        ),
        _entry(
            "mcn-seg-tc-excalibur-goldenhaven",
            "Towne Centre Dr between Excalibur Way and Golden Haven Dr",
            "street_segment",
            sta_from="Sta 519+18",
            sta_to="Sta 524+58",
            brine_from="Sta 1185+50",
            brine_to="Sta 1190+90",
            street="Towne Centre Dr",
            cross_from="Excalibur Way",
            cross_to="Golden Haven Dr",
            sheets="C-65, C-66, C-140, C-225, C-252",
            aliases=[
                "excalibur to golden haven",
                "golden haven dr",
                "golden haven drive",
                "towne centre and golden haven",
                "town centre and golden haven",
            ],
            notes="Includes Manway #49 at Sta 523+58.68, ICCP-6 at Sta 523+59, Loops 224 to 241, Curb Ramps 295 to 298",
        ),
        _entry(
            "mcn-seg-tc-goldenhaven-ljv",
            "Towne Centre Dr between Golden Haven Dr and La Jolla Village Dr",
            "street_segment",
            sta_from="Sta 524+58",
            sta_to="Sta 534+68",
            brine_from="Sta 1190+90",
            brine_to="Sta 1201+10",
            street="Towne Centre Dr",
            cross_from="Golden Haven Dr",
            cross_to="La Jolla Village Dr",
            sheets="C-66, C-67, C-141, C-225, C-226, C-253",
            aliases=[
                "golden haven to la jolla village",
                "towne centre gateway",
                "utc gateway",
                "utc mall",
                "la jolla village dr",
                "la jolla village drive",
                "towne centre and la jolla village",
            ],
            notes="Includes Towne Centre Gateway, AV-13 at Sta 531+12.64, Loops 242 to 288",
        ),
        _entry(
            "mcn-seg-tc-ljv-executive",
            "Towne Centre Dr between La Jolla Village Dr and Executive Dr",
            "street_segment",
            sta_from="Sta 534+68",
            sta_to="Sta 548+86",
            brine_from="Sta 1201+10",
            brine_to="Sta 1215+28",
            street="Towne Centre Dr",
            cross_from="La Jolla Village Dr",
            cross_to="Executive Dr",
            sheets="C-67, C-68, C-69, C-141, C-142, C-143, C-226, C-227, C-253, C-254",
            aliases=[
                "la jolla village to executive",
                "towne centre driveway",
                "towne centre drwy",
                "towne centre and executive",
                "town centre and executive",
            ],
            notes="Includes CTS-49 at Sta 536+59, Manway #51 at Sta 539+83.68, AV-14 at Sta 543+15.64, CTS-50 at Sta 548+09, Loops 289 to 314, Curb Ramps 299 to 318",
        ),
        _entry(
            "mcn-seg-exec-tc-judicial",
            "Executive Dr between Towne Centre Dr and Judicial Dr",
            "street_segment",
            sta_from="Sta 548+86",
            sta_to="Sta 555+93",
            brine_from="Sta 1215+28",
            brine_to="Sta 1222+35",
            street="Executive Dr",
            cross_from="Towne Centre Dr",
            cross_to="Judicial Dr",
            sheets="C-69, C-70, C-143, C-144, C-227, C-254",
            aliases=[
                "towne centre to judicial",
                "judicial dr",
                "judicial drive",
                "executive and judicial",
                "executive at judicial",
            ],
            notes="Curb Ramps 319 to 326A and Manway #53 just east at Sta 556+58.69",
        ),
        _entry(
            "mcn-seg-exec-judicial-east",
            "Executive Dr between Judicial Dr and East Cul-de-Sac West of I-805",
            "street_segment",
            sta_from="Sta 555+93",
            sta_to="Sta 566+33",
            brine_from="Sta 1222+35",
            brine_to="Sta 1232+65",
            street="Executive Dr",
            cross_from="Judicial Dr",
            cross_to="East Cul-de-Sac / I-805 Shaft",
            sheets="C-70, C-71, C-144, C-145, C-227, C-254",
            aliases=[
                "judicial to 805",
                "east of judicial",
                "executive cul-de-sac",
                "executive east end",
            ],
            notes="Includes Manway #53 at Sta 556+58.69, CTS-51 at Sta 561+09, AV-15 at Sta 563+22.80, Blow-Off #8 at Sta 565+47.86",
        ),

        # ── 3. Air Release / Vacuum Vaults (Table 1 on Sheet C-181) ──────────
        _entry(
            "mcn-av-11",
            "Air Release Vault AV-11",
            "vault",
            sta_from="Sta 434+57.05",
            sta_to="",
            brine_from="Sta 1100+85.99",
            brine_to="",
            street="Genesee Ave north of Governor Dr",
            sheets="C-55, C-129, C-181",
            aliases=["av-11", "av 11", "air vac 11", "air release vault 11", "vault 11"],
            notes="Air release and vacuum valve vault north of Governor Dr on Genesee Ave",
        ),
        _entry(
            "mcn-av-12",
            "Air Release Vault AV-12",
            "vault",
            sta_from="Sta 497+93.18",
            sta_to="",
            brine_from="Sta 1164+21.98",
            brine_to="",
            street="Nobel Dr near Lombard Pl",
            sheets="C-62, C-137, C-181",
            aliases=["av-12", "av 12", "air vac 12", "air release vault 12", "vault 12"],
            notes="Air release and vacuum valve vault on Nobel Dr at Lombard Pl",
        ),
        _entry(
            "mcn-av-13",
            "Air Release Vault AV-13",
            "vault",
            sta_from="Sta 531+12.64",
            sta_to="",
            brine_from="Sta 1197+61.99",
            brine_to="",
            street="Towne Centre Dr at UTC Gateway",
            sheets="C-67, C-141, C-181",
            aliases=["av-13", "av 13", "air vac 13", "air release vault 13", "vault 13"],
            notes="Air release and vacuum valve vault on Towne Centre Dr at UTC Gateway",
        ),
        _entry(
            "mcn-av-14",
            "Air Release Vault AV-14",
            "vault",
            sta_from="Sta 543+15.64",
            sta_to="",
            brine_from="Sta 1209+57.27",
            brine_to="",
            street="Towne Centre Dr north of Towne Centre Driveway",
            sheets="C-68, C-142, C-181",
            aliases=["av-14", "av 14", "air vac 14", "air release vault 14", "vault 14"],
            notes="Air release and vacuum valve vault on Towne Centre Dr",
        ),
        _entry(
            "mcn-av-15",
            "Air Release Vault AV-15",
            "vault",
            sta_from="Sta 563+22.80",
            sta_to="",
            brine_from="Sta 1229+53.92",
            brine_to="",
            street="Executive Dr east of Judicial Dr",
            sheets="C-70, C-145, C-181",
            aliases=["av-15", "av 15", "air vac 15", "air release vault 15", "vault 15"],
            notes="Air release and vacuum valve vault on Executive Dr east of Judicial Dr",
        ),

        # ── 4. Blow-Off Vaults (Table 1 on Sheet C-178) ──────────────────────
        _entry(
            "mcn-bo-5",
            "Blow-Off #5",
            "vault",
            sta_from="Sta 395+80.53",
            sta_to="",
            brine_from="Sta 1062+18.16",
            brine_to="",
            street="Marian Bear Park Parking Lot off Genesee Ave",
            sheets="C-50, C-124, C-178",
            aliases=["bo-5", "bo 5", "blowoff 5", "blow-off 5", "blow-off #5", "blow off 5", "blow off no. 5", "vault #5"],
            notes="8-inch blow-off assembly at Marian Bear Memorial Park parking lot",
        ),
        _entry(
            "mcn-bo-6",
            "Blow-Off #6",
            "vault",
            sta_from="Sta 461+85.67",
            sta_to="",
            brine_from="Sta 1128+21.98",
            brine_to="",
            street="Genesee Ave near Centurion Square and Rose Canyon South Shaft",
            sheets="C-58, C-132, C-178",
            aliases=["bo-6", "bo 6", "blowoff 6", "blow-off 6", "blow-off #6", "blow off 6", "blow off no. 6", "vault #6"],
            notes="8-inch blow-off assembly south of Rose Canyon crossing on Genesee Ave",
        ),
        _entry(
            "mcn-bo-7",
            "Blow-Off #7",
            "vault",
            sta_from="Sta 512+40.64",
            sta_to="",
            brine_from="Sta 1178+83.52",
            brine_to="",
            street="Towne Centre Dr near Renaissance Ave",
            sheets="C-64, C-139, C-178",
            aliases=["bo-7", "bo 7", "blowoff 7", "blow-off 7", "blow-off #7", "blow off 7", "blow off no. 7", "vault #7"],
            notes="4-inch blow-off assembly on Towne Centre Dr south of Renaissance Ave",
        ),
        _entry(
            "mcn-bo-8",
            "Blow-Off #8",
            "vault",
            sta_from="Sta 565+47.86",
            sta_to="",
            brine_from="Sta 1231+79.67",
            brine_to="",
            street="Executive Dr East End at I-805 West Shaft",
            sheets="C-71, C-145, C-178",
            aliases=["bo-8", "bo 8", "blowoff 8", "blow-off 8", "blow-off #8", "blow off 8", "blow off no. 8", "vault #8"],
            notes="8-inch blow-off assembly at Executive Dr cul-de-sac and I-805 shaft",
        ),
        _entry(
            "mcn-bo-9",
            "Blow-Off #9",
            "vault",
            sta_from="Sta 576+19.54",
            sta_to="",
            brine_from="Sta 1242+55.43",
            brine_to="",
            street="NCWRP Connection East of I-805",
            sheets="C-73, C-147, C-178, C-196",
            aliases=["bo-9", "bo 9", "blowoff 9", "blow-off 9", "blow-off #9", "blow off 9", "blow off no. 9", "vault #9"],
            notes="4-inch blow-off assembly at North City Water Reclamation Plant connection",
        ),
    ]

    # ── 5. Manway Manholes #37..#54 (Verified off Sheet C-187) ───────────────
    fm_manways = [
        ("37", "Sta 381+00.00", "Genesee Ave at Jamestown Point", "C-48, C-187", "254.86"),
        ("39", "Sta 416+20.00", "Genesee Ave south of April Ct", "C-52, C-187", "284.90"),
        ("41", "Sta 433+00.00", "Genesee Ave at Governor Dr", "C-55, C-187", "358.00"),
        ("43", "Sta 451+60.00", "Genesee Ave south of Luigi Terrace", "C-57, C-187", "238.57"),
        ("45", "Sta 476+50.00", "Genesee Ave south of Decoro St", "C-60, C-187", "270.16"),
        ("47", "Sta 494+58.72", "Nobel Dr east of Genesee Ave", "C-62, C-187", "330.05"),
        ("49", "Sta 523+58.68", "Towne Centre Dr south of Golden Haven Dr", "C-66, C-187", "322.28"),
        ("51", "Sta 539+83.68", "Towne Centre Dr north of La Jolla Village Dr", "C-68, C-187", "358.12"),
        ("53", "Sta 556+58.69", "Executive Dr east of Judicial Dr", "C-70, C-187", "342.89"),
    ]
    for num, sta, loc, sh, elev in fm_manways:
        items.append(
            _entry(
                f"mcn-mw-{num}",
                f"Forcemain Manway #{num}",
                "manway",
                sta_from=sta,
                street=loc,
                sheets=sh,
                aliases=[f"manway {num}", f"manway #{num}", f"mw-{num}", f"mw {num}", f"smh {num}", f"manhole {num}"],
                notes=f"48-inch Forcemain manway manhole, invert elev {elev} ft",
            )
        )

    brine_manways = [
        ("38", "Sta 1047+00.00", "Genesee Ave at Marian Bear South Limit", "C-122, C-187", "256.54"),
        ("40", "Sta 1082+50.00", "Genesee Ave south of April Ct", "C-126, C-187", "284.18"),
        ("42", "Sta 1101+05.00", "Genesee Ave north of Governor Dr", "C-129, C-187", "357.47"),
        ("44", "Sta 1119+06.00", "Genesee Ave near Luigi Terrace", "C-131, C-187", "233.02"),
        ("46", "Sta 1142+70.00", "Genesee Ave at Decoro St", "C-134, C-187", "269.00"),
        ("48", "Sta 1162+63.42", "Nobel Dr west of Lombard Pl", "C-136, C-187", "330.51"),
        ("50", "Sta 1191+33.42", "Towne Centre Dr near Golden Haven Dr", "C-140, C-187", "332.16"),
        ("52", "Sta 1206+14.42", "Towne Centre Dr north of La Jolla Village Dr", "C-142, C-187", "357.47"),
        ("54", "Sta 1223+03.42", "Executive Dr east of Judicial Dr", "C-144, C-187", "342.18"),
    ]
    for num, bsta, loc, sh, elev in brine_manways:
        items.append(
            _entry(
                f"mcn-mw-{num}",
                f"Brine Manway #{num}",
                "manway",
                sta_from=bsta,
                brine_from=bsta,
                street=loc,
                sheets=sh,
                aliases=[f"manway {num}", f"manway #{num}", f"mw-{num}", f"mw {num}", f"smh {num}", f"manhole {num}"],
                notes=f"30-inch Brine Centrate manway manhole, invert elev {elev} ft",
            )
        )

    # ── 6. Cathodic Protection Test Stations (CTS-30..CTS-55 & ICCP-6) ───────
    cp_rows = [
        ("CTS-30", "Sta 368+50", "Sta 1034+82", "Genesee Ave north of Lehrer Dr", "C-47", "4-wire dual test station"),
        ("CTS-31", "Sta 381+00", "Sta 1047+33", "Genesee Ave at Marian Bear South Limit", "C-48", "4-wire dual test station"),
        ("CTS-32", "Sta 389+93", "", "Genesee Ave south of SR-52", "C-49", "4-wire flange isolation with 2 anodes"),
        ("CTS-33", "", "Sta 1057+13", "Genesee Ave south of SR-52 Brine", "C-123", "4-wire isolation with 2 anodes on 30-inch Brine"),
        ("CTS-34", "Sta 391+42", "", "Genesee Ave SR-52 South Casing", "C-49", "Post-mounted 6-wire casing test station"),
        ("CTS-34A", "Sta 395+81", "Sta 1062+14", "Marian Bear Park Parking Lot", "C-50", "Post-mounted 6-wire casing test station"),
        ("CTS-35", "Sta 396+23", "", "Marian Bear Park ICCP Segment 3", "C-50", "ICCP Segment 3 test station"),
        ("CTS-36", "", "Sta 1062+39", "Marian Bear Park Brine Isolation", "C-124", "4-wire isolation with 2 anodes on 30-inch Brine"),
        ("CTS-36A", "", "Sta 1066+90", "Genesee Ave North of SR-52 Brine Casing South", "C-124", "4-wire casing test station"),
        ("CTS-36B", "", "Sta 1072+51", "Genesee Ave North of SR-52 Brine Casing North", "C-125", "4-wire casing test station"),
        ("CTS-37", "Sta 400+56", "", "Genesee Ave North of SR-52 FM Casing South", "C-51", "4-wire casing test station"),
        ("CTS-37A", "Sta 406+16", "", "Genesee Ave North of SR-52 FM Casing North", "C-51", "4-wire casing test station"),
        ("CTS-38", "Sta 409+50", "Sta 1075+83", "Genesee Ave north of SR-52", "C-52", "4-wire dual test station"),
        ("CTS-39", "Sta 422+00", "Sta 1088+29", "Genesee Ave between April Ct and Radcliffe Ln", "C-53", "4-wire dual test station"),
        ("CTS-40", "Sta 448+50", "Sta 1114+83", "Genesee Ave north of Calgary Dr", "C-57", "4-wire dual test station"),
        ("CTS-41", "Sta 453+43", "", "Genesee Ave at Luigi Terrace", "C-58", "4-wire flange isolation with 2 anodes"),
        ("CTS-42", "", "Sta 1127+71", "Genesee Ave South of Rose Canyon Brine", "C-132", "4-wire isolation with 2 anodes on 30-inch Brine"),
        ("CTS-43", "Sta 461+87", "", "Genesee Ave at Blow-Off #6 Rose Canyon South", "C-58", "Post-mounted 6-wire casing test station"),
        ("CTS-43A", "Sta 467+36", "Sta 1133+70", "Rose Canyon Crossing", "C-59", "Post-mounted 6-wire casing test station"),
        ("CTS-43B", "Sta 467+59", "Sta 1133+96", "Rose Canyon Crossing", "C-59", "Post-mounted 6-wire casing test station"),
        ("CTS-43C", "Sta 470+41", "Sta 1136+76", "Genesee Ave North of Rose Canyon", "C-59", "Post-mounted 6-wire casing test station"),
        ("CTS-44", "", "Sta 1137+36", "Genesee Ave North of Rose Canyon Brine", "C-133", "4-wire isolation with 2 anodes on 30-inch Brine"),
        ("CTS-45", "Sta 470+93", "", "Genesee Ave North of Rose Canyon ICCP Seg 4", "C-59", "4-wire flange isolation begin ICCP Segment 4"),
        ("CTS-46", "Sta 484+00", "Sta 1150+51", "Genesee Ave north of Jardin Ct", "C-61", "4-wire dual test station"),
        ("CTS-47", "Sta 496+75", "Sta 1163+07", "Nobel Dr near Lombard Pl", "C-63", "4-wire dual test station"),
        ("CTS-48", "Sta 508+59", "Sta 1175+00", "Nobel Dr at Towne Centre Dr", "C-64", "4-wire dual test station"),
        ("ICCP-6", "Sta 523+59", "Sta 1190+04", "Towne Centre Dr near Golden Haven Dr", "C-66", "Impressed current cathodic protection station 6"),
        ("CTS-49", "Sta 536+59", "Sta 1203+03", "Towne Centre Dr north of La Jolla Village Dr", "C-68", "4-wire dual test station"),
        ("CTS-50", "Sta 548+09", "Sta 1214+53", "Towne Centre Dr south of Executive Dr", "C-69", "4-wire dual test station"),
        ("CTS-51", "Sta 561+09", "Sta 1227+43", "Executive Dr east of Judicial Dr", "C-71", "4-wire dual test station"),
        ("CTS-52", "Sta 564+91", "", "Executive Dr East End ICCP Seg 4", "C-72", "4-wire flange isolation end ICCP Segment 4"),
        ("CTS-53", "Sta 565+49", "", "Executive Dr I-805 West Shaft", "C-72", "Post-mounted 6-wire casing test station"),
        ("CTS-54", "", "Sta 1231+03", "Executive Dr East End Brine Isolation", "C-146", "4-wire isolation with 2 anodes on 30-inch Brine"),
        ("CTS-55", "Sta 576+32", "Sta 1242+70", "NCWRP Connection Terminus", "C-73", "Post-mounted 6-wire casing test station"),
    ]
    for code, fm_s, br_s, loc, sh, desc in cp_rows:
        num_part = code.replace("CTS-", "").replace("ICCP-", "")
        low_code = code.lower()
        aliases = [low_code, low_code.replace("-", " "), low_code.replace("-", "")]
        if code.startswith("CTS-"):
            aliases.append(f"test station {num_part.lower()}")
            aliases.append(f"cp test station {num_part.lower()}")
        items.append(
            _entry(
                f"mcn-{low_code}",
                f"Cathodic Protection {code}",
                "cp_station",
                sta_from=fm_s or br_s,
                brine_from=br_s,
                street=loc,
                sheets=sh,
                aliases=aliases,
                notes=desc,
            )
        )

    # ── 7. Curb Ramp Sheet Groups (All 111 Ramps #229..#332, Design Mod 2) ───
    ramp_groups = [
        ("c246", "Curb Ramps 229 to 235 at Genesee Ave and SR-52 / Marian Bear Entrance", "Sta 388+10", "Sta 408+18", "Sta 1054+42", "Sta 1074+50", "Genesee Ave", "C-246, C-270", ["229", "229A", "230", "231", "232", "233", "234", "235"]),
        ("c247", "Curb Ramps 236 to 244A on Genesee Ave from April Ct to Radcliffe Ln", "Sta 417+13", "Sta 424+93", "Sta 1083+45", "Sta 1091+25", "Genesee Ave", "C-247, C-271", ["236", "237", "238", "238A", "239", "240", "241", "242", "243", "244", "244A"]),
        ("c248", "Curb Ramps 245 to 256 on Genesee Ave from Governor Dr to Calgary Dr", "Sta 432+50", "Sta 447+18", "Sta 1098+82", "Sta 1113+50", "Genesee Ave", "C-248", [str(n) for n in range(245, 257)]),
        ("c249", "Curb Ramps 257 to 264 on Genesee Ave from Luigi Terrace to Centurion Sq", "Sta 453+48", "Sta 466+17", "Sta 1119+80", "Sta 1132+00", "Genesee Ave", "C-249", [str(n) for n in range(257, 265)]),
        ("c250", "Curb Ramps 265 to 268 on Genesee Ave at Decoro St and Jardin Ct", "Sta 476+04", "Sta 483+00", "Sta 1142+36", "Sta 1149+32", "Genesee Ave", "C-250", ["265", "266", "267", "268"]),
        ("c251", "Curb Ramps 269 to 286 on Nobel Dr from Genesee Ave to Towne Centre Dr", "Sta 490+10", "Sta 508+88", "Sta 1156+42", "Sta 1175+20", "Nobel Dr", "C-251", [str(n) for n in range(269, 277)] + ["276A"] + [str(n) for n in range(277, 287)]),
        ("c252", "Curb Ramps 287 to 298 on Towne Centre Dr from Renaissance Ave to Golden Haven Dr", "Sta 512+88", "Sta 524+58", "Sta 1179+20", "Sta 1190+90", "Towne Centre Dr", "C-252, C-274", [str(n) for n in range(287, 299)]),
        ("c253", "Curb Ramps 299 to 318 on Towne Centre Dr from UTC Gateway to Towne Centre Driveway", "Sta 526+38", "Sta 547+86", "Sta 1192+70", "Sta 1214+18", "Towne Centre Dr", "C-253", ["299", "300", "302", "302A"] + [str(n) for n in range(303, 319)]),
        ("c254", "Curb Ramps 319 to 332 at Towne Centre Dr, Executive Dr, Judicial Dr, and NCWRP", "Sta 548+00", "Sta 566+33", "Sta 1214+32", "Sta 1232+65", "Executive Dr / Judicial Dr", "C-254", ["319", "320", "321", "321A", "322", "322A", "323", "324", "325", "326", "326A", "327", "328", "329", "330", "331", "332"]),
    ]
    for gid, title, f1, f2, b1, b2, st, sh, rlist in ramp_groups:
        ramp_aliases = []
        for r in rlist:
            rl = r.lower()
            ramp_aliases.extend([f"curb ramp {rl}", f"curb ramp #{rl}", f"ramp {rl}", f"ramp #{rl}", f"cr-{rl}", f"cr {rl}"])
        items.append(
            _entry(
                f"mcn-ramps-{gid}",
                title,
                "curb_ramp",
                sta_from=f1,
                sta_to=f2,
                brine_from=b1,
                brine_to=b2,
                street=st,
                sheets=sh,
                aliases=ramp_aliases,
                notes=f"Includes curb ramps {', '.join(rlist)}",
            )
        )

    # ── 8. Traffic Loop Intersections (All 314 Loops across 13 Intersections) ─
    loop_intersections = [
        ("loops-gen-sr52", "Traffic Loops 1 to 23 at Genesee Ave and SR-52", "Sta 387+35.83", "Sta 397+93.85", "Genesee Ave & SR-52", "C-246", 1, 23),
        ("loops-gen-gov", "Traffic Loops 24 to 52 at Genesee Ave and Governor Dr", "Sta 429+42.18", "Sta 437+42.61", "Genesee Ave & Governor Dr", "C-248", 24, 52),
        ("loops-gen-cent", "Traffic Loops 53 to 80 at Genesee Ave and Centurion Square", "Sta 459+53.88", "Sta 466+18.20", "Genesee Ave & Centurion Sq", "C-249", 53, 80),
        ("loops-gen-dec", "Traffic Loops 81 to 109 at Genesee Ave and Decoro St", "Sta 476+03.63", "Sta 480+65.22", "Genesee Ave & Decoro St", "C-250", 81, 109),
        ("loops-gen-nob", "Traffic Loops 110 to 160 at Genesee Ave and Nobel Dr", "Sta 485+35.13", "Sta 492+07.01", "Genesee Ave & Nobel Dr", "C-250, C-251", 110, 160),
        ("loops-nob-lom", "Traffic Loops 161 to 181 at Nobel Dr and Lombard Pl", "Sta 492+26.62", "Sta 498+06.83", "Nobel Dr & Lombard Pl", "C-251", 161, 181),
        ("loops-nob-tc", "Traffic Loops 182 to 205 at Nobel Dr and Towne Centre Dr", "Sta 504+02.78", "Sta 509+63.46", "Nobel Dr & Towne Centre Dr", "C-251, C-252", 182, 205),
        ("loops-tc-ren", "Traffic Loops 206 to 223 at Towne Centre Dr and Renaissance Ave", "Sta 509+37.00", "Sta 516+10.88", "Towne Centre Dr & Renaissance Ave", "C-252", 206, 223),
        ("loops-tc-gh", "Traffic Loops 224 to 241 at Towne Centre Dr and Golden Haven Dr", "Sta 520+92.27", "Sta 527+32.39", "Towne Centre Dr & Golden Haven Dr", "C-252", 224, 241),
        ("loops-tc-gw", "Traffic Loops 242 to 263 at Towne Centre Dr and Towne Centre Gateway", "Sta 526+37.58", "Sta 532+83.38", "Towne Centre Dr & Towne Centre Gateway", "C-252, C-253", 242, 263),
        ("loops-tc-ljv", "Traffic Loops 264 to 288 at Towne Centre Dr and La Jolla Village Dr", "Sta 535+63.37", "Sta 542+15.70", "Towne Centre Dr & La Jolla Village Dr", "C-253", 264, 288),
        ("loops-tc-drwy", "Traffic Loops 289 to 301 at Towne Centre Dr and Towne Centre Driveway", "Sta 542+36.44", "Sta 547+85.87", "Towne Centre Dr & Towne Centre Drwy", "C-253, C-254", 289, 301),
        ("loops-tc-exec", "Traffic Loops 302 to 314 at Towne Centre Dr and Executive Dr", "Sta 546+00.93", "Sta 548+51.33", "Towne Centre Dr & Executive Dr", "C-253, C-254", 302, 314),
    ]
    for lid, title, f1, f2, st, sh, lmin, lmax in loop_intersections:
        items.append(
            _entry(
                f"mcn-{lid}",
                title,
                "traffic_loops",
                sta_from=f1,
                sta_to=f2,
                street=st,
                sheets=sh,
                aliases=[f"loops at {st.lower()}", f"traffic loops {lmin} to {lmax}"],
                notes=f"{lmax - lmin + 1} traffic detector loops #{lmin} through #{lmax}",
                builtin=True,
            )
        )

    return items


MCN_BUILTIN_ENTRIES: list[dict[str, Any]] = _build_mcn_entries()

# Map individual Curb Ramp numbers (229..332) and Traffic Loop numbers (1..314)
# for instant regex resolution when plural lists like "curb ramps 292, 293, and 296" are spoken.
_RAMP_TO_ENTRY_ID: dict[str, str] = {}
for _e in MCN_BUILTIN_ENTRIES:
    if _e["category"] == "curb_ramp":
        for _al in _e["aliases"]:
            if _al.startswith("ramp ") and not _al.startswith("ramp #"):
                _RAMP_TO_ENTRY_ID[_al.split(" ", 1)[1].upper()] = _e["id"]

_CORRIDOR_STREETS: dict[str, dict[str, Any]] = {
    "genesee": {
        "display": "Genesee Ave",
        "pattern": re.compile(r"\bgenesee(?:\s+ave(?:nue)?)?\b", re.IGNORECASE),
        "segments_hint": "Lehrer Dr, Marian Bear Park, SR-52, April Ct, Radcliffe Ln, Governor Dr, Calgary Dr, Luigi Terrace, Centurion Square, Rose Canyon, Decoro St, or Nobel Dr",
    },
    "nobel": {
        "display": "Nobel Dr",
        "pattern": re.compile(r"\bnobel(?:\s+dr(?:ive)?)?\b", re.IGNORECASE),
        "segments_hint": "Genesee Ave to Lombard Pl, or Lombard Pl to Towne Centre Dr",
    },
    "towne_centre": {
        "display": "Towne Centre Dr",
        "pattern": re.compile(r"\btowne?\s+cent(?:re|er)(?:\s+dr(?:ive)?)?\b", re.IGNORECASE),
        "segments_hint": "Nobel Dr, Renaissance Ave, Excalibur Way, Golden Haven Dr, UTC Gateway, La Jolla Village Dr, Towne Centre Driveway, or Executive Dr",
    },
    "executive": {
        "display": "Executive Dr",
        "pattern": re.compile(r"\bexecutive(?:\s+dr(?:ive)?)?\b", re.IGNORECASE),
        "segments_hint": "Towne Centre Dr to Judicial Dr, or Judicial Dr to the east cul-de-sac at I-805",
    },
}


# ─────────────────────────────────────────────────────────────────────────────
# PER-WORKSPACE STORAGE & MCN AUTO-DETECTION
# ─────────────────────────────────────────────────────────────────────────────

def _index_path() -> str:
    return os.path.join(data_dir(), STATION_INDEX_FILENAME)


def _workspace_looks_like_mcn() -> bool:
    """
    Auto-enable MCN built-in stations ONLY when the active workspace's project
    is Morena Conveyance North (so other REs on different contracts start clean).
    """
    try:
        s_path = settings_file()
        if os.path.isfile(s_path):
            with open(s_path, "r", encoding="utf-8") as fh:
                s = json.load(fh) or {}
            combined = " ".join(
                str(s.get(k) or "")
                for k in ("default_project", "word_filename_prefix", "default_project_number", "project_number")
            ).lower()
            if any(tok in combined for tok in ("morena conveyance", "mcn", "40067", "b-15141", "s-16027")):
                return True
            if combined.strip():
                return False
    except Exception as exc:
        logger.debug("[station-index] Could not inspect settings for MCN check: %s", exc)

    # Check active workspace name in user_context if settings.json isn't written yet
    try:
        from app.core.user_context import current_user_id, current_workspace_id
        from app.services import workspaces_db

        uid = current_user_id()
        wsid = current_workspace_id()
        if uid and wsid:
            ws = workspaces_db.get_workspace_for_user(wsid, uid)
            if ws:
                wname = f"{ws.get('name', '')} {ws.get('project_number', '')}".lower()
                if any(tok in wname for tok in ("morena conveyance", "mcn", "40067", "b-15141")):
                    return True
                return False
    except Exception:
        pass

    return False


def load_workspace_station_store() -> dict[str, Any]:
    """Read `<workspace>/station_index.json`, creating default structure in memory if absent."""
    try:
        path = _index_path()
    except Exception:
        return {
            "use_mcn_builtin": False,
            "custom_entries": [],
            "uploaded_plans": [],
            "updated_at": "",
        }
    if os.path.isfile(path):
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
            if isinstance(data, dict):
                if "use_mcn_builtin" not in data or data["use_mcn_builtin"] is None:
                    data["use_mcn_builtin"] = _workspace_looks_like_mcn()
                data.setdefault("custom_entries", [])
                data.setdefault("uploaded_plans", [])
                return data
        except Exception as exc:
            logger.warning("[station-index] Failed to read %s: %s", path, exc)

    return {
        "use_mcn_builtin": _workspace_looks_like_mcn(),
        "custom_entries": [],
        "uploaded_plans": [],
        "updated_at": "",
    }


def save_workspace_station_store(store: dict[str, Any]) -> dict[str, Any]:
    """Atomically persist `<workspace>/station_index.json`."""
    os.makedirs(data_dir(), exist_ok=True)
    store["updated_at"] = datetime.now(timezone.utc).isoformat()
    path = _index_path()
    with tempfile.NamedTemporaryFile(
        mode="w", encoding="utf-8", dir=data_dir(), delete=False, suffix=".tmp"
    ) as tmp:
        json.dump(store, tmp, indent=2, ensure_ascii=False)
        tmp_path = tmp.name
    shutil.move(tmp_path, path)
    return store


def get_active_entries() -> list[dict[str, Any]]:
    """
    Return all active station entries for the current workspace:
    custom/uploaded entries first (so user overrides win), followed by MCN built-ins
    when `use_mcn_builtin` is enabled.
    """
    store = load_workspace_station_store()
    custom = [dict(e, builtin=False) for e in (store.get("custom_entries") or []) if isinstance(e, dict)]
    if store.get("use_mcn_builtin"):
        overridden_ids = {str(e.get("id") or "") for e in custom}
        builtins = [e for e in MCN_BUILTIN_ENTRIES if e["id"] not in overridden_ids]
        return custom + builtins
    return custom


# ─────────────────────────────────────────────────────────────────────────────
# MATCHING, PIPE-SERIES SELECTION & PHRASE FORMATTING
# ─────────────────────────────────────────────────────────────────────────────

_BRINE_HINT_RE = re.compile(
    r'\b(?:30[\s-]*(?:inch|in\b|")|30"|brine|centrate)\b',
    re.IGNORECASE,
)


def detect_pipe_series(text: str, explicit_hint: str = "") -> str:
    """Return `'brine'` when 30-inch / brine is indicated, otherwise `'forcemain'`."""
    combined = f"{explicit_hint or ''} {text or ''}"
    if _BRINE_HINT_RE.search(combined):
        return "brine"
    return "forcemain"


def format_station_spread(entry: dict[str, Any], pipe_series: str = "forcemain") -> dict[str, str]:
    """
    Return `{stations, narrative_phrase, pipe_label}` for an entry, choosing
    30-inch Brine stations when requested and available, else primary stations.
    Zero parentheses in `narrative_phrase`!
    """
    use_brine = pipe_series == "brine" and bool((entry.get("brine_from") or "").strip())
    s_from = (entry.get("brine_from") if use_brine else entry.get("sta_from")) or entry.get("sta_from") or entry.get("brine_from") or ""
    s_to = (entry.get("brine_to") if use_brine else entry.get("sta_to")) or ""
    s_from = s_from.strip()
    s_to = s_to.strip()

    if s_from and not s_from.lower().startswith("sta"):
        s_from = f"Sta {s_from}"
    if s_to and not s_to.lower().startswith("sta"):
        s_to = f"Sta {s_to}"

    name = _no_parens(str(entry.get("name") or "").strip())
    if s_from and s_to and s_from != s_to:
        stations_str = f"{s_from} to {s_to}"
        phrase = f"{name} between {s_from} and {s_to}"
    elif s_from:
        stations_str = s_from
        phrase = f"{name} at {s_from}"
    else:
        stations_str = ""
        phrase = name

    pipe_label = "30-inch Brine" if use_brine else "48-inch / 42-inch Forcemain"
    return {
        "stations": stations_str,
        "narrative_phrase": phrase,
        "pipe_label": pipe_label,
    }


def match_locations_in_text(text: str, pipe_hint: str = "") -> dict[str, Any]:
    """
    Scan free text (spoken transcript, rough notes, work_area, or chat message)
    against the workspace's active Station Index.

    Returns:
      {
        "pipe_series": "forcemain" | "brine",
        "matches": [ { entry + formatted stations/phrase } ],
        "ambiguous_corridors": [ { "street": "Genesee Ave", "segments_hint": "...", "candidates": [...] } ],
      }
    """
    raw = (text or "").strip()
    if not raw:
        return {"pipe_series": "forcemain", "matches": [], "ambiguous_corridors": []}

    entries = get_active_entries()
    if not entries:
        return {"pipe_series": "forcemain", "matches": [], "ambiguous_corridors": []}

    pipe_series = detect_pipe_series(raw, pipe_hint)
    lowered = re.sub(r"\s+", " ", raw.lower())
    by_id = {e["id"]: e for e in entries}
    matched_ids: list[str] = []

    def _add(eid: str) -> None:
        if eid in by_id and eid not in matched_ids:
            matched_ids.append(eid)

    # 1. Explicit plural/list Curb Ramp mentions ("curb ramps 292, 293, and 296")
    for m in re.finditer(
        r"\b(?:curb\s+ramps?|ramps?|cr)\s*#?\s*(\d{3}[a-z]?)(?:\s*(?:,|and|&|to|through|-)\s*#?\s*(\d{3}[a-z]?))*",
        raw,
        re.IGNORECASE,
    ):
        span_txt = m.group(0)
        for rnum in re.findall(r"\b(\d{3}[a-z]?)\b", span_txt, re.IGNORECASE):
            eid = _RAMP_TO_ENTRY_ID.get(rnum.upper())
            if eid:
                _add(eid)

    # 2. Direct name & alias phrase matching (longest alias first to prefer specific over short)
    candidates_pairs: list[tuple[int, str, str]] = []
    for entry in entries:
        eid = entry["id"]
        terms = [str(entry.get("name") or "").lower()] + [str(a).lower() for a in (entry.get("aliases") or [])]
        for term in terms:
            clean_t = re.sub(r"\s+", " ", term.strip())
            if len(clean_t) < 4:
                continue
            candidates_pairs.append((len(clean_t), clean_t, eid))

    candidates_pairs.sort(key=lambda t: t[0], reverse=True)
    for _, term, eid in candidates_pairs:
        pattern = r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])"
        if re.search(pattern, lowered):
            _add(eid)

    # 3. Cross-street pair matching (e.g., "Genesee from Governor to Calgary")
    for entry in entries:
        if entry["id"] in matched_ids:
            continue
        c1 = (entry.get("cross_from") or "").lower().split("/")[0].strip()
        c2 = (entry.get("cross_to") or "").lower().split("/")[0].strip()
        # Strip suffixes like "dr", "ave", "ln", "ct", "st", "pl", "way"
        c1_core = re.sub(r"\b(?:ave|avenue|dr|drive|st|street|ln|lane|ct|court|pl|place|way|wy|blvd|sq|square)\b", "", c1).strip()
        c2_core = re.sub(r"\b(?:ave|avenue|dr|drive|st|street|ln|lane|ct|court|pl|place|way|wy|blvd|sq|square)\b", "", c2).strip()
        if len(c1_core) >= 4 and len(c2_core) >= 4 and c1_core != c2_core:
            if c1_core in lowered and c2_core in lowered:
                _add(entry["id"])

    matches: list[dict[str, Any]] = []
    matched_streets_lower: set[str] = set()
    for eid in matched_ids:
        entry = by_id[eid]
        fmt = format_station_spread(entry, pipe_series)
        enriched = {
            **entry,
            "resolved_stations": fmt["stations"],
            "narrative_phrase": fmt["narrative_phrase"],
            "pipe_label": fmt["pipe_label"],
        }
        matches.append(enriched)
        st_low = (entry.get("street") or "").lower()
        for ckey, cinfo in _CORRIDOR_STREETS.items():
            if cinfo["display"].split()[0].lower() in st_low:
                matched_streets_lower.add(ckey)

    # 4. Ambiguous Corridor Guard: if a multi-mile street is named WITHOUT any matched
    #    block/landmark/vault/ramp on that street and WITHOUT an explicit "Sta XX+XX", flag it!
    has_explicit_sta = bool(re.search(r"\bsta(?:tion)?\.?\s*\d{1,4}\+\d{2}", raw, re.IGNORECASE))
    ambiguous: list[dict[str, Any]] = []
    store = load_workspace_station_store()
    if store.get("use_mcn_builtin") and not has_explicit_sta:
        for ckey, cinfo in _CORRIDOR_STREETS.items():
            if ckey in matched_streets_lower:
                continue
            if cinfo["pattern"].search(raw):
                seg_candidates = [
                    {
                        "id": e["id"],
                        "name": e["name"],
                        "sta_from": e["sta_from"],
                        "sta_to": e["sta_to"],
                        "brine_from": e["brine_from"],
                        "brine_to": e["brine_to"],
                        "sheets": e["sheets"],
                    }
                    for e in entries
                    if e.get("category") in ("street_segment", "intersection")
                    and cinfo["display"].split()[0].lower() in (e.get("street") or "").lower()
                ]
                ambiguous.append(
                    {
                        "street": cinfo["display"],
                        "segments_hint": cinfo["segments_hint"],
                        "candidates": seg_candidates,
                    }
                )

    return {
        "pipe_series": pipe_series,
        "matches": matches,
        "ambiguous_corridors": ambiguous,
    }


def build_station_prompt_context(text: str, pipe_hint: str = "") -> str:
    """
    Build the zero-parentheses AI prompt block injecting verified station spreads
    for any landmarks, blocks, vaults, manways, test stations, curb ramps, or
    intersections referenced in `text`.

    Returns `""` when nothing in the workspace's Station Index is referenced.
    """
    res = match_locations_in_text(text, pipe_hint=pipe_hint)
    matches = res["matches"]
    ambiguous = res["ambiguous_corridors"]
    if not matches and not ambiguous:
        return ""

    lines: list[str] = [
        "",
        "PROJECT DRAWING STATION INDEX — VERIFIED PLAN STATIONS:",
        "When writing or updating an activity for a matched location below, include the verified station spread naturally in plain Resident Engineer prose with zero parentheses, such as Marian Bear Park between Sta 381+00 and Sta 407+00, or Blow-Off #5 at Sta 395+80.53, and populate the stations field when present in the output schema. Only apply a station spread when the speaker did not already give a more specific narrow station range for today's work.",
    ]

    for m in matches:
        name = _no_parens(str(m.get("name") or ""))
        phrase = _no_parens(str(m.get("narrative_phrase") or ""))
        stations = _no_parens(str(m.get("resolved_stations") or ""))
        sheets = _no_parens(str(m.get("sheets") or ""))
        brine_note = ""
        if m.get("brine_from") and res["pipe_series"] != "brine":
            bf = m["brine_from"]
            bt = m.get("brine_to") or ""
            brine_span = f"{bf} to {bt}" if bt else bf
            brine_note = f" | 30-inch Brine line stationing if 30-inch or brine is specified: {brine_span}"
        sheet_part = f" | Plan Sheets: {sheets}" if sheets else ""
        lines.append(
            f"- {name}: Primary stationing {stations} -> write as \"{phrase}\"{brine_note}{sheet_part}"
        )

    for amb in ambiguous:
        street = _no_parens(amb["street"])
        hint = _no_parens(amb["segments_hint"])
        lines.append(
            f"- AMBIGUOUS CORRIDOR RULE FOR {street.upper()}: {street} spans several miles across multiple plan sheets. Do NOT guess or assign a corridor-wide station range to a bare mention of {street}. Leave the stations field blank unless a cross street, vault, curb ramp, or landmark is named, and if your output schema supports questions or a chat reply, ask which cross street or block along {street} was worked, such as {hint}."
        )

    out = "\n".join(lines) + "\n"
    # Guarantee Anti-Priming Rule: zero '(' or ')' anywhere in prompt block
    return out.replace("(", ", ").replace(")", "")


def enrich_activities_with_stations(activities: list[dict[str, Any]] | None) -> None:
    """
    Deterministic post-pass on parsed activities: if an activity has an empty
    `stations` field and unambiguously matches one specific landmark/block/vault/ramp
    in the workspace's Station Index, populate `act["stations"]`.
    Never overwrites existing stations and never guesses on bare corridors.
    """
    if not activities:
        return
    for act in activities:
        if not isinstance(act, dict):
            continue
        existing_sta = str(act.get("stations") or "").strip()
        if existing_sta:
            continue
        probe = f"{act.get('work_area') or ''}\n{act.get('summary') or act.get('summary_html') or ''}"
        res = match_locations_in_text(probe)
        if res["matches"] and not res["ambiguous_corridors"]:
            primary = res["matches"][0]
            if primary.get("resolved_stations"):
                act["stations"] = primary["resolved_stations"]

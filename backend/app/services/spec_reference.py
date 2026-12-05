"""
Contract Spec & Tolerance Auto-Lookup Service (RE Upgrade #1).

Pairs field test/placement facts stated by the Resident Engineer with exact
verified contract specifications (City of San Diego 2024 Whitebook, Greenbook,
and MCN Conformed Contract 40067-D) WITHOUT ever inventing field test numbers,
densities, pressures, or temperatures that the inspector did not state.

Anti-Priming Compliance:
  `build_spec_prompt_context()` contains ZERO parentheses `(` or `)` so AI
  prompts never prime parenthetical insertions.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from app.core.paths import data_dir
from app.services.station_index import _workspace_looks_like_mcn

logger = logging.getLogger(__name__)

SPEC_RULES_FILENAME = "spec_rules.json"

# Verified City of San Diego Whitebook / Greenbook + MCN Conformed Spec rules
BUILTIN_SPEC_RULES: list[dict[str, Any]] = [
    {
        "id": "spec-ac-compaction",
        "topic": "Asphalt Concrete HMA Paving Compaction",
        "keywords": ["hma", "asphalt", "paving", "paved", "ac overlay", "digout", "nuclear gauge", "mat density"],
        "requirement": "City of San Diego Whitebook and Greenbook Section 302-5 require asphalt concrete relative compaction between 95 and 100 percent",
        "mcn_only": False,
    },
    {
        "id": "spec-subgrade-base",
        "topic": "Roadway Trench Backfill, Subgrade, and Aggregate Base Compaction",
        "keywords": ["subgrade", "aggregate base", "crushed miscellaneous base", "cmb", "class 2 base", "trench backfill", "compaction test", "sand equivalent", "kleinfelder"],
        "requirement": "City of San Diego Whitebook Sections 301-1.3 and 306 require minimum 95 percent relative compaction in paved roadway travel lanes and minimum 90 percent relative compaction in unpaved landscape areas",
        "mcn_only": False,
    },
    {
        "id": "spec-pipe-bedding-clsm",
        "topic": "Pipe Zone Bedding and CLSM Slurry Backfill",
        "keywords": ["clsm", "slurry", "bedding", "pipe zone", "sand bedding", "se-30"],
        "requirement": "Greenbook Section 201-6 and Conformed Spec require Controlled Low Strength Material CLSM or pipe zone sand compacted to minimum 90 percent relative compaction",
        "mcn_only": False,
    },
    {
        "id": "spec-pcc-curb-ramps",
        "topic": "Concrete Curb Ramps, Sidewalk, Curb and Gutter",
        "keywords": ["curb ramp", "sidewalk", "curb and gutter", "cross gutter", "pcc", "560-c-3250", "concrete pour", "cal portland", "truncated domes"],
        "requirement": "City of San Diego Whitebook Sections 201-1 and 302-6 specify Class 560-C-3250 concrete achieving 3,250 psi at 28 days for curb ramps, sidewalk, and flatwork",
        "mcn_only": False,
    },
    {
        "id": "spec-mcn-hydro-weld",
        "topic": "MCN Welded Steel Pipe Joint Testing and Hydrostatic Pressure",
        "keywords": ["hydrostatic", "hydro test", "air soap", "air-soap", "lap joint", "butt strap", "butt weld", "ut inspection", "cwi", "mortar lining", "cml", "tape wrap"],
        "requirement": "MCN Conformed Spec Section 209 and Sheet C-186 Note 3 require air-soap testing of welded lap joints before cement mortar coating and hydrostatic test pressure of 225 psi for Class 235 pipe or 300 psi for Class 305 pipe",
        "mcn_only": True,
    },
]


def load_workspace_spec_rules() -> list[dict[str, Any]]:
    custom: list[dict[str, Any]] = []
    try:
        path = os.path.join(data_dir(), SPEC_RULES_FILENAME)
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as fh:
                raw = json.load(fh)
            if isinstance(raw, list):
                custom = [r for r in raw if isinstance(r, dict)]
    except Exception as exc:
        logger.debug("[spec-ref] Workspace spec file skipped: %s", exc)

    is_mcn = _workspace_looks_like_mcn()
    builtins = [r for r in BUILTIN_SPEC_RULES if not r.get("mcn_only") or is_mcn]
    return custom + builtins


def match_specs_in_text(text: str) -> list[dict[str, Any]]:
    raw = (text or "").strip().lower()
    if not raw:
        return []
    matched: list[dict[str, Any]] = []
    for rule in load_workspace_spec_rules():
        kws = [str(k).lower() for k in (rule.get("keywords") or [])]
        if any(kw and kw in raw for kw in kws):
            matched.append(rule)
    return matched


def build_spec_prompt_context(text: str) -> str:
    """
    Return a zero-parentheses prompt block ONLY when `text` already mentions a
    testing/material placement activity AND cites a test result or conformance
    check, so the model can pair stated test figures with the contract tolerance
    without padding ordinary bullets or inventing field results.
    """
    if not text:
        return ""
    # Only attach spec tolerance context when testing / mix / psi / % compaction is actually discussed
    if not re.search(
        r"\b(?:\d{2,3}(?:\.\d+)?\s*%|compaction|density|kleinfelder|psi|560-c-3250|hydro(?:static)?\s+test|air[\s-]soap|proctor|slump|cylinders)\b",
        text,
        re.IGNORECASE,
    ):
        return ""

    matched = match_specs_in_text(text)
    if not matched:
        return ""

    lines = [
        "",
        "VERIFIED CONTRACT SPECIFICATION TOLERANCES:",
        "Only when the inspector explicitly stated a field test result, concrete class, or conformance check in the notes, you may reference the matching contract requirement below in plain Resident Engineer prose with zero parentheses. NEVER invent a field test number, density percentage, psi, or pass/fail result that was not stated.",
    ]
    for r in matched:
        topic = str(r.get("topic") or "").replace("(", ", ").replace(")", "")
        req = str(r.get("requirement") or "").replace("(", ", ").replace(")", "")
        lines.append(f"- {topic}: {req}.")

    return ("\n".join(lines) + "\n").replace("(", ", ").replace(")", "")

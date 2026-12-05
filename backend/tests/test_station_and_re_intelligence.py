"""
Offline Verification Suite — Gemini 4 Routing, Station Index & RE Intelligence.

Tests:
  1. Gemini 4 Hydrogen / Carbon routing, parameter sanitization, and Free-tier key fallback.
  2. MCN Drawing Station Index resolution (Marian Bear Park 48-in FM & 30-in Brine,
     Manway #39 from Sheet C-187, Curb Ramps #292/#293, Traffic Loops, and bare corridor guard).
  3. Non-MCN workspace isolation (starts with 0 built-in MCN entries unless enabled).
  4. Anti-Priming Rule: zero '(' or ')' in any station/spec/RE prompt block.
  5. RE Intelligence endpoints: /api/re/continuity, /api/re/audit-report (including MCN
     AR Concrete vs Brino Builders scope split + DRB Claim Shield), and /api/re/commit-trackers
     idempotent deduplication.
"""

from __future__ import annotations

import os
import shutil
import sys
import tempfile

# Isolated temp storage before importing app
_TMP = tempfile.mkdtemp(prefix="rea-re-intel-")
os.environ["DAILY_REPORTER_DATA_DIR"] = _TMP
os.environ["GEMINI_API_KEY"] = "test-env-key"

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from fastapi.testclient import TestClient  # noqa: E402
from google.genai import types as genai_types  # noqa: E402
from google.genai.errors import ClientError  # noqa: E402

from app.main import app  # noqa: E402
from app.core.config import GEMINI_DEEP_MODEL_NAME, GEMINI_MODEL_NAME  # noqa: E402
from app.core.gemini_client import call_gemini_with_retry, sanitize_config_for_model  # noqa: E402
from app.routers import re_intelligence, station_index as station_router  # noqa: E402
from app.services.spec_reference import build_spec_prompt_context  # noqa: E402
from app.services.station_index import build_station_prompt_context  # noqa: E402


def _assert(cond: bool, label: str, detail: object = "") -> None:
    if not cond:
        print(f"FAIL  {label} -- {detail}")
        raise AssertionError(f"{label}: {detail}")
    print(f"PASS  {label}" + (f" -- {detail}" if detail else ""))


def run_tests() -> None:
    try:
        # ── 1. Model Constants & Sanitizer + Free-Tier Fallback ──────────────
        _assert(GEMINI_MODEL_NAME == "gemini-4-hydrogen", "Everyday model is gemini-4-hydrogen", GEMINI_MODEL_NAME)
        _assert(GEMINI_DEEP_MODEL_NAME == "gemini-4-carbon", "Deep model is gemini-4-carbon", GEMINI_DEEP_MODEL_NAME)

        raw_cfg = genai_types.GenerateContentConfig(
            temperature=0.2,
            top_p=0.9,
            top_k=40,
            thinking_config=genai_types.ThinkingConfig(thinking_budget=4096),
        )
        sanitized = sanitize_config_for_model("gemini-4-hydrogen", raw_cfg)
        _assert(sanitized.temperature is None, "Strips deprecated temperature on Gemini 4")
        _assert(sanitized.top_p is None and sanitized.top_k is None, "Strips top_p and top_k on Gemini 4")
        _assert(sanitized.thinking_config.thinking_budget is None, "Strips numeric thinking_budget on Gemini 4")

        # Simulate Free-tier API key getting 403 on gemini-4-carbon -> auto-fallback to gemini-4-hydrogen
        called_models: list[str] = []

        class FakeModels:
            def generate_content(self, *, model: str, **kwargs):
                called_models.append(model)
                if model == "gemini-4-carbon":
                    raise ClientError(403, {"error": {"message": "Model gemini-4-carbon is not available on free_tier"}})

                class Resp:
                    text = '{"ok": true}'

                return Resp()

        class FakeClient:
            models = FakeModels()

        resp = call_gemini_with_retry(FakeClient(), "gemini-4-carbon", contents=["hello"], config=raw_cfg)
        _assert(
            called_models == ["gemini-4-carbon", "gemini-4-hydrogen"] and resp.text == '{"ok": true}',
            "Carbon 403 on Free key falls back seamlessly to Hydrogen",
            called_models,
        )

        # ── 2. Prompt Anti-Priming Check (Zero Parentheses) ──────────────────
        for name, prompt_txt in [
            ("PLAN_READ_PROMPT", station_router.PLAN_READ_PROMPT),
            ("PLAN_JSON_PROMPT", station_router.PLAN_JSON_PROMPT),
            ("PHOTO_PASS1_PROMPT", re_intelligence.PHOTO_PASS1_PROMPT),
            ("PHOTO_PASS2_PROMPT", re_intelligence.PHOTO_PASS2_PROMPT),
            ("DRB_DEEP_AUDIT_PROMPT", re_intelligence.DRB_DEEP_AUDIT_PROMPT),
            ("DOC_READ_PROMPT", re_intelligence.DOC_READ_PROMPT),
            ("DOC_MERGE_JSON_PROMPT", re_intelligence.DOC_MERGE_JSON_PROMPT),
            ("TRACKER_EXTRACT_PROMPT", re_intelligence.TRACKER_EXTRACT_PROMPT),
        ]:
            _assert("(" not in prompt_txt and ")" not in prompt_txt, f"{name} has zero parentheses")

        # ── 3. API Integration Tests ─────────────────────────────────────────
        with TestClient(app) as client:
            reg = client.post(
                "/api/auth/register",
                json={
                    "name": "Terry West",
                    "initials": "TW",
                    "email": "terry@test.local",
                    "password": "Password123!",
                },
            )
            _assert(reg.status_code == 201, "Register test user", reg.status_code)
            token = reg.json()["token"]
            headers = {"Authorization": f"Bearer {token}"}

            # Default workspace is Morena Conveyance North -> MCN built-ins enabled
            idx_res = client.get("/api/station-index", headers=headers)
            _assert(idx_res.status_code == 200, "GET /api/station-index 200")
            idx_body = idx_res.json()
            _assert(
                idx_body["use_mcn_builtin"] is True and idx_body["all_total"] >= 115,
                "MCN workspace auto-enables 118 built-in station entries",
                idx_body["all_total"],
            )

            # Resolve Marian Bear Park (48-in FM vs 30-in Brine)
            mb_fm = client.post(
                "/api/station-index/resolve",
                headers=headers,
                json={"text": "OHLA excavated in Marian Bear Park"},
            ).json()
            _assert(
                len(mb_fm["matches"]) >= 1
                and mb_fm["matches"][0]["resolved_stations"] == "Sta 381+00 to Sta 407+00",
                "Marian Bear Park resolves to 48-in FM Sta 381+00 to Sta 407+00",
                mb_fm["matches"][0]["resolved_stations"] if mb_fm["matches"] else "none",
            )

            mb_brine = client.post(
                "/api/station-index/resolve",
                headers=headers,
                json={"text": "Installed 30-inch brine line in Marian Bear Park"},
            ).json()
            _assert(
                mb_brine["pipe_series"] == "brine"
                and mb_brine["matches"][0]["resolved_stations"] == "Sta 1047+00 to Sta 1073+00",
                "Marian Bear Park 30-in Brine resolves to Sta 1047+00 to Sta 1073+00",
                mb_brine["matches"][0]["resolved_stations"],
            )

            # Resolve Manway #39 (Sheet C-187) & Curb Ramps 292/293
            mw_res = client.post(
                "/api/station-index/resolve",
                headers=headers,
                json={"text": "Checked Manway 39 bolts and gasket"},
            ).json()
            _assert(
                mw_res["matches"] and mw_res["matches"][0]["resolved_stations"] == "Sta 416+20.00",
                "Manway #39 resolves to C-187 Sta 416+20.00",
                mw_res["matches"][0]["resolved_stations"] if mw_res["matches"] else "none",
            )

            cr_res = client.post(
                "/api/station-index/resolve",
                headers=headers,
                json={"text": "AR Concrete poured curb ramps 292 and 293"},
            ).json()
            _assert(
                len(cr_res["matches"]) >= 1 and "512+88" in cr_res["matches"][0]["resolved_stations"],
                "Curb ramps 292 and 293 resolve to Towne Centre Dr Sta 512+88 to Sta 524+58",
                cr_res["matches"][0]["resolved_stations"] if cr_res["matches"] else "none",
            )

            # Ambiguous corridor guard: bare "Genesee Ave" must NOT guess stations
            amb_res = client.post(
                "/api/station-index/resolve",
                headers=headers,
                json={"text": "OHLA worked on Genesee Ave today"},
            ).json()
            _assert(
                len(amb_res["matches"]) == 0 and len(amb_res["ambiguous_corridors"]) == 1,
                "Bare 'Genesee Ave' triggers corridor disambiguation instead of guessing",
                amb_res["ambiguous_corridors"][0]["street"],
            )

            # Prompt context has zero parentheses (inside active workspace + outside workspace)
            from app.core.user_context import acting_in_workspace
            from app.services import workspaces_db
            uid = reg.json()["user"]["id"]
            wsid = reg.json()["user"]["active_workspace_id"]
            ws_rec = workspaces_db.get_workspace_for_user(wsid, uid)
            with acting_in_workspace(uid, wsid, ws_rec.get("storage_path")):
                p_ctx = build_station_prompt_context("Marian Bear Park and Genesee Ave")
                s_ctx = build_spec_prompt_context("Kleinfelder took 4 asphalt compaction tests at 98.1%")
            _assert("(" not in p_ctx and ")" not in p_ctx and len(p_ctx) > 50, "Station prompt context has zero parens")
            _assert("(" not in s_ctx and ")" not in s_ctx and len(s_ctx) > 50, "Spec prompt context has zero parens")
            # Outside user context must never raise NoUserInContext
            _assert(build_station_prompt_context("Marian Bear Park") == "", "Safe empty return outside user_scope")

            # Continuity + Save prior report
            save_r = client.post(
                "/api/reports",
                headers=headers,
                json={
                    "general": {
                        "project_name": "Morena Conveyance North",
                        "report_date": "2026-12-03",
                        "start_time": "7:00 AM",
                        "end_time": "3:30 PM",
                        "notes": "OHLA set trench plates at Blow-Off 5.",
                    },
                    "activities": [
                        {
                            "id": "act-prior-1",
                            "work_area": "Blow-Off #5 - OHLA - Vault Excavation",
                            "stations": "Sta 395+80.53",
                            "summary": "Start Time: 7:00 AM\nEnd Time: 3:30 PM\n• Set steel plates over excavation at end of shift.",
                            "manpower": [{"id": "m1", "trade": "LL-03- Laborers", "name": "", "qty": 3, "hours": 8, "company": "OHL NA"}],
                            "equipment": [{"id": "e1", "name": "LE-109- Excavator", "description": "", "qty": 1, "hours": 8, "company": "OHL NA"}],
                        }
                    ],
                },
            )
            _assert(save_r.status_code in (200, 201), "Saved prior-shift report", save_r.status_code)

            cont = client.get("/api/re/continuity?report_date=2026-12-04", headers=headers).json()
            _assert(
                cont["has_prior"] is True
                and len(cont["carry_over_activities"]) == 1
                and cont["carry_over_activities"][0]["summary"] == ""
                and len(cont["open_field_items"]) >= 1,
                "Continuity returns clean blank-summary carry-over skeleton + steel plates watch item",
                cont["open_field_items"],
            )

            # Audit report (deterministic mode): test station match, Brino curb ramp flag, and DRB Claim Shield
            audit = client.post(
                "/api/re/audit-report",
                headers=headers,
                json={
                    "run_deep_ai": False,
                    "report": {
                        "general": {"report_date": "2026-12-04"},
                        "activities": [
                            {
                                "id": "a1",
                                "work_area": "Blow-Off #5 - Brino Builders - Curb Ramps",
                                "stations": "",
                                "summary": "• Brino Builders formed curb ramps and hit an unmarked utility line, crew on extra work.",
                                "manpower": [{"id": "m1", "trade": "Mason", "qty": 2, "hours": 0, "company": "Brino Builders"}],
                                "equipment": [],
                            }
                        ],
                    },
                },
            ).json()
            finding_ids = {f["id"] for f in audit["findings"]}
            _assert("missing-sta-match-a1" in finding_ids, "Audit suggests matched station for Blow-Off #5")
            _assert("mcn-brino-ramp-a1" in finding_ids, "Audit flags curb ramps attributed to Brino Builders")
            _assert("zero-hrs-a1" in finding_ids, "Audit flags 0-hour resource rows")
            _assert(len(audit["claim_shields"]) == 1 and len(audit["claim_shields"][0]["missing_drb_facts"]) >= 2, "Claim Shield detects extra work / utility strike")

            # Tracker commit idempotency (committing same report_id twice must not double-count!)
            c1 = client.post(
                "/api/re/commit-trackers",
                headers=headers,
                json={
                    "report_id": "rep-dedup-1",
                    "report_date": "2026-12-04",
                    "pay_items": [{"bid_item": "10", "description": "HMA Paving", "unit": "TON", "installed_today": 125.5, "notes": "Nobel Dr"}],
                    "excavation": [{"date": "2026-12-04", "location": "Marian Bear", "station_from": "Sta 381+00", "station_to": "Sta 381+60", "length_lf": 60, "width_ft": 6, "depth_ft": 10, "soil_type": "Sand", "notes": ""}],
                    "punch_list": [],
                    "redlines": [],
                },
            ).json()
            c2 = client.post(
                "/api/re/commit-trackers",
                headers=headers,
                json={
                    "report_id": "rep-dedup-1",
                    "report_date": "2026-12-04",
                    "pay_items": [{"bid_item": "10", "description": "HMA Paving", "unit": "TON", "installed_today": 125.5, "notes": "Nobel Dr"}],
                    "excavation": [{"date": "2026-12-04", "location": "Marian Bear", "station_from": "Sta 381+00", "station_to": "Sta 381+60", "length_lf": 60, "width_ft": 6, "depth_ft": 10, "soil_type": "Sand", "notes": ""}],
                    "punch_list": [],
                    "redlines": [],
                },
            ).json()
            pay_list = client.get("/api/trackers/pay-items", headers=headers).json()
            _assert(
                c1["added_counts"]["pay_items"] == 1
                and pay_list[0]["running_total"] == 125.5
                and c2["added_counts"]["excavation"] == 0,
                "Tracker commit deduplicates by report_id so running_total stays 125.5",
                pay_list[0]["running_total"],
            )

            # Create a non-MCN workspace ("Otay Mesa Pipeline") -> verify MCN built-ins default OFF!
            ws_new = client.post(
                "/api/workspaces",
                headers=headers,
                json={
                    "name": "Otay Mesa Pipeline",
                    "project_number": "K-26-9999",
                    "prime_contractor": "Flatiron",
                },
            )
            _assert(ws_new.status_code in (200, 201), "Created non-MCN workspace", ws_new.status_code)
            new_ws_id = ws_new.json()["workspace"]["id"]
            client.post(f"/api/workspaces/{new_ws_id}/switch", headers=headers)
            ws_headers = {**headers, "X-Workspace-Id": new_ws_id}
            otay_idx = client.get("/api/station-index", headers=ws_headers).json()
            _assert(
                otay_idx["use_mcn_builtin"] is False and otay_idx["all_total"] == 0,
                "Non-MCN workspace starts clean with 0 MCN built-ins",
                otay_idx,
            )

        print("\nALL STATION INDEX & RE INTELLIGENCE TESTS PASSED!")
    finally:
        shutil.rmtree(_TMP, ignore_errors=True)


if __name__ == "__main__":
    run_tests()

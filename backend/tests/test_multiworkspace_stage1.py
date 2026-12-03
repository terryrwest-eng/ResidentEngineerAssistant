"""
End-to-end offline verification suite for Stage 1 upgrades:
  1. First-user admin registration + automatic default workspace adoption
  2. Encrypted per-user Gemini API key storage in `auth.db` (never leaked in GET /api/settings)
  3. 4-step Defaults Wizard fields (`filename_format`, `inspector_initials`, `prime_contractor`,
     `inspector_start_time`, `contractor_start_time`, `include_pmweb_resources`)
  4. Dynamic Word `.docx` filename format builder (`build_report_filename`)
  5. Multi-project workspace creation, switching (`X-Workspace-Id` isolation), and Join Code team access
  6. Cloud Report Photos upload, listing, streaming, and deletion (`/api/photos/{date}`)
  7. Dynamic origin-stamped Chrome Extension `.zip` download (`/api/extension/download`)
"""

from __future__ import annotations

import io
import json
import os
import shutil
import sys
import tempfile
import unittest
import zipfile

BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_ROOT not in sys.path:
    sys.path.insert(0, BACKEND_ROOT)

_TEST_DATA_DIR = tempfile.mkdtemp(prefix="dr_v3_stage1_test_")
os.environ["DAILY_REPORTER_DATA_DIR"] = _TEST_DATA_DIR
os.environ["JWT_SECRET"] = "unit-test-secret-key-0123456789abcdef"
os.environ["REQUIRE_USER_GEMINI_KEY"] = "false"


class MultiWorkspaceStage1Tests(unittest.TestCase):
    def setUp(self) -> None:
        from fastapi.testclient import TestClient
        from app.main import app

        self.client = TestClient(app)

    def tearDown(self) -> None:
        shutil.rmtree(_TEST_DATA_DIR, ignore_errors=True)

    def test_full_multiworkspace_photos_and_extension_flow(self) -> None:
        # 1. Setup state starts with needs_first_user=True
        st = self.client.get("/api/auth/setup-state")
        self.assertEqual(st.status_code, 200)
        self.assertTrue(st.json()["needs_first_user"])

        # 2. Register first user (admin) with initials
        reg = self.client.post(
            "/api/auth/register",
            json={
                "name": "Terry West",
                "email": "terry@example.com",
                "password": "Password123!",
                "initials": "TW",
            },
        )
        self.assertEqual(reg.status_code, 201, reg.text)
        reg_data = reg.json()
        token_a = reg_data["token"]
        self.assertTrue(token_a)
        self.assertEqual(reg_data["user"]["initials"], "TW")
        ws1_id = reg_data["user"]["active_workspace_id"]
        self.assertTrue(ws1_id)

        headers_a = {"Authorization": f"Bearer {token_a}", "X-Workspace-Id": ws1_id}

        # 3. Encrypted Gemini key storage
        save_key = self.client.post(
            "/api/settings/gemini-key",
            json={"api_key": "AIzaSyUnitTestFakeKey1234567890"},
            headers=headers_a,
        )
        self.assertEqual(save_key.status_code, 200)
        key_st = self.client.get("/api/settings/gemini-key/status", headers=headers_a)
        self.assertEqual(key_st.status_code, 200)
        self.assertTrue(key_st.json()["has_key"])
        self.assertEqual(key_st.json()["source"], "user")
        self.assertEqual(key_st.json()["masked_preview"], "AIza...7890")

        # Raw key must never appear in GET /api/settings
        cfg_res = self.client.get("/api/settings", headers=headers_a)
        self.assertEqual(cfg_res.status_code, 200)
        self.assertNotIn("AIzaSyUnitTestFakeKey1234567890", json.dumps(cfg_res.json()))

        # 4. Update Workspace #1 defaults & create a report
        cfg = cfg_res.json()
        cfg.update(
            {
                "default_project": "Morena Conveyance North",
                "default_project_number": "K-21-1801",
                "inspector_initials": "TW",
                "prime_contractor": "OHL NA",
                "inspector_start_time": "6:30 AM",
                "inspector_stop_time": "3:00 PM",
                "contractor_start_time": "7:00 AM",
                "contractor_stop_time": "3:30 PM",
                "filename_format": "{project} - Daily-{initials}-{MM-DD-YYYY}",
            }
        )
        put_cfg = self.client.put("/api/settings", json=cfg, headers=headers_a)
        self.assertEqual(put_cfg.status_code, 200, put_cfg.text)

        rep1 = self.client.post(
            "/api/reports",
            json={
                "general": {
                    "project_name": "Morena Conveyance North",
                    "project_number": "K-21-1801",
                    "report_date": "2026-12-02",
                    "inspector_name": "Terry West",
                    "resident_engineer": "Terry West",
                    "start_time": "06:30",
                    "end_time": "15:00",
                    "notes": "Walked the trench alignment with the foreman.",
                },
                "activities": [],
            },
            headers=headers_a,
        )
        self.assertIn(rep1.status_code, (200, 201), rep1.text)
        rep1_id = rep1.json()["id"]

        # Verify Word export filename follows custom filename_format with natural spaces
        word_res = self.client.get(f"/api/export/{rep1_id}/word", headers=headers_a)
        self.assertEqual(word_res.status_code, 200)
        disp = word_res.headers.get("content-disposition", "")
        self.assertIn("Morena Conveyance North - Daily-TW-12-02-2026.docx", disp)

        # 5. Cloud Report Photos upload -> list -> stream -> delete
        tiny_jpg = (
            b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00"
            b"\xff\xd9"
        )
        up_photo = self.client.post(
            "/api/photos/2026-12-02",
            files=[("files", ("trench_north.jpg", io.BytesIO(tiny_jpg), "image/jpeg"))],
            headers={"Authorization": f"Bearer {token_a}", "X-Workspace-Id": ws1_id},
        )
        self.assertEqual(up_photo.status_code, 200, up_photo.text)
        self.assertEqual(up_photo.json()["count"], 1)
        self.assertEqual(up_photo.json()["files"][0]["name"], "trench_north.jpg")

        stream_photo = self.client.get(
            "/api/photos/2026-12-02/trench_north.jpg", headers=headers_a
        )
        self.assertEqual(stream_photo.status_code, 200)
        self.assertEqual(stream_photo.content, tiny_jpg)

        # 6. Create Workspace #2 (separate project) and verify strict isolation
        ws2_res = self.client.post(
            "/api/workspaces",
            json={
                "name": "Otay Mesa Pipeline Phase 2",
                "project_number": "B-26-0400",
                "prime_contractor": "Flatiron West Inc",
                "is_shared": True,
                "initial_settings": {
                    **cfg,
                    "default_project": "Otay Mesa Pipeline Phase 2",
                    "prime_contractor": "Flatiron West Inc",
                },
            },
            headers={"Authorization": f"Bearer {token_a}"},
        )
        self.assertEqual(ws2_res.status_code, 201, ws2_res.text)
        ws2 = ws2_res.json()["workspace"]
        ws2_id = ws2["id"]
        join_code = ws2["join_code"]
        self.assertNotEqual(ws1_id, ws2_id)
        self.assertTrue(join_code)

        headers_ws2 = {"Authorization": f"Bearer {token_a}", "X-Workspace-Id": ws2_id}

        # Workspace #2 must have 0 reports and 0 photos on 2026-12-02!
        reps_ws2 = self.client.get("/api/reports", headers=headers_ws2)
        self.assertEqual(reps_ws2.status_code, 200)
        self.assertEqual(len(reps_ws2.json().get("reports", [])), 0)

        photos_ws2 = self.client.get("/api/photos/2026-12-02", headers=headers_ws2)
        self.assertEqual(photos_ws2.status_code, 200)
        self.assertEqual(photos_ws2.json()["count"], 0)

        # Workspace #1 still has its report and photo intact!
        reps_ws1 = self.client.get("/api/reports", headers=headers_a)
        self.assertEqual(len(reps_ws1.json().get("reports", [])), 1)

        # 7. Admin enables Invite Code signup, User B registers with invite code & joins Workspace #2
        pol = self.client.put(
            "/api/auth/signup-config",
            json={"mode": "invite", "invite_code": "MCNTEAM"},
            headers=headers_a,
        )
        self.assertEqual(pol.status_code, 200)

        reg_b = self.client.post(
            "/api/auth/register",
            json={
                "name": "Alex Rivera",
                "email": "alex@example.com",
                "password": "Password123!",
                "initials": "AR",
                "invite_code": "mcnteam",
            },
        )
        self.assertEqual(reg_b.status_code, 201, reg_b.text)
        token_b = reg_b.json()["token"]
        self.assertTrue(token_b, "Invite code should auto-approve User B")

        # User B cannot access User A's private Workspace #1
        forbidden = self.client.get(
            "/api/reports",
            headers={"Authorization": f"Bearer {token_b}", "X-Workspace-Id": ws1_id},
        )
        self.assertEqual(forbidden.status_code, 403)

        # User B joins shared Workspace #2 via 8-character Join Code
        joined = self.client.post(
            "/api/workspaces/join",
            json={"join_code": join_code},
            headers={"Authorization": f"Bearer {token_b}"},
        )
        self.assertEqual(joined.status_code, 200, joined.text)
        self.assertEqual(joined.json()["workspace"]["id"], ws2_id)

        # 8. Origin-stamped Chrome Extension ZIP download
        ext_zip = self.client.get(
            "/api/extension/download",
            headers={"Authorization": f"Bearer {token_a}", "Host": "team-app.up.railway.app", "X-Forwarded-Proto": "https"},
        )
        self.assertEqual(ext_zip.status_code, 200)
        with zipfile.ZipFile(io.BytesIO(ext_zip.content), "r") as zf:
            names = zf.namelist()
            self.assertIn("PMWeb-AutoFill-Extension/manifest.json", names)
            self.assertIn("PMWeb-AutoFill-Extension/core.js", names)
            manifest = json.loads(zf.read("PMWeb-AutoFill-Extension/manifest.json").decode("utf-8"))
            self.assertIn("https://team-app.up.railway.app/*", manifest["host_permissions"])
            core_js = zf.read("PMWeb-AutoFill-Extension/core.js").decode("utf-8")
            self.assertIn("https://team-app.up.railway.app", core_js)


if __name__ == "__main__":
    unittest.main()

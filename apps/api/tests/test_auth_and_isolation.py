from __future__ import annotations

import json
import uuid

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models import ExtractionRun
from app.services.extraction import execute_extraction_run
from tests.conftest import register_and_headers


class FakeClient:
    def __init__(self, payload: dict) -> None:
        self.payload = payload

    def generate_json(self, *, system_instruction: str, user_prompt: str, model_name: str) -> str:
        return json.dumps(self.payload)


def test_auth_lifecycle(client: TestClient) -> None:
    headers, user = register_and_headers(client, email="alice@example.com", full_name="Alice")
    assert user["email"] == "alice@example.com"
    assert user["timezone"] == "Asia/Kolkata"

    # Duplicate registration fails with 409
    dup = client.post(
        "/api/v1/auth/register",
        json={"email": "alice@example.com", "password": "StrongPass123!", "full_name": "Alice 2"},
    )
    assert dup.status_code == 409

    # Login succeeds
    login_ok = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "StrongPass123!"},
    )
    assert login_ok.status_code == 200
    assert login_ok.json()["access_token"]

    # Wrong password rejected
    login_bad = client.post(
        "/api/v1/auth/login",
        json={"email": "alice@example.com", "password": "WrongPassword!"},
    )
    assert login_bad.status_code == 401

    # Protected route requires token
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200

    # Update profile
    upd = client.patch("/api/v1/auth/me", headers=headers, json={"full_name": "Alice Sharma"})
    assert upd.status_code == 200
    assert upd.json()["full_name"] == "Alice Sharma"


def test_cross_user_isolation(client: TestClient, db_session: Session) -> None:
    headers_a, user_a = register_and_headers(client, email="usera@example.com", full_name="User A")
    headers_b, _user_b = register_and_headers(client, email="userb@example.com", full_name="User B")

    # User A imports a conversation
    conv_resp = client.post(
        "/api/v1/conversations",
        headers=headers_a,
        json={
            "title": "Private Sync",
            "raw_transcript": "User A: I will send the quarterly report tomorrow at 5pm.",
            "recorded_at": "2026-12-10T10:00:00+05:30",
        },
    )
    assert conv_resp.status_code == 201
    conv_id = conv_resp.json()["id"]

    # Create and execute an extraction run for User A
    run = ExtractionRun(
        conversation_id=uuid.UUID(conv_id),
        user_id=uuid.UUID(user_a["id"]),
        status="queued",
        model_name="gemini-2.5-flash",
    )
    db_session.add(run)
    db_session.commit()

    execute_extraction_run(
        db_session,
        run_id=run.id,
        client=FakeClient(
            {
                "proposals": [
                    {
                        "item_type": "task",
                        "title": "Send quarterly report",
                        "owner_type": "user",
                        "owner_name": "User A",
                        "speaker_name": "User A",
                        "segment_index": 0,
                        "original_date_phrase": "tomorrow at 5pm",
                        "priority": "high",
                        "confidence": 0.95,
                        "evidence_quote": "I will send the quarterly report tomorrow at 5pm.",
                        "is_hypothetical": False,
                    }
                ]
            }
        ),
    )

    proposals_a = client.get("/api/v1/proposals?status=pending", headers=headers_a).json()
    assert len(proposals_a) == 1
    proposal_id = proposals_a[0]["id"]

    # User B cannot access User A's conversation, proposals, or trigger extraction
    assert client.get("/api/v1/conversations", headers=headers_b).json() == []
    assert client.get(f"/api/v1/conversations/{conv_id}", headers=headers_b).status_code == 404
    assert client.delete(f"/api/v1/conversations/{conv_id}", headers=headers_b).status_code == 404
    assert client.post(f"/api/v1/conversations/{conv_id}/extract", headers=headers_b).status_code == 404

    assert client.get("/api/v1/proposals?status=all", headers=headers_b).json() == []
    assert client.get(f"/api/v1/proposals/{proposal_id}", headers=headers_b).status_code == 404
    assert client.patch(f"/api/v1/proposals/{proposal_id}", headers=headers_b, json={"title": "Hacked"}).status_code == 404
    assert client.post(f"/api/v1/proposals/{proposal_id}/approve", headers=headers_b).status_code == 404
    assert client.post(f"/api/v1/proposals/{proposal_id}/reject", headers=headers_b).status_code == 404

    # User A approves the proposal -> creates Task
    approve_resp = client.post(f"/api/v1/proposals/{proposal_id}/approve", headers=headers_a)
    assert approve_resp.status_code == 200
    task_id = approve_resp.json()["task"]["id"]

    # User B cannot see, modify, or delete User A's task
    assert client.get("/api/v1/tasks", headers=headers_b).json() == []
    assert client.patch(f"/api/v1/tasks/{task_id}", headers=headers_b, json={"status": "done"}).status_code == 404
    assert client.delete(f"/api/v1/tasks/{task_id}", headers=headers_b).status_code == 404

    # User B dashboard summary is completely isolated
    summary_b = client.get("/api/v1/dashboard/summary", headers=headers_b).json()
    assert summary_b["total_conversations"] == 0
    assert summary_b["pending_proposals"] == 0
    assert summary_b["open_tasks"] == 0

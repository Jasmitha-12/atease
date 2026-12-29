from __future__ import annotations

import json
import uuid

from fastapi.testclient import TestClient

from app.config import get_settings
from app.routers.voice import get_stt_provider, get_voice_orchestrator_client
from app.services.extraction import ExtractionProviderError
from app.services.voice_stt import TranscriptionResult, VoiceTranscriptionProviderError
from tests.conftest import register_and_headers


class MockSTTProvider:
    def __init__(self, *, transcript: str = "Finish documentation by Friday", fail: bool = False) -> None:
        self.transcript = transcript
        self.fail = fail

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        language: str = "en",
        duration_seconds: float | None = None,
    ) -> TranscriptionResult:
        if self.fail:
            raise VoiceTranscriptionProviderError("Simulated STT outage")
        return TranscriptionResult(
            transcript=self.transcript,
            language=language,
            provider="mock_stt",
            model_name="mock-model",
            mime_type=mime_type,
            byte_size=len(audio_bytes),
            duration_seconds=duration_seconds,
            is_empty=not bool(self.transcript.strip()),
        )


class MockVoiceOrchestrator:
    def __init__(self, payload: dict | None = None, *, fail: bool = False) -> None:
        self.payload = payload or {}
        self.fail = fail
        self.last_prompt = ""

    def generate_voice_turn_json(
        self,
        *,
        system_instruction: str,
        user_prompt: str,
        model_name: str,
    ) -> str:
        self.last_prompt = user_prompt
        if self.fail:
            raise ExtractionProviderError("Simulated Gemini outage")
        return json.dumps(self.payload)


def test_voice_transcribe_valid_audio(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_ok@example.com")
    client.app.dependency_overrides[get_stt_provider] = lambda: MockSTTProvider(
        transcript="I need to finish the report tomorrow at 3 PM."
    )
    resp = client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("clip.webm", b"RIFFfakeaudiodata1234", "audio/webm;codecs=opus")},
        data={"language": "en", "duration_seconds": "4.2"},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["transcript"] == "I need to finish the report tomorrow at 3 PM."
    assert body["mime_type"] == "audio/webm"
    assert body["is_empty"] is False


def test_voice_transcribe_requires_auth(client: TestClient) -> None:
    resp = client.post(
        "/api/v1/voice/transcribe",
        files={"audio": ("clip.webm", b"data", "audio/webm")},
    )
    assert resp.status_code == 401


def test_voice_transcribe_invalid_mime_type(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_mime@example.com")
    client.app.dependency_overrides[get_stt_provider] = lambda: MockSTTProvider()
    resp = client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("notes.txt", b"hello world", "text/plain")},
    )
    assert resp.status_code == 415


def test_voice_transcribe_empty_audio(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_empty@example.com")
    client.app.dependency_overrides[get_stt_provider] = lambda: MockSTTProvider()
    resp = client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("empty.webm", b"", "audio/webm")},
    )
    assert resp.status_code == 400


def test_voice_transcribe_oversized_audio(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_big@example.com")
    client.app.dependency_overrides[get_stt_provider] = lambda: MockSTTProvider()
    max_bytes = get_settings().voice_max_audio_mb * 1024 * 1024
    oversized = b"x" * (max_bytes + 10)
    resp = client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("huge.webm", oversized, "audio/webm")},
    )
    assert resp.status_code == 413


def test_voice_transcribe_provider_failure(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_fail@example.com")
    client.app.dependency_overrides[get_stt_provider] = lambda: MockSTTProvider(fail=True)
    resp = client.post(
        "/api/v1/voice/transcribe",
        headers=headers,
        files={"audio": ("clip.wav", b"RIFF0000", "audio/wav")},
    )
    assert resp.status_code == 502


def test_voice_turn_gemini_failure_creates_no_records(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_gem_fail@example.com")
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: MockVoiceOrchestrator(fail=True)
    resp = client.post(
        "/api/v1/voice/turn",
        headers=headers,
        json={"transcript": "Remind me to finish the deck tomorrow."},
    )
    assert resp.status_code == 502
    assert client.get("/api/v1/conversations", headers=headers).json() == []
    assert client.get("/api/v1/proposals?status=all", headers=headers).json() == []
    assert client.get("/api/v1/tasks", headers=headers).json() == []


def test_voice_turn_clarification_hypothetical_filtering_dedupe_and_isolation(client: TestClient) -> None:
    headers_a, _ = register_and_headers(client, email="voice_a@example.com", full_name="Aarav")
    headers_b, _ = register_and_headers(client, email="voice_b@example.com", full_name="Riya")

    mock_orch = MockVoiceOrchestrator(
        payload={
            "assistant_reply": "I prepared one documentation task for tomorrow at 4 PM. Should I add a specific checklist?",
            "needs_clarification": True,
            "clarification_questions": ["Should I include any checklist items for the documentation?"],
            "proposals": [
                {
                    "item_type": "task",
                    "title": "Complete project documentation",
                    "owner_type": "user",
                    "owner_name": "Aarav",
                    "original_date_phrase": "tomorrow at 4 PM",
                    "priority": "high",
                    "confidence": 0.96,
                    "evidence_quote": "I need to complete my project documentation tomorrow at 4 PM.",
                    "is_hypothetical": False,
                },
                {
                    "item_type": "task",
                    "title": "Maybe build a podcast",
                    "owner_type": "user",
                    "priority": "low",
                    "confidence": 0.3,
                    "evidence_quote": "Maybe we could start a podcast someday.",
                    "is_hypothetical": True,
                },
            ],
        }
    )
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: mock_orch

    # First voice turn by User A (manual review mode: auto_approve=False)
    turn1 = client.post(
        "/api/v1/voice/turn",
        headers=headers_a,
        json={
            "transcript": "I need to complete my project documentation tomorrow at 4 PM. Maybe we could start a podcast someday.",
            "recorded_at": "2026-12-10T10:30:00+05:30",
            "source_timezone": "Asia/Kolkata",
            "auto_approve": False,
        },
    )
    assert turn1.status_code == 200, turn1.text
    body1 = turn1.json()
    conv_id = body1["conversation_id"]
    assert body1["needs_clarification"] is True
    assert len(body1["clarification_questions"]) == 1
    assert len(body1["proposals"]) == 1  # hypothetical filtered out!
    assert body1["proposals"][0]["title"] == "Complete project documentation"
    assert body1["proposals"][0]["approval_status"] == "pending"
    assert body1["created_tasks"] == []
    assert "<<<UNTRUSTED_VOICE_TRANSCRIPT_START>>>" in mock_orch.last_prompt

    # Zero tasks created without explicit approval when auto_approve=False
    assert client.get("/api/v1/tasks", headers=headers_a).json() == []

    # Repeat same statement in same conversation -> deduplicated (0 new duplicate proposals)
    turn2 = client.post(
        "/api/v1/voice/turn",
        headers=headers_a,
        json={
            "conversation_id": conv_id,
            "transcript": "I need to complete my project documentation tomorrow at 4 PM.",
            "recorded_at": "2026-12-10T10:35:00+05:30",
            "auto_approve": False,
        },
    )
    assert turn2.status_code == 200
    assert len(turn2.json()["proposals"]) == 0
    assert len(client.get("/api/v1/proposals?status=pending", headers=headers_a).json()) == 1

    # User B cannot append to User A's voice conversation
    hijack = client.post(
        "/api/v1/voice/turn",
        headers=headers_b,
        json={
            "conversation_id": conv_id,
            "transcript": "Trying to access User A conversation",
        },
    )
    assert hijack.status_code == 404
    assert client.get("/api/v1/proposals?status=all", headers=headers_b).json() == []


def test_voice_turn_auto_approve_and_duplicate_quote_dedupe(client: TestClient) -> None:
    headers, _ = register_and_headers(client, email="voice_auto@example.com", full_name="Jas")
    mock_orch = MockVoiceOrchestrator(
        payload={
            "assistant_reply": "Added your 6 PM meeting today to your list.",
            "needs_clarification": False,
            "clarification_questions": [],
            "proposals": [
                {
                    "item_type": "meeting",
                    "title": "Meeting at 6:00 PM",
                    "owner_type": "user",
                    "original_date_phrase": "today at 6 PM",
                    "priority": "medium",
                    "confidence": 0.95,
                    "evidence_quote": "I have a meeting at 6 o'clock today evening",
                    "is_hypothetical": False,
                },
                {
                    "item_type": "meeting",
                    "title": "Meeting",
                    "owner_type": "user",
                    "original_date_phrase": "today evening",
                    "priority": "medium",
                    "confidence": 0.90,
                    "evidence_quote": "I have a meeting at 6 o'clock today evening",
                    "is_hypothetical": False,
                },
            ],
        }
    )
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: mock_orch

    resp = client.post(
        "/api/v1/voice/turn",
        headers=headers,
        json={
            "transcript": "I have a meeting at 6 o'clock today evening",
            "recorded_at": "2026-12-13T10:00:00+05:30",
            "auto_approve": True,
        },
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    # Second duplicate-quote item was deduplicated -> strictly 1 proposal; meetings stay pending for confirmation!
    assert len(body["proposals"]) == 1
    assert body["proposals"][0]["approval_status"] == "pending"
    assert len(body["created_tasks"]) == 0


def test_voice_turn_cancels_existing_task_without_creating_duplicate(client: TestClient) -> None:
    headers_a, _ = register_and_headers(client, email="voice_cancel_a@example.com", full_name="Jas")
    headers_b, _ = register_and_headers(client, email="voice_cancel_b@example.com", full_name="Other")

    # Create an existing task with a due date (so a default reminder is created too)
    t_resp = client.post(
        "/api/v1/tasks",
        headers=headers_a,
        json={"title": "Submit OS assignment", "due_at": "2026-12-30T17:00:00+05:30", "priority": "high"},
    )
    assert t_resp.status_code == 201
    task_id = t_resp.json()["id"]

    mock_orch = MockVoiceOrchestrator(
        payload={
            "assistant_reply": "Cancelled Submit OS assignment and removed it from your active tasks.",
            "needs_clarification": False,
            "clarification_questions": [],
            "proposals": [],
            "task_updates": [{"task_id": task_id, "action": "cancel", "reason": "User said it was canceled"}],
        }
    )
    client.app.dependency_overrides[get_voice_orchestrator_client] = lambda: mock_orch

    # Cross-user check: User B cannot cancel User A's task via voice
    res_b = client.post(
        "/api/v1/voice/turn",
        headers=headers_b,
        json={"transcript": "Cancel Submit OS assignment"},
    )
    assert res_b.status_code == 200
    assert res_b.json()["updated_tasks"] == []
    assert client.get("/api/v1/tasks", headers=headers_a).json()[0]["status"] == "todo"

    # User A cancels their own task via voice
    res_a = client.post(
        "/api/v1/voice/turn",
        headers=headers_a,
        json={"transcript": "That OS assignment has been canceled."},
    )
    assert res_a.status_code == 200, res_a.text
    body = res_a.json()
    assert task_id in mock_orch.last_prompt
    assert len(body["proposals"]) == 0
    assert len(body["created_tasks"]) == 0
    assert len(body["updated_tasks"]) == 1
    assert body["updated_tasks"][0]["status"] == "cancelled"

    # Pending reminders cancelled automatically
    rems = client.get(f"/api/v1/tasks/{task_id}/reminders", headers=headers_a).json()
    assert all(r["status"] == "cancelled" for r in rems)

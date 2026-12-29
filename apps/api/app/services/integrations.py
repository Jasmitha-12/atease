from __future__ import annotations

from app.config import get_settings
from app.schemas import IntegrationStatusResponse


def get_integration_statuses() -> list[IntegrationStatusResponse]:
    """Return truthful integration capability statuses without faking connectivity."""
    settings = get_settings()

    wispr_configured = bool(settings.wispr_flow_api_key.strip() and settings.wispr_flow_base_url.strip())
    wispr_status = "not_configured"
    wispr_details = (
        "API credentials are present, but a verified Wispr Flow provider adapter is not yet enabled in Phase 1. "
        "Use manual transcript import in the meantime."
        if wispr_configured
        else "Not configured. A ChatGPT-connected Wispr Flow account is not automatically accessible here; "
        "manual transcript import is available as the primary workflow."
    )

    gemini_configured = bool(settings.gemini_api_key.strip())
    gemini_status = "available" if gemini_configured else "not_configured"
    gemini_details = (
        f"Configured with model {settings.gemini_model} via official google-genai SDK."
        if gemini_configured
        else "GEMINI_API_KEY is not set. Configure GEMINI_API_KEY in .env to run live AI extraction."
    )

    elevenlabs_configured = bool(settings.elevenlabs_api_key.strip())
    elevenlabs_status = "available" if elevenlabs_configured else "not_configured"
    elevenlabs_details = (
        f"Configured with STT {settings.elevenlabs_stt_model} and TTS {settings.elevenlabs_tts_model} via official elevenlabs SDK."
        if elevenlabs_configured
        else "ELEVENLABS_API_KEY is not set. Run ElevenLabs onboarding to enable Scribe v3 transcription and neural TTS."
    )

    return [
        IntegrationStatusResponse(
            provider="manual_import",
            display_name="Manual Transcript Import",
            category="Conversation Capture",
            status="available",
            description="Paste or upload transcripts with source timestamps and speaker labels.",
            phase="Phase 1",
            details="Active and ready for use.",
        ),
        IntegrationStatusResponse(
            provider="elevenlabs_voice",
            display_name="ElevenLabs Voice (Scribe v3 + TTS)",
            category="Voice Assistant",
            status=elevenlabs_status,
            description="High-accuracy speech-to-text transcription and natural neural voice playback.",
            phase="Phase 1.2",
            details=elevenlabs_details,
        ),
        IntegrationStatusResponse(
            provider="google_gemini",
            display_name="Google Gemini Extraction",
            category="AI Extraction",
            status=gemini_status,
            description="Structured commitment and task proposal extraction via official google-genai SDK.",
            phase="Phase 1",
            details=gemini_details,
        ),
        IntegrationStatusResponse(
            provider="wispr_flow",
            display_name="Wispr Flow",
            category="Conversation Capture",
            status=wispr_status,
            description="Automated transcript capture via a verified provider adapter.",
            phase="Phase 6",
            details=wispr_details,
        ),
        IntegrationStatusResponse(
            provider="google_calendar",
            display_name="Google Calendar",
            category="Calendar & Scheduling",
            status="unavailable",
            description="Calendar event sync with verified OAuth scopes and conflict detection.",
            phase="Phase 2",
            details="Planned for Phase 2 after Phase 1.1 runtime validation passes.",
        ),
        IntegrationStatusResponse(
            provider="notifications_push",
            display_name="Push & Messaging Reminders",
            category="Notifications",
            status="unavailable",
            description="PWA push, email, and approved messaging reminders with quiet hours.",
            phase="Phase 3",
            details="Planned for Phase 3.",
        ),
    ]

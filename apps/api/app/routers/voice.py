from __future__ import annotations

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.routers.proposals import _serialize_proposal
from app.schemas import TaskResponse, VoiceSpeakRequest, VoiceTranscribeResponse, VoiceTurnRequest, VoiceTurnResponse
from app.security import enforce_rate_limit, get_current_user
from app.services.extraction import ExtractionProviderError, ExtractionValidationError
from app.services.voice_orchestrator import (
    GoogleGenAIVoiceClient,
    VoiceOrchestratorClient,
    execute_voice_turn,
)
from app.services.voice_stt import (
    ElevenLabsSpeechToTextProvider,
    GeminiSpeechToTextProvider,
    SpeechToTextProvider,
    VoiceTranscriptionProviderError,
    VoiceTranscriptionValidationError,
    synthesize_speech_elevenlabs,
    validate_audio_upload,
)

router = APIRouter(prefix="/api/v1/voice", tags=["voice"])
settings = get_settings()


def get_stt_provider() -> SpeechToTextProvider:
    current = get_settings()
    if current.elevenlabs_api_key.strip():
        return ElevenLabsSpeechToTextProvider()
    return GeminiSpeechToTextProvider()


def get_voice_orchestrator_client() -> VoiceOrchestratorClient:
    return GoogleGenAIVoiceClient()


@router.post(
    "/transcribe",
    response_model=VoiceTranscribeResponse,
    dependencies=[Depends(enforce_rate_limit("voice_transcribe", settings.rate_limit_voice_per_minute))],
)
async def transcribe_voice(
    audio: UploadFile = File(...),
    language: str = Form(default="en"),
    duration_seconds: float | None = Form(default=None),
    _current_user: User = Depends(get_current_user),
    stt_provider: SpeechToTextProvider = Depends(get_stt_provider),
) -> VoiceTranscribeResponse:
    # Read in memory with size cap (+1 byte sentinel) so raw audio is never written to disk
    max_bytes = settings.voice_max_audio_mb * 1024 * 1024
    audio_bytes = await audio.read(max_bytes + 1)
    await audio.close()

    try:
        normalized_mime = validate_audio_upload(
            audio_bytes=audio_bytes,
            mime_type=audio.content_type,
            duration_seconds=duration_seconds,
        )
    except VoiceTranscriptionValidationError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    try:
        result = stt_provider.transcribe(
            audio_bytes=audio_bytes,
            mime_type=normalized_mime,
            language=language.strip() or "en",
            duration_seconds=duration_seconds,
        )
    except VoiceTranscriptionProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    return VoiceTranscribeResponse(
        transcript=result.transcript,
        language=result.language,
        provider=result.provider,
        model_name=result.model_name,
        mime_type=result.mime_type,
        byte_size=result.byte_size,
        duration_seconds=result.duration_seconds,
        is_empty=result.is_empty,
    )


@router.post(
    "/turn",
    response_model=VoiceTurnResponse,
    dependencies=[Depends(enforce_rate_limit("voice_turn", settings.rate_limit_voice_per_minute))],
)
def process_voice_turn(
    payload: VoiceTurnRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    orchestrator_client: VoiceOrchestratorClient = Depends(get_voice_orchestrator_client),
) -> VoiceTurnResponse:
    try:
        conversation, run, result, items, created_tasks, updated_tasks = execute_voice_turn(
            db,
            user=current_user,
            transcript=payload.transcript,
            conversation_id=payload.conversation_id,
            recorded_at=payload.recorded_at,
            source_timezone=payload.source_timezone,
            history=payload.history,
            auto_approve=payload.auto_approve,
            client=orchestrator_client,
        )
    except ExtractionProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    except ExtractionValidationError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc

    return VoiceTurnResponse(
        conversation_id=conversation.id,
        extraction_run_id=run.id,
        assistant_reply=result.assistant_reply,
        needs_clarification=result.needs_clarification,
        clarification_questions=result.clarification_questions,
        proposals=[_serialize_proposal(item) for item in items],
        created_tasks=[TaskResponse.model_validate(t) for t in created_tasks],
        updated_tasks=[TaskResponse.model_validate(t) for t in updated_tasks],
    )


@router.post(
    "/speak",
    dependencies=[Depends(enforce_rate_limit("voice_speak", settings.rate_limit_voice_per_minute))],
)
def speak_voice(
    payload: VoiceSpeakRequest,
    _current_user: User = Depends(get_current_user),
) -> Response:
    try:
        mp3_bytes = synthesize_speech_elevenlabs(text=payload.text)
    except VoiceTranscriptionProviderError as exc:
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    return Response(content=mp3_bytes, media_type="audio/mpeg")

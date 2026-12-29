from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from typing import Protocol

from pydantic import BaseModel, ConfigDict, ValidationError

from app.config import get_settings

logger = logging.getLogger(__name__)

SUPPORTED_AUDIO_MIME_TYPES: frozenset[str] = frozenset(
    {
        "audio/webm",
        "audio/ogg",
        "audio/mp4",
        "audio/m4a",
        "audio/x-m4a",
        "audio/mpeg",
        "audio/mp3",
        "audio/wav",
        "audio/x-wav",
        "audio/flac",
    }
)


class VoiceTranscriptionValidationError(ValueError):
    """Raised when uploaded audio fails MIME, size, duration, or emptiness checks."""

    def __init__(self, message: str, *, status_code: int = 400) -> None:
        super().__init__(message)
        self.status_code = status_code


class VoiceTranscriptionProviderError(RuntimeError):
    """Raised when the upstream STT provider fails or is unconfigured."""


@dataclass(frozen=True)
class TranscriptionResult:
    transcript: str
    language: str
    provider: str
    model_name: str
    mime_type: str
    byte_size: int
    duration_seconds: float | None
    is_empty: bool


class _RawGeminiTranscript(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transcript: str
    detected_language: str
    is_empty_or_silence: bool


class SpeechToTextProvider(Protocol):
    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        language: str = "en",
        duration_seconds: float | None = None,
    ) -> TranscriptionResult:
        ...


def normalize_audio_mime_type(raw_mime: str | None) -> str:
    if not raw_mime:
        return ""
    base = raw_mime.split(";", 1)[0].strip().lower()
    if base == "audio/x-wav":
        return "audio/wav"
    if base == "audio/x-m4a":
        return "audio/mp4"
    return base


def validate_audio_upload(
    *,
    audio_bytes: bytes,
    mime_type: str | None,
    duration_seconds: float | None = None,
) -> str:
    settings = get_settings()
    if not audio_bytes:
        raise VoiceTranscriptionValidationError("Audio recording is empty.", status_code=400)

    max_bytes = settings.voice_max_audio_mb * 1024 * 1024
    if len(audio_bytes) > max_bytes:
        raise VoiceTranscriptionValidationError(
            f"Audio file exceeds the maximum limit of {settings.voice_max_audio_mb} MB.",
            status_code=413,
        )

    normalized = normalize_audio_mime_type(mime_type)
    if normalized not in SUPPORTED_AUDIO_MIME_TYPES:
        raise VoiceTranscriptionValidationError(
            f"Unsupported audio MIME type '{mime_type or 'unknown'}'.",
            status_code=415,
        )

    if duration_seconds is not None:
        if duration_seconds <= 0:
            raise VoiceTranscriptionValidationError("Recording duration must be positive.", status_code=400)
        if duration_seconds > settings.voice_max_duration_seconds:
            raise VoiceTranscriptionValidationError(
                f"Recording exceeds maximum duration of {settings.voice_max_duration_seconds} seconds.",
                status_code=413,
            )

    return normalized


class GeminiSpeechToTextProvider:
    """Speech-to-text provider backed by the configured Google Gemini model via google-genai."""

    def __init__(self, api_key: str | None = None, model_name: str | None = None) -> None:
        settings = get_settings()
        self._api_key = (api_key if api_key is not None else settings.gemini_api_key).strip()
        self._model_name = (model_name or settings.gemini_model).strip()

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        language: str = "en",
        duration_seconds: float | None = None,
    ) -> TranscriptionResult:
        if not self._api_key:
            raise VoiceTranscriptionProviderError(
                "GEMINI_API_KEY is not configured on the server."
            )

        try:
            from google import genai
            from google.genai import errors as genai_errors
            from google.genai import types
        except ImportError as exc:
            raise VoiceTranscriptionProviderError("google-genai SDK is not installed.") from exc

        schema = types.Schema(
            type=types.Type.OBJECT,
            required=["transcript", "detected_language", "is_empty_or_silence"],
            properties={
                "transcript": types.Schema(type=types.Type.STRING),
                "detected_language": types.Schema(type=types.Type.STRING),
                "is_empty_or_silence": types.Schema(type=types.Type.BOOLEAN),
            },
        )

        instruction = (
            "You are a precise speech-to-text transcription engine. "
            "Transcribe the spoken words faithfully without adding commentary, timestamps, or assumptions. "
            f"Primary expected language: {language}. "
            "If the audio contains only silence, background noise, or no intelligible speech, "
            "return transcript='' and is_empty_or_silence=true."
        )

        client = genai.Client(api_key=self._api_key)
        config = types.GenerateContentConfig(
            system_instruction=instruction,
            temperature=0.0,
            response_mime_type="application/json",
            response_schema=schema,
        )
        response = None
        for attempt in range(3):
            try:
                response = client.models.generate_content(
                    model=self._model_name,
                    contents=[
                        types.Part.from_bytes(data=audio_bytes, mime_type=mime_type),
                        "Transcribe the spoken audio strictly as JSON.",
                    ],
                    config=config,
                )
                break
            except genai_errors.ServerError as exc:
                logger.warning("Gemini STT transient ServerError on attempt %s/3", attempt + 1)
                if attempt < 2:
                    time.sleep(0.8 * (2**attempt))
                    continue
                raise VoiceTranscriptionProviderError(
                    "Gemini speech service is temporarily busy (503). Please tap and try again."
                ) from exc
            except Exception as exc:
                logger.warning("Gemini STT request failed with %s", type(exc).__name__)
                raise VoiceTranscriptionProviderError(
                    f"Speech transcription failed: {type(exc).__name__}"
                ) from exc

        raw_text = getattr(response, "text", None)
        if not raw_text or not str(raw_text).strip():
            raise VoiceTranscriptionProviderError("Transcription provider returned an empty response.")

        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", str(raw_text).strip())
        try:
            parsed = _RawGeminiTranscript.model_validate_json(cleaned)
        except ValidationError as exc:
            raise VoiceTranscriptionProviderError("Transcription output failed schema validation.") from exc

        text = parsed.transcript.strip()
        is_empty = parsed.is_empty_or_silence or not text

        return TranscriptionResult(
            transcript="" if is_empty else text,
            language=parsed.detected_language or language,
            provider="google_gemini",
            model_name=self._model_name,
            mime_type=mime_type,
            byte_size=len(audio_bytes),
            duration_seconds=duration_seconds,
            is_empty=is_empty,
        )


class ElevenLabsSpeechToTextProvider:
    """Speech-to-text provider backed by ElevenLabs Scribe v3 via official elevenlabs SDK."""

    def __init__(self, api_key: str | None = None, model_id: str | None = None) -> None:
        settings = get_settings()
        self._api_key = (api_key if api_key is not None else settings.elevenlabs_api_key).strip()
        self._model_id = (model_id or settings.elevenlabs_stt_model).strip() or "scribe_v3"

    def transcribe(
        self,
        *,
        audio_bytes: bytes,
        mime_type: str,
        language: str = "en",
        duration_seconds: float | None = None,
    ) -> TranscriptionResult:
        if not self._api_key:
            raise VoiceTranscriptionProviderError(
                "ELEVENLABS_API_KEY is not configured on the server."
            )

        try:
            from elevenlabs import ElevenLabs
        except ImportError as exc:
            raise VoiceTranscriptionProviderError("elevenlabs SDK is not installed.") from exc

        ext = (
            "ogg"
            if "ogg" in mime_type
            else "mp4"
            if "mp4" in mime_type
            else "wav"
            if "wav" in mime_type
            else "mp3"
            if "mpeg" in mime_type or "mp3" in mime_type
            else "webm"
        )

        try:
            client = ElevenLabs(api_key=self._api_key)
            kwargs: dict[str, object] = {
                "file": (f"recording.{ext}", audio_bytes, mime_type),
                "model_id": self._model_id,
            }
            if language and language.strip():
                kwargs["language_code"] = language.strip()
            result = client.speech_to_text.convert(**kwargs)
        except Exception as exc:
            logger.warning("ElevenLabs STT request failed with %s", type(exc).__name__)
            raise VoiceTranscriptionProviderError(
                f"ElevenLabs transcription failed: {type(exc).__name__}"
            ) from exc

        text = (getattr(result, "text", None) or "").strip()
        detected = getattr(result, "language_code", None) or language or "en"
        is_empty = not bool(text)

        return TranscriptionResult(
            transcript=text,
            language=str(detected),
            provider="elevenlabs",
            model_name=self._model_id,
            mime_type=mime_type,
            byte_size=len(audio_bytes),
            duration_seconds=duration_seconds,
            is_empty=is_empty,
        )


def synthesize_speech_elevenlabs(
    *,
    text: str,
    api_key: str | None = None,
    voice_id: str | None = None,
    model_id: str | None = None,
) -> bytes:
    """Synthesize speech via ElevenLabs TTS and return MP3 audio bytes."""
    settings = get_settings()
    key = (api_key if api_key is not None else settings.elevenlabs_api_key).strip()
    if not key:
        raise VoiceTranscriptionProviderError("ELEVENLABS_API_KEY is not configured on the server.")

    try:
        from elevenlabs import ElevenLabs
    except ImportError as exc:
        raise VoiceTranscriptionProviderError("elevenlabs SDK is not installed.") from exc

    chosen_voice = (voice_id or settings.elevenlabs_voice_id).strip() or "JBFqnCBsd6RMkjVDRZzb"
    chosen_model = (model_id or settings.elevenlabs_tts_model).strip() or "eleven_flash_v2_5"

    try:
        client = ElevenLabs(api_key=key)
        audio_iter = client.text_to_speech.convert(
            text=text.strip(),
            voice_id=chosen_voice,
            model_id=chosen_model,
            output_format="mp3_44100_128",
        )
        return b"".join(audio_iter)
    except Exception as exc:
        logger.warning("ElevenLabs TTS request failed with %s", type(exc).__name__)
        raise VoiceTranscriptionProviderError(
            f"ElevenLabs speech synthesis failed: {type(exc).__name__}"
        ) from exc

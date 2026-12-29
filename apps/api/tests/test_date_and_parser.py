from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from app.services.date_resolver import resolve_due_date
from app.services.transcript_parser import parse_transcript_segments


def test_parse_speaker_labelled_transcript() -> None:
    raw = (
        "[00:05] Priya: Can you finalize the API spec by tomorrow?\n"
        "Continued detail about schema constraints.\n"
        "[00:18] Arjun: Yes, I will send it tomorrow at 3pm.\n"
        "Rohan: I'll handle the deployment notes."
    )
    segments = parse_transcript_segments(raw)
    assert len(segments) == 3
    assert segments[0].speaker == "Priya"
    assert segments[0].start_offset_seconds == 5
    assert "Continued detail" in segments[0].text
    assert segments[1].speaker == "Arjun"
    assert segments[1].start_offset_seconds == 18
    assert segments[2].speaker == "Rohan"
    assert segments[2].start_offset_seconds is None


def test_relative_date_uses_recorded_at_and_ist_timezone() -> None:
    # Recorded on 2026-12-01 22:30 IST (which is 2026-12-01 17:00 UTC)
    recorded_at = datetime(2026, 12, 1, 17, 0, tzinfo=timezone.utc)
    result = resolve_due_date(
        due_at_iso=None,
        original_date_phrase="tomorrow at 3pm",
        recorded_at=recorded_at,
        user_timezone="Asia/Kolkata",
    )
    assert result.date_needs_review is False
    assert result.due_at is not None
    ist = ZoneInfo("Asia/Kolkata")
    local_due = result.due_at.astimezone(ist)
    assert local_due.year == 2026
    assert local_due.month == 12
    assert local_due.day == 2
    assert local_due.hour == 15
    assert local_due.minute == 0


def test_relative_date_without_recorded_at_requires_review() -> None:
    result = resolve_due_date(
        due_at_iso=None,
        original_date_phrase="tomorrow at 5pm",
        recorded_at=None,
        user_timezone="Asia/Kolkata",
    )
    assert result.due_at is None
    assert result.date_needs_review is True
    assert result.note is not None


def test_ambiguous_date_phrase_requires_review() -> None:
    recorded_at = datetime(2026, 12, 1, 10, 0, tzinfo=timezone.utc)
    result = resolve_due_date(
        due_at_iso=None,
        original_date_phrase="sometime soon",
        recorded_at=recorded_at,
        user_timezone="Asia/Kolkata",
    )
    assert result.due_at is None
    assert result.date_needs_review is True

from __future__ import annotations

import re
from dataclasses import dataclass

SPEAKER_LINE_RE = re.compile(
    r"^(?:\[(?P<ts>\d{1,2}:\d{2}(?::\d{2})?)\]\s*)?"
    r"(?P<speaker>[A-Za-z][A-Za-z0-9 _.()-]{0,48}):\s+(?P<text>.+)$"
)


@dataclass(frozen=True)
class ParsedSegment:
    sequence_index: int
    speaker: str | None
    text: str
    start_offset_seconds: int | None = None


def _parse_timestamp_to_seconds(ts: str | None) -> int | None:
    if not ts:
        return None
    parts = [int(p) for p in ts.split(":")]
    if len(parts) == 2:
        return parts[0] * 60 + parts[1]
    if len(parts) == 3:
        return parts[0] * 3600 + parts[1] * 60 + parts[2]
    return None


def parse_transcript_segments(raw_transcript: str) -> list[ParsedSegment]:
    """Parse raw transcript text into speaker-aware ordered segments."""
    lines = [line.strip() for line in raw_transcript.replace("\r\n", "\n").split("\n")]
    segments: list[ParsedSegment] = []
    current_speaker: str | None = None
    current_ts: int | None = None
    buffer: list[str] = []

    def flush() -> None:
        nonlocal buffer
        text = " ".join(part for part in buffer if part).strip()
        if text:
            segments.append(
                ParsedSegment(
                    sequence_index=len(segments),
                    speaker=current_speaker,
                    text=text,
                    start_offset_seconds=current_ts,
                )
            )
        buffer = []

    for line in lines:
        if not line:
            flush()
            current_speaker = None
            current_ts = None
            continue

        match = SPEAKER_LINE_RE.match(line)
        if match:
            flush()
            current_speaker = match.group("speaker").strip()
            current_ts = _parse_timestamp_to_seconds(match.group("ts"))
            buffer = [match.group("text").strip()]
        else:
            if not buffer:
                current_speaker = None
                current_ts = None
            buffer.append(line)

    flush()

    if not segments and raw_transcript.strip():
        segments.append(ParsedSegment(sequence_index=0, speaker=None, text=raw_transcript.strip()))

    return segments

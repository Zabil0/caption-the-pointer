import math
import os
import sqlite3
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from starlette.concurrency import run_in_threadpool

from app.repositories import lectures as lecture_repository
from app.repositories import transcripts as transcript_repository
from app.schemas.transcripts import TranscriptSegment, TranscriptTextUpdate
from app.transcription.service import (
    Transcriber,
    TranscriptionUnavailable,
    get_transcriber,
)

router = APIRouter(prefix="/lectures", tags=["transcripts"])
MAX_AUDIO_BYTES = 500 * 1024 * 1024
MAX_RECORDING_MS = 12 * 60 * 60 * 1000
SUPPORTED_AUDIO_SUFFIXES = {".webm", ".mp4", ".m4a", ".ogg", ".wav", ".mp3", ".flac", ".aac"}
TEMP_DIRECTORY = Path(__file__).resolve().parents[2] / "data" / "transcription-temp"


@router.get("/{lecture_id}/recordings/{recording_id}/transcript", response_model=list[TranscriptSegment])
def get_transcript(lecture_id: UUID, recording_id: UUID) -> list[TranscriptSegment]:
    if lecture_repository.get_lecture(lecture_id) is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return transcript_repository.list_segments(lecture_id, recording_id)


@router.patch(
    "/{lecture_id}/recordings/{recording_id}/transcript/{segment_id}",
    response_model=TranscriptSegment,
)
def update_transcript_segment(
    lecture_id: UUID,
    recording_id: UUID,
    segment_id: UUID,
    update: TranscriptTextUpdate,
) -> TranscriptSegment:
    if lecture_repository.get_lecture(lecture_id) is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    try:
        segment = transcript_repository.update_segment_text(
            lecture_id, recording_id, segment_id, update.text
        )
    except sqlite3.IntegrityError as error:
        raise HTTPException(status_code=409, detail="This correction conflicts with another transcript segment") from error
    if segment is None:
        raise HTTPException(status_code=404, detail="Transcript segment not found")
    return segment


@router.post(
    "/{lecture_id}/recordings/{recording_id}/transcript",
    response_model=list[TranscriptSegment],
)
async def transcribe_recording(
    lecture_id: UUID,
    recording_id: UUID,
    duration_ms: float = Form(alias="durationMs", gt=0, le=MAX_RECORDING_MS),
    audio_duration_ms: float | None = Form(default=None, alias="audioDurationMs", gt=0, le=MAX_RECORDING_MS),
    audio: UploadFile = File(...),
    transcriber: Transcriber = Depends(get_transcriber),
) -> list[TranscriptSegment]:
    if lecture_repository.get_lecture(lecture_id) is None:
        raise HTTPException(status_code=404, detail="Lecture not found")

    suffix = Path(audio.filename or "").suffix.lower()
    content_type = (audio.content_type or "").split(";", maxsplit=1)[0].strip().lower()
    if suffix not in SUPPORTED_AUDIO_SUFFIXES or (
        content_type and not content_type.startswith("audio/") and content_type != "application/octet-stream"
    ):
        raise HTTPException(status_code=415, detail="Choose a supported audio recording")

    TEMP_DIRECTORY.mkdir(parents=True, exist_ok=True)
    descriptor, temporary_name = tempfile.mkstemp(prefix="transcribe-", suffix=suffix, dir=TEMP_DIRECTORY)
    temporary_path = Path(temporary_name)
    total_bytes = 0
    try:
        with os.fdopen(descriptor, "wb") as destination:
            while chunk := await audio.read(1024 * 1024):
                total_bytes += len(chunk)
                if total_bytes > MAX_AUDIO_BYTES:
                    raise HTTPException(status_code=413, detail="Audio recordings must be 500 MB or smaller")
                destination.write(chunk)
        if total_bytes == 0:
            raise HTTPException(status_code=422, detail="The audio recording is empty")

        try:
            recognized = await run_in_threadpool(transcriber.transcribe, temporary_path)
        except TranscriptionUnavailable as error:
            raise HTTPException(status_code=503, detail=str(error)) from error
        except Exception as error:
            raise HTTPException(status_code=502, detail=str(error)) from error

        duration_seconds = (audio_duration_ms or duration_ms) / 1000
        segments: list[TranscriptSegment] = []
        for item in recognized:
            text = item.text.strip()
            if not text:
                continue
            if (
                not math.isfinite(item.start)
                or not math.isfinite(item.end)
                or item.start < 0
                or item.end <= item.start
                or item.end > duration_seconds + 1
            ):
                raise HTTPException(
                    status_code=502,
                    detail="The transcription timestamps did not match the recording timeline",
                )
            segments.append(
                TranscriptSegment(
                    id=uuid4(),
                    lecture_id=lecture_id,
                    recording_id=recording_id,
                    start_time=item.start,
                    end_time=item.end,
                    text=text,
                original_text=text,
                )
            )

        segments.sort(key=lambda segment: (segment.start_time, segment.end_time))
        transcript_repository.replace_segments(lecture_id, recording_id, segments)
        return segments
    finally:
        temporary_path.unlink(missing_ok=True)
        await audio.close()

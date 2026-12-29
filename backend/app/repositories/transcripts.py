from uuid import UUID

from app.database import get_connection
from app.schemas.transcripts import TranscriptSegment


def list_segments(lecture_id: UUID, recording_id: UUID) -> list[TranscriptSegment]:
    with get_connection() as connection:
        rows = connection.execute(
            """SELECT id, lecture_id, recording_id, start_time, end_time, text, slide_id, original_text
               FROM transcript_segments
               WHERE lecture_id = ? AND recording_id = ?
               ORDER BY start_time, end_time, id""",
            (str(lecture_id), str(recording_id)),
        ).fetchall()
    return [TranscriptSegment.model_validate(dict(row)) for row in rows]


def replace_segments(
    lecture_id: UUID, recording_id: UUID, segments: list[TranscriptSegment]
) -> None:
    lecture_id = str(lecture_id)
    recording_id = str(recording_id)
    with get_connection() as connection:
        connection.execute(
            "DELETE FROM transcript_segments WHERE lecture_id = ? AND recording_id = ?",
            (lecture_id, recording_id),
        )
        connection.executemany(
            """INSERT INTO transcript_segments
               (id, lecture_id, recording_id, start_time, end_time, text, slide_id, original_text)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            [
                (
                    str(segment.id),
                    str(segment.lecture_id),
                    str(segment.recording_id),
                    segment.start_time,
                    segment.end_time,
                    segment.text,
                    str(segment.slide_id) if segment.slide_id else None,
                    segment.original_text or segment.text,
                )
                for segment in segments
            ],
        )


def update_segment_text(
    lecture_id: UUID, recording_id: UUID, segment_id: UUID, text: str
) -> TranscriptSegment | None:
    with get_connection() as connection:
        cursor = connection.execute(
            """UPDATE transcript_segments SET text = ?
               WHERE id = ? AND lecture_id = ? AND recording_id = ?""",
            (text, str(segment_id), str(lecture_id), str(recording_id)),
        )
        if cursor.rowcount == 0:
            return None
        row = connection.execute(
            """SELECT id, lecture_id, recording_id, start_time, end_time, text, slide_id, original_text
               FROM transcript_segments WHERE id = ?""",
            (str(segment_id),),
        ).fetchone()
    return TranscriptSegment.model_validate(dict(row)) if row else None


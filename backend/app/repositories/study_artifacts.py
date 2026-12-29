import hashlib
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

from app.database import get_connection
from app.schemas.study_artifacts import (
    StudyArtifact,
    StudyArtifactCreate,
    StudyArtifactFields,
    StudyArtifactSourceIntegrity,
    StudyArtifactStatus,
    StudyArtifactVersion,
    TranscriptSourceStatus,
)


class ArtifactReferenceError(ValueError):
    pass


class ArtifactConflictError(ValueError):
    pass


class ArtifactNotFoundError(LookupError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _load_json(value: str) -> Any:
    return json.loads(value)


def _serialize_fields(payload: StudyArtifactFields) -> dict[str, str]:
    data = payload.model_dump(mode="json", by_alias=False)
    return {
        "transcript_segment_ids_json": json.dumps(data["transcript_segment_ids"]),
        "transcript_snapshots_json": json.dumps(data["transcript_snapshots"], ensure_ascii=False),
        "slide_numbers_json": json.dumps(data["slide_numbers"]),
        "source_text_excerpts_json": json.dumps(data["source_text_excerpts"], ensure_ascii=False),
        "content_json": json.dumps(data["content"], ensure_ascii=False, separators=(",", ":")),
    }


def _row_fields(row: sqlite3.Row) -> dict[str, Any]:
    return {
        "schema_version": row["schema_version"],
        "artifact_type": row["artifact_type"],
        "title": row["title"],
        "recording_id": row["recording_id"],
        "transcript_segment_ids": _load_json(row["transcript_segment_ids_json"]),
        "transcript_snapshots": _load_json(row["transcript_snapshots_json"]),
        "pdf_sha256": row["pdf_sha256"],
        "slide_numbers": _load_json(row["slide_numbers_json"]),
        "source_text_excerpts": _load_json(row["source_text_excerpts_json"]),
        "content": _load_json(row["content_json"]),
        "status": row["status"],
    }


def _file_matches(path: Path, expected_hash: str) -> bool:
    if not path.is_file():
        return False
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest() == expected_hash


def _pdf_revision_is_verified(
    connection: sqlite3.Connection, lecture_id: str, sha256: str
) -> bool:
    row = connection.execute(
        """SELECT objects.pdf_path FROM lecture_pdf_revisions AS revisions
           JOIN pdf_objects AS objects ON objects.sha256 = revisions.sha256
           WHERE revisions.lecture_id = ? AND revisions.sha256 = ?""",
        (lecture_id, sha256),
    ).fetchone()
    return bool(row and _file_matches(Path(row["pdf_path"]), sha256))


def _transcript_rows(
    connection: sqlite3.Connection, lecture_id: str, segment_ids: list[str]
) -> dict[str, sqlite3.Row]:
    if not segment_ids:
        return {}
    placeholders = ",".join("?" for _ in segment_ids)
    rows = connection.execute(
        f"""SELECT id, lecture_id, recording_id, text FROM transcript_segments
            WHERE lecture_id = ? AND id IN ({placeholders})""",
        [lecture_id, *segment_ids],
    ).fetchall()
    return {row["id"]: row for row in rows}


def _validate_references(
    connection: sqlite3.Connection,
    lecture_id: str,
    payload: StudyArtifactFields,
    *,
    verify_snapshot_text: bool,
) -> None:
    if not _pdf_revision_is_verified(connection, lecture_id, payload.pdf_sha256):
        raise ArtifactReferenceError("The referenced PDF revision is not associated with this lecture or is unavailable")

    segment_ids = [str(item) for item in payload.transcript_segment_ids]
    rows = _transcript_rows(connection, lecture_id, segment_ids)
    if len(rows) != len(segment_ids):
        raise ArtifactReferenceError("Every transcript segment must belong to this lecture and still exist")
    if payload.recording_id is not None:
        recording_id = str(payload.recording_id)
        if not rows or any(row["recording_id"] != recording_id for row in rows.values()):
            raise ArtifactReferenceError("The recording must match the referenced transcript segments")

    if verify_snapshot_text:
        for snapshot in payload.transcript_snapshots:
            current = rows.get(str(snapshot.segment_id))
            if current is None or current["text"] != snapshot.text:
                raise ArtifactReferenceError("Transcript snapshots must match the current corrected transcript")


def _source_integrity(connection: sqlite3.Connection, lecture_id: str, row: sqlite3.Row) -> StudyArtifactSourceIntegrity:
    pdf_status = "verified" if _pdf_revision_is_verified(connection, lecture_id, row["pdf_sha256"]) else "unavailable"
    fields = _row_fields(row)
    segment_ids = [str(item) for item in fields["transcript_segment_ids"]]
    if not segment_ids:
        transcript_status = TranscriptSourceStatus.NOT_APPLICABLE
    else:
        current = _transcript_rows(connection, lecture_id, segment_ids)
        if len(current) != len(segment_ids):
            transcript_status = TranscriptSourceStatus.MISSING
        else:
            snapshots = {item["segment_id"]: item["text"] for item in fields["transcript_snapshots"]}
            transcript_status = (
                TranscriptSourceStatus.VERIFIED
                if all(current[segment_id]["text"] == snapshots.get(segment_id) for segment_id in segment_ids)
                else TranscriptSourceStatus.CHANGED
            )
    return StudyArtifactSourceIntegrity(pdf_revision=pdf_status, transcript=transcript_status)


def _to_artifact(connection: sqlite3.Connection, row: sqlite3.Row) -> StudyArtifact:
    fields = _row_fields(row)
    saved_status = StudyArtifactStatus(row["status"])
    integrity = _source_integrity(connection, row["lecture_id"], row)
    effective_status = saved_status
    if integrity.pdf_revision != "verified" or integrity.transcript == TranscriptSourceStatus.MISSING:
        effective_status = StudyArtifactStatus.UNAVAILABLE
    elif integrity.transcript == TranscriptSourceStatus.CHANGED and saved_status == StudyArtifactStatus.REVIEWED:
        effective_status = StudyArtifactStatus.DRAFT
    fields["status"] = effective_status
    return StudyArtifact(
        **fields,
        id=row["id"],
        lecture_id=row["lecture_id"],
        revision=row["revision"],
        saved_status=saved_status,
        created_at=row["created_at"],
        updated_at=row["updated_at"],
        source_integrity=integrity,
    )


def list_artifacts(lecture_id: UUID) -> list[StudyArtifact]:
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT * FROM study_artifacts WHERE lecture_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, id",
            (str(lecture_id),),
        ).fetchall()
        return [_to_artifact(connection, row) for row in rows]


def get_artifact(lecture_id: UUID, artifact_id: UUID) -> StudyArtifact | None:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM study_artifacts WHERE lecture_id = ? AND id = ? AND deleted_at IS NULL",
            (str(lecture_id), str(artifact_id)),
        ).fetchone()
        return _to_artifact(connection, row) if row else None


def create_artifact(lecture_id: UUID, payload: StudyArtifactCreate) -> StudyArtifact:
    lecture_key = str(lecture_id)
    artifact_id = str(uuid4())
    now = _now()
    encoded = _serialize_fields(payload)
    with get_connection() as connection:
        if connection.execute("SELECT 1 FROM lectures WHERE id = ?", (lecture_key,)).fetchone() is None:
            raise ArtifactNotFoundError("Lecture not found")
        _validate_references(connection, lecture_key, payload, verify_snapshot_text=True)
        connection.execute(
            """INSERT INTO study_artifacts (
                id, schema_version, revision, lecture_id, artifact_type, recording_id, title,
                status, pdf_sha256, transcript_segment_ids_json, transcript_snapshots_json,
                slide_numbers_json, source_text_excerpts_json, content_json, created_at, updated_at
            ) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                artifact_id, payload.schema_version, lecture_key, payload.artifact_type.value,
                str(payload.recording_id) if payload.recording_id else None, payload.title,
                payload.status.value, payload.pdf_sha256, encoded["transcript_segment_ids_json"],
                encoded["transcript_snapshots_json"], encoded["slide_numbers_json"],
                encoded["source_text_excerpts_json"], encoded["content_json"], now, now,
            ),
        )
        row = connection.execute("SELECT * FROM study_artifacts WHERE id = ?", (artifact_id,)).fetchone()
        return _to_artifact(connection, row)


def update_artifact(
    lecture_id: UUID,
    artifact_id: UUID,
    expected_revision: int,
    payload: StudyArtifactFields,
    *,
    validate_provenance: bool,
) -> StudyArtifact:
    lecture_key, artifact_key = str(lecture_id), str(artifact_id)
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM study_artifacts WHERE lecture_id = ? AND id = ? AND deleted_at IS NULL",
            (lecture_key, artifact_key),
        ).fetchone()
        if row is None:
            raise ArtifactNotFoundError("Study artifact not found")
        if row["revision"] != expected_revision:
            raise ArtifactConflictError("Study artifact changed since it was retrieved")
        if validate_provenance:
            _validate_references(connection, lecture_key, payload, verify_snapshot_text=True)
        now = _now()
        snapshot = {**_row_fields(row), "id": row["id"], "lecture_id": row["lecture_id"],
                    "revision": row["revision"], "status": row["status"],
                    "created_at": row["created_at"], "updated_at": row["updated_at"]}
        connection.execute(
            "INSERT INTO study_artifact_versions (artifact_id, revision, snapshot_json, created_at) VALUES (?, ?, ?, ?)",
            (artifact_key, row["revision"], json.dumps(snapshot, ensure_ascii=False), now),
        )
        encoded = _serialize_fields(payload)
        connection.execute(
            """UPDATE study_artifacts SET schema_version = ?, revision = revision + 1,
                artifact_type = ?, recording_id = ?, title = ?, status = ?, pdf_sha256 = ?,
                transcript_segment_ids_json = ?, transcript_snapshots_json = ?, slide_numbers_json = ?,
                source_text_excerpts_json = ?, content_json = ?, updated_at = ? WHERE id = ?""",
            (
                payload.schema_version, payload.artifact_type.value,
                str(payload.recording_id) if payload.recording_id else None, payload.title,
                payload.status.value, payload.pdf_sha256, encoded["transcript_segment_ids_json"],
                encoded["transcript_snapshots_json"], encoded["slide_numbers_json"],
                encoded["source_text_excerpts_json"], encoded["content_json"], now, artifact_key,
            ),
        )
        updated = connection.execute("SELECT * FROM study_artifacts WHERE id = ?", (artifact_key,)).fetchone()
        return _to_artifact(connection, updated)


def delete_artifact(lecture_id: UUID, artifact_id: UUID, expected_revision: int) -> None:
    lecture_key, artifact_key = str(lecture_id), str(artifact_id)
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM study_artifacts WHERE lecture_id = ? AND id = ? AND deleted_at IS NULL",
            (lecture_key, artifact_key),
        ).fetchone()
        if row is None:
            raise ArtifactNotFoundError("Study artifact not found")
        if row["revision"] != expected_revision:
            raise ArtifactConflictError("Study artifact changed since it was retrieved")
        now = _now()
        snapshot = {**_row_fields(row), "id": row["id"], "lecture_id": row["lecture_id"],
                    "revision": row["revision"], "status": row["status"],
                    "created_at": row["created_at"], "updated_at": row["updated_at"]}
        connection.execute(
            "INSERT INTO study_artifact_versions (artifact_id, revision, snapshot_json, created_at) VALUES (?, ?, ?, ?)",
            (artifact_key, row["revision"], json.dumps(snapshot, ensure_ascii=False), now),
        )
        connection.execute(
            "UPDATE study_artifacts SET revision = revision + 1, status = 'unavailable', deleted_at = ?, updated_at = ? WHERE id = ?",
            (now, now, artifact_key),
        )


def list_artifact_versions(lecture_id: UUID, artifact_id: UUID) -> list[StudyArtifactVersion] | None:
    with get_connection() as connection:
        artifact = connection.execute(
            "SELECT * FROM study_artifacts WHERE lecture_id = ? AND id = ?",
            (str(lecture_id), str(artifact_id)),
        ).fetchone()
        if artifact is None:
            return None
        rows = connection.execute(
            "SELECT revision, snapshot_json, created_at FROM study_artifact_versions WHERE artifact_id = ? ORDER BY revision",
            (str(artifact_id),),
        ).fetchall()
        versions = [
            StudyArtifactVersion(revision=row["revision"], snapshot=_load_json(row["snapshot_json"]), created_at=row["created_at"])
            for row in rows
        ]
        if artifact["deleted_at"] is None:
            snapshot = {**_row_fields(artifact), "id": artifact["id"], "lecture_id": artifact["lecture_id"],
                        "revision": artifact["revision"], "status": artifact["status"],
                        "created_at": artifact["created_at"], "updated_at": artifact["updated_at"]}
            versions.append(StudyArtifactVersion(revision=artifact["revision"], snapshot=snapshot, created_at=artifact["updated_at"]))
        return versions


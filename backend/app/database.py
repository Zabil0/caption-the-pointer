import hashlib
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

DATABASE_PATH = Path(__file__).resolve().parents[1] / "data" / "caption_the_pointer.sqlite3"


def get_connection() -> sqlite3.Connection:
    """Open a SQLite connection, creating its parent directory when needed."""
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(DATABASE_PATH, timeout=5)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database() -> None:
    """Create the application tables when the API starts."""
    with get_connection() as connection:
        connection.execute(
            "CREATE TABLE IF NOT EXISTS app_metadata ("
            "key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        connection.execute(
            "INSERT OR IGNORE INTO app_metadata (key, value) VALUES ('schema_version', '2')"
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS lectures (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                subject TEXT NOT NULL,
                lecturer TEXT,
                slide_count INTEGER NOT NULL DEFAULT 0 CHECK (slide_count >= 0),
                duration REAL NOT NULL DEFAULT 0 CHECK (duration >= 0),
                status TEXT NOT NULL DEFAULT 'draft',
                created_at TEXT NOT NULL,
                pdf_path TEXT,
                pdf_sha256 TEXT
            )"""
        )
        lecture_columns = {row["name"] for row in connection.execute("PRAGMA table_info(lectures)")}
        if "pdf_sha256" not in lecture_columns:
            connection.execute("ALTER TABLE lectures ADD COLUMN pdf_sha256 TEXT")
        connection.execute(
            """CREATE TABLE IF NOT EXISTS pdf_objects (
                sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
                pdf_path TEXT NOT NULL,
                size_bytes INTEGER NOT NULL CHECK (size_bytes > 0)
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS lecture_pdf_revisions (
                lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,
                sha256 TEXT NOT NULL REFERENCES pdf_objects(sha256),
                uploaded_at TEXT NOT NULL,
                PRIMARY KEY (lecture_id, sha256)
            )"""
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS transcript_segments (
                id TEXT PRIMARY KEY,
                lecture_id TEXT NOT NULL REFERENCES lectures(id) ON DELETE CASCADE,
                recording_id TEXT NOT NULL,
                start_time REAL NOT NULL CHECK (start_time >= 0),
                end_time REAL NOT NULL CHECK (end_time > start_time),
                text TEXT NOT NULL CHECK (length(trim(text)) > 0),
                slide_id TEXT,
                original_text TEXT,
                UNIQUE (recording_id, start_time, end_time, text)
            )"""
        )
        transcript_columns = {row["name"] for row in connection.execute("PRAGMA table_info(transcript_segments)")}
        if "original_text" not in transcript_columns:
            connection.execute("ALTER TABLE transcript_segments ADD COLUMN original_text TEXT")
        connection.execute(
            "UPDATE transcript_segments SET original_text = text WHERE original_text IS NULL"
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS transcript_segments_by_recording "
            "ON transcript_segments (lecture_id, recording_id, start_time)"
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS study_artifacts (
                id TEXT PRIMARY KEY,
                schema_version INTEGER NOT NULL CHECK (schema_version = 1),
                revision INTEGER NOT NULL CHECK (revision >= 1),
                lecture_id TEXT NOT NULL REFERENCES lectures(id),
                artifact_type TEXT NOT NULL CHECK (artifact_type IN ('study_note', 'visual_explanation')),
                recording_id TEXT,
                title TEXT NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
                status TEXT NOT NULL CHECK (status IN ('draft', 'reviewed', 'unavailable')),
                pdf_sha256 TEXT NOT NULL CHECK (length(pdf_sha256) = 64),
                transcript_segment_ids_json TEXT NOT NULL,
                transcript_snapshots_json TEXT NOT NULL,
                slide_numbers_json TEXT NOT NULL,
                source_text_excerpts_json TEXT NOT NULL,
                content_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                deleted_at TEXT,
                FOREIGN KEY (lecture_id, pdf_sha256)
                    REFERENCES lecture_pdf_revisions (lecture_id, sha256)
            )"""
        )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS study_artifacts_by_lecture "
            "ON study_artifacts (lecture_id, updated_at DESC)"
        )
        connection.execute(
            """CREATE TABLE IF NOT EXISTS study_artifact_versions (
                artifact_id TEXT NOT NULL REFERENCES study_artifacts(id),
                revision INTEGER NOT NULL CHECK (revision >= 1),
                snapshot_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                PRIMARY KEY (artifact_id, revision)
            )"""
        )
        _backfill_current_pdf_revisions(connection)
        connection.execute(
            "UPDATE app_metadata SET value = '4' WHERE key = 'schema_version'"
        )


def _backfill_current_pdf_revisions(connection: sqlite3.Connection) -> None:
    rows = connection.execute(
        "SELECT id, pdf_path, pdf_sha256 FROM lectures WHERE pdf_path IS NOT NULL"
    ).fetchall()
    for row in rows:
        path = Path(row["pdf_path"])
        if not path.is_file():
            continue
        digest = hashlib.sha256()
        with path.open("rb") as source:
            for chunk in iter(lambda: source.read(1024 * 1024), b""):
                digest.update(chunk)
        sha256 = digest.hexdigest()
        connection.execute(
            "INSERT OR IGNORE INTO pdf_objects (sha256, pdf_path, size_bytes) VALUES (?, ?, ?)",
            (sha256, str(path.resolve()), path.stat().st_size),
        )
        connection.execute(
            "INSERT OR IGNORE INTO lecture_pdf_revisions (lecture_id, sha256, uploaded_at) VALUES (?, ?, ?)",
            (row["id"], sha256, datetime.now(timezone.utc).isoformat()),
        )
        connection.execute(
            "UPDATE lectures SET pdf_sha256 = ? WHERE id = ?",
            (sha256, row["id"]),
        )


def verify_database() -> bool:
    try:
        with get_connection() as connection:
            connection.execute("SELECT 1 FROM app_metadata LIMIT 1").fetchone()
        return True
    except sqlite3.Error:
        return False

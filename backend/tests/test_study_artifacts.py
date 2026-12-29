import sqlite3
from uuid import UUID, uuid4

from fastapi.testclient import TestClient

from app import database
from app.main import app
from app.routers import lectures as lecture_routes


def _create_source(client: TestClient, lecture_title: str = "Lecture") -> tuple[dict, str, str, str]:
    lecture = client.post(
        "/api/lectures", json={"title": lecture_title, "subject": "Neural Networks"}
    ).json()
    pdf_bytes = b"%PDF-1.7 study artifact fixture"
    uploaded = client.post(
        f"/api/lectures/{lecture['id']}/pdf",
        files={"file": ("slides.pdf", pdf_bytes, "application/pdf")},
    )
    assert uploaded.status_code == 200
    recording_id = str(uuid4())
    segment_id = str(uuid4())
    with database.get_connection() as connection:
        connection.execute(
            """INSERT INTO transcript_segments
               (id, lecture_id, recording_id, start_time, end_time, text, original_text)
               VALUES (?, ?, ?, 1.0, 2.0, 'Corrected transcript text.', 'Recognized transcript text.')""",
            (segment_id, lecture["id"], recording_id),
        )
    return lecture, uploaded.json()["pdfSha256"], recording_id, segment_id


def _artifact_payload(pdf_hash: str, recording_id: str, segment_id: str) -> dict:
    return {
        "schemaVersion": 1,
        "artifactType": "study_note",
        "title": "Reviewed source note",
        "recordingId": recording_id,
        "transcriptSegmentIds": [segment_id],
        "transcriptSnapshots": [{"segmentId": segment_id, "text": "Corrected transcript text."}],
        "pdfSha256": pdf_hash,
        "slideNumbers": [2],
        "sourceTextExcerpts": [
            {"sourceType": "transcript", "text": "Corrected transcript", "transcriptSegmentId": segment_id},
            {"sourceType": "pdf", "text": "A source label", "slideNumber": 2,
             "region": {"x": 0.1, "y": 0.2, "width": 0.4, "height": 0.3}},
        ],
        "content": {"body": "Manually prepared study note."},
        "status": "reviewed",
    }


def test_artifact_crud_persists_versions_and_delete_does_not_change_sources(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "artifacts.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        lecture, pdf_hash, recording_id, segment_id = _create_source(client)
        path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture["id"]))
        created = client.post(
            f"/api/lectures/{lecture['id']}/study-artifacts",
            json=_artifact_payload(pdf_hash, recording_id, segment_id),
        )
        assert created.status_code == 201
        artifact = created.json()
        assert artifact["schemaVersion"] == 1
        assert artifact["revision"] == 1
        assert artifact["sourceIntegrity"] == {"pdfRevision": "verified", "transcript": "verified"}
        assert client.get(f"/api/lectures/{lecture['id']}/study-artifacts").json()[0]["id"] == artifact["id"]

        replacement = client.post(
            f"/api/lectures/{lecture['id']}/pdf",
            files={"file": ("replacement.pdf", b"%PDF-1.7 replacement", "application/pdf")},
        )
        assert replacement.status_code == 200
        pinned = client.get(f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}").json()
        assert pinned["pdfSha256"] == pdf_hash
        assert pinned["sourceIntegrity"]["pdfRevision"] == "verified"

        updated = client.patch(
            f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}",
            json={"expectedRevision": 1, "title": "Renamed note", "content": {"body": "Updated."}},
        )
        assert updated.status_code == 200
        assert updated.json()["revision"] == 2
        assert updated.json()["title"] == "Renamed note"
        versions = client.get(
            f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}/versions"
        ).json()
        assert [version["revision"] for version in versions] == [1, 2]
        assert versions[0]["snapshot"]["title"] == "Reviewed source note"

        deleted = client.delete(
            f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}?expectedRevision=2"
        )
        assert deleted.status_code == 204
        assert client.get(f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}").status_code == 404
        assert len(client.get(
            f"/api/lectures/{lecture['id']}/study-artifacts/{artifact['id']}/versions"
        ).json()) == 2
        assert path and path.is_file()
        with database.get_connection() as connection:
            source = connection.execute(
                "SELECT text, original_text FROM transcript_segments WHERE id = ?", (segment_id,)
            ).fetchone()
        assert tuple(source) == ("Corrected transcript text.", "Recognized transcript text.")


def test_artifact_rejects_unrelated_or_unavailable_sources(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "artifacts.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        lecture, pdf_hash, recording_id, segment_id = _create_source(client)
        payload = _artifact_payload(pdf_hash, recording_id, segment_id)
        payload["recordingId"] = str(uuid4())
        mismatch = client.post(f"/api/lectures/{lecture['id']}/study-artifacts", json=payload)
        assert mismatch.status_code == 409

        payload = _artifact_payload("a" * 64, recording_id, segment_id)
        missing_pdf = client.post(f"/api/lectures/{lecture['id']}/study-artifacts", json=payload)
        assert missing_pdf.status_code == 409

        other = client.post(
            "/api/lectures", json={"title": "Other", "subject": "Other subject"}
        ).json()
        other_pdf = client.post(
            f"/api/lectures/{other['id']}/pdf",
            files={"file": ("other.pdf", b"%PDF-1.7 other lecture", "application/pdf")},
        ).json()
        wrong_lecture_payload = _artifact_payload(other_pdf["pdfSha256"], recording_id, segment_id)
        wrong_lecture_segment = client.post(
            f"/api/lectures/{other['id']}/study-artifacts",
            json=wrong_lecture_payload,
        )
        assert wrong_lecture_segment.status_code == 409


def test_missing_pdf_and_edited_or_deleted_transcript_are_reported(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "artifacts.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        lecture, pdf_hash, recording_id, segment_id = _create_source(client)
        payload = _artifact_payload(pdf_hash, recording_id, segment_id)
        created = client.post(f"/api/lectures/{lecture['id']}/study-artifacts", json=payload).json()
        artifact_url = f"/api/lectures/{lecture['id']}/study-artifacts/{created['id']}"

        changed = client.patch(
            f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript/{segment_id}",
            json={"text": "A corrected replacement."},
        )
        assert changed.status_code == 200
        after_edit = client.get(artifact_url).json()
        assert after_edit["sourceIntegrity"]["transcript"] == "changed"
        assert after_edit["status"] == "draft"
        assert after_edit["transcriptSnapshots"][0]["text"] == "Corrected transcript text."

        with database.get_connection() as connection:
            connection.execute("DELETE FROM transcript_segments WHERE id = ?", (segment_id,))
        after_delete = client.get(artifact_url).json()
        assert after_delete["sourceIntegrity"]["transcript"] == "missing"
        assert after_delete["status"] == "unavailable"

        pdf_path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture["id"]))
        assert pdf_path is not None
        pdf_path.unlink()
        after_pdf_loss = client.get(artifact_url).json()
        assert after_pdf_loss["sourceIntegrity"]["pdfRevision"] == "unavailable"
        assert after_pdf_loss["status"] == "unavailable"


def test_artifact_rejects_unsupported_versions_and_invalid_regions(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "artifacts.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        lecture, pdf_hash, recording_id, segment_id = _create_source(client)
        payload = _artifact_payload(pdf_hash, recording_id, segment_id)
        payload["schemaVersion"] = 2
        assert client.post(f"/api/lectures/{lecture['id']}/study-artifacts", json=payload).status_code == 422
        payload = _artifact_payload(pdf_hash, recording_id, segment_id)
        payload["sourceTextExcerpts"][1]["region"] = {"x": 0.8, "y": 0.2, "width": 0.4, "height": 0.3}
        assert client.post(f"/api/lectures/{lecture['id']}/study-artifacts", json=payload).status_code == 422


def test_artifact_migration_preserves_existing_lecture_and_transcript(tmp_path, monkeypatch):
    database_path = tmp_path / "legacy.sqlite3"
    lecture_id = "cd8f7e25-841b-4c54-9db0-1f24c0630002"
    segment_id = "cd8f7e25-841b-4c54-9db0-1f24c0630003"
    with sqlite3.connect(database_path) as connection:
        connection.execute("CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        connection.execute("INSERT INTO app_metadata VALUES ('schema_version', '3')")
        connection.execute(
            """CREATE TABLE lectures (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, lecturer TEXT,
                slide_count INTEGER NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, pdf_path TEXT,
                pdf_sha256 TEXT)"""
        )
        connection.execute(
            "INSERT INTO lectures (id, title, subject, created_at) VALUES (?, ?, ?, ?)",
            (lecture_id, "Preserved", "Systems", "2025-01-01T00:00:00+00:00"),
        )
        connection.execute(
            """CREATE TABLE transcript_segments (
                id TEXT PRIMARY KEY, lecture_id TEXT NOT NULL, recording_id TEXT NOT NULL,
                start_time REAL NOT NULL, end_time REAL NOT NULL, text TEXT NOT NULL, slide_id TEXT,
                original_text TEXT)"""
        )
        connection.execute(
            "INSERT INTO transcript_segments VALUES (?, ?, 'recording', 1, 2, 'Saved text', NULL, 'Original text')",
            (segment_id, lecture_id),
        )
    monkeypatch.setattr(database, "DATABASE_PATH", database_path)

    database.initialize_database()

    with sqlite3.connect(database_path) as connection:
        version = connection.execute("SELECT value FROM app_metadata WHERE key = 'schema_version'").fetchone()[0]
        lecture = connection.execute("SELECT title FROM lectures WHERE id = ?", (lecture_id,)).fetchone()[0]
        transcript = connection.execute("SELECT text, original_text FROM transcript_segments WHERE id = ?", (segment_id,)).fetchone()
        artifacts = connection.execute("SELECT COUNT(*) FROM study_artifacts").fetchone()[0]
    assert version == "4"
    assert lecture == "Preserved"
    assert transcript == ("Saved text", "Original text")
    assert artifacts == 0


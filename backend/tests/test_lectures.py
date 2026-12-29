import hashlib
import sqlite3
from uuid import UUID

from fastapi.testclient import TestClient

from app import database
from app.main import app
from app.routers import lectures as lecture_routes
from app.routers import transcripts as transcript_routes
from app.transcription.service import RecognizedSegment, TranscriptionUnavailable


def test_health_endpoint_initializes_and_checks_sqlite(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "health.sqlite3")
    with TestClient(app) as client:
        response = client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {
        "status": "ok",
        "database": "ok",
        "service": "caption-the-pointer-api",
    }
    assert (tmp_path / "health.sqlite3").is_file()


def test_lecture_crud_persists_to_sqlite(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")

    with TestClient(app) as client:
        created = client.post(
            "/api/lectures",
            json={"title": "  Limits  ", "subject": "Calculus", "lecturer": "Dr. Lee"},
        )
        assert created.status_code == 201
        lecture = created.json()
        assert lecture["title"] == "Limits"
        assert lecture["slideCount"] == 0
        assert lecture["pdfUrl"] is None

        lecture_id = lecture["id"]
        assert client.get(f"/api/lectures/{lecture_id}").json()["subject"] == "Calculus"
        assert client.get("/api/lectures").json()[0]["id"] == lecture_id

        updated = client.patch(
            f"/api/lectures/{lecture_id}", json={"slideCount": 3}
        )
        assert updated.status_code == 200
        assert updated.json()["slideCount"] == 3

    with TestClient(app) as client:
        assert client.get("/api/lectures").json()[0]["id"] == lecture_id


def test_create_rejects_blank_title(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    with TestClient(app) as client:
        response = client.post("/api/lectures", json={"title": "  ", "subject": "Math"})
    assert response.status_code == 422


def test_pdf_upload_validates_content_and_serves_saved_file(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")

    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Week 1", "subject": "Math"}
        ).json()
        lecture_id = lecture["id"]

        invalid = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("notes.pdf", b"not a PDF", "application/pdf")},
        )
        assert invalid.status_code == 415

        content = b"%PDF-1.7\nminimal test fixture"
        uploaded = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("slides.pdf", content, "application/octet-stream")},
        )
        assert uploaded.status_code == 200
        assert uploaded.json()["pdfUrl"] == f"/api/lectures/{lecture_id}/pdf"
        expected_hash = hashlib.sha256(content).hexdigest()
        assert uploaded.json()["pdfSha256"] == expected_hash

        saved = client.get(f"/api/lectures/{lecture_id}/pdf")
        assert saved.status_code == 200
        assert saved.content == content
        revision_info = client.get(f"/api/lectures/{lecture_id}/pdf/revisions/{expected_hash}/info")
        revision_file = client.get(f"/api/lectures/{lecture_id}/pdf/revisions/{expected_hash}")
        assert revision_info.json() == {"sha256": expected_hash, "sizeBytes": len(content)}
        assert revision_file.content == content

    with TestClient(app) as client:
        persisted = client.get(f"/api/lectures/{lecture_id}/pdf")
        assert persisted.status_code == 200
        assert persisted.content == content


def test_pdf_upload_rejects_oversized_file(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    monkeypatch.setattr(lecture_routes, "MAX_PDF_BYTES", 8)

    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Week 1", "subject": "Math"}
        ).json()
        response = client.post(
            f"/api/lectures/{lecture['id']}/pdf",
            files={"file": ("slides.pdf", b"%PDF-12345", "application/pdf")},
        )
    assert response.status_code == 413


def test_replacing_pdf_keeps_previous_file_and_serves_new_version(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")

    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Week 1", "subject": "Math"}
        ).json()
        lecture_id = lecture["id"]
        first = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("first.pdf", b"%PDF-1.7 first", "application/pdf")},
        )
        first_path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture_id))
        second = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("second.pdf", b"%PDF-1.7 second", "application/pdf")},
        )
        second_path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture_id))
        served = client.get(f"/api/lectures/{lecture_id}/pdf")
        old_revision = client.get(
            f"/api/lectures/{lecture_id}/pdf/revisions/{hashlib.sha256(b'%PDF-1.7 first').hexdigest()}"
        )

    assert first.status_code == 200
    assert second.status_code == 200
    assert first_path is not None and second_path is not None and first_path != second_path
    assert first_path.read_bytes() == b"%PDF-1.7 first"
    assert served.content == b"%PDF-1.7 second"
    assert old_revision.status_code == 200
    assert old_revision.content == b"%PDF-1.7 first"


def test_identical_pdf_uploads_reuse_the_same_content_addressed_file(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    content = b"%PDF-1.7 duplicate fixture"

    with TestClient(app) as client:
        first_lecture = client.post("/api/lectures", json={"title": "A", "subject": "Math"}).json()
        second_lecture = client.post("/api/lectures", json={"title": "B", "subject": "Math"}).json()
        first = client.post(f"/api/lectures/{first_lecture['id']}/pdf", files={"file": ("a.pdf", content, "application/pdf")})
        second = client.post(f"/api/lectures/{second_lecture['id']}/pdf", files={"file": ("b.pdf", content, "application/pdf")})
        first_path = lecture_routes.lecture_repository.get_pdf_path(UUID(first_lecture["id"]))
        second_path = lecture_routes.lecture_repository.get_pdf_path(UUID(second_lecture["id"]))

    assert first.status_code == second.status_code == 200
    assert first.json()["pdfSha256"] == second.json()["pdfSha256"] == hashlib.sha256(content).hexdigest()
    assert first_path == second_path
    assert len(list((tmp_path / "uploads").glob("*.pdf"))) == 1


def test_revision_route_rejects_missing_or_modified_pdf_bytes(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        lecture = client.post("/api/lectures", json={"title": "Integrity", "subject": "Math"}).json()
        content = b"%PDF-1.7 integrity"
        uploaded = client.post(f"/api/lectures/{lecture['id']}/pdf", files={"file": ("a.pdf", content, "application/pdf")}).json()
        revision_url = f"/api/lectures/{lecture['id']}/pdf/revisions/{uploaded['pdfSha256']}"
        path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture["id"]))
        assert client.get(revision_url).content == content
        assert path is not None
        path.write_bytes(b"%PDF-1.7 modified after upload")
        unavailable = client.get(revision_url)

    assert unavailable.status_code == 404
    assert "integrity check" in unavailable.json()["detail"]


def test_startup_migration_hashes_existing_current_pdf_without_deleting_it(tmp_path, monkeypatch):
    database_path = tmp_path / "legacy.sqlite3"
    pdf_path = tmp_path / "older-name.pdf"
    pdf_bytes = b"%PDF-1.4 legacy fixture"
    pdf_path.write_bytes(pdf_bytes)
    lecture_id = "cd8f7e25-841b-4c54-9db0-1f24c0630001"
    with sqlite3.connect(database_path) as connection:
        connection.execute(
            """CREATE TABLE lectures (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, lecturer TEXT,
                slide_count INTEGER NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, pdf_path TEXT)"""
        )
        connection.execute(
            "INSERT INTO lectures (id, title, subject, created_at, pdf_path) VALUES (?, ?, ?, ?, ?)",
            (lecture_id, "Legacy", "Math", "2025-01-01T00:00:00+00:00", str(pdf_path)),
        )
    monkeypatch.setattr(database, "DATABASE_PATH", database_path)

    database.initialize_database()

    expected_hash = hashlib.sha256(pdf_bytes).hexdigest()
    with sqlite3.connect(database_path) as connection:
        row = connection.execute("SELECT pdf_sha256 FROM lectures WHERE id = ?", (lecture_id,)).fetchone()
        revision = connection.execute(
            "SELECT sha256 FROM lecture_pdf_revisions WHERE lecture_id = ?", (lecture_id,)
        ).fetchone()
    assert row == (expected_hash,)
    assert revision == (expected_hash,)
    assert pdf_path.read_bytes() == pdf_bytes


def test_transcript_text_migration_preserves_existing_segment_and_seeds_original_text(tmp_path, monkeypatch):
    database_path = tmp_path / "legacy-transcript.sqlite3"
    lecture_id = "cd8f7e25-841b-4c54-9db0-1f24c0630002"
    segment_id = "cd8f7e25-841b-4c54-9db0-1f24c0630003"
    recording_id = "cd8f7e25-841b-4c54-9db0-1f24c0630004"
    with sqlite3.connect(database_path) as connection:
        connection.execute(
            """CREATE TABLE lectures (
                id TEXT PRIMARY KEY, title TEXT NOT NULL, subject TEXT NOT NULL, lecturer TEXT,
                slide_count INTEGER NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, pdf_path TEXT)"""
        )
        connection.execute(
            "INSERT INTO lectures (id, title, subject, created_at) VALUES (?, ?, ?, ?)",
            (lecture_id, "Legacy transcript", "Speech", "2025-01-01T00:00:00+00:00"),
        )
        connection.execute(
            """CREATE TABLE transcript_segments (
                id TEXT PRIMARY KEY, lecture_id TEXT NOT NULL, recording_id TEXT NOT NULL,
                start_time REAL NOT NULL, end_time REAL NOT NULL, text TEXT NOT NULL, slide_id TEXT)"""
        )
        connection.execute(
            """INSERT INTO transcript_segments VALUES (?, ?, ?, ?, ?, ?, NULL)""",
            (segment_id, lecture_id, recording_id, 1.25, 2.0, "Original words."),
        )
    monkeypatch.setattr(database, "DATABASE_PATH", database_path)

    database.initialize_database()

    with sqlite3.connect(database_path) as connection:
        row = connection.execute(
            "SELECT id, start_time, end_time, text, original_text FROM transcript_segments WHERE id = ?",
            (segment_id,),
        ).fetchone()
    assert row == (segment_id, 1.25, 2.0, "Original words.", "Original words.")


def test_failed_pdf_replacement_keeps_existing_pdf_and_removes_uncommitted_file(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")

    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Week 1", "subject": "Math"}
        ).json()
        lecture_id = lecture["id"]
        original = b"%PDF-1.7 original"
        uploaded = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("first.pdf", original, "application/pdf")},
        )
        original_path = lecture_routes.lecture_repository.get_pdf_path(UUID(lecture_id))
        monkeypatch.setattr(lecture_routes.lecture_repository, "save_pdf", lambda *_: None)
        rejected = client.post(
            f"/api/lectures/{lecture_id}/pdf",
            files={"file": ("replacement.pdf", b"%PDF-1.7 replacement", "application/pdf")},
        )
        served = client.get(f"/api/lectures/{lecture_id}/pdf")

    assert uploaded.status_code == 200
    assert rejected.status_code == 404
    assert original_path is not None and original_path.read_bytes() == original
    assert served.content == original
    assert list((tmp_path / "uploads").iterdir()) == [original_path]


def test_transcription_uses_mocked_local_provider_and_persists_timestamped_segments(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")

    class MockTranscriber:
        received_audio = b""

        def transcribe(self, audio_path):
            self.received_audio = audio_path.read_bytes()
            return [
                RecognizedSegment(2.1, 2.4, "Second segment."),
                RecognizedSegment(0.42, 1.81, "The first example uses a limit."),
            ]

    provider = MockTranscriber()
    app.dependency_overrides[transcript_routes.get_transcriber] = lambda: provider
    try:
        with TestClient(app) as client:
            lecture = client.post(
                "/api/lectures", json={"title": "Limits", "subject": "Math"}
            ).json()
            recording_id = "35770a13-8b09-4a82-bb99-124b4a1cd5f5"
            response = client.post(
                f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript",
                data={"durationMs": "3000.5"},
                files={"audio": ("recording.webm", b"mock audio bytes", "audio/webm")},
            )

            assert response.status_code == 200
            assert provider.received_audio == b"mock audio bytes"
            assert list((tmp_path / "transcription-temp").iterdir()) == []
            assert [segment["text"] for segment in response.json()] == [
                "The first example uses a limit.",
                "Second segment.",
            ]
            assert response.json()[0] == {
                "id": response.json()[0]["id"],
                "lectureId": lecture["id"],
                "recordingId": recording_id,
                "startTime": 0.42,
                "endTime": 1.81,
                "text": "The first example uses a limit.",
                "originalText": "The first example uses a limit.",
                "slideId": None,
            }
            persisted = client.get(
                f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript"
            )
            assert persisted.json() == response.json()
            segment = persisted.json()[0]
            corrected = client.patch(
                f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript/{segment['id']}",
                json={"text": "The first example uses a sigmoid."},
            )
            assert corrected.status_code == 200
            assert corrected.json() == {
                **segment,
                "text": "The first example uses a sigmoid.",
            }
            reopened = client.get(
                f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript"
            )
            assert reopened.json()[0] == corrected.json()
            assert reopened.json()[0]["startTime"] == 0.42
            assert reopened.json()[0]["endTime"] == 1.81
            assert reopened.json()[0]["originalText"] == "The first example uses a limit."
    finally:
        app.dependency_overrides.pop(transcript_routes.get_transcriber, None)


def test_transcription_validates_audio_and_duration(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")
    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Audio", "subject": "Speech"}
        ).json()
        url = f"/api/lectures/{lecture['id']}/recordings/35770a13-8b09-4a82-bb99-124b4a1cd5f5/transcript"
        empty = client.post(
            url,
            data={"durationMs": "1000"},
            files={"audio": ("recording.webm", b"", "audio/webm")},
        )
        unsupported = client.post(
            url,
            data={"durationMs": "1000"},
            files={"audio": ("recording.txt", b"not audio", "text/plain")},
        )
        invalid_duration = client.post(
            url,
            data={"durationMs": "0"},
            files={"audio": ("recording.webm", b"audio", "audio/webm")},
        )
        too_long = client.post(
            url,
            data={"durationMs": str(transcript_routes.MAX_RECORDING_MS + 1)},
            files={"audio": ("recording.webm", b"audio", "audio/webm")},
        )

    assert empty.status_code == 422
    assert unsupported.status_code == 415
    assert invalid_duration.status_code == 422
    assert too_long.status_code == 422


def test_transcription_rejects_audio_above_configured_limit(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")
    monkeypatch.setattr(transcript_routes, "MAX_AUDIO_BYTES", 4)

    with TestClient(app) as client:
        lecture = client.post(
            "/api/lectures", json={"title": "Large audio", "subject": "Speech"}
        ).json()
        response = client.post(
            f"/api/lectures/{lecture['id']}/recordings/35770a13-8b09-4a82-bb99-124b4a1cd5f5/transcript",
            data={"durationMs": "1000"},
            files={"audio": ("recording.webm", b"12345", "audio/webm")},
        )

    assert response.status_code == 413
    assert list((tmp_path / "transcription-temp").iterdir()) == []


def test_bad_transcription_timestamps_are_rejected_without_saving(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")

    class BadClockTranscriber:
        def transcribe(self, _audio_path):
            return [RecognizedSegment(0.4, 9.0, "Outside the recording.")]

    app.dependency_overrides[transcript_routes.get_transcriber] = lambda: BadClockTranscriber()
    try:
        with TestClient(app) as client:
            lecture = client.post(
                "/api/lectures", json={"title": "Timing", "subject": "Speech"}
            ).json()
            recording_id = "35770a13-8b09-4a82-bb99-124b4a1cd5f5"
            url = f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript"
            response = client.post(
                url,
                data={"durationMs": "3000"},
                files={"audio": ("recording.webm", b"audio", "audio/webm")},
            )
            persisted = client.get(url)
    finally:
        app.dependency_overrides.pop(transcript_routes.get_transcriber, None)

    assert response.status_code == 502
    assert persisted.json() == []


def test_failed_retry_keeps_existing_segments_and_silence_returns_empty(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")

    class SequenceTranscriber:
        fail = False

        def transcribe(self, _audio_path):
            if self.fail:
                raise RuntimeError("mock decoder failure")
            return [RecognizedSegment(0.5, 1.2, "Saved speech.")]

    provider = SequenceTranscriber()
    app.dependency_overrides[transcript_routes.get_transcriber] = lambda: provider
    try:
        with TestClient(app) as client:
            lecture = client.post(
                "/api/lectures", json={"title": "Retry", "subject": "Speech"}
            ).json()
            recording_id = "35770a13-8b09-4a82-bb99-124b4a1cd5f5"
            url = f"/api/lectures/{lecture['id']}/recordings/{recording_id}/transcript"
            form = {
                "data": {"durationMs": "3000"},
                "files": {"audio": ("recording.webm", b"audio", "audio/webm")},
            }
            first = client.post(url, **form)
            provider.fail = True
            failed_retry = client.post(url, **form)
            persisted_after_failure = client.get(url)
            provider.fail = False
            provider.transcribe = lambda _audio_path: []
            silence = client.post(url, **form)

    finally:
        app.dependency_overrides.pop(transcript_routes.get_transcriber, None)

    assert first.status_code == 200
    assert failed_retry.status_code == 502
    assert failed_retry.json()["detail"] == "mock decoder failure"
    assert persisted_after_failure.json() == first.json()
    assert silence.status_code == 200
    assert silence.json() == []


def test_missing_local_model_returns_a_clear_service_error(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")

    class MissingModel:
        def transcribe(self, _audio_path):
            raise TranscriptionUnavailable("Download the local model before retrying.")

    app.dependency_overrides[transcript_routes.get_transcriber] = lambda: MissingModel()
    try:
        with TestClient(app) as client:
            lecture = client.post(
                "/api/lectures", json={"title": "Offline", "subject": "Speech"}
            ).json()
            response = client.post(
                f"/api/lectures/{lecture['id']}/recordings/35770a13-8b09-4a82-bb99-124b4a1cd5f5/transcript",
                data={"durationMs": "3000"},
                files={"audio": ("recording.webm", b"audio", "audio/webm")},
            )
    finally:
        app.dependency_overrides.pop(transcript_routes.get_transcriber, None)

    assert response.status_code == 503
    assert response.json()["detail"] == "Download the local model before retrying."


def test_transcription_validates_against_encoded_audio_duration_when_provided(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "lectures.sqlite3")
    monkeypatch.setattr(transcript_routes, "TEMP_DIRECTORY", tmp_path / "transcription-temp")

    class MockTranscriber:
        def transcribe(self, _audio_path):
            return [RecognizedSegment(7.7, 8.4, "Audio tail.")]

    app.dependency_overrides[transcript_routes.get_transcriber] = lambda: MockTranscriber()
    try:
        with TestClient(app) as client:
            lecture = client.post("/api/lectures", json={"title": "Timing", "subject": "Speech"}).json()
            response = client.post(
                f"/api/lectures/{lecture['id']}/recordings/35770a13-8b09-4a82-bb99-124b4a1cd5f5/transcript",
                data={"durationMs": "8000", "audioDurationMs": "8500"},
                files={"audio": ("recording.webm", b"audio", "audio/webm")},
            )
    finally:
        app.dependency_overrides.pop(transcript_routes.get_transcriber, None)

    assert response.status_code == 200
    assert response.json()[0]["endTime"] == 8.4

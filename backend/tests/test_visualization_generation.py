import base64
import io
import json
import struct
import urllib.error
import zlib
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient

from app import database
from app.main import app
from app.routers import lectures as lecture_routes
from app import visualization_generation as generation


def source_fixture(client):
    lecture = client.post("/api/lectures", json={"title": "Lecture", "subject": "Math"}).json()
    pdf = client.post(f"/api/lectures/{lecture['id']}/pdf",
                      files={"file": ("slides.pdf", b"%PDF-1.7 fixture", "application/pdf")}).json()
    recording = str(uuid4())
    ids = [str(uuid4()) for _ in range(4)]
    with database.get_connection() as connection:
        for index, segment_id in enumerate(ids):
            connection.execute(
                """INSERT INTO transcript_segments
                   (id, lecture_id, recording_id, start_time, end_time, text, original_text)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (segment_id, lecture["id"], recording, index + 1, index + 2,
                 f"Corrected {index}", f"Original {index}"),
            )
    payload = {
        "selectedSegmentId": ids[1], "pdfSha256": pdf["pdfSha256"], "consent": True,
        "sources": [{"segmentId": ids[1], "text": "Corrected 1"}],
        "slideNumber": None, "slidePng": None,
    }
    return f"/api/lectures/{lecture['id']}/recordings/{recording}/visualization-draft", payload, ids


def draft_for(segment_id):
    evidence = {"source": "transcript", "segment_id": segment_id, "slide_number": 0, "basis": "direct"}
    return generation.Flowchart.model_validate({
        "title": "Example", "central_idea": "A source explanation",
        "nodes": [{"id": "n1", "label": "Input", "description": "", "evidence": [evidence]},
                  {"id": "n2", "label": "Output", "description": "", "evidence": [evidence]}],
        "connections": [{"source": "n1", "target": "n2", "label": "feeds", "evidence": [evidence]}],
        "uncertainty": [],
    })


def test_generation_is_opt_in_bounded_and_never_saved(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "test.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    calls = []

    def fake_provider(sources, slide, image, pdf_hash, selected, visual_type):
        calls.append((sources, slide, image, pdf_hash, selected))
        return draft_for(str(selected))

    monkeypatch.setattr("app.routers.visualization_generation.call_provider", fake_provider)
    with TestClient(app) as client:
        url, payload, ids = source_fixture(client)
        assert client.post(url, json={**payload, "consent": False}).status_code == 400
        assert client.post(url, json={**payload, "pdfSha256": "a" * 64}).status_code == 409
        assert client.post(url, json={**payload, "slideNumber": 1, "slidePng": "bad"}).status_code == 422
        assert client.post(url, json={**payload, "sources": [{"segmentId": ids[1], "text": "Old"}]}).status_code == 409
        distant = [*payload["sources"], {"segmentId": ids[3], "text": "Corrected 3"}]
        assert client.post(url, json={**payload, "sources": distant}).status_code == 422
        assert not calls
        adjacent = [{"segmentId": ids[i], "text": f"Corrected {i}"} for i in range(3)]
        result = client.post(url, json={**payload, "sources": adjacent})
        assert result.status_code == 200
        assert result.json()["context"] == "transcript-only"
        assert [item["segmentId"] for item in calls[0][0]] == ids[:3]
        assert client.get(url.split("/recordings")[0] + "/study-artifacts").json() == []
        lecture_url = url.split("/recordings")[0]
        artifact = {
            "schemaVersion": 1, "artifactType": "visual_explanation", "title": "Example",
            "recordingId": url.split("/recordings/")[1].split("/")[0],
            "transcriptSegmentIds": [ids[1]],
            "transcriptSnapshots": [{"segmentId": ids[1], "text": "Corrected 1"}],
            "pdfSha256": payload["pdfSha256"], "slideNumbers": [],
            "sourceTextExcerpts": [{"sourceType": "transcript", "text": "Corrected 1", "transcriptSegmentId": ids[1]}],
            "content": {"visualType": "flowchart", "nodes": [{"id": "n1", "label": "Input"}],
                        "connections": [], "aiGeneration": {"model": generation.MODEL,
                        "context": "transcript-only", "originalDraft": result.json()["draft"]}},
            "status": "draft",
        }
        saved = client.post(lecture_url + "/study-artifacts", json=artifact)
        assert saved.status_code == 201
        item = saved.json()
        assert item["status"] == "draft" and item["content"]["aiGeneration"]["model"] == generation.MODEL
        edited = {**item["content"], "nodes": [{"id": "n1", "label": "Edited input"}]}
        updated = client.patch(lecture_url + "/study-artifacts/" + item["id"],
                               json={"expectedRevision": 1, "content": edited, "status": "draft"})
        assert updated.status_code == 200 and updated.json()["revision"] == 2
        assert updated.json()["content"]["aiGeneration"]["originalDraft"]["nodes"][0]["label"] == "Input"


def test_missing_key_and_invalid_model_output(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    with pytest.raises(generation.GenerationError) as error:
        generation.call_provider([], None, None, "a" * 64, uuid4())
    assert error.value.status == 503
    draft = draft_for("segment")
    draft.connections[0].target = "missing"
    with pytest.raises(generation.GenerationError):
        generation.validate_flowchart(draft, {"segment"}, None)
    draft = draft_for("segment")
    draft.nodes *= 6
    with pytest.raises(generation.GenerationError):
        generation.validate_flowchart(draft, {"segment"}, None)
    with pytest.raises(generation.GenerationError):
        generation.validate_flowchart(draft_for("other"), {"segment"}, None)


@pytest.mark.parametrize("code, expected", [(429, 429), (401, 503), (404, 503), (400, 502), (500, 502)])
def test_provider_errors_do_not_expose_secrets(monkeypatch, code, expected):
    monkeypatch.setenv("GEMINI_API_KEY", "test-secret")

    def fail(*args, **kwargs):
        raise urllib.error.HTTPError("https://generativelanguage.googleapis.com", code, "sensitive", {}, None)

    monkeypatch.setattr(generation.urllib.request, "urlopen", fail)
    with pytest.raises(generation.GenerationError) as error:
        generation.call_provider([], None, None, "a" * 64, uuid4())
    assert error.value.status == expected
    assert "sensitive" not in error.value.message


def plot_for(segment_id):
    return {"title": "Linear function", "central_idea": "A defined function",
            "plot": {"name": "Linear", "expression": "y = x", "operation": "linear",
                     "a": 1, "b": 0, "x_min": -1, "x_max": 1, "y_min": -1, "y_max": 1,
                     "x_label": "x", "y_label": "y",
                     "evidence": [{"source": "transcript", "segment_id": segment_id,
                                   "slide_number": 0, "basis": "direct"}]}, "uncertainty": []}


def formula_for(segment_id):
    return {"title": "MSE", "central_idea": "Average squared prediction error",
            "formula": {"name": "Mean squared error", "expression": "MSE = (1/n) Σ (yᵢ − ŷᵢ)²",
                        "explanation": "Average squared difference between observed and predicted values.",
                        "symbols": [{"symbol": "n", "meaning": "Number of observations"}],
                        "basis": "background", "evidence": [{"source": "transcript",
                            "segment_id": segment_id, "slide_number": 0, "basis": "direct"}]},
            "uncertainty": []}


@pytest.mark.parametrize("kind", ["flowchart", "concept_map", "function_plot", "formula_explanation"])
def test_gemini_wire_format_and_draft(monkeypatch, kind):
    monkeypatch.setenv("GEMINI_API_KEY", "test-secret")
    segment_id = uuid4()
    captured = []
    draft = (formula_for(str(segment_id)) if kind == "formula_explanation" else
             plot_for(str(segment_id)) if kind == "function_plot" else draft_for(str(segment_id)).model_dump())

    def respond(request, timeout):
        captured.append((request, json.loads(request.data), timeout))
        result = {"candidates": [{"finishReason": "STOP", "content": {"parts": [
            {"thought": True, "text": "ignored"}, {"text": json.dumps(draft)},
        ]}}]}
        return io.BytesIO(json.dumps(result).encode())

    monkeypatch.setattr(generation.urllib.request, "urlopen", respond)
    result = generation.call_provider([{"segmentId": str(segment_id), "text": "Input"}],
                                      2, "data:image/png;base64,YWJj", "a" * 64, segment_id, kind)
    request, body, timeout = captured[0]
    assert result.title and timeout == 60
    assert request.full_url.endswith(f"/models/{generation.MODEL}:generateContent")
    assert request.get_header("X-goog-api-key") == "test-secret"
    assert body["store"] is False
    schema = body["generationConfig"]["responseJsonSchema"]
    assert schema["type"] == "object" and "title" in schema["properties"]
    assert set(schema["required"]) <= set(schema["properties"])
    assert body["contents"][0]["parts"][1]["inlineData"] == {"mimeType": "image/png", "data": "YWJj"}
    assert "test-secret" not in json.dumps(body)


def test_plot_rejects_missing_unsafe_and_unrelated_evidence(monkeypatch):
    from app.visualization_types import PlotDraft
    segment = uuid4()
    good = plot_for(str(segment))
    for patch in ({"operation": "__import__"}, {"a": float("inf")}, {"x_max": 1000},
                  {"x_min": 1, "x_max": 1}, {"operation": "exp", "a": 100}):
        with pytest.raises(ValueError):
            PlotDraft.model_validate({**good, "plot": {**good["plot"], **patch}})
    monkeypatch.setenv("GEMINI_API_KEY", "test-secret")

    def respond(draft):
        return io.BytesIO(json.dumps({"candidates": [
            {"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(draft)}]}}
        ]}).encode())

    for draft, status in (({**good, "plot": None}, 422), (plot_for("unrelated"), 502)):
        monkeypatch.setattr(generation.urllib.request, "urlopen", lambda *a, **k: respond(draft))
        with pytest.raises(generation.GenerationError) as error:
            generation.call_provider([{"segmentId": str(segment)}], None, None, "a" * 64, segment, "function_plot")
        assert error.value.status == status


def test_plot_artifact_persists_and_rejects_unrelated_evidence(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "test.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        url, source, ids = source_fixture(client)
        lecture_url = url.split("/recordings")[0]
        recording_id = url.split("/recordings/")[1].split("/")[0]
        plot = plot_for(ids[1])["plot"]
        artifact = {
            "schemaVersion": 1, "artifactType": "visual_explanation", "title": "Linear",
            "recordingId": recording_id, "transcriptSegmentIds": [ids[1]],
            "transcriptSnapshots": [{"segmentId": ids[1], "text": "Corrected 1"}],
            "pdfSha256": source["pdfSha256"], "slideNumbers": [],
            "sourceTextExcerpts": [{"sourceType": "transcript", "text": "Corrected 1", "transcriptSegmentId": ids[1]}],
            "content": {"visualType": "function_plot", "plot": plot, "nodes": [], "connections": []},
            "status": "draft",
        }
        bad = {**plot, "evidence": [{**plot["evidence"][0], "segment_id": ids[0]}]}
        assert client.post(lecture_url + "/study-artifacts", json={
            **artifact, "content": {**artifact["content"], "plot": bad},
        }).status_code == 422
        unsafe = {**plot, "expression": "__import__('os')"}
        assert client.post(lecture_url + "/study-artifacts", json={
            **artifact, "content": {**artifact["content"], "plot": unsafe},
        }).status_code == 422
        saved = client.post(lecture_url + "/study-artifacts", json=artifact)
        assert saved.status_code == 201
        fetched = client.get(lecture_url + "/study-artifacts/" + saved.json()["id"])
        assert fetched.status_code == 200 and fetched.json()["content"]["plot"] == plot

def test_image_validation():
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    raw = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0))
           + chunk(b"IDAT", zlib.compress(b"\x00\xff\x00\x00\xff")) + chunk(b"IEND", b""))
    png = base64.b64encode(raw).decode()
    assert generation.validate_image(png, 1).startswith("data:image/png;base64,")
    assert generation.validate_image(None, None) is None
    with pytest.raises(generation.GenerationError):
        generation.validate_image(png, None)
    with pytest.raises(generation.GenerationError):
        generation.validate_image("not-base64", 1)


def test_formula_rejects_unrelated_evidence_and_missing_formula(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "test-secret")
    segment = uuid4()
    good = formula_for(str(segment))
    for draft, status in (({**good, "formula": None}, 422), (formula_for("unrelated"), 502)):
        response = {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(draft)}]}}]}
        monkeypatch.setattr(generation.urllib.request, "urlopen", lambda *a, **k: io.BytesIO(json.dumps(response).encode()))
        with pytest.raises(generation.GenerationError) as error:
            generation.call_provider([{"segmentId": str(segment)}], None, None, "a" * 64, segment, "formula_explanation")
        assert error.value.status == status


def test_formula_artifact_persists_with_provenance(tmp_path, monkeypatch):
    monkeypatch.setattr(database, "DATABASE_PATH", tmp_path / "test.sqlite3")
    monkeypatch.setattr(lecture_routes, "UPLOAD_DIRECTORY", tmp_path / "uploads")
    with TestClient(app) as client:
        url, source, ids = source_fixture(client)
        lecture_url = url.split("/recordings")[0]
        recording_id = url.split("/recordings/")[1].split("/")[0]
        formula = formula_for(ids[1])["formula"]
        artifact = {
            "schemaVersion": 1, "artifactType": "visual_explanation", "title": "MSE",
            "recordingId": recording_id, "transcriptSegmentIds": [ids[1]],
            "transcriptSnapshots": [{"segmentId": ids[1], "text": "Corrected 1"}],
            "pdfSha256": source["pdfSha256"], "slideNumbers": [],
            "content": {"visualType": "formula_explanation", "formula": formula, "nodes": [], "connections": []},
            "status": "draft",
        }
        bad = {**formula, "evidence": [{**formula["evidence"][0], "segment_id": ids[0]}]}
        assert client.post(lecture_url + "/study-artifacts", json={
            **artifact, "content": {**artifact["content"], "formula": bad},
        }).status_code == 422
        saved = client.post(lecture_url + "/study-artifacts", json=artifact)
        assert saved.status_code == 201
        fetched = client.get(lecture_url + "/study-artifacts/" + saved.json()["id"])
        assert fetched.json()["content"]["formula"] == formula


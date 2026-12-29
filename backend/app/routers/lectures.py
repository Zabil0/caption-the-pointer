import hashlib
import os
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse

from app.repositories import lectures as lecture_repository
from app.schemas.contracts import Lecture, LectureCreate, LectureUpdate, PdfRevisionInfo

router = APIRouter(prefix="/lectures", tags=["lectures"])
MAX_PDF_BYTES = 50 * 1024 * 1024
UPLOAD_DIRECTORY = Path(__file__).resolve().parents[2] / "data" / "uploads"
PDF_SIGNATURE = b"%PDF-"


@router.post("", response_model=Lecture, status_code=status.HTTP_201_CREATED)
def create_lecture(payload: LectureCreate) -> Lecture:
    return lecture_repository.create_lecture(payload)


@router.get("", response_model=list[Lecture])
def list_lectures() -> list[Lecture]:
    return lecture_repository.list_lectures()


@router.get("/{lecture_id}", response_model=Lecture)
def get_lecture(lecture_id: UUID) -> Lecture:
    lecture = lecture_repository.get_lecture(lecture_id)
    if lecture is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return lecture


@router.patch("/{lecture_id}", response_model=Lecture)
def patch_lecture(lecture_id: UUID, payload: LectureUpdate) -> Lecture:
    lecture = lecture_repository.update_lecture(lecture_id, payload)
    if lecture is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    return lecture


@router.post("/{lecture_id}/pdf", response_model=Lecture)
async def upload_pdf(lecture_id: UUID, file: UploadFile = File(...)) -> Lecture:
    if lecture_repository.get_lecture(lecture_id) is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    if Path(file.filename or "").suffix.lower() != ".pdf":
        raise HTTPException(status_code=415, detail="Choose a PDF file")
    if file.content_type not in {"application/pdf", "application/octet-stream", None}:
        raise HTTPException(status_code=415, detail="The uploaded file must be a PDF")

    UPLOAD_DIRECTORY.mkdir(parents=True, exist_ok=True)
    file_descriptor, temporary_name = tempfile.mkstemp(
        prefix="upload-", suffix=".tmp", dir=UPLOAD_DIRECTORY
    )
    temporary_path = Path(temporary_name)
    total_bytes = 0
    header = b""
    digest = hashlib.sha256()
    saved = False
    created_revision_file = False
    final_path: Path | None = None

    try:
        with os.fdopen(file_descriptor, "wb") as destination:
            while chunk := await file.read(1024 * 1024):
                total_bytes += len(chunk)
                if total_bytes > MAX_PDF_BYTES:
                    raise HTTPException(status_code=413, detail="PDFs must be 50 MB or smaller")
                if len(header) < len(PDF_SIGNATURE):
                    header += chunk[: len(PDF_SIGNATURE) - len(header)]
                digest.update(chunk)
                destination.write(chunk)

        if total_bytes == 0 or not header.startswith(PDF_SIGNATURE):
            raise HTTPException(status_code=415, detail="The file content is not a valid PDF")

        sha256 = digest.hexdigest()
        existing_path = lecture_repository.get_pdf_object_path(sha256)
        if existing_path and existing_path.is_file() and _file_sha256(existing_path) == sha256:
            final_path = existing_path
        else:
            candidate_path = UPLOAD_DIRECTORY / f"{sha256}.pdf"
            if candidate_path.exists() and _file_sha256(candidate_path) != sha256:
                candidate_path = UPLOAD_DIRECTORY / f"{sha256}-{uuid4().hex}.pdf"
            if candidate_path.exists():
                final_path = candidate_path
                temporary_path.unlink(missing_ok=True)
            else:
                os.replace(temporary_path, candidate_path)
                final_path = candidate_path
                created_revision_file = True
        lecture = lecture_repository.save_pdf(lecture_id, final_path, sha256, total_bytes)
        if lecture is None:
            raise HTTPException(status_code=404, detail="Lecture not found")
        saved = True
        return lecture
    finally:
        temporary_path.unlink(missing_ok=True)
        if not saved and created_revision_file and final_path:
            final_path.unlink(missing_ok=True)
        await file.close()


@router.get("/{lecture_id}/pdf")
def get_pdf(lecture_id: UUID) -> FileResponse:
    lecture = lecture_repository.get_lecture(lecture_id)
    if lecture is None:
        raise HTTPException(status_code=404, detail="Lecture not found")
    if not lecture.pdf_sha256:
        raise HTTPException(status_code=404, detail="Presentation PDF revision is unavailable")
    pdf_path = _verified_revision(lecture_id, lecture.pdf_sha256)
    return FileResponse(pdf_path, media_type="application/pdf", filename="presentation.pdf")


@router.get("/{lecture_id}/pdf/revisions/{sha256}/info", response_model=PdfRevisionInfo)
def get_pdf_revision_info(lecture_id: UUID, sha256: str) -> PdfRevisionInfo:
    revision = _verified_revision(lecture_id, sha256)
    return PdfRevisionInfo(sha256=sha256, size_bytes=revision.stat().st_size)


@router.get("/{lecture_id}/pdf/revisions/{sha256}")
def get_pdf_revision(lecture_id: UUID, sha256: str) -> FileResponse:
    revision = _verified_revision(lecture_id, sha256)
    return FileResponse(revision, media_type="application/pdf", filename="presentation.pdf")


def _verified_revision(lecture_id: UUID, sha256: str) -> Path:
    if len(sha256) != 64 or any(character not in "0123456789abcdef" for character in sha256):
        raise HTTPException(status_code=422, detail="PDF revision hash is invalid")
    revision = lecture_repository.get_pdf_revision(lecture_id, sha256)
    if revision is None:
        raise HTTPException(status_code=404, detail="The original PDF revision is unavailable")
    path, _ = revision
    if not path.is_file() or _file_sha256(path) != sha256:
        raise HTTPException(status_code=404, detail="The original PDF revision is missing or failed its integrity check")
    return path


def _file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

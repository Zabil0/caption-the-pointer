from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response, status

from app.repositories import lectures as lecture_repository
from app.repositories import study_artifacts as artifact_repository
from app.schemas.study_artifacts import (
    StudyArtifact,
    StudyArtifactCreate,
    StudyArtifactFields,
    StudyArtifactUpdate,
    StudyArtifactVersion,
)

router = APIRouter(prefix="/lectures", tags=["study-artifacts"])


def _require_lecture(lecture_id: UUID) -> None:
    if lecture_repository.get_lecture(lecture_id) is None:
        raise HTTPException(status_code=404, detail="Lecture not found")


@router.get("/{lecture_id}/study-artifacts", response_model=list[StudyArtifact])
def list_study_artifacts(lecture_id: UUID) -> list[StudyArtifact]:
    _require_lecture(lecture_id)
    return artifact_repository.list_artifacts(lecture_id)


@router.post(
    "/{lecture_id}/study-artifacts",
    response_model=StudyArtifact,
    status_code=status.HTTP_201_CREATED,
)
def create_study_artifact(lecture_id: UUID, payload: StudyArtifactCreate) -> StudyArtifact:
    try:
        return artifact_repository.create_artifact(lecture_id, payload)
    except artifact_repository.ArtifactNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except artifact_repository.ArtifactReferenceError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.get(
    "/{lecture_id}/study-artifacts/{artifact_id}",
    response_model=StudyArtifact,
)
def get_study_artifact(lecture_id: UUID, artifact_id: UUID) -> StudyArtifact:
    _require_lecture(lecture_id)
    artifact = artifact_repository.get_artifact(lecture_id, artifact_id)
    if artifact is None:
        raise HTTPException(status_code=404, detail="Study artifact not found")
    return artifact


@router.patch(
    "/{lecture_id}/study-artifacts/{artifact_id}",
    response_model=StudyArtifact,
)
def update_study_artifact(
    lecture_id: UUID,
    artifact_id: UUID,
    update: StudyArtifactUpdate,
) -> StudyArtifact:
    _require_lecture(lecture_id)
    current = artifact_repository.get_artifact(lecture_id, artifact_id)
    if current is None:
        raise HTTPException(status_code=404, detail="Study artifact not found")
    base = StudyArtifactFields(
        schema_version=current.schema_version,
        artifact_type=current.artifact_type,
        title=current.title,
        recording_id=current.recording_id,
        transcript_segment_ids=current.transcript_segment_ids,
        transcript_snapshots=current.transcript_snapshots,
        pdf_sha256=current.pdf_sha256,
        slide_numbers=current.slide_numbers,
        source_text_excerpts=current.source_text_excerpts,
        content=current.content,
        status=current.saved_status,
    ).model_dump()
    changes = update.model_dump(exclude_unset=True, exclude={"expected_revision"})
    base.update(changes)
    try:
        payload = StudyArtifactFields(**base)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    provenance_fields = {
        "recording_id",
        "transcript_segment_ids",
        "transcript_snapshots",
        "pdf_sha256",
        "slide_numbers",
        "source_text_excerpts",
    }
    validate_provenance = bool(provenance_fields.intersection(update.model_fields_set)) or payload.status.value == "reviewed"
    try:
        return artifact_repository.update_artifact(
            lecture_id,
            artifact_id,
            update.expected_revision,
            payload,
            validate_provenance=validate_provenance,
        )
    except artifact_repository.ArtifactNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except artifact_repository.ArtifactConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except artifact_repository.ArtifactReferenceError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@router.delete("/{lecture_id}/study-artifacts/{artifact_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_study_artifact(
    lecture_id: UUID,
    artifact_id: UUID,
    expected_revision: int = Query(alias="expectedRevision", ge=1),
) -> Response:
    _require_lecture(lecture_id)
    try:
        artifact_repository.delete_artifact(lecture_id, artifact_id, expected_revision)
    except artifact_repository.ArtifactNotFoundError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except artifact_repository.ArtifactConflictError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{lecture_id}/study-artifacts/{artifact_id}/versions",
    response_model=list[StudyArtifactVersion],
)
def list_study_artifact_versions(lecture_id: UUID, artifact_id: UUID) -> list[StudyArtifactVersion]:
    _require_lecture(lecture_id)
    versions = artifact_repository.list_artifact_versions(lecture_id, artifact_id)
    if versions is None:
        raise HTTPException(status_code=404, detail="Study artifact not found")
    return versions

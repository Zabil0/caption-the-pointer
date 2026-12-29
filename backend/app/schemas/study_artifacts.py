import json
from datetime import datetime
from enum import Enum
from typing import Any, Literal
from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.contracts import ContractModel
from app.visualization_types import FormulaDefinition, PlotDefinition


class StudyArtifactType(str, Enum):
    STUDY_NOTE = "study_note"
    VISUAL_EXPLANATION = "visual_explanation"


class StudyArtifactStatus(str, Enum):
    DRAFT = "draft"
    REVIEWED = "reviewed"
    UNAVAILABLE = "unavailable"


class TranscriptSourceStatus(str, Enum):
    NOT_APPLICABLE = "not_applicable"
    VERIFIED = "verified"
    CHANGED = "changed"
    MISSING = "missing"


class StudyArtifactSourceIntegrity(ContractModel):
    pdf_revision: Literal["verified", "unavailable"] = "verified"
    transcript: TranscriptSourceStatus


class SourceRegion(ContractModel):
    """Normalized coordinates relative to the full PDF page, origin at top left."""

    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)

    @model_validator(mode="after")
    def region_fits_page(self):
        if self.x + self.width > 1 or self.y + self.height > 1:
            raise ValueError("region must fit within normalized page bounds")
        return self


class SourceTextExcerpt(ContractModel):
    source_type: Literal["transcript", "pdf"]
    text: str = Field(min_length=1, max_length=4000)
    transcript_segment_id: UUID | None = None
    slide_number: int | None = Field(default=None, ge=1)
    region: SourceRegion | None = None

    @model_validator(mode="after")
    def source_reference_is_complete(self):
        if self.source_type == "transcript" and self.transcript_segment_id is None:
            raise ValueError("transcript excerpts require transcriptSegmentId")
        if self.source_type == "pdf" and self.slide_number is None:
            raise ValueError("PDF excerpts require slideNumber")
        if self.region is not None and self.slide_number is None:
            raise ValueError("page regions require slideNumber")
        return self


class TranscriptTextSnapshot(ContractModel):
    segment_id: UUID
    text: str = Field(min_length=1, max_length=4000)

    @field_validator("text")
    @classmethod
    def trim_snapshot(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("transcript snapshot cannot be blank")
        return value


class StudyArtifactFields(ContractModel):
    schema_version: int = Field(default=1, ge=1, le=1)
    artifact_type: StudyArtifactType
    title: str = Field(min_length=1, max_length=200)
    recording_id: UUID | None = None
    transcript_segment_ids: list[UUID] = Field(default_factory=list, max_length=100)
    transcript_snapshots: list[TranscriptTextSnapshot] = Field(default_factory=list, max_length=100)
    pdf_sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    slide_numbers: list[int] = Field(default_factory=list, max_length=100)
    source_text_excerpts: list[SourceTextExcerpt] = Field(default_factory=list, max_length=100)
    content: dict[str, Any] = Field(default_factory=dict)
    status: StudyArtifactStatus = StudyArtifactStatus.DRAFT

    @field_validator("title")
    @classmethod
    def trim_title(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("title cannot be blank")
        return value

    @field_validator("slide_numbers")
    @classmethod
    def unique_slide_numbers(cls, value: list[int]) -> list[int]:
        if any(number < 1 for number in value) or len(value) != len(set(value)):
            raise ValueError("slideNumbers must contain unique positive numbers")
        return value

    @model_validator(mode="after")
    def references_are_consistent(self):
        if self.content.get("visualType") == "formula_explanation":
            formula = FormulaDefinition.model_validate(self.content.get("formula"))
            for evidence in formula.evidence:
                if evidence.source == "transcript" and (
                    evidence.segment_id not in {str(id) for id in self.transcript_segment_ids}
                    or evidence.slide_number != 0
                ):
                    raise ValueError("Formula evidence must reference a listed transcript segment")
                if evidence.source == "slide" and (
                    evidence.segment_id or evidence.slide_number not in self.slide_numbers
                ):
                    raise ValueError("Formula evidence must reference a listed slide")
        if self.content.get("visualType") == "function_plot":
            plot = PlotDefinition.model_validate(self.content.get("plot"))
            for evidence in plot.evidence:
                if evidence.source == "transcript" and (
                    evidence.segment_id not in {str(id) for id in self.transcript_segment_ids}
                    or evidence.slide_number != 0
                ):
                    raise ValueError("Plot evidence must reference a listed transcript segment")
                if evidence.source == "slide" and (
                    evidence.segment_id or evidence.slide_number not in self.slide_numbers
                ):
                    raise ValueError("Plot evidence must reference a listed slide")
        if len(self.transcript_segment_ids) != len(set(self.transcript_segment_ids)):
            raise ValueError("transcriptSegmentIds must be unique")
        snapshot_ids = [snapshot.segment_id for snapshot in self.transcript_snapshots]
        if len(snapshot_ids) != len(set(snapshot_ids)) or set(snapshot_ids) != set(self.transcript_segment_ids):
            raise ValueError("transcriptSnapshots must provide one snapshot for each referenced segment")
        if self.recording_id is not None and not self.transcript_segment_ids:
            raise ValueError("recordingId must be verified by at least one referenced transcript segment")
        for excerpt in self.source_text_excerpts:
            if excerpt.source_type == "transcript" and excerpt.transcript_segment_id not in self.transcript_segment_ids:
                raise ValueError("transcript excerpts must reference a listed transcript segment")
            if excerpt.source_type == "pdf" and excerpt.slide_number not in self.slide_numbers:
                raise ValueError("PDF excerpts must reference a listed slide number")
            if excerpt.source_type == "transcript":
                snapshot = next(item for item in self.transcript_snapshots if item.segment_id == excerpt.transcript_segment_id)
                if excerpt.text not in snapshot.text:
                    raise ValueError("transcript excerpts must be contained in their saved text snapshot")
        serialized_content = json.dumps(self.content, ensure_ascii=False, separators=(",", ":"))
        if len(serialized_content.encode("utf-8")) > 262_144:
            raise ValueError("content must be 256 KB or smaller")
        return self


class StudyArtifactCreate(StudyArtifactFields):
    pass


class StudyArtifactUpdate(ContractModel):
    expected_revision: int = Field(ge=1)
    artifact_type: StudyArtifactType | None = None
    title: str | None = Field(default=None, min_length=1, max_length=200)
    recording_id: UUID | None = None
    transcript_segment_ids: list[UUID] | None = Field(default=None, max_length=100)
    transcript_snapshots: list[TranscriptTextSnapshot] | None = Field(default=None, max_length=100)
    pdf_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")
    slide_numbers: list[int] | None = Field(default=None, max_length=100)
    source_text_excerpts: list[SourceTextExcerpt] | None = Field(default=None, max_length=100)
    content: dict[str, Any] | None = None
    status: StudyArtifactStatus | None = None

    @model_validator(mode="after")
    def has_update(self):
        if not (self.model_fields_set - {"expected_revision"}):
            raise ValueError("At least one artifact field must be provided")
        if self.title is not None:
            self.title = self.title.strip()
            if not self.title:
                raise ValueError("title cannot be blank")
        return self


class StudyArtifact(StudyArtifactFields):
    id: UUID
    lecture_id: UUID
    revision: int = Field(ge=1)
    saved_status: StudyArtifactStatus
    created_at: datetime
    updated_at: datetime
    source_integrity: StudyArtifactSourceIntegrity


class StudyArtifactVersion(ContractModel):
    revision: int = Field(ge=1)
    snapshot: dict[str, Any]
    created_at: datetime


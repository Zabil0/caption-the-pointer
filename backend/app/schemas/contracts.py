from datetime import datetime
from enum import Enum
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


def to_camel_case(value: str) -> str:
    first, *rest = value.split("_")
    return first + "".join(part.capitalize() for part in rest)


class LectureStatus(str, Enum):
    DRAFT = "draft"
    RECORDING = "recording"
    PROCESSING = "processing"
    READY = "ready"
    ERROR = "error"


class PointerEventType(str, Enum):
    MOVE = "move"
    CLICK = "click"


class ContractModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel_case,
        populate_by_name=True,
    )


class Lecture(ContractModel):
    id: UUID
    title: str = Field(min_length=1, max_length=200)
    subject: str = Field(min_length=1, max_length=120)
    lecturer: str | None = Field(default=None, max_length=120)
    slide_count: int = Field(ge=0)
    duration: float = Field(ge=0, description="Lecture duration in seconds")
    status: LectureStatus
    created_at: datetime
    pdf_url: str | None = None
    pdf_sha256: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


class PdfRevisionInfo(ContractModel):
    sha256: str = Field(pattern=r"^[a-f0-9]{64}$")
    size_bytes: int = Field(gt=0)


class LectureCreate(ContractModel):
    title: str = Field(min_length=1, max_length=200)
    subject: str = Field(min_length=1, max_length=120)
    lecturer: str | None = Field(default=None, max_length=120)

    @model_validator(mode="after")
    def trim_required_fields(self):
        self.title = self.title.strip()
        self.subject = self.subject.strip()
        if not self.title or not self.subject:
            raise ValueError("title and subject cannot be blank")
        if self.lecturer is not None:
            self.lecturer = self.lecturer.strip() or None
        return self


class LectureUpdate(ContractModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    subject: str | None = Field(default=None, min_length=1, max_length=120)
    lecturer: str | None = Field(default=None, max_length=120)
    slide_count: int | None = Field(default=None, ge=0)

    @model_validator(mode="after")
    def require_an_update(self):
        if not self.model_fields_set:
            raise ValueError("At least one field must be provided")
        for field in ("title", "subject"):
            value = getattr(self, field)
            if value is not None:
                value = value.strip()
                if not value:
                    raise ValueError(f"{field} cannot be blank")
                setattr(self, field, value)
        if self.lecturer is not None:
            self.lecturer = self.lecturer.strip() or None
        return self


class Slide(ContractModel):
    id: UUID
    lecture_id: UUID
    slide_number: int = Field(ge=1)


class PointerEvent(ContractModel):
    id: UUID
    lecture_id: UUID
    timestamp: float = Field(ge=0, description="Recording-relative time in seconds")
    slide_id: UUID
    x: float = Field(ge=0, le=1, description="Normalized horizontal slide coordinate")
    y: float = Field(ge=0, le=1, description="Normalized vertical slide coordinate")
    event_type: PointerEventType


class TranscriptSegment(ContractModel):
    id: UUID
    lecture_id: UUID
    recording_id: UUID
    start_time: float = Field(ge=0, description="Start time in seconds")
    end_time: float = Field(ge=0, description="End time in seconds")
    text: str = Field(min_length=1)
    slide_id: UUID | None = None

    @model_validator(mode="after")
    def end_after_start(self):
        if self.end_time < self.start_time:
            raise ValueError("end_time must be greater than or equal to start_time")
        return self


class Bookmark(ContractModel):
    id: UUID
    lecture_id: UUID
    segment_id: UUID
    timestamp: float = Field(ge=0, description="Recording-relative time in seconds")
    slide_id: UUID | None = None
    note: str | None = Field(default=None, max_length=2000)
    created_at: datetime

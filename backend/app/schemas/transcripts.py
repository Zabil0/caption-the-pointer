from uuid import UUID

from pydantic import Field, field_validator, model_validator

from app.schemas.contracts import ContractModel


class TranscriptSegment(ContractModel):
    id: UUID
    lecture_id: UUID
    recording_id: UUID
    start_time: float = Field(ge=0, description="Recording-relative start time in seconds")
    end_time: float = Field(gt=0, description="Recording-relative end time in seconds")
    text: str = Field(min_length=1, max_length=4000)
    original_text: str | None = Field(default=None, max_length=4000)
    slide_id: UUID | None = None

    @model_validator(mode="after")
    def validate_order(self):
        if self.end_time <= self.start_time:
            raise ValueError("endTime must be greater than startTime")
        if not self.text.strip():
            raise ValueError("text cannot be blank")
        return self


class TranscriptTextUpdate(ContractModel):
    text: str = Field(min_length=1, max_length=4000)

    @field_validator("text")
    @classmethod
    def trim_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("text cannot be blank")
        return value

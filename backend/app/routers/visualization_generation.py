import os
from uuid import UUID

from fastapi import APIRouter, HTTPException

from app.visualization_generation import (
    MODEL,
    GenerationError,
    GenerationRequest,
    call_provider,
    select_sources,
    validate_image,
)

router = APIRouter(prefix="/lectures", tags=["visualization-generation"])


@router.get("/visualization-generation/status")
def generation_status() -> dict:
    return {"configured": bool(os.environ.get("GEMINI_API_KEY", "").strip()), "model": MODEL}


@router.post("/{lecture_id}/recordings/{recording_id}/visualization-draft")
def generate_visualization(lecture_id: UUID, recording_id: UUID, payload: GenerationRequest) -> dict:
    try:
        sources = select_sources(lecture_id, recording_id, payload)
        image = validate_image(payload.slide_png, payload.slide_number)
        args = (sources, payload.slide_number, image, payload.pdf_sha256,
                payload.selected_segment_id, payload.visual_type)
        draft = call_provider(*args, payload.formula_topic) if payload.formula_topic else call_provider(*args)
        return {
            "model": MODEL,
            "visualType": payload.visual_type,
            "draft": draft.model_dump(mode="json"),
            "context": "slide-image" if image else "transcript-only",
        }
    except GenerationError as error:
        raise HTTPException(status_code=error.status, detail=error.message) from None

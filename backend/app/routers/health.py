from fastapi import APIRouter, HTTPException, status

from app.database import verify_database

router = APIRouter(tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str]:
    if not verify_database():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="SQLite database is unavailable",
        )
    return {"status": "ok", "database": "ok", "service": "caption-the-pointer-api"}

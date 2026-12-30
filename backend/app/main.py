from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.database import initialize_database, verify_database
from app.routers.health import router as health_router
from app.routers.lectures import router as lectures_router
from app.routers.transcripts import router as transcripts_router
from app.routers.study_artifacts import router as study_artifacts_router
from app.routers.visualization_generation import router as visualization_generation_router


@asynccontextmanager
async def lifespan(_: FastAPI):
    initialize_database()
    yield


app = FastAPI(
    title="Caption the Pointer API",
    version="0.1.0",
    description="Local lecture, presentation, and transcription API for Caption the Pointer.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["*"],
)



app.include_router(health_router, prefix="/api")
app.include_router(lectures_router, prefix="/api")
app.include_router(transcripts_router, prefix="/api")
app.include_router(study_artifacts_router, prefix="/api")
app.include_router(visualization_generation_router, prefix="/api")

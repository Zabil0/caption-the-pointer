from datetime import datetime, timezone
from pathlib import Path
from uuid import UUID, uuid4

from app.database import get_connection
from app.schemas.contracts import Lecture, LectureCreate, LectureStatus, LectureUpdate


def _to_lecture(row) -> Lecture:
    pdf_url = f"/api/lectures/{row['id']}/pdf" if row["pdf_path"] else None
    return Lecture(
        id=UUID(row["id"]),
        title=row["title"],
        subject=row["subject"],
        lecturer=row["lecturer"],
        slide_count=row["slide_count"],
        duration=row["duration"],
        status=LectureStatus(row["status"]),
        created_at=datetime.fromisoformat(row["created_at"]),
        pdf_url=pdf_url,
        pdf_sha256=row["pdf_sha256"] if "pdf_sha256" in row.keys() else None,
    )


def create_lecture(data: LectureCreate) -> Lecture:
    lecture_id = uuid4()
    created_at = datetime.now(timezone.utc).isoformat()
    with get_connection() as connection:
        connection.execute(
            """INSERT INTO lectures
            (id, title, subject, lecturer, created_at)
            VALUES (?, ?, ?, ?, ?)""",
            (str(lecture_id), data.title, data.subject, data.lecturer, created_at),
        )
        row = connection.execute(
            "SELECT * FROM lectures WHERE id = ?", (str(lecture_id),)
        ).fetchone()
    return _to_lecture(row)


def list_lectures() -> list[Lecture]:
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT * FROM lectures ORDER BY created_at DESC, id DESC"
        ).fetchall()
    return [_to_lecture(row) for row in rows]


def get_lecture(lecture_id: UUID) -> Lecture | None:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM lectures WHERE id = ?", (str(lecture_id),)
        ).fetchone()
    return _to_lecture(row) if row else None


def update_lecture(lecture_id: UUID, data: LectureUpdate) -> Lecture | None:
    updates = data.model_dump(exclude_unset=True, exclude_none=True)
    if not updates:
        return get_lecture(lecture_id)
    assignments = ", ".join(f"{field} = ?" for field in updates)
    values = list(updates.values()) + [str(lecture_id)]
    with get_connection() as connection:
        result = connection.execute(
            f"UPDATE lectures SET {assignments} WHERE id = ?", values
        )
        if result.rowcount == 0:
            return None
        row = connection.execute(
            "SELECT * FROM lectures WHERE id = ?", (str(lecture_id),)
        ).fetchone()
    return _to_lecture(row)


def get_pdf_object_path(sha256: str) -> Path | None:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT pdf_path FROM pdf_objects WHERE sha256 = ?", (sha256,)
        ).fetchone()
    if not row:
        return None
    return Path(row["pdf_path"])


def get_pdf_revision(lecture_id: UUID, sha256: str) -> tuple[Path, int] | None:
    with get_connection() as connection:
        row = connection.execute(
            """SELECT objects.pdf_path, objects.size_bytes
               FROM lecture_pdf_revisions AS revisions
               JOIN pdf_objects AS objects ON objects.sha256 = revisions.sha256
               WHERE revisions.lecture_id = ? AND revisions.sha256 = ?""",
            (str(lecture_id), sha256),
        ).fetchone()
    return (Path(row["pdf_path"]), row["size_bytes"]) if row else None


def save_pdf(lecture_id: UUID, pdf_path: Path, sha256: str, size_bytes: int) -> Lecture | None:
    created_at = datetime.now(timezone.utc).isoformat()
    with get_connection() as connection:
        existing_object = connection.execute(
            "SELECT pdf_path FROM pdf_objects WHERE sha256 = ?", (sha256,)
        ).fetchone()
        canonical_path = Path(existing_object["pdf_path"]) if existing_object else pdf_path.resolve()
        if existing_object and not canonical_path.is_file():
            canonical_path = pdf_path.resolve()
            connection.execute(
                "UPDATE pdf_objects SET pdf_path = ?, size_bytes = ? WHERE sha256 = ?",
                (str(canonical_path), size_bytes, sha256),
            )
        else:
            connection.execute(
                "INSERT OR IGNORE INTO pdf_objects (sha256, pdf_path, size_bytes) VALUES (?, ?, ?)",
                (sha256, str(canonical_path), size_bytes),
            )
        connection.execute(
            "INSERT OR IGNORE INTO lecture_pdf_revisions (lecture_id, sha256, uploaded_at) VALUES (?, ?, ?)",
            (str(lecture_id), sha256, created_at),
        )
        result = connection.execute(
            "UPDATE lectures SET pdf_path = ?, pdf_sha256 = ? WHERE id = ?",
            (str(canonical_path), sha256, str(lecture_id)),
        )
        if result.rowcount == 0:
            return None
        row = connection.execute(
            "SELECT * FROM lectures WHERE id = ?", (str(lecture_id),)
        ).fetchone()
    return _to_lecture(row)


def get_pdf_path(lecture_id: UUID) -> Path | None:
    with get_connection() as connection:
        row = connection.execute(
            "SELECT pdf_path FROM lectures WHERE id = ?", (str(lecture_id),)
        ).fetchone()
    if not row or not row["pdf_path"]:
        return None
    return Path(row["pdf_path"])

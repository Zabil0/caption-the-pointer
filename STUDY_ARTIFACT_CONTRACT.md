# Study Artifact Contract

## Scope

Stage 2 adds an optional, versioned storage contract for derived study material. It does not create diagrams or explanations, extract PDF content, or add a user interface. An artifact remains a separate record and cannot replace or mutate a transcript, PDF, audio file, or pointer/event log.

## Data model and versioning

`StudyArtifact` is stored in the separate SQLite `study_artifacts` table. Its public JSON uses camel-case fields and `schemaVersion: 1`.

| Field | Meaning |
| --- | --- |
| `id`, `lectureId` | Stable artifact identity and owning lecture. |
| `schemaVersion` | Shape version for stored artifact content. Version 1 is supported. Unsupported versions are rejected with HTTP 422. |
| `revision` | Monotonic record revision used for optimistic updates. It is separate from `schemaVersion`. |
| `artifactType` | `study_note` or `visual_explanation`. The type is a contract only; no visual generation is implemented. |
| `title`, `content` | Artifact-owned title and JSON object, limited to 256 KB. These fields do not write into source records. |
| `recordingId` | Optional browser recording ID. It can be verified only when at least one referenced transcript segment exists on the server for that lecture and recording. |
| `transcriptSegmentIds` | Unique IDs of corrected transcript segments in the owning lecture. |
| `transcriptSnapshots` | Full corrected text snapshot for each referenced segment, keyed by stable segment ID. This is retained as provenance if source text later changes. |
| `pdfSha256` | Required lowercase SHA-256 for the exact lecture PDF revision. The revision must be associated with the lecture and its stored bytes must hash to this value when an artifact is created or its provenance is changed. |
| `slideNumbers` | Unique positive slide numbers the artifact refers to. |
| `sourceTextExcerpts` | Optional transcript or PDF excerpts. Transcript excerpts reference a listed segment; PDF excerpts reference a listed slide. |
| `sourceTextExcerpts[].region` | Optional `{x, y, width, height}` rectangle normalized to 0–1 against the full page, with the origin at the top left. The rectangle must fit within the page. |
| `status` | Effective state: `draft`, `reviewed`, or `unavailable`. |
| `savedStatus` | The persisted editorial state, separate from a state derived from source availability. |
| `sourceIntegrity` | Read-time PDF and transcript checks. It reports `verified` / `unavailable` for the PDF and `not_applicable` / `verified` / `changed` / `missing` for transcript sources. |
| `createdAt`, `updatedAt` | UTC ISO timestamps. |

Transcript excerpt text must be contained in its stored full text snapshot. Creating an artifact requires each snapshot to match the currently corrected segment text. This prevents a caller from supplying a snapshot that never appeared in that segment.

## Provenance validation

The API validates that:

- The PDF revision belongs to the artifact's lecture and its bytes match the SHA-256.
- Every transcript segment belongs to the artifact's lecture and exists when provenance is created or changed.
- If `recordingId` is supplied, all referenced transcript segments belong to that recording. The server currently has no recordings table because audio and recording sessions remain browser-local, so a recording ID without a server transcript cannot be verified and is rejected.
- Transcript snapshot IDs match the transcript segment ID list exactly, with no duplicates.
- Transcript excerpts reference a listed segment, and PDF excerpts reference a listed slide.
- Slide numbers and transcript IDs are unique. Coordinates are normalized and bounded.
- Reviewed status can only be saved when the referenced PDF and transcript snapshots currently verify.
- PDF excerpt text is stored as supplied source context, but this stage does not extract or compare that text against PDF content. A slide number and region tie the claim to a page; they do not prove that the excerpt appears there.

The backend does not currently store page counts per PDF revision. Therefore it validates slide numbers as positive and unique and validates their PDF revision identity, but cannot prove that a slide number is within the page count of an older pinned revision. It intentionally does not compare the number to `lectures.slide_count`, which may describe a later replacement PDF.

## API endpoints

All routes are under `/api/lectures/{lectureId}`:

| Method and path | Behavior |
| --- | --- |
| `GET /study-artifacts` | List non-deleted artifacts for the lecture. |
| `POST /study-artifacts` | Create an artifact at revision 1. Returns 201. |
| `GET /study-artifacts/{artifactId}` | Retrieve the artifact and current source-integrity state. |
| `PATCH /study-artifacts/{artifactId}` | Update artifact fields with required `expectedRevision`; creates a history snapshot and increments the record revision. |
| `DELETE /study-artifacts/{artifactId}?expectedRevision=N` | Soft-delete the artifact with optimistic revision checking. Returns 204. |
| `GET /study-artifacts/{artifactId}/versions` | List prior snapshots and the current revision, when it has not been deleted. |

Invalid models or unsupported schema versions return 422. Missing lecture/artifact paths return 404. Invalid provenance and stale revisions return 409. API input validation does not depend on a future frontend form.

## Lifecycle and source changes

New artifacts default to `draft`. A client may save `reviewed` only after provenance checks pass. An artifact can be explicitly saved as `unavailable` when a reviewer determines that it should not be used.

On reads, `status` is derived from the saved state and source checks:

- Missing or unverifiable PDF revision, or a missing referenced transcript segment: `status: unavailable`.
- A transcript's current corrected text differs from its stored snapshot: `sourceIntegrity.transcript: changed`. A previously reviewed artifact is returned as `draft` so that it must be reviewed again.
- Verified source snapshots: saved draft/reviewed status is returned.

The persisted `savedStatus` is kept while a source is temporarily unavailable. The API does not silently substitute the lecture's current PDF. If the exact revision becomes available and verifies again, the saved state can be reported again. Transcript edits do not rewrite artifact snapshots. A client can update the snapshot and excerpt through PATCH and submit `status: reviewed` after review. If a referenced segment is removed in a future deletion flow, the artifact remains stored and is reported unavailable; no current transcript deletion endpoint exists.

Deleting an artifact is a soft delete. It is omitted from the active list and normal item retrieval, while the artifact row and history remain in SQLite. There is no restore endpoint yet. Deletion does not delete transcript segments, PDF revisions, browser audio, or pointer/slide data.

Every update stores the complete previous artifact payload in `study_artifact_versions`, then increments `revision`. Delete also snapshots the last active version. Clients must send the revision they read to avoid silently overwriting a concurrent change. The schema version stays at 1 for compatible fields; a future incompatible contract needs an explicit version and migration.

## Migration strategy

Database initialization creates `study_artifacts` and `study_artifact_versions` with `CREATE TABLE IF NOT EXISTS`, then records schema version 4 in `app_metadata`. Existing tables and rows are not rewritten or deleted. Existing databases at version 3 get the two empty artifact tables during startup. The migration test initializes a temporary legacy database containing lecture and transcript rows and confirms both remain unchanged. The user's local database was not opened or migrated during this task.

The `study_artifacts` table references the lecture and its exact lecture/PDF revision pair. Transcript IDs and slide references remain in artifact-owned JSON because transcript corrections and removal must not cascade into derived artifacts. Missing transcript references can therefore be reported as unavailable rather than erasing the artifact.

## Tests and verification

Automated backend tests cover artifact creation/list/get/update/delete, record revision history, soft-delete behavior, exact PDF revision pinning across PDF replacement, rejected unrelated lecture/recording references, missing PDF revisions, changed and missing transcript sources, invalid normalized regions, unsupported schema versions, and safe startup migration with existing lecture/transcript data.

Frontend service tests cover collection/item calls, payload serialization, optimistic update revision, version listing, and successful 204 deletion. Frontend tests, production build, and backend tests passed for this stage. These are unit/API tests using Vitest and FastAPI `TestClient`; no UI or real-browser artifact workflow exists to test.

## Known limitations

- No artifact UI, visual generation, PDF extraction, or artifact review screen is implemented.
- Recording IDs are only independently verifiable through existing server transcript rows. Recordings without a transcript cannot yet be validated by the API.
- Page count is not stored per revision, so positive slide references cannot be checked against the exact PDF's page count.
- PDF excerpt text is not checked against extracted page text. Stage 1 found that local text order and figure/table interpretation need evaluation before automated comparison can be trusted.
- Source integrity is recalculated when artifacts are read. It does not modify source records or persist a source status transition.
- The application has no authentication or role system. `reviewed` is a workflow label, not a proof of reviewer identity or authorization; keep the API local and loopback-bound.
- Artifact history has no restore operation or retention policy.

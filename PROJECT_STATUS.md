# Project Status

## Snapshot

The repository includes lecture recording, transcription, synchronized student playback, transcript correction and human-authored visual explanations integrated into the player. Follow [MANUAL_TESTING.md](MANUAL_TESTING.md) to verify the complete workflow with a real recording.


## Visualization Phase: Stage 1 Source Extraction Study

- Evaluated the available project PDF locally with the installed PDF.js 4.10.38 package and compared rendered samples from pages 1, 13, and 26. The PDF has 26 tagged 16:9 pages; PDF.js returned selectable text on all pages, but item order and grouping were not consistently equivalent to visual reading order.
- Confirmed how a recording pins a PDF revision: browser recording session `pdfRevisionHash`, revision info request, and hash-verified revision endpoint. Replaced PDFs remain content-addressed and existing recordings do not fall back to the current PDF.
- Found useful page coordinates and structure hints, along with raster and vector drawing operators. These do not provide dependable semantic descriptions, table reconstruction, or reading order. No scanned/image-only sample was available, so OCR was not evaluated.
- Recommended a local, page-by-page PDF.js extraction prototype tied to the pinned SHA-256, with original item order and coordinates preserved and human review for uncertain content. No dependency or production architecture changes were made.
- Details, sample conditions, measured one-run extraction time, limitations, and next-stage recommendations are in [PDF_EXTRACTION_STUDY.md](PDF_EXTRACTION_STUDY.md).
- This stage changed documentation only. No application tests or production build were run because no source code or dependencies changed.

## Architecture and folder structure

```text
.
├── PRODUCT_SPEC.md                 Product requirements and planned phases
├── DESIGN.md                       Visual direction
├── README.md                       Setup, operations, storage, and checks
├── MANUAL_TESTING.md               Hands-on browser and device checks
├── PROJECT_STATUS.md               This project checkpoint
├── frontend/
│   ├── src/
│   │   ├── features/lectures/      Dashboard, lecture forms/details, PDF.js viewer
│   │   ├── features/recording/     Studio, transcript UI, clock, pointer, IndexedDB
│   │   ├── features/playback/      Student library/player, timeline, artifact editor and preview
│   │   ├── services/api.ts         HTTP calls to FastAPI
│   │   ├── types/contracts.ts      Frontend lecture and future feature contracts
│   │   ├── App.tsx                 React Router routes
│   │   └── styles.css              Application styles and responsive layouts
│   ├── package.json                Frontend scripts and dependencies
│   └── vite.config.ts              Vite and local API proxy configuration
└── backend/
    ├── app/routers/                Health, lecture, and transcript routes
    ├── app/repositories/           SQLite lecture and transcript persistence
    ├── app/schemas/                Validated API contract models
    ├── app/transcription/          Local faster-whisper adapter
    ├── app/database.py             SQLite setup and health verification
    ├── tests/                      FastAPI and temporary-database tests
    ├── requirements.txt            Runtime Python dependencies
    └── requirements-dev.txt        Backend test dependencies
```

`backend/data/` is generated local data and is git-ignored. `frontend/node_modules/`, build output, Python virtual environment, and Python caches are also generated and git-ignored.

## Completed milestones

### Milestone 1: Foundation

- React, TypeScript, Vite, Tailwind CSS, React Router 6, Lucide, and PDF.js are configured.
- FastAPI runs with SQLite initialization and `GET /api/health`.
- Lecture, slide, pointer, transcript, and bookmark contract shapes are present.

### Milestone 2: Lecture Management and PDF Handling

- Lecturer dashboard includes empty, loading, error, and lecture list states.
- Lectures can be created, listed, retrieved, and updated through FastAPI and SQLite.
- PDFs can be uploaded, validated, stored, served, previewed, and navigated in PDF.js.
- Slide thumbnails and central slide preview are available.

### Milestone 3: Lecture Recording Studio

- Existing PDF lectures can open a studio with slide navigation.
- The studio lists microphones, requests access only after user action, displays recording status and elapsed time, and offers start, pause, resume, and confirmed stop controls.
- MediaRecorder audio chunks, pointer actions, and slide changes are associated with a local lecture recording session.
- Pointer coordinates are normalized relative to the rendered slide. Move sampling is controlled and clicks are captured immediately.
- Recording-relative event times use an active monotonic clock that excludes paused time.
- Local recording chunks, finalized audio, and event batches are held in browser IndexedDB, with downloads and best-effort interrupted recording recovery.

### Milestone 4: Audio Transcription and Timestamped Transcript

- Lecturers can explicitly transcribe a saved recording from the studio and review chronological segments.
- FastAPI runs faster-whisper locally on CPU. The default `base` model downloads its weights from Hugging Face once into `backend/data/models/`; it needs no API key and has no per-use fee. Audio is sent only to the local API and is not transmitted to Hugging Face.
- The upload is temporary and deleted after processing. Original audio remains in browser IndexedDB. Transcript segments persist in SQLite by lecture and recording IDs.
- Transcription errors leave any previous transcript intact and do not remove the original audio. Silence can return an empty result.

### Milestone 5: Student Workspace and Synchronized Playback

- Added a student library that lists complete or recovered recordings whose original audio is available in the current browser profile.
- Added playback controls for the original saved audio: play/pause, seek, 10-second skips, playback speed, and volume.
- Transcript segments seek to their recorded start times and the current segment highlights from the audio playhead.
- The PDF view follows recorded slide changes and displays recent captured pointer samples and actual click events on the recorded slide. No path is inferred between samples.
- Missing transcript, PDF, audio, event data, and incomplete sessions have explicit fallback/error states.
- The player depends on lecture metadata/PDF/transcript in FastAPI/SQLite and audio plus slide/pointer events in browser IndexedDB. It is available only in the browser profile and origin where the recording was made.

### Milestone 6: Polish, Testing, and Reliability

- Recovery now refuses to label an interrupted session as recovered when it has no non-empty audio chunks. The session remains available for review or removal.
- PDF uploads use a versioned destination and update SQLite only after the new file is fully written. A failed replacement leaves the current PDF intact. Older replaced PDF files are retained because there is no deletion flow yet.
- Recording removal now explains that it deletes browser audio/event data but leaves the SQLite transcript.
- Stop and discard confirmation dialogs support initial focus, focus trapping, Escape, and focus restoration.
- Added backend tests for health/SQLite startup, successful PDF replacement, failed PDF replacement, and preserving the previous file.
- Added frontend coverage for failed final audio persistence and backend coverage for oversized and overlong transcription requests.
- Reviewed local privacy boundaries, form/API validation, dependency advisories, keyboard labels, and responsive screen layouts.

### Stage 1: Real Pointer Visualization

- Replaced React-driven pointer dots with a transparent Canvas overlay updated from the audio element's playback clock.
- Interpolates only between adjacent same-slide move samples across gaps of 250 ms or less. Clicks and slide changes break paths; interpolated positions are render-only.
- Increased move capture from at most 10 to at most 20 samples per second, retaining a normalized-distance filter and immediate click capture.
- Automated pointer math, interpolation, seeking, click, slide, and resize-mapping tests pass. Real-browser smoothness remains unverified.

### Visualization Stage 2: Artifact Contract & Provenance

- Added a version 1 `StudyArtifact` contract with lecture ownership, optional verified recording association, corrected transcript segment IDs and full-text snapshots, exact PDF revision hash, slide numbers, source excerpts, normalized page regions, structured artifact content, lifecycle status, source-integrity status, and optimistic record revision.
- Added separate SQLite tables for artifacts and their immutable prior-version snapshots. Artifact updates and soft deletion do not change lecture, transcript, PDF, audio, pointer, or slide-event records.
- Added lecture-scoped list, create, retrieve, update, delete, and version-list API routes. Creation/provenance updates validate the exact associated PDF bytes and transcript segment ownership; reads flag unavailable PDF revisions and changed or missing transcript sources.
- A transcript edit leaves its artifact snapshot intact. A previously reviewed artifact becomes effectively draft when its source text changed; missing transcript or PDF sources are returned as unavailable. Artifacts never fall back to the current PDF.
- Added frontend service contracts and API methods without adding an artifact UI. Backend tests cover CRUD, revisions, source mismatch/unavailability, transcript edits/deletion, migration safety, and version validation. Frontend tests cover the API methods.
- Verification: frontend `npm test` passed 55 tests; frontend `npm run build` passed; backend `python -m pytest -q` passed 23 tests.
- Limits: the server cannot verify recording IDs without a saved transcript, and page counts are not stored per PDF revision. The API validates positive slide numbers and the pinned PDF hash but does not claim that every slide number exists in that historical PDF. No visual generation, PDF extraction, artifact UI, or real-browser artifact workflow was added.
- Full field, validation, migration, API, lifecycle, and limitation details are in [STUDY_ARTIFACT_CONTRACT.md](STUDY_ARTIFACT_CONTRACT.md).

### Visualization Stage 4: In-player explanations

- The player shows saved flowcharts and concept maps for the selected or active transcript segment. Multiple explanations can be selected without seeking. The source action explicitly seeks through the existing player.
- Source snapshots, PDF references, review status and integrity warnings remain visible. Missing or mismatched sources hide the diagram. Changed transcripts retain the saved visual with a warning.
- The editor shares the existing artifact list and API with the player. No database or dependency changes were needed.
- An isolated browser fixture checked panel interactions, a 375 pixel layout and console warnings. Full playback with real audio, slides and pointer events remains unverified. The grounding rubric and review of one local artifact are in [STAGE_4_IN_PLAYER_VISUALIZATION.md](STAGE_4_IN_PLAYER_VISUALIZATION.md).
- Final verification passed 70 frontend tests across 11 files, the frontend production build and 23 backend tests.

### Visualization Stage 3: Human-reviewed visual prototype

- Students can select a corrected transcript segment and start a human-authored flowchart or concept map. The workspace shows the transcript snapshot and the recording's pinned PDF hash. It shows the associated slide in the presentation area only when the existing PDF and slide-event checks permit it.
- The bounded editor supports adding, editing, removing, and ordering up to ten steps/concepts and sixteen labeled connections. A local SVG preview updates from the author's fields. No content generation, PDF extraction, service, dependency, or Stage 2 contract change was added.
- Students can save a draft, reopen an artifact from its linked transcript segment, inspect its version list, and request a deliberate review after acknowledging the source context. The interface says reviewed is a human decision, not a factual-accuracy certification.
- Existing Stage 2 source checks remain in force. New artifact creation requires the exact pinned PDF revision to be available. Changed transcript snapshots are shown and require refresh before review; missing sources are not substituted.
- `npm test` passed 64 tests across 10 files. `npm run build` passed. Backend `python -m pytest -q` passed 23 tests. Frontend tests include server-rendered editor and SVG markup checks, but they do not mount the editor in a browser or establish real-browser behavior.
- The manual end-to-end checklist is in [MANUAL_TESTING.md](MANUAL_TESTING.md). Keyboard interaction, responsive preview behavior, saved artifacts with real recordings, API interruption, and regression click-through still need real-browser verification.
- Implementation and limitations are documented in [STAGE_3_VISUALIZATION_PROTOTYPE.md](STAGE_3_VISUALIZATION_PROTOTYPE.md).

### Stage 2: Recording Integrity

- PDF uploads receive SHA-256 identities. Content-addressed storage reuses identical PDFs and keeps old revisions available. SQLite associates each lecture with its PDF revisions and identifies the current one.
- Startup performs a non-destructive schema update and hashes existing current PDFs. New recording sessions store the selected PDF hash; playback loads that exact revision and verifies its bytes.
- New event batches use schema version 2 and events store session IDs and shared sequence numbers. Playback detects missing, duplicated, reordered, and cross-session event data. Legacy batches remain readable but are marked unverified.
- Playback maps encoded audio time to active event time by a duration endpoint ratio and uses the inverse for seeking. It also maps Whisper audio timestamps to the event timeline. The recording clock excludes multiple pauses; local timing variation around pause boundaries is not calibrated.

### Stage 4: Better Learning Experience

- Lecturer Studio supports correcting the text of individual saved transcript segments. SQLite retains the first recognized wording separately; edits preserve segment ID and timing. The Student Workspace and study timeline read the corrected text from the existing transcript API.
- Legacy recordings without a verified PDF continue to play audio and show transcript timing, but their slide and pointer timeline lanes/markers are hidden. The original warning remains, and the large slide placeholder is replaced with a compact explanation.
- Correction persistence, timestamp/identity retention, and legacy database migration are covered by backend tests; API update behavior and timeline event gating are covered by frontend unit tests. Keyboard and narrow-screen browser behavior have not been manually verified.
- Verification: frontend `npm test` passed 52 tests across 7 files; frontend `npm run build` passed; backend `python -m pytest` passed 18 tests.

## Data and persistence

### SQLite

The database file is `backend/data/caption_the_pointer.sqlite3`. Current tables:

- `app_metadata`: currently stores a schema version value.
- `lectures`: ID, title, subject, optional lecturer, slide count, duration, status, creation time, current PDF path, and current PDF SHA-256.
- `pdf_objects`: one content-addressed file path and size per PDF SHA-256.
- `lecture_pdf_revisions`: associates lectures with each uploaded PDF revision and its upload time.
- `transcript_segments`: segment ID, lecture ID, browser recording ID, start/end seconds, current transcript text, preserved original recognized text, and optional slide ID.
- `study_artifacts`: optional derived artifact content and source references, separate from transcript/PDF records; exact PDF revision, transcript text snapshots, lifecycle state, revision, and soft-delete timestamp.
- `study_artifact_versions`: immutable snapshots of each prior artifact revision. Source records are not copied into or changed by artifact operations.

The database initializes tables at backend startup and applies a non-destructive schema update. Existing current PDFs are hashed and registered during initialization when their files are available; historical revisions already overwritten before this stage cannot be reconstructed. PDF binaries live in `backend/data/uploads/`; identical bytes share a content-addressed file.

### Browser IndexedDB

The database is `caption-the-pointer-recordings` in the browser's current profile and origin. Current stores:

- `sessions`: lecture association, creation time, active duration, status, MIME type, pinned PDF SHA-256 for new recordings, and timeline mapping version.
- `chunks`: temporary MediaRecorder chunks with indexes and callback timestamps for finalization and best-effort recovery.
- `audio`: finalized audio blobs.
- `eventBatches`: pointer events and slide changes for a session. New batches declare schema version 2; each event has the session ID and a shared sequence number. Earlier batches without these fields are treated as legacy.

The server does not store recording audio or event data. Audio is uploaded only to the local API when the lecturer selects Transcribe, and its temporary file is deleted after processing. Clearing browser site data, profile changes, or storage eviction can remove recordings.

## Functionality status

| Area | Status | Evidence or limitation |
| --- | --- | --- |
| Lecture CRUD and SQLite | Implemented | Backend test suite passes against temporary SQLite databases. |
| PDF upload validation and serving | Implemented | Backend tests cover valid signature, invalid content, size rejection, and persistence. |
| PDF.js browser rendering and navigation | Implemented in code | Not covered by real-browser automation or the existing frontend unit tests. Follow the manual guide. |
| Microphone selection and permission errors | Implemented in code | Frontend tests use mocked devices and mocked permission failures; no real microphone was exercised in automated checks. |
| Audio recording and local save | Implemented in code | Controller tests use a fake MediaRecorder and fake IndexedDB. A real-device recording has not been verified by this checkpoint. |
| Pause/resume clock and shared event timestamps | Unit-tested | Tests verify active-clock calculations and slide/pointer timestamps with a fake monotonic clock. Audio encoding alignment is not calibrated. |
| Pointer capture bounds and normalization | Unit-tested | Normalization and sampling are tested as pure functions; real pointer behavior over PDF.js canvas is not browser-tested. |
| Click classification | Partially implemented | A primary pointer-down is recorded immediately as a click; a press that becomes a drag may also be logged as a click. |
| Interrupted recording recovery | Unit-tested with fake IndexedDB | Real browser shutdown, quota, and refresh behavior are best-effort and unverified. |
| Transcription | Implemented in code; mocked tests cover it | Local faster-whisper provider, explicit upload, transcript panel, and SQLite persistence. Cached-model inference passed with synthetic silence; real speech accuracy remains unverified. |
| Student lecture player | Implemented; automated timeline logic tested | Real browser playback and alignment against an actual recording still need manual verification. |
| Bookmarks / saved moments | Not implemented | Contracts exist only; no UI or persistence. |
| Multi-device recording persistence | Not implemented | Recording data remains in one browser profile and origin. |

## Milestone 6 verification

- `frontend`: `npm test` passed, 3 test files and 24 tests.
- `frontend`: `npm run build` passed, including TypeScript checks and Vite production build.
- `backend`: `python -m pytest` passed, 13 tests.
- `backend`: `python -m pip check` passed with no broken requirements.
- Live checks passed: `GET /api/health` returned `status=ok` and `database=ok`; `GET /api/lectures` returned the existing lecture and its PDF URL; Vite returned HTTP 200.
- Browser review used the isolated in-app browser. Dashboard, existing lecture/PDF rendering and slide navigation, recording studio ready state, and student empty state rendered. The browser has no local recording. Opera access was denied by the computer-use boundary, so real playback and recording were not exercised.
- Real microphone behavior, pause/resume audio alignment, interruption after browser shutdown, actual transcription accuracy, and measured synchronization drift remain unverified. Automated tests use fake MediaRecorder/IndexedDB and mocked transcription responses.
- `npm audit` reports one high and one moderate React Router advisory. Its proposed fix is a major React Router 7 upgrade. The project remains on React Router 6 and needs a deliberate migration review before deployment.

### Recording Integrity verification

- `frontend`: `npm test` passed, 6 test files and 43 tests.
- `frontend`: `npm run build` passed, including TypeScript checks and Vite production build.
- `backend`: `python -m pytest` passed, 17 tests, including revision hashing/retention, PDF integrity checks, migration backfill, and audio duration validation.
- Real-browser tests of PDF replacement during/after recording, pause/resume audio alignment, seeking, and multiple pause boundaries have not been performed. Duration-ratio mapping is unit-tested but does not measure browser codec timing.

## Milestone 4 verification

- `frontend` tests: `npm test` passed, 2 test files and 15 tests.
- `frontend` build: `npm run build` passed, including `tsc -b` and Vite production build.
- `backend` tests: `python -m pytest` from the backend venv passed, 9 tests, including mocked transcription, timestamp validation, failure-safe retry, model errors, and SQLite persistence.
- Real-browser end-to-end tests: none ran in this checkpoint. The frontend tests use Node/Vitest, not browser automation. The backend tests use FastAPI's in-process `TestClient`, not a separately running HTTP server.
- A live microphone, actual browser PDF rendering, the complete click-to-capture flow, and real interruption recovery were not exercised in this checkpoint.

## Milestone 5 verification

- `frontend` tests: `npm test` passed, 3 test files and 21 tests. Playback timeline tests cover slide boundaries, transcript highlighting boundaries, seek clamping, captured pointer points/clicks, and absent pointer events.
- `frontend` build: `npm run build` passed, including TypeScript project checks and Vite production build.
- Backend: no code or API was changed for this milestone. The transcript API/storage was previously verified by the Milestone 4 backend suite; no backend test was rerun for Milestone 5.
- Real-browser end-to-end playback, real audio codec behavior, actual PDF rendering, and pointer-to-slide visual alignment have not been verified. See [MANUAL_TESTING.md](MANUAL_TESTING.md).

## Known limitations and technical risks

- **Audio timing:** MediaRecorder chunks arrive asynchronously. Their callback times are recorded against the active clock, but encoding and delivery offsets have not been measured. Do not treat this as frame-accurate synchronization.
- **Transcript timing:** Whisper segment timestamps are mapped to the recording's active duration supplied by the browser session. Pause/resume behavior in encoded audio has not been measured across browsers, so verify transcript timing with real recordings before treating it as precise.
- **Transcription speed and accuracy:** CPU inference can be slower than real time and the `base` model can misrecognize names, terminology, and quiet speech. There is no progress percentage; lecturers can correct individual transcript text segments in the saved recording panel.
- **First-use model download:** The default local model must be fetched from Hugging Face once. Network or disk-space issues block initial transcription; no audio is sent to the model host.
- **Whisper decoder compatibility:** PyAV is pinned below 19 because faster-whisper 1.2.1 still uses an `av.open` option removed in PyAV 19. Local cached-model inference with a generated silent WAV passes on the project environment.
- **Click classification:** The viewer records a primary pointer-down as a click. It does not wait to confirm a completed click, so a press-and-drag can be classified as a click.
- **Lecture status and duration:** Recording sessions remain local, so the lecture row in SQLite does not receive a finalized recording duration or status from the studio.
- **Interruption recovery:** The studio attempts to stop and save on component cleanup, while recovery uses chunks that reached IndexedDB. Browser process termination can interrupt that asynchronous work; recovery is best-effort.
- **Local storage:** Browser quota, eviction, site-data clearing, and profile changes can remove or interrupt recordings. There is no server backup.
- **Real-device coverage:** A real microphone and complete real-browser workflow have not been verified by automated tests or this checkpoint.
- **Persistence boundary:** Lecture metadata, PDFs, and transcript segments are server-persisted. Audio and pointer/slide data remain browser-local, so students need the same browser profile and origin used for recording. Multi-device playback requires a future persistence/API design.
- **Transcript authorization:** Transcript corrections are exposed by the local API and lecturer studio, but the application has no authentication or role system. The UI location is not a security boundary; do not expose this API to untrusted networks.
- **Deletion:** The app has no lecture or transcript deletion UI. Removing a local recording deletes its audio and event batches from IndexedDB but leaves its transcript in SQLite. Replaced PDF versions are retained in `backend/data/uploads/` until a cleanup/deletion flow exists.
- **Dependency audit:** `npm audit` currently reports React Router advisories at high and moderate severity. npm offers a major upgrade to React Router 7 as the fix. Do not treat the current local-only app as ready for public deployment until routing/security exposure is reviewed.
- **Playback timing:** Playback maps audio time to active event time by scaling against the two recorded durations, with the inverse mapping used for seeking. This avoids cumulative conversion drift and covers multiple pauses in aggregate, but it cannot correct local timing variation around pause boundaries. Real-browser synchronization accuracy remains unverified.
- **SQLite evolution:** A startup schema update backfills the current PDF revision for existing lecture records. There is no general migration framework. Existing overwritten PDF revisions cannot be recovered, and legacy browser recordings without a PDF hash cannot be verified against a specific PDF.

## Remaining milestones and recommended priorities

1. **Run real-recording checks:** Use [MANUAL_TESTING.md](MANUAL_TESTING.md) to record, transcribe, and play a lecture with actual speech and captured pointer/slide events. Measure offsets at multiple points before making any synchronization accuracy claim.
2. **Resolve privacy deletion:** Decide how a lecturer can delete a lecture, transcript, PDF versions, and all recordings across local storage before broader use.
3. **Review deployment risks:** Plan a React Router advisory fix, authentication/authorization boundary, dependency audit process, and SQLite migrations before network exposure.
4. **Consider broader device tests:** Check PDF rendering, microphone capture, storage quota/recovery, and keyboard operation on the target hackathon browsers and screen sizes.


The next work should verify local audio timing, transcription quality, and the complete student playback flow with a real recording.
# Visualization Script 6: Local AI flowchart prototype

- Added an explicit consent flow, one OpenAI Responses integration and a reviewable flowchart draft in the existing editor. Saving creates a new artifact with original draft metadata.
- The backend validates source membership, the PDF hash, image format and model output. It cannot independently verify client-rendered pixels or browser-held recording timing. No authentication or public deployment was added.
- An isolated browser fixture with a mocked provider verified consent, slide preview, cancellation, draft editing, saving and in-player display. Manual flowchart creation remained available. No live provider request was made.
- Frontend tests passed 73 tests across 12 files and the production build passed. Backend tests passed 30 tests and pip check found no broken requirements. The npm audit still reports one high and one moderate React Router advisory. No dependency upgrade was applied.
- See [AI_VISUALIZATION_INTEGRATION.md](AI_VISUALIZATION_INTEGRATION.md) for setup, limits and privacy details. Live provider quality, latency and quota behavior still need manual verification.


- Earlier provider update: AI flowchart generation used Gemini with GEMINI_API_KEY and explicit consent. Script 7 replaces that integration with OpenAI. Existing saved drafts remain readable.

## Script 7 quality checkpoint

The visualization workflow supports flowcharts, concept maps and bounded mathematical function plots. The provider is OpenAI GPT-5.4 mini only. Existing Gemini-generated artifacts remain readable. Automated provider tests use mocks. Live OpenAI generation and full browser interaction still require manual verification. See [the integration guide](AI_VISUALIZATION_INTEGRATION.md) and [demo script](DEMO_SCRIPT.md).

### Verification

The frontend suite passed 77 tests and the production build passed. The backend suite passed 36 tests. The backend dependency check found no broken requirements. The npm audit reported one high advisory in react-router and one moderate advisory in react-router-dom. Its suggested fix is a major upgrade, which was not applied.

A local browser fixture with mocked generation and storage verified selection of all three types, editing and saving, switching the player visualization, and cancellation. The fixture was removed afterward. No live OpenAI request was made. Live generation, source accuracy, narrow-screen layout and full keyboard navigation still need manual verification.


## Provider restored

Gemini 3.5 Flash-Lite is the sole visualization provider again, using `GEMINI_API_KEY`. All three visualization types remain available. Existing OpenAI and Gemini artifacts are preserved. Automated tests use mocked responses. Live Gemini generation for the new types remains unverified. See [the integration guide](AI_VISUALIZATION_INTEGRATION.md).

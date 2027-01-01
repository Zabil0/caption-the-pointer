# Caption the Pointer

An interactive lecture workspace that connects audio, PDF slides,
transcripts and the lecturer's recorded pointer movements.

## Features

- Lecture creation and PDF uploads
- Microphone recording with pause and resume
- Recorded pointer and click replay
- Local Whisper transcription
- Editable timestamped transcripts
- Synchronized student playback
- Interactive study timeline
- AI-assisted flowcharts, concept maps, function plots
  and formula explanations
- LaTeX formula rendering with KaTeX

## Technology

- React, TypeScript, Vite, Tailwind CSS
- PDF.js and KaTeX
- FastAPI, Python, SQLite
- MediaRecorder, Pointer Events and IndexedDB
- faster-whisper
- Gemini API for optional AI generation

## Requirements

- Node.js 20.19+ or 22.12+
- Python 3.14 recommended
- A modern browser with microphone support

## Run locally on Windows

### Backend

```powershell
cd backend
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload
```

### Frontend

Open a second PowerShell window.

```powershell
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173

API documentation is available at http://127.0.0.1:8000/docs

Stop either service with Ctrl+C.

## Optional Gemini integration

Set the API key in the backend PowerShell window before starting
FastAPI.

```powershell
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Gemini API key' -AsSecureString)).Password
```

Never commit your API key. AI generation requires explicit consent
to share selected lecture context with Gemini.

## How to use

1. Create a lecture and upload a PDF.
2. Open the recording studio and enable your microphone.
3. Record while presenting and pointing at slides.
4. Stop the recording and generate a transcript.
5. Correct transcript mistakes if necessary.
6. Open Student Workspace to replay the lecture.
7. Select a transcript segment to generate an optional study visual.

## Tests

Frontend

```powershell
cd frontend
npm test
npm run build
```

Backend

```powershell
cd backend
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest
```

## Data and privacy

Lecture metadata, PDFs and transcripts are stored under
`backend/data/`.

Audio and recorded events are stored in the browser's IndexedDB.
Playback currently requires the same browser profile and origin
used for recording.

Whisper runs locally after downloading model weights.
Gemini generation sends selected context only after confirmation.

This prototype has no authentication. Run the backend locally.

## Documentation

- [Product specification](PRODUCT_SPEC.md)
- [Design system](DESIGN.md)
- [Project status](PROJECT_STATUS.md)
- [Manual testing](MANUAL_TESTING.md)
- [AI integration](AI_VISUALIZATION_INTEGRATION.md)
- [Artifact contract](STUDY_ARTIFACT_CONTRACT.md)

## Limitations

- Recordings are local to the browser profile.
- Transcription and AI-generated formulas may need correction.
- Synchronization depends on browser audio timing.
- The application is intended for local demonstration.
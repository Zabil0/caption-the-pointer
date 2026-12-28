# AI visualizations

The local prototype uses Google’s Gemini API with `gemini-3.5-flash-lite`. Generate one flowchart, concept map or mathematical function plot at a time from the selected transcript segment. Manual flowcharts and concept maps remain available without a key.

The [model guide](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) and [structured output guide](https://ai.google.dev/gemini-api/docs/structured-output) describe the model and JSON output. Review [pricing](https://ai.google.dev/gemini-api/docs/pricing), [API terms](https://ai.google.dev/gemini-api/terms) and [logging documentation](https://ai.google.dev/gemini-api/docs/logs-datasets) before use. The request sets `store: false`, which does not override all provider data-use or retention policies. Free and paid service terms can differ. The Gemini Developer API terms restrict use in applications directed toward or likely accessed by people under 18. Use this prototype only in an eligible adult-only context.

## Windows setup

Set the key in the PowerShell window that runs the backend. The prompt hides the entered characters.

```powershell
cd D:\Caption-the-Pointer\backend
$env:GEMINI_API_KEY = [System.Net.NetworkCredential]::new('', (Read-Host 'Gemini API key' -AsSecureString)).Password
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Create a key in [Google AI Studio](https://aistudio.google.com/apikey). Start the frontend in a second window from the project root with `cd frontend` and `npm run dev`. Stop each service with Ctrl+C. Remove the key with `Remove-Item Env:GEMINI_API_KEY` after stopping the backend. Never put keys in frontend files, browser storage, source control or screenshots. The app does not load a dotenv file.

## Sharing and saving

Select a transcript segment in Student Workspace and choose Generate with AI. Choose the visualization type in the consent dialog. The notice shows the selected corrected text and slide preview. Optionally include the immediate previous and next segments. Confirm to send the selected texts, segment IDs and times, selected segment ID, PDF hash and slide number with one PNG image to Gemini. Transcript-only mode omits the image and slide number. Audio, full PDFs and unrelated lectures are not sent.

The backend checks the pinned PDF hash and lecture association, transcript text and recording membership, context limits and PNG structure. The server cannot independently verify that client-supplied pixels came from that PDF or that the browser's recording pin and slide timing are authentic. This is a local demo trust boundary.

Flowcharts use directed steps. Concept maps reuse the diagram editor and require labeled relationships. Function plots support linear, square, sigmoid, ReLU, tanh and exponential operations on ax + b. The model must find an explicit definition and axis bounds or decline. The app samples the bounded operation locally, with no expression execution or model-supplied points. A plot can be edited in the draft editor. Structural validation cannot prove that the formula, bounds or relationships match the source.

Saving creates a draft artifact with the original model output and evidence. Existing artifacts and revisions remain intact, including older OpenAI drafts. Review each claim and plot parameter against the pinned source before marking it reviewed.

## Limits and failure behavior

Generation allows up to three adjacent segments of 4,000 characters each, one PNG up to 2 MB and 1,600 pixels per side, ten nodes and sixteen connections. Plot parameters and bounds must be finite and within 100 in magnitude. Exponentials have an additional upper bound. Requests time out after 60 seconds. Missing keys, rate limits, malformed output and unavailable sources produce errors without saving. Canceling the browser request may not stop provider processing.

This prototype has no authentication or multi-user isolation. Keep the backend on loopback and obtain permission to share lecture material. Live Gemini generation for all three types requires manual verification.

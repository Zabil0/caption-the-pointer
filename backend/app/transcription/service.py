import os
from dataclasses import dataclass
from pathlib import Path
from threading import Lock
from typing import Protocol


@dataclass(frozen=True)
class RecognizedSegment:
    start: float
    end: float
    text: str


class Transcriber(Protocol):
    def transcribe(self, audio_path: Path) -> list[RecognizedSegment]: ...


class TranscriptionUnavailable(RuntimeError):
    pass


class FasterWhisperTranscriber:
    """CPU local Whisper adapter; models are loaded on first use and cached on disk."""

    def __init__(self) -> None:
        self._model = None
        self._load_lock = Lock()

    def transcribe(self, audio_path: Path) -> list[RecognizedSegment]:
        with self._load_lock:
            if self._model is None:
                try:
                    from faster_whisper import WhisperModel
                except ImportError as error:
                    raise TranscriptionUnavailable(
                        "Local transcription is not installed. Reinstall backend requirements."
                    ) from error

                model_name = os.getenv("CAPTION_WHISPER_MODEL", "base")
                model_directory = Path(__file__).resolve().parents[2] / "data" / "models"
                model_directory.mkdir(parents=True, exist_ok=True)
                try:
                    self._model = WhisperModel(
                        model_name,
                        device="cpu",
                        compute_type="int8",
                        download_root=str(model_directory),
                    )
                except Exception as error:
                    raise TranscriptionUnavailable(
                        "The local Whisper model could not be loaded. Check model download access and disk space."
                    ) from error

        try:
            results, _ = self._model.transcribe(
                str(audio_path),
                vad_filter=True,
                beam_size=5,
                condition_on_previous_text=False,
            )
            return [
                RecognizedSegment(float(item.start), float(item.end), item.text.strip())
                for item in results
                if item.text.strip() and float(item.no_speech_prob) < 0.6
            ]
        except Exception as error:
            raise RuntimeError(
                f"The local Whisper model could not decode this audio file "
                f"({type(error).__name__}: {str(error)[:240]})."
            ) from error


_transcriber: Transcriber | None = None


def get_transcriber() -> Transcriber:
    global _transcriber
    if _transcriber is None:
        _transcriber = FasterWhisperTranscriber()
    return _transcriber

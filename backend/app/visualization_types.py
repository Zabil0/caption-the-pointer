import math
import re
from typing import Literal

from pydantic import BaseModel, ConfigDict, model_validator


class StrictVisualModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class VisualEvidence(StrictVisualModel):
    source: Literal["transcript", "slide"]
    segment_id: str
    slide_number: int
    basis: Literal["direct", "interpretation", "ambiguous"]


class PlotDefinition(StrictVisualModel):
    name: str
    expression: str
    operation: Literal["linear", "square", "sigmoid", "relu", "tanh", "exp"]
    a: float
    b: float
    x_min: float
    x_max: float
    y_min: float
    y_max: float
    x_label: str
    y_label: str
    evidence: list[VisualEvidence]

    @model_validator(mode="after")
    def bounded(self):
        numbers = (self.a, self.b, self.x_min, self.x_max, self.y_min, self.y_max)
        if not all(math.isfinite(n) and abs(n) <= 100 for n in numbers):
            raise ValueError("Plot parameters must be finite and within 100")
        if self.x_max - self.x_min < 0.000001 or self.y_max - self.y_min < 0.000001:
            raise ValueError("Plot domains must be increasing")
        if not self.name.strip() or len(self.name) > 120 or not self.expression.strip() or len(self.expression) > 200:
            raise ValueError("Invalid plot label")
        if (not re.fullmatch(r"[a-zA-Z0-9 .,+*/()^=−-]+", self.expression)
                or any(word.lower() not in {"x", "y", "f", "e", "exp", "sigmoid", "relu", "tanh"}
                       for word in re.findall(r"[a-zA-Z]+", self.expression))):
            raise ValueError("Unsupported display expression")
        if any(len(label) > 60 for label in (self.x_label, self.y_label)) or not 1 <= len(self.evidence) <= 5:
            raise ValueError("Invalid plot evidence or axis labels")
        if self.operation == "exp" and max(self.a * self.x_min + self.b, self.a * self.x_max + self.b) > 20:
            raise ValueError("Exponential exceeds the supported range")
        return self


class PlotDraft(StrictVisualModel):
    title: str
    central_idea: str
    plot: PlotDefinition | None
    uncertainty: list[str]


class FormulaSymbol(StrictVisualModel):
    symbol: str
    meaning: str


class FormulaDefinition(StrictVisualModel):
    name: str
    expression: str
    explanation: str
    symbols: list[FormulaSymbol]
    basis: Literal["source", "background"]
    evidence: list[VisualEvidence]
    latex: str | None = None

    @model_validator(mode="after")
    def bounded(self):
        fields = [(self.name, 120), (self.expression, 300), (self.explanation, 1000)]
        fields.extend((s.symbol, 60) for s in self.symbols)
        fields.extend((s.meaning, 240) for s in self.symbols)
        if self.latex:
            fields.append((self.latex, 600))
        if (not 1 <= len(self.symbols) <= 8 or not 1 <= len(self.evidence) <= 5
                or any(not text.strip() or len(text) > limit or any(
                    token in text for token in ("<", ">", "`", "http://", "https://", "\x00")
                ) for text, limit in fields)):
            raise ValueError("Invalid formula explanation")
        return self


class FormulaDraft(StrictVisualModel):
    title: str
    central_idea: str
    formula: FormulaDefinition | None
    uncertainty: list[str]

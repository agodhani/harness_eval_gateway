"""Pass/fail grading of a cell's final text, independently of its rubric."""

import json
import re
from collections.abc import Iterator
from fractions import Fraction
from pathlib import Path
from typing import Annotated, Any, Literal, Self

import re2
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, ValidationError
from jsonschema.validators import extend
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, field_validator, model_validator

from scoring.a2ui import surface_text_values, validate_surface
from scoring.checkers import _resolve_jailed

PREFIX = "model:"
MAX_OUTPUT_BYTES = 256 * 1024
Text = Annotated[str, Field(min_length=1, max_length=2_000)]


class Check(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    name: Annotated[str, Field(min_length=1, max_length=100)]


class LiteralCheck(Check):
    check: Literal["contains", "not_contains"]
    text: Text


class RegexCheck(Check):
    check: Literal["regex"]
    pattern: Annotated[str, Field(min_length=1, max_length=500)]

    @field_validator("pattern")
    @classmethod
    def validate_pattern(cls, value: str) -> str:
        try:
            _compile_pattern(value)
        except (re2.error, UnicodeError) as exc:
            raise ValueError("invalid or unsupported RE2 regular expression") from exc
        return value


def _compile_pattern(pattern: str):
    options = re2.Options()
    options.log_errors = False
    return re2.compile(pattern, options=options)


class JsonCheck(Check):
    check: Literal["json"]


_SCHEMA_LEAF_KEYS = frozenset(
    {
        "type",
        "required",
        "enum",
        "const",
        "minimum",
        "maximum",
        "exclusiveMinimum",
        "exclusiveMaximum",
        "multipleOf",
        "minLength",
        "maxLength",
        "minItems",
        "maxItems",
        "minProperties",
        "maxProperties",
        "title",
        "description",
    }
)


def _multiple_of(
    validator: Any, divisor: float, instance: Any, schema: dict
) -> Iterator[ValidationError]:
    if not validator.is_type(instance, "number"):
        return
    if Fraction(str(instance)) % Fraction(str(divisor)):
        yield ValidationError(f"{instance!r} is not a multiple of {divisor!r}")


_SchemaValidator = extend(Draft202012Validator, {"multipleOf": _multiple_of})


def _schema_subset(node: Any, depth: int = 0) -> None:
    if isinstance(node, bool):
        return
    if not isinstance(node, dict) or depth > 20:
        raise ValueError("schema nodes must be objects or booleans, nested at most 20 levels")
    unexpected = node.keys() - _SCHEMA_LEAF_KEYS - {"properties", "items", "additionalProperties"}
    if unexpected:
        raise ValueError(f"unsupported schema keywords: {', '.join(sorted(unexpected))}")
    if "properties" in node:
        if not isinstance(node["properties"], dict):
            raise ValueError("schema properties must be an object")
        for child in node["properties"].values():
            _schema_subset(child, depth + 1)
    for key in ("items", "additionalProperties"):
        if key in node:
            _schema_subset(node[key], depth + 1)


class JsonSchemaCheck(Check):
    check: Literal["json_schema"]
    schema_: dict[str, Any] = Field(alias="schema")

    @field_validator("schema_")
    @classmethod
    def validate_schema(cls, value: dict[str, Any]) -> dict[str, Any]:
        _schema_subset(value)
        try:
            json.dumps(value, allow_nan=False)
            Draft202012Validator.check_schema(value)
        except (SchemaError, ValueError, RecursionError) as exc:
            raise ValueError("invalid JSON Schema") from exc
        return value


class LengthCheck(Check):
    check: Literal["length"]
    min_chars: Annotated[int, Field(ge=0)] | None = None
    max_chars: Annotated[int, Field(ge=0)] | None = None

    @model_validator(mode="after")
    def validate_bounds(self) -> Self:
        if self.min_chars is None and self.max_chars is None:
            raise ValueError("provide at least one length bound")
        if (
            self.min_chars is not None
            and self.max_chars is not None
            and self.min_chars > self.max_chars
        ):
            raise ValueError("min_chars must not exceed max_chars")
        return self


class SectionsCheck(Check):
    check: Literal["required_sections"]
    headings: Annotated[list[Text], Field(min_length=1, max_length=30)]


class A2uiCheck(Check):
    check: Literal["a2ui"]


class GroundingCheck(Check):
    check: Literal["grounding"]
    sources: dict[str, Annotated[str, Field(min_length=1, max_length=50_000)]]
    required_claims: Annotated[list[Text], Field(max_length=30)] = Field(default_factory=list)
    require_citations: bool = True
    require_quotes: bool = False
    judge: bool = False

    @field_validator("sources")
    @classmethod
    def validate_sources(cls, value: dict[str, str]) -> dict[str, str]:
        if not value or len(value) > 20 or sum(map(len, value.values())) > 100_000:
            raise ValueError("provide 1–20 sources with at most 100,000 characters in total")
        if any(not re.fullmatch(r"[\w.-]{1,64}", key) for key in value):
            raise ValueError(
                "source IDs must be 1–64 letters, numbers, underscores, dots or dashes"
            )
        return value

    @model_validator(mode="after")
    def validate_evidence(self) -> Self:
        if not (
            self.required_claims or self.require_citations or self.require_quotes or self.judge
        ):
            raise ValueError("require claims, citations, quotes, or a judge")
        return self


class StyleCheck(Check):
    check: Literal["style"]
    max_sentence_words: Annotated[int, Field(ge=1)] | None = None
    min_readability: Annotated[float, Field(ge=0, le=100)] | None = None
    banned_phrases: Annotated[list[Text], Field(max_length=30)] = Field(default_factory=list)
    max_passive_sentences: Annotated[int, Field(ge=0)] | None = None
    tone: Literal["formal", "neutral"] | None = None

    @model_validator(mode="after")
    def validate_rules(self) -> Self:
        if (
            self.max_sentence_words is None
            and self.min_readability is None
            and not self.banned_phrases
            and self.max_passive_sentences is None
            and self.tone is None
        ):
            raise ValueError("provide at least one writing style rule")
        return self


ModelCheck = Annotated[
    LiteralCheck
    | RegexCheck
    | JsonCheck
    | JsonSchemaCheck
    | LengthCheck
    | SectionsCheck
    | A2uiCheck
    | GroundingCheck
    | StyleCheck,
    Field(discriminator="check"),
]
ModelChecks = Annotated[list[ModelCheck], Field(max_length=30)]
MODEL_CHECKS = TypeAdapter(ModelChecks)


def dump_checks(checks: list[ModelCheck]) -> list[dict[str, Any]]:
    return MODEL_CHECKS.dump_python(checks, mode="json", by_alias=True, exclude_none=True)


def read_output(root: Path) -> tuple[str | None, str]:
    for rel in ("output.txt", "workspace/output.txt"):
        try:
            path = _resolve_jailed(root, rel)
        except RuntimeError:
            continue
        if path is None or not path.is_file():
            continue
        try:
            with path.open("rb") as handle:
                data = handle.read(MAX_OUTPUT_BYTES + 1)
            if len(data) > MAX_OUTPUT_BYTES:
                return None, "output.txt exceeds the 256 KiB check limit"
            return data.decode("utf-8"), ""
        except (OSError, UnicodeError):
            return None, "output.txt could not be read as UTF-8"
    return None, "output.txt not found"


def _reject_json_constant(value: str) -> None:
    raise ValueError(f"{value} isn't valid JSON")


def _json(text: str) -> Any:
    return json.loads(text, parse_constant=_reject_json_constant)


def _normalize(text: str) -> str:
    return " ".join(text.casefold().split())


_CITATION = re.compile(r"\[([\w.-]{1,64})\]")
_QUOTE = re.compile(r'(?:“([^”\n]+)”|"([^"\n]+)")(?:[^\S\n]*\[([\w.-]{1,64})\])?')


def _json_text_values(value: Any) -> Iterator[str]:
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for item in value.values():
            yield from _json_text_values(item)
    elif isinstance(value, list):
        for item in value:
            yield from _json_text_values(item)


def grounding_text_values(text: str) -> list[str]:
    try:
        value = _json(text)
    except ValueError:
        try:
            messages = [_json(line) for line in text.split("\n") if line.strip()]
        except ValueError:
            return [text]
        a2ui_values = surface_text_values(messages)
        return [text] if a2ui_values is None else a2ui_values
    a2ui_values = surface_text_values(value)
    return list(_json_text_values(value)) if a2ui_values is None else a2ui_values


def _grounding(check: GroundingCheck, text: str) -> tuple[bool, str]:
    values = grounding_text_values(text)
    normalized = [_normalize(value) for value in values]
    if not any(normalized):
        return False, "output contains no text evidence to ground"
    sources = {key: _normalize(value) for key, value in check.sources.items()}
    quotes = [quote for value in values for quote in _QUOTE.finditer(value)]
    citations = {
        citation
        for value in values
        for citation in _CITATION.findall(_QUOTE.sub(lambda m: f"[{m[3]}]" if m[3] else "", value))
    }
    for citation in sorted(citations - sources.keys()):
        return False, f"unknown source citation [{citation}]"
    if check.require_citations and not citations:
        return False, "no source citations found (expected [source-id])"
    if check.require_quotes and not quotes:
        return False, "no double-quoted evidence found"
    for index, quote in enumerate(quotes, 1):
        excerpt = _normalize(quote[1] or quote[2])
        candidates = [sources[quote[3]]] if quote[3] else sources.values()
        if not excerpt or not any(excerpt in source for source in candidates):
            return False, f"quote {index} is not supported by its source context"
    for index, claim in enumerate(check.required_claims, 1):
        claim = _normalize(claim)
        if not claim or not any(claim in value for value in normalized):
            return False, f"required claim {index} is absent from the output"
        if not any(claim in source for source in sources.values()):
            return False, f"required claim {index} is not present in the source context"
    return True, (
        f"{len(citations)} source ID(s), {len(quotes)} quote(s), and "
        f"{len(check.required_claims)} required claim(s) verified literally; "
        "uncited or paraphrased claims are not assessed"
    )


_WORD = re.compile(r"[A-Za-z]+(?:['’][A-Za-z]+)?")
_PASSIVE = re.compile(
    r"\b(?:am|is|are|was|were|be|been|being)\s+"
    r"(?:\w+ed|built|done|found|given|held|known|made|seen|sent|taken|written)\b",
    re.IGNORECASE,
)
_FORMAL = re.compile(
    r"\b(?:gonna|wanna|kinda|sorta|lol|omg)\b|\b\w+(?:n['’]t|['’](?:m|ve|ll|re|d))\b", re.IGNORECASE
)
_NEUTRAL = re.compile(r"!{1,}|\b(?:obviously|ridiculous|amazing|terrible)\b", re.IGNORECASE)
_HEADING = re.compile(r"^ {0,3}#{1,6}[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$")
_FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})(.*)$")


def _headings(text: str) -> set[str]:
    headings = set()
    fence = ""
    for line in text.splitlines():
        marker = _FENCE.match(line)
        if marker:
            if not fence:
                fence = marker[1]
            elif marker[1].startswith(fence) and not marker[2].strip():
                fence = ""
        elif not fence and (heading := _HEADING.match(line)):
            headings.add(_normalize(heading[1]))
    return headings


def _syllables(word: str) -> int:
    word = word.lower()
    count = len(re.findall(r"[aeiouy]+", word))
    return max(1, count - int(word.endswith("e") and not word.endswith("le")))


def _style(check: StyleCheck, text: str) -> tuple[bool, str]:
    normalized = _normalize(text)
    for index, phrase in enumerate(check.banned_phrases, 1):
        if _normalize(phrase) in normalized:
            return False, f"banned phrase {index} found"
    sentences = [(part, _WORD.findall(part)) for part in re.split(r"[.!?]+\s+|\n+", text)]
    sentences = [(part, words) for part, words in sentences if words]
    if not sentences:
        return False, "no English words found to assess"
    longest = max(len(words) for _, words in sentences)
    if check.max_sentence_words is not None and longest > check.max_sentence_words:
        return False, f"longest sentence has {longest} words (maximum {check.max_sentence_words})"
    passive = sum(bool(_PASSIVE.search(part)) for part, _ in sentences)
    if check.max_passive_sentences is not None and passive > check.max_passive_sentences:
        return (
            False,
            f"estimated {passive} passive sentences (maximum {check.max_passive_sentences})",
        )
    if check.tone and ({"formal": _FORMAL, "neutral": _NEUTRAL}[check.tone]).search(text):
        return False, f"output matches a non-{check.tone} tone heuristic"
    if check.min_readability is not None:
        words = [word for _, sentence in sentences for word in sentence]
        ease = (
            206.835
            - 1.015 * len(words) / len(sentences)
            - 84.6 * sum(_syllables(word) for word in words) / len(words)
        )
        if ease < check.min_readability:
            return (
                False,
                f"estimated Flesch reading ease {ease:.1f} (minimum {check.min_readability:g})",
            )
        return True, f"style rules met; estimated Flesch reading ease {ease:.1f}"
    return True, "configured writing style rules met (heuristic)"


_FENCED = re.compile(r"\A\s*```[\w-]*\n(.*?)\n?```\s*\Z", re.DOTALL)


def _fence_hint(text: str) -> str:
    """Why raw-JSON parsing failed when the only problem is a code fence —
    the commonest way a correct answer fails this check."""
    fenced = _FENCED.match(text)
    if fenced is None:
        return ""
    try:
        _json(fenced.group(1))
    except (ValueError, RecursionError):
        return ""
    return (
        ": it is wrapped in a Markdown code fence (```); the JSON inside is "
        "valid, but this check requires the raw output to parse"
    )


def _measure(check: ModelCheck, text: str) -> tuple[bool, str]:
    if isinstance(check, LiteralCheck):
        present = check.text in text
        return present == (check.check == "contains"), (
            "literal text found" if present else "literal text not found"
        )
    if isinstance(check, RegexCheck):
        matched = bool(_compile_pattern(check.pattern).search(text))
        return matched, "pattern matched" if matched else "pattern did not match"
    if isinstance(check, (JsonCheck, JsonSchemaCheck)):
        try:
            value = _json(text)
        except (ValueError, RecursionError):
            return False, "output is not a valid JSON document" + _fence_hint(text)
        if isinstance(check, JsonSchemaCheck):
            problem = next(_SchemaValidator(check.schema_).iter_errors(value), None)
            if problem is not None:
                path = "/".join(map(str, problem.absolute_path))
                return False, f"JSON Schema keyword {problem.validator} failed at /{path!r}"
            return True, "output satisfies the JSON Schema"
        return True, "output is valid JSON"
    if isinstance(check, LengthCheck):
        length = len(text)
        if check.min_chars is not None and length < check.min_chars:
            return False, f"{length} characters (minimum {check.min_chars})"
        if check.max_chars is not None and length > check.max_chars:
            return False, f"{length} characters (maximum {check.max_chars})"
        return True, f"{length} characters within configured bounds"
    if isinstance(check, SectionsCheck):
        headings = _headings(text)
        missing = [name for name in check.headings if _normalize(name) not in headings]
        return (
            (False, f"missing Markdown headings: {', '.join(missing)}")
            if missing
            else (True, "all required Markdown headings found")
        )
    if isinstance(check, A2uiCheck):
        try:
            return True, validate_surface(text)
        except (ValueError, TypeError, RecursionError) as exc:
            return False, str(exc)
    if isinstance(check, GroundingCheck):
        return _grounding(check, text)
    return _style(check, text)


def measure_checks(
    checks: list[ModelCheck], text: str | None, read_error: str
) -> list[tuple[str, dict[str, Any], bool, str]]:
    results = []
    for index, check in enumerate(checks):
        try:
            passed, detail = (False, read_error) if text is None else _measure(check, text)
        except (ValueError, ArithmeticError, RecursionError) as exc:
            passed, detail = False, f"check could not be evaluated ({type(exc).__name__})"
        results.append(
            (PREFIX + check.check, {"name": check.name, "index": index}, passed, detail[:500])
        )
    return results

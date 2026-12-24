import json

import pytest
from pydantic import ValidationError

from scoring.model_checks import (
    MAX_OUTPUT_BYTES,
    MODEL_CHECKS,
    dump_checks,
    measure_checks,
    read_output,
)


def measure(check, output):
    spec = {"name": "Example", **check}
    parsed = MODEL_CHECKS.validate_python([spec])
    assert dump_checks(parsed)[0]["check"] == spec["check"]
    [result] = measure_checks(parsed, output, "output missing")
    check_type, identity, verdict, detail = result
    assert check_type == "model:" + spec["check"]
    assert identity == {"name": "Example", "index": 0}
    assert detail
    return verdict, detail


@pytest.mark.parametrize(
    ("check", "output", "expected"),
    [
        ({"check": "contains", "text": "word"}, "a word", True),
        ({"check": "not_contains", "text": "word"}, "a word", False),
        ({"check": "regex", "pattern": r"^item-[0-9]+$"}, "item-17", True),
        ({"check": "json"}, '{"value": NaN}', False),
        ({"check": "json"}, '{"value": null}', True),
        (
            {"check": "json_schema", "schema": {"properties": {"a": {"type": "integer"}}}},
            '{"a": true}',
            False,
        ),
        ({"check": "length", "min_chars": 2, "max_chars": 2}, "áé", True),
        ({"check": "required_sections", "headings": ["Summary"]}, "## SUMMARY ##\n", True),
        ({"check": "required_sections", "headings": ["Summary"]}, "```md\n## Summary\n```", False),
        ({"check": "style", "min_readability": 50}, "I see a dog. It can run.", True),
        ({"check": "style", "max_sentence_words": 2}, "I see a dog.", False),
        ({"check": "style", "max_passive_sentences": 0}, "It was written by Sue.", False),
        ({"check": "style", "banned_phrases": ["big deal"]}, "A Big\nDeal.", False),
        ({"check": "style", "tone": "formal"}, "It isn't ready.", False),
        ({"check": "style", "tone": "neutral"}, "That's amazing!", False),
        ({"check": "json"}, None, False),
    ],
)
def test_output_and_style_checks(check, output, expected):
    assert measure(check, output)[0] is expected


@pytest.mark.parametrize(
    ("number", "expected"), [("0.3", True), ("-0.3", True), ("0.31", False)]
)
def test_json_schema_multiple_of_uses_exact_decimals(number, expected):
    check = {"check": "json_schema", "schema": {"properties": {"amount": {"multipleOf": 0.1}}}}
    passed, detail = measure(check, '{"amount": ' + number + '}')
    assert passed is expected
    if not expected:
        assert "multipleOf" in detail


@pytest.mark.parametrize(
    "bad_check",
    [
        {"check": "regex", "pattern": "["},
        {"check": "regex", "pattern": r"(a)\1"},
        {"check": "regex", "pattern": "(ab{500}){500}"},
        {"check": "length", "min_chars": 4, "max_chars": 3},
        {"check": "style"},
        {"check": "json_schema", "schema": {"items": {"$ref": "https://example.org"}}},
        {"check": "json_schema", "schema": {"type": "animal"}},
        {"check": "grounding", "sources": {"missing]id": "data"}},
    ],
)
def test_rejects_invalid_specs(bad_check):
    with pytest.raises(ValidationError):
        MODEL_CHECKS.validate_python([{"name": "bad", **bad_check}])


def test_regex_handles_repeating_branches_on_a_long_nonmatch():
    verdict, detail = measure({"check": "regex", "pattern": "(a+)+$"}, "a" * 20_000 + "!")
    assert verdict is False
    assert detail == "pattern did not match"


def test_grounding_checks_the_source_attached_to_a_quote():
    check = {
        "check": "grounding",
        "sources": {"weather": "The sky is blue.", "water": "The lake is clear."},
        "required_claims": ["sky is blue"],
        "require_quotes": True,
    }
    assert measure(check, "“The sky is blue.” [weather]")[0] is True
    verdict, detail = measure(check, "“The sky is blue.” [water]")
    assert not verdict
    assert "quote 1" in detail
    assert "unknown source" in measure(check, "“The sky is blue.” [invented]")[1]
    assert "required claim" in measure(check, "“The lake is clear.” [water]")[1]


def test_grounding_reads_json_string_values_not_keys_or_delimiters():
    check = {
        "check": "grounding",
        "sources": {"weather": "The sky is blue. The sky is green."},
        "required_claims": ["sky is blue"],
        "require_quotes": True,
    }
    value = {"[unknown]": [{"summary": '"The sky is blue." [weather]'}]}
    assert measure(check, json.dumps(value))[0] is True
    assert "no double-quoted evidence" in measure(
        check, json.dumps({"summary": "The sky is blue. [weather]"})
    )[1]
    assert "required claim 1 is absent" in measure(
        check, json.dumps({"sky is blue": '"The sky is green." [weather]'})
    )[1]
    assert "unknown source citation" in measure(
        check, json.dumps({"summary": '"The sky is blue." [unknown]'})
    )[1]


@pytest.mark.parametrize("encoding", ["surface", "array", "ndjson"])
def test_grounding_reads_a2ui_text_without_ids_or_bindings(encoding):
    components = [
        {"id": "[not-a-source]", "component": {
            "Text": {"text": {"literalString": "The sky is blue. [weather]", "path": "/alias"}}
        }}
    ]
    messages = [
        {"surfaceUpdate": {"surfaceId": "[different-id]", "components": components}},
        {"beginRendering": {"surfaceId": "[different-id]", "root": "[not-a-source]"}},
    ]
    output = {
        "surface": json.dumps({"root": "[not-a-source]", "components": components}),
        "array": json.dumps(messages),
        "ndjson": "\n".join(map(json.dumps, messages)),
    }[encoding]
    check = {"check": "grounding", "sources": {"weather": "The sky is blue. /alias"}}
    assert measure({**check, "required_claims": ["sky is blue"]}, output)[0] is True
    assert "required claim 1 is absent" in measure(
        {**check, "required_claims": ["/alias"]}, output
    )[1]


def test_grounding_reads_a2ui_bound_string_data_not_data_keys():
    output = json.dumps({"dataModelUpdate": {
        "surfaceId": "demo",
        "contents": [{"key": "nested", "valueMap": [
            {"key": "[not-a-source]", "valueString": "The sky is blue. [weather]"}
        ]}],
    }})
    check = {
        "check": "grounding",
        "sources": {"weather": "The sky is blue."},
        "required_claims": ["sky is blue"],
    }
    assert measure(check, output)[0] is True


@pytest.mark.parametrize(
    ("kind", "field", "text", "other_props"),
    [
        ("Image", "altText", "A blue sky", {"url": {"literalString": "[not-a-source]"}}),
        ("AudioPlayer", "description", "A weather report", {"url": {"path": "/audio"}}),
        ("DateTimeInput", "value", "2026-05-07", {"enableDate": True}),
        ("Slider", "label", "Cloud coverage", {"value": {"literalNumber": 3}}),
    ],
)
def test_grounding_reads_a2ui_display_fields(kind, field, text, other_props):
    props = {**other_props, field: {"literalString": text}}
    output = json.dumps({
        "root": "root",
        "components": [{"id": "root", "component": {kind: props}}],
    })
    check = {
        "check": "grounding",
        "sources": {"facts": text},
        "required_claims": [text],
        "require_citations": False,
    }
    assert measure(check, output)[0] is True


def test_grounding_keeps_generic_json_with_non_a2ui_components():
    check = {"check": "grounding", "sources": {"facts": "The sky is blue."}}
    output = json.dumps({"root": "category", "components": ["The sky is blue. [facts]"]})
    assert measure(check, output)[0] is True


def test_grounding_keeps_generic_json_with_empty_components():
    check = {
        "check": "grounding",
        "sources": {"facts": "The sky is blue."},
        "required_claims": ["sky is blue"],
    }
    output = json.dumps({
        "root": "category",
        "components": [],
        "summary": "The sky is blue. [facts]",
    })
    assert measure(check, output)[0] is True


def test_reads_prompt_then_workspace_output_but_not_symlink_escape(tmp_path):
    output = tmp_path / "artifact"
    workspace = output / "workspace"
    workspace.mkdir(parents=True)
    (workspace / "output.txt").write_text("workspace")
    assert read_output(output) == ("workspace", "")
    (output / "output.txt").write_text("prompt")
    assert read_output(output) == ("prompt", "")
    (output / "output.txt").write_bytes(b"a" * (MAX_OUTPUT_BYTES + 1))
    assert "limit" in read_output(output)[1]
    (output / "output.txt").unlink()
    (workspace / "output.txt").unlink()
    outside = tmp_path / "outside.txt"
    outside.write_text("different artifact")
    (workspace / "output.txt").symlink_to(outside)
    assert read_output(output) == (None, "output.txt not found")


def test_read_output_ignores_symlink_loop_and_checks_workspace(tmp_path):
    (tmp_path / "output.txt").symlink_to("output.txt")
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "output.txt").write_text("workspace")
    assert read_output(tmp_path) == ("workspace", "")


def test_a2ui_structural_checks():
    def surface(child="body", leaf=None):
        return [
            {
                "surfaceUpdate": {
                    "surfaceId": "demo",
                    "components": [
                        {
                            "id": "root",
                            "component": {"Column": {"children": {"explicitList": [child]}}},
                        },
                        {
                            "id": "body",
                            "component": leaf or {"Text": {"text": {"literalString": "Hi"}}},
                        },
                    ],
                }
            },
            {"beginRendering": {"surfaceId": "demo", "root": "root"}},
        ]

    check = {"check": "a2ui"}
    assert measure(check, json.dumps(surface()))[0] is True
    assert measure(check, "\n".join(map(json.dumps, surface())))[0] is True
    assert "unknown child" in measure(check, json.dumps(surface("typo")))[1]
    assert "cycle" in measure(check, json.dumps(surface("root")))[1]
    assert "unknown A2UI" in measure(check, json.dumps(surface(leaf={"Heading": {}})))[1]
    assert "missing text" in measure(check, json.dumps(surface(leaf={"Text": {}})))[1]


@pytest.mark.parametrize("action", [{}, {"name": 123}, {"name": "submit"}])
def test_a2ui_button_requires_a_named_action(action):
    output = json.dumps({
        "root": "button",
        "components": [
            {"id": "button", "component": {"Button": {"child": "label", "action": action}}},
            {"id": "label", "component": {"Text": {"text": {"literalString": "Submit"}}}},
        ],
    })
    passed, detail = measure({"check": "a2ui"}, output)
    assert passed is (action == {"name": "submit"})
    if not passed:
        assert "Button.action" in detail


@pytest.mark.parametrize(
    ("options", "expected"),
    [
        ([{"value": "red"}], False),
        ([{"label": {"literalString": "Red"}}], False),
        ([{"label": {"literalString": "Red"}, "value": 1}], False),
        ({"label": {"literalString": "Red"}, "value": "red"}, False),
        ([{"label": {"path": "/options/red"}, "value": "red"}], True),
    ],
)
def test_a2ui_multiple_choice_requires_labeled_options_with_values(options, expected):
    props = {"selections": {"path": "/selected"}, "options": options}
    output = json.dumps({
        "root": "choice",
        "components": [{"id": "choice", "component": {"MultipleChoice": props}}],
    })
    passed, detail = measure({"check": "a2ui"}, output)
    assert passed is expected
    if not expected:
        assert "MultipleChoice.options" in detail


def test_json_check_says_when_only_a_code_fence_broke_it():
    """A fenced answer still fails (the output is not raw JSON), but the
    reason names the fence so a 10/10 format score next to it is explicable."""
    check = MODEL_CHECKS.validate_python([{"name": "Valid JSON", "check": "json"}])
    fenced = '```json\n{"a": 1}\n```\n'
    [(_, _, passed, detail)] = measure_checks(check, fenced, "")
    assert passed is False
    assert "Markdown code fence" in detail
    [(_, _, passed, detail)] = measure_checks(check, "```json\n{oops}\n```", "")
    assert (passed, detail) == (False, "output is not a valid JSON document")
    [(_, _, passed, detail)] = measure_checks(check, "Here: {\"a\": 1}", "")
    assert (passed, detail) == (False, "output is not a valid JSON document")

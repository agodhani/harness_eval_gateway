"""Structural checks for one A2UI v0.8 standard-catalog surface."""

import json
from typing import Any

_REQUIRED = {
    "Text": ("text",),
    "Image": ("url",),
    "Icon": ("name",),
    "Video": ("url",),
    "AudioPlayer": ("url",),
    "Row": ("children",),
    "Column": ("children",),
    "List": ("children",),
    "Card": ("child",),
    "Tabs": ("tabItems",),
    "Divider": (),
    "Modal": ("entryPointChild", "contentChild"),
    "Button": ("child", "action"),
    "CheckBox": ("label", "value"),
    "TextField": ("label",),
    "DateTimeInput": ("value",),
    "Slider": ("value",),
    "MultipleChoice": ("selections", "options"),
}

_TEXT_PROPS = {
    "Text": ("text",),
    "Image": ("altText",),
    "AudioPlayer": ("description",),
    "CheckBox": ("label",),
    "TextField": ("label", "text"),
    "DateTimeInput": ("value",),
    "MultipleChoice": ("label",),
    "Slider": ("label",),
}
_OPERATIONS = {"surfaceUpdate", "beginRendering", "dataModelUpdate"}


def _bound_text(value: Any) -> list[str]:
    if isinstance(value, dict):
        value = value.get("literalString")
    return [value] if isinstance(value, str) else []


def _component_text(entries: Any) -> list[str]:
    values: list[str] = []
    if not isinstance(entries, list):
        return values
    for entry in entries:
        component = entry.get("component") if isinstance(entry, dict) else None
        if not isinstance(component, dict):
            continue
        for kind, props in component.items():
            if not isinstance(props, dict):
                continue
            for name in (*_TEXT_PROPS.get(kind, ()), "accessibilityLabel"):
                values.extend(_bound_text(props.get(name)))
            for group, name in (("tabItems", "title"), ("options", "label")):
                items = props.get(group)
                if isinstance(items, list):
                    for item in items:
                        if isinstance(item, dict):
                            values.extend(_bound_text(item.get(name)))
    return values


def _data_text(contents: Any) -> list[str]:
    values: list[str] = []
    if isinstance(contents, list):
        for item in contents:
            if isinstance(item, dict):
                values.extend(_bound_text(item.get("valueString")))
                values.extend(_data_text(item.get("valueMap")))
    return values


def surface_text_values(value: Any) -> list[str] | None:
    if isinstance(value, dict) and isinstance(value.get("root"), str):
        components = value.get("components")
        if isinstance(components, list) and components and all(
            isinstance(entry, dict) and isinstance(entry.get("component"), dict)
            for entry in components
        ):
            return _component_text(components)
    messages = value if isinstance(value, list) else [value]
    if not messages or not all(
        isinstance(message, dict)
        and len(message) == 1
        and next(iter(message)) in _OPERATIONS
        and isinstance(body := next(iter(message.values())), dict)
        and isinstance(body.get("surfaceId"), str)
        for message in messages
    ):
        return None
    values = []
    for message in messages:
        operation, body = next(iter(message.items()))
        if operation == "surfaceUpdate":
            values.extend(_component_text(body.get("components")))
        elif operation == "dataModelUpdate":
            values.extend(_data_text(body.get("contents")))
    return values


def _parse(text: str) -> Any:
    def invalid_constant(value: str):
        raise ValueError(f"{value} isn't valid JSON")

    try:
        try:
            return json.loads(text, parse_constant=invalid_constant)
        except json.JSONDecodeError:
            return [
                json.loads(line, parse_constant=invalid_constant)
                for line in text.splitlines()
                if line.strip()
            ]
    except ValueError as exc:
        raise ValueError("A2UI output must be JSON or newline-delimited JSON messages") from exc


def _unpack(value: Any) -> tuple[str, list]:
    if isinstance(value, dict):
        root, components = value.get("root"), value.get("components")
    elif isinstance(value, list):
        surface = root = None
        components = []
        for message in value:
            if not isinstance(message, dict) or len(message) != 1:
                raise ValueError("each A2UI message must have exactly one operation")
            operation, body = next(iter(message.items()))
            if operation not in _OPERATIONS:
                raise ValueError("expected surfaceUpdate, beginRendering, or dataModelUpdate")
            if not isinstance(body, dict) or not isinstance(body.get("surfaceId"), str):
                raise TypeError("A2UI operation is missing surfaceId")
            if not body["surfaceId"] or (surface is not None and body["surfaceId"] != surface):
                raise ValueError("A2UI messages must describe one surface")
            surface = body["surfaceId"]
            if operation == "surfaceUpdate":
                if not isinstance(body.get("components"), list):
                    raise ValueError("surfaceUpdate must contain a components list")
                components.extend(body["components"])
            elif operation == "beginRendering":
                if root is not None or not isinstance(body.get("root"), str):
                    raise ValueError("expected one beginRendering operation with a root ID")
                root = body["root"]
    else:
        raise TypeError("expected an A2UI surface or an array of A2UI messages")
    if not isinstance(root, str) or not root or not isinstance(components, list) or not components:
        raise ValueError("surface requires a root ID and nonempty components list")
    return root, components


def _children(kind: str, props: dict) -> list:
    if kind in {"Row", "Column", "List"}:
        children = props["children"]
        if (
            isinstance(children, dict)
            and set(children) == {"explicitList"}
            and isinstance(children["explicitList"], list)
        ):
            return children["explicitList"]
        if isinstance(children, dict) and set(children) == {"template"}:
            template = children["template"]
            if isinstance(template, dict) and isinstance(template.get("dataBinding"), str):
                return [template.get("componentId")]
        raise ValueError(f"{kind}.children must define an explicitList or template")
    if kind in {"Button", "Card"}:
        return [props["child"]]
    if kind == "Modal":
        return [props["entryPointChild"], props["contentChild"]]
    if kind == "Tabs":
        tabs = props["tabItems"]
        if not isinstance(tabs, list) or any(
            not isinstance(tab, dict) or tab.get("title") is None for tab in tabs
        ):
            raise ValueError("Tabs.tabItems must be a list of tabs with titles and children")
        return [tab.get("child") for tab in tabs]
    return []


def validate_surface(text: str) -> str:
    root, components = _unpack(_parse(text))
    tree: dict[str, list[str]] = {}
    for entry in components:
        if not isinstance(entry, dict) or not isinstance(entry.get("id"), str) or not entry["id"]:
            raise ValueError("each A2UI component requires a nonempty string ID")
        node_id = entry["id"]
        if node_id in tree:
            raise ValueError(f"duplicate component ID {node_id!r}")
        component = entry.get("component")
        if not isinstance(component, dict) or len(component) != 1:
            raise ValueError(f"component {node_id!r} needs exactly one component type")
        kind, props = next(iter(component.items()))
        if kind not in _REQUIRED:
            raise ValueError(f"unknown A2UI component type {kind!r}")
        if not isinstance(props, dict):
            raise TypeError(f"{kind} props must be an object")
        for prop in _REQUIRED[kind]:
            if props.get(prop) is None:
                raise ValueError(f"component {node_id!r} ({kind}) is missing {prop}")
        if kind == "Button":
            action = props["action"]
            if not isinstance(action, dict) or not isinstance(action.get("name"), str):
                raise ValueError("Button.action must include a string name")
        elif kind == "MultipleChoice":
            options = props["options"]
            if not isinstance(options, list) or any(
                not isinstance(option, dict)
                or not isinstance(option.get("label"), dict)
                or not isinstance(option.get("value"), str)
                for option in options
            ):
                raise ValueError(
                    "MultipleChoice.options must be a list of options with a label and string value"
                )
        children = _children(kind, props)
        if any(not isinstance(child, str) or not child for child in children):
            raise ValueError(f"component {node_id!r} has a malformed child reference")
        tree[node_id] = children
    if root not in tree:
        raise ValueError(f"root component {root!r} does not exist")
    parents: set[str] = set()
    for parent, children in tree.items():
        for child in children:
            if child not in tree:
                raise ValueError(f"component {parent!r} references unknown child {child!r}")
            if child == root:
                raise ValueError("root component cannot be a child (cycle)")
            if child in parents:
                raise ValueError(f"component {child!r} has more than one parent reference")
            parents.add(child)
    visited: set[str] = set()
    pending = [root]
    while pending:
        node = pending.pop()
        visited.add(node)
        pending.extend(tree[node])
    if visited != tree.keys():
        raise ValueError(
            "surface has components unreachable from the root (or a disconnected cycle)"
        )
    return f"valid A2UI v0.8 surface with {len(tree)} connected component(s)"

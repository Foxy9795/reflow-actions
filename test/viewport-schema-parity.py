"""Optional editor-schema check: python3 -m pip install jsonschema, then run this file."""
import copy
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from jsonschema import Draft202012Validator

root = Path(__file__).resolve().parents[1]
schema = json.loads((root / "contract.schema.json").read_text())
Draft202012Validator.check_schema(schema)
editor = Draft202012Validator(schema)
example = json.loads((root / "examples/receipt.json").read_text())

with TemporaryDirectory() as temp:
    for modes in (None, ["pointer"], ["keyboard"], ["pointer", "keyboard"]):
        for opted_in in (False, True):
            contract = copy.deepcopy(example)
            workflow = contract["workflows"][0]
            if modes is None:
                workflow.pop("modes", None)
            else:
                workflow["modes"] = modes
            if opted_in:
                # Only a later route has the option: the condition must scan all steps.
                workflow["routes"][-1]["steps"][-1]["keyboardMinViewportRatio"] = 0.9
            expected = not opted_in or (modes is not None and "keyboard" in modes)
            problems = list(editor.iter_errors(contract))
            fixture = Path(temp) / "receipt.json"
            fixture.write_text(json.dumps(contract))
            cli = subprocess.run(
                ["node", "bin/reflow-actions.mjs", "validate", str(fixture)],
                cwd=root, capture_output=True, text=True, timeout=10,
            )
            case = f"modes={modes!r}, opted_in={opted_in}"
            assert (not problems) is expected, (case, [error.message for error in problems])
            assert cli.returncode == (0 if expected else 2), (case, cli.stderr)
            if not expected:
                assert "keyboardMinViewportRatio: requires keyboard mode" in cli.stderr
            print(f"PASS {case}")

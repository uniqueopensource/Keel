"""Provision only an isolated, hash-locked validator in an authorized CI job."""
import importlib.metadata
import json
import os
from pathlib import Path
import platform
import struct
import subprocess
import sys
import sysconfig
import venv

EXPECTED = {
    "jsonschema": "4.26.0",
    "attrs": "26.1.0",
    "jsonschema-specifications": "2025.9.1",
    "referencing": "0.37.0",
    "rpds-py": "2026.6.3",
}
ARCH_TAGS = {
    "x64": {"x86_64", "amd64"},
    "arm64": {"aarch64", "arm64"},
}


def main():
    if len(sys.argv) != 2 or sys.argv[1] not in ARCH_TAGS:
        raise SystemExit("Expected native architecture: x64 or arm64")
    arch = sys.argv[1]
    tag = sysconfig.get_platform().lower()
    expected_python = (3, 13, 17) if sys.platform == "win32" and arch == "arm64" else (3, 13, 11)
    machine = platform.machine().lower()
    bits = struct.calcsize("P") * 8
    tag_ok = any(tag.endswith(x) for x in ARCH_TAGS[arch]) or (
        sys.platform == "darwin" and tag.endswith("universal2")
    )
    if (
        sys.version_info[:3] != expected_python
        or machine not in ARCH_TAGS[arch]
        or not tag_ok
        or bits != 64
    ):
        raise SystemExit(f"Unexpected native Python: expected {expected_python}/{arch}; "
                         f"actual {sys.version_info[:3]}/{machine}/{tag}/{bits}-bit")
    if not os.environ.get("RUNNER_TEMP") or not os.environ.get("GITHUB_ENV"):
        raise SystemExit("Run only in the authorized hosted qualification job")
    root = Path(os.environ["RUNNER_TEMP"]).resolve() / "keel-schema-validator"
    if root.exists() or root.is_symlink():
        raise SystemExit("Refusing to replace existing validator environment")
    # An isolated test dependency only, not a project runtime installation.
    venv.EnvBuilder(with_pip=True, symlinks=False).create(root)
    python = root / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    lock = Path(__file__).resolve().parent / "schema-requirements.txt"
    env = os.environ.copy()
    env["PIP_CONFIG_FILE"] = os.devnull
    subprocess.run(
        [
            str(python), "-I", "-m", "pip", "--isolated", "install",
            "--disable-pip-version-check", "--no-cache-dir", "--only-binary=:all:",
            "--index-url", "https://pypi.org/simple", "--require-hashes",
            "--no-deps", "--requirement", str(lock),
        ],
        check=True, env=env, timeout=180,
    )
    subprocess.run(
        [str(python), "-I", "-m", "pip", "--isolated", "check"],
        check=True, env=env, timeout=30,
    )
    result = subprocess.check_output(
        [
            str(python), "-I", "-c",
            "import json, importlib.metadata, jsonschema; "
            "assert jsonschema.Draft202012Validator; "
            "print(json.dumps({p: importlib.metadata.version(p) for p in "
            + repr(list(EXPECTED)) + "}))",
        ],
        text=True, timeout=30,
    )
    if json.loads(result) != EXPECTED:
        raise SystemExit("Unexpected independent JSON Schema validator versions")
    # Environment value for the next step, not a secret or a global PATH change.
    with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as f:
        f.write("KEEL_SCHEMA_PYTHON=" + str(python) + "\n")
    print("Pinned independent validator ready: " + json.dumps(EXPECTED, sort_keys=True))


if __name__ == "__main__":
    main()

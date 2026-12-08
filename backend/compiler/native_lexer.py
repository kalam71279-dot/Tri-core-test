"""Python bridge to the native Flex lexer used by compiler phase 1."""

from __future__ import annotations

import hashlib
import os
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from typing import Any

from .errors import CompilerException

_PHASE_DIR = Path(__file__).resolve().parent / "phases"
_BUILD_LOCK = threading.Lock()
_KEYWORD_LANGUAGES = {"c", "cpp", "java"}


def _find_tool(*names: str) -> str:
    for name in names:
        path = shutil.which(name)
        if path:
            return path
    raise RuntimeError(f"Native lexer requires one of these tools on PATH: {', '.join(names)}")


def _native_lexer_path() -> Path:
    flex = _find_tool("flex", "win_flex")
    compiler = _find_tool("gcc", "clang")
    lexer_source = _PHASE_DIR / "lexer.l"
    driver_source = _PHASE_DIR / "lexer_driver.c"
    compile_flags = ["-std=c11", "-D_POSIX_C_SOURCE=200809L", "-O2"]
    digest = hashlib.sha256(
        lexer_source.read_bytes()
        + driver_source.read_bytes()
        + flex.encode()
        + compiler.encode()
        + " ".join(compile_flags).encode()
    ).hexdigest()[:20]
    build_dir = Path(tempfile.gettempdir()) / "tri-core-native" / digest
    executable = build_dir / ("lexer.exe" if os.name == "nt" else "lexer")
    if executable.is_file():
        return executable

    with _BUILD_LOCK:
        if executable.is_file():
            return executable
        build_dir.mkdir(parents=True, exist_ok=True)
        generated_source = build_dir / "lexer.generated.c"
        flex_result = subprocess.run(
            [flex, "-o", str(generated_source), str(lexer_source)],
            capture_output=True,
            text=True,
            check=False,
        )
        if flex_result.returncode:
            raise RuntimeError(f"Flex failed to build the native lexer: {flex_result.stderr.strip()}")
        compile_result = subprocess.run(
            [compiler, *compile_flags, "-o", str(executable), str(driver_source), str(generated_source)],
            capture_output=True,
            text=True,
            check=False,
        )
        if compile_result.returncode:
            raise RuntimeError(f"C compiler failed to build the native lexer: {compile_result.stderr.strip()}")
    return executable


def _byte_to_character_position(source_bytes: bytes, byte_position: int) -> int:
    return len(source_bytes[:byte_position].decode("utf-8", errors="replace"))


def tokenize(source_code: str, language: str = "c") -> list[dict[str, Any]]:
    """Return the same token records as the compatibility lexer, using Flex."""
    normalized_language = language.lower()
    if normalized_language not in _KEYWORD_LANGUAGES:
        raise CompilerException("lexer", f"Unsupported language: {language}", 1, 1)

    try:
        lexer_path = _native_lexer_path()
    except RuntimeError:
        # Serverless runtimes may not include a system Flex/GCC toolchain.
        # The reference lexer preserves the same token contract without changing later phases.
        from .compatibility_phases.lexer import tokenize as reference_tokenize

        return reference_tokenize(source_code, normalized_language)

    source_bytes = source_code.encode("utf-8")
    process = subprocess.run(
        [str(lexer_path), normalized_language],
        input=source_bytes,
        capture_output=True,
        check=False,
    )
    if process.returncode:
        detail = process.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(detail or "Native lexer process failed")

    tokens: list[dict[str, Any]] = []
    for record in process.stdout.decode("ascii").splitlines():
        token_type, line_text, column_text, byte_position_text, value_hex = record.split("\t", 4)
        line = int(line_text)
        column = int(column_text)
        byte_position = int(byte_position_text)
        position = _byte_to_character_position(source_bytes, byte_position)
        value = bytes.fromhex(value_hex).decode("utf-8", errors="replace")
        if token_type == "ERROR":
            if position < len(source_code):
                value = source_code[position]
            raise CompilerException("lexer", f"Unexpected character {value!r}", line, column)
        tokens.append({
            "type": token_type,
            "value": value,
            "line": line,
            "column": column,
            "position": position,
        })
    return tokens

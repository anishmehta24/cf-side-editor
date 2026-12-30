"""Compiles and runs solutions for the Codeforces Side Editor extension.

Chrome starts this script when you press Run and talks to it over stdin/stdout
(native messaging: 4-byte length + JSON). It exits when the run ends or when
Chrome closes the pipe, which is how the Stop button works.
"""
import ctypes
import hashlib
import json
import os
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
from ctypes import wintypes
from pathlib import Path

WORK = Path(os.environ.get("LOCALAPPDATA", tempfile.gettempdir())) / "cf-side-editor"
MAX_OUTPUT = 16 * 1024 * 1024   # kill a program that prints more than this
SHOWN_OUTPUT = 60_000           # characters sent back per test (Chrome caps a message at 1 MB)
COMPILE_TIMEOUT = 60
NO_WINDOW = 0x08000000
GXX_FALLBACKS = [r"C:\msys64\ucrt64\bin", r"C:\msys64\mingw64\bin", r"C:\MinGW\bin", r"C:\mingw64\bin"]
CRASHES = {
    0xC0000005: "invalid memory access (index out of range or bad pointer?)",
    0xC00000FD: "stack overflow (recursion too deep?)",
    0xC0000094: "integer division by zero",
    0xC0000374: "heap corruption (wrote outside an array?)",
    0xC0000409: "the program aborted (uncaught exception, or out of memory?)",
}

kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)


class BasicLimits(ctypes.Structure):
    _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                ("LimitFlags", wintypes.DWORD), ("MinimumWorkingSetSize", ctypes.c_size_t),
                ("MaximumWorkingSetSize", ctypes.c_size_t), ("ActiveProcessLimit", wintypes.DWORD),
                ("Affinity", ctypes.c_size_t), ("PriorityClass", wintypes.DWORD),
                ("SchedulingClass", wintypes.DWORD)]


class ExtendedLimits(ctypes.Structure):
    _fields_ = [("Basic", BasicLimits), ("IoInfo", ctypes.c_uint64 * 6),
                ("ProcessMemoryLimit", ctypes.c_size_t), ("JobMemoryLimit", ctypes.c_size_t),
                ("PeakProcessMemoryUsed", ctypes.c_size_t), ("PeakJobMemoryUsed", ctypes.c_size_t)]


kernel32.CreateJobObjectW.restype = wintypes.HANDLE
kernel32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
kernel32.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
kernel32.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
kernel32.CloseHandle.argtypes = [wintypes.HANDLE]


def make_job(memory_mb=None):
    """A Windows job: everything in it dies when the handle closes, with an optional memory cap."""
    job = kernel32.CreateJobObjectW(None, None)
    info = ExtendedLimits()
    info.Basic.LimitFlags = 0x2000  # KILL_ON_JOB_CLOSE
    if memory_mb:
        info.Basic.LimitFlags |= 0x100  # PROCESS_MEMORY
        info.ProcessMemoryLimit = memory_mb * 1024 * 1024
    kernel32.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info))
    return job


def read_message():
    head = sys.stdin.buffer.read(4)
    if len(head) < 4:
        return None
    return json.loads(sys.stdin.buffer.read(struct.unpack("<I", head)[0]))


def send(message):
    data = json.dumps(message).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data)
    sys.stdout.buffer.flush()


def exit_when_chrome_disconnects():
    sys.stdin.buffer.read(1)
    os._exit(0)  # closes the job handle, which kills any running program


def tool(name):
    found = shutil.which(name)
    if not found and name == "g++":
        for folder in GXX_FALLBACKS:
            if Path(folder, "g++.exe").exists():
                found = str(Path(folder, "g++.exe"))
                break
    if not found:
        raise RuntimeError(f"{name} was not found. Install it, or add it to PATH and restart Chrome.")
    # programs built by g++ need the DLLs that sit next to it
    os.environ["PATH"] = str(Path(found).parent) + os.pathsep + os.environ["PATH"]
    return found


def compile_with(command, folder):
    job = make_job()
    proc = subprocess.Popen(command, cwd=folder, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, creationflags=NO_WINDOW)
    kernel32.AssignProcessToJobObject(job, int(proc._handle))
    try:
        out = proc.communicate(timeout=COMPILE_TIMEOUT)[0]
    except subprocess.TimeoutExpired:
        proc.kill()
        return False, "Compiling took more than 60 seconds."
    finally:
        kernel32.CloseHandle(job)
    text = out.decode("utf-8", "replace").replace(str(folder) + os.sep, "")
    return proc.returncode == 0, text[:SHOWN_OUTPUT]


def build(lang, code):
    """Returns (ok, compiler text, command to run). Unchanged code is not compiled again."""
    digest = hashlib.sha256(code.encode()).hexdigest()[:20]
    folder = WORK / f"{lang}-{digest}"
    done = folder / "ok.txt"
    if lang == "cpp":
        source, target = "main.cpp", [str(folder / "main.exe")]
        command = lambda: [tool("g++"), "-std=c++20", "-O2", "-Wall", "-Wl,--stack,268435456",
                           "main.cpp", "-o", "main.exe"]
    elif lang == "java":
        name = re.search(r"public\s+(?:final\s+)?class\s+(\w+)", code) or re.search(r"\bclass\s+(\w+)", code)
        if not name:
            return False, "No class found in the Java code.", None
        source, target = name[1] + ".java", [tool("java"), "-Xss64m", "-cp", str(folder), name[1]]
        command = lambda: [tool("javac"), "-encoding", "UTF-8", source]
    elif lang == "python":
        source, target = "main.py", [sys.executable, "-u", str(folder / "main.py")]
        command = lambda: [sys.executable, "-m", "py_compile", "main.py"]
    else:
        raise RuntimeError(f"Unknown language: {lang}")

    tool("g++") if lang == "cpp" else None
    if done.exists():
        folder.touch()
        return True, done.read_text("utf-8"), target
    folder.mkdir(parents=True, exist_ok=True)
    (folder / source).write_text(code, "utf-8", newline="\n")
    ok, text = compile_with(command(), folder)
    if ok:
        done.write_text(text, "utf-8")
    return ok, text, target


def run(command, text, limit_ms, memory_mb):
    """Runs one test. Killed at twice the time limit plus a second, so slow answers are still shown."""
    kill_after = limit_ms * 2 / 1000 + 1
    with tempfile.TemporaryDirectory(dir=WORK, ignore_cleanup_errors=True) as folder:
        paths = [Path(folder, n) for n in ("in", "out", "err")]
        paths[0].write_text(text, "utf-8", newline="\n")
        job = make_job(memory_mb)
        status = "ok"
        with open(paths[0], "rb") as fin, open(paths[1], "wb") as fout, open(paths[2], "wb") as ferr:
            start = time.perf_counter()
            proc = subprocess.Popen(command, cwd=folder, stdin=fin, stdout=fout, stderr=ferr,
                                    creationflags=NO_WINDOW)
            kernel32.AssignProcessToJobObject(job, int(proc._handle))
            while True:
                try:
                    proc.wait(0.05)
                    break
                except subprocess.TimeoutExpired:
                    if time.perf_counter() - start > kill_after:
                        status = "timeout"
                    elif max(p.stat().st_size for p in paths[1:]) > MAX_OUTPUT:
                        status = "output"
                    else:
                        continue
                    proc.kill()
                    proc.wait()
                    break
            elapsed = round((time.perf_counter() - start) * 1000)
        kernel32.CloseHandle(job)

        def shown(path):
            with open(path, "rb") as f:
                data = f.read(SHOWN_OUTPUT + 1)
            out = data[:SHOWN_OUTPUT].decode("utf-8", "replace").replace("\r\n", "\n")
            return out, len(data) > SHOWN_OUTPUT

        out, cut = shown(paths[1])
        err, _ = shown(paths[2])
    result = {"output": out, "stderr": err[:8000], "cut": cut, "ms": elapsed}
    if status == "ok" and proc.returncode:
        code = proc.returncode & 0xFFFFFFFF
        status = "crash"
        result["reason"] = CRASHES.get(code, f"exit code {code if code < 0x80000000 else hex(code)}")
    elif status == "ok" and elapsed > limit_ms:
        status = "slow"
    result["status"] = status
    return result


def clean_old_builds(keep=15):
    folders = sorted((p for p in WORK.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in folders[keep:]:
        shutil.rmtree(old, ignore_errors=True)


def main():
    kernel32.SetErrorMode(0x0003)  # no Windows crash pop-ups
    request = read_message()
    if not request:
        return
    threading.Thread(target=exit_when_chrome_disconnects, daemon=True).start()
    try:
        WORK.mkdir(parents=True, exist_ok=True)
        clean_old_builds()
        ok, text, command = build(request["lang"], request["code"])
        send({"type": "compiled", "ok": ok, "text": text})
        if ok:
            # the JVM reserves far more memory than it uses, so it runs without a cap
            memory = None if request["lang"] == "java" else request.get("memoryMb") or 256
            for i, test in enumerate(request["tests"]):
                send({"type": "result", "index": i, **run(command, test, request.get("limitMs") or 2000, memory)})
        send({"type": "done"})
    except Exception as error:
        send({"type": "error", "text": str(error)})
    sys.stdout.flush()
    os._exit(0)


if __name__ == "__main__":
    main()

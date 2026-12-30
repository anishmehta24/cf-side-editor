"""Tells Chrome (and Edge) where the runner is. Run with --remove to undo it."""
import json
import sys
import winreg
from pathlib import Path

NAME = "com.cf_side_editor.runner"
EXTENSION_ID = "mfbinfbgbpkgmagjkmmggofbnponlijp"
KEYS = [rf"Software\Google\Chrome\NativeMessagingHosts\{NAME}",
        rf"Software\Microsoft\Edge\NativeMessagingHosts\{NAME}"]
here = Path(__file__).resolve().parent

if "--remove" in sys.argv:
    for key in KEYS:
        try:
            winreg.DeleteKey(winreg.HKEY_CURRENT_USER, key)
        except FileNotFoundError:
            pass
    print("Runner removed.")
else:
    (here / "run-host.bat").write_text(f'@echo off\n"{sys.executable}" -u "%~dp0host.py"\n')
    manifest = here / f"{NAME}.json"
    manifest.write_text(json.dumps({
        "name": NAME,
        "description": "Compiles and runs code for Codeforces Side Editor",
        "path": str(here / "run-host.bat"),
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{EXTENSION_ID}/"],
    }, indent=2))
    for key in KEYS:
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, key) as handle:
            winreg.SetValueEx(handle, "", 0, winreg.REG_SZ, str(manifest))
    print("Runner installed. If you move this folder, run install.bat again.")

"""Install the built desktop app for the current user without sudo."""

import argparse
import os
from pathlib import Path
import tempfile

MARKER = 'X-KonturPlan-Local=true'


def put(path, data, mode):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as output:
        output.write(data)
        output.flush()
        os.fsync(output.fileno())
        temporary = Path(output.name)
    try:
        temporary.chmod(mode)
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('binary', type=Path)
    parser.add_argument('--sync-existing', action='store_true')
    args = parser.parse_args()
    data = Path(os.environ.get('XDG_DATA_HOME') or Path.home() / '.local/share')
    binary = Path.home() / '.local/bin/kontur-plan'
    desktop = data / 'applications/Kontur Plan.desktop'
    managed = desktop.exists() and MARKER in desktop.read_text()
    if args.sync_existing and not managed:
        return
    if not managed and (desktop.exists() or binary.exists()):
        raise SystemExit('Existing user installation found; refusing to overwrite it.')
    escaped = str(binary).replace('\\', '\\\\').replace('"', '\\"').replace('`', '\\`').replace('$', '\\$')
    entry = f'''[Desktop Entry]
Name=Kontur Plan
Type=Application
Exec="{escaped}"
Icon=kontur-plan
StartupWMClass=kontur-plan
Terminal=false
Categories=Office;
{MARKER}
'''
    put(binary, args.binary.read_bytes(), 0o755)
    put(desktop, entry.encode(), 0o644)
    icon = data / 'icons/hicolor/512x512/apps/kontur-plan.png'
    if not icon.exists():
        source_icon = Path(__file__).resolve().parents[1] / 'src-tauri/icons/icon.png'
        put(icon, source_icon.read_bytes(), 0o644)
    print('Installed for current user:', binary)


if __name__ == '__main__':
    main()

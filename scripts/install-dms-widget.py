"""Install the local Kontur Plan desktop plugin and place its first instance."""

import json
import os
from pathlib import Path
import sys
import tempfile

PLUGIN_ID = 'konturPlan'
INSTANCE_ID = 'dw_kontur_plan'


def write_atomic(path, data, mode):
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


def write_json(path, value):
    mode = path.stat().st_mode & 0o777 if path.exists() else 0o600
    write_atomic(path, (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode(), mode)


def main():
    repo = Path(__file__).resolve().parents[1]
    config = Path(os.environ.get('XDG_CONFIG_HOME') or Path.home() / '.config') / 'dms'
    state = Path(os.environ.get('XDG_STATE_HOME') or Path.home() / '.local/state') / 'dms'
    settings_path = config / 'settings.json'
    if not settings_path.is_file():
        raise SystemExit('DMS settings.json was not found. Start DMS before installing the widget.')
    plugin = config / 'plugins' / PLUGIN_ID
    sources = repo / 'dms' / 'KonturPlan'
    binary = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else repo / 'target/release/kontur-widget'
    for source, mode in [(sources / 'plugin.json', 0o644), (sources / 'KonturBoard.qml', 0o644), (sources / 'NotesBoard.qml', 0o644), (repo / 'src-tauri' / 'icons' / 'icon.png', 0o644), (binary, 0o755)]:
        name = 'kontur-widget' if source == binary else source.name
        write_atomic(plugin / name, source.read_bytes(), mode)

    settings = json.loads(settings_path.read_text())
    instances = settings.setdefault('desktopWidgetInstances', [])
    existing = next((item for item in instances if item.get('widgetType') == PLUGIN_ID), None)
    if existing:
        existing['enabled'] = True
        existing.setdefault('config', {}).update({
            'displayPreferences': ['all'],
            'showOnOverlay': False,
            'showOnOverview': False,
            'showOnOverviewOnly': False,
        })
    else:
        session_path = state / 'session.json'
        session = json.loads(session_path.read_text()) if session_path.exists() else {}
        session.setdefault('desktopWidgetInstancePositions', {})[INSTANCE_ID] = {
            '_synced': {'width': 660, 'height': 400, 'x': 0.015, 'y': 0.06, 'anchorX': 'end', 'anchorY': 'start'}
        }
        write_json(session_path, session)
        instances.insert(0, {
            'id': INSTANCE_ID, 'widgetType': PLUGIN_ID, 'name': 'Контур План', 'enabled': True,
            'config': {'displayPreferences': ['all'], 'showOnOverlay': False,
                       'showOnOverview': False, 'clickThrough': False, 'syncPositionAcrossScreens': True}
        })
    write_json(settings_path, settings)
    print('Installed:', plugin)


if __name__ == '__main__':
    main()

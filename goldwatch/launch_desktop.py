"""Desktop entry for the local Goldwatch dashboard."""
import ctypes
import json
import os
from pathlib import Path
import subprocess
import sys
import time
import urllib.request

ROOT = Path(__file__).resolve().parent
URL = 'http://127.0.0.1:8876/'
HTTP = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ready():
    try:
        with HTTP.open(URL + 'api/health', timeout=1) as response:
            return json.load(response).get('app') == 'goldwatch'
    except (OSError, ValueError):
        return False


def ensure_dashboard():
    if ready():
        return
    log = ROOT / 'local' / 'desktop-launch.log'
    log.parent.mkdir(exist_ok=True)
    with log.open('ab') as output:
        server = subprocess.Popen(
            [str(Path(sys.executable).with_name('python.exe')), '-X', 'utf8', str(ROOT / 'app.py')],
            cwd=ROOT.parent, stdin=subprocess.DEVNULL, stdout=output, stderr=subprocess.STDOUT,
            creationflags=subprocess.CREATE_NO_WINDOW,
        )
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if ready():
            return
        if server.poll() is not None:
            break
        time.sleep(.3)
    raise RuntimeError(f'看盘服务启动失败，请查看日志。\n{log}')


if __name__ == '__main__':
    try:
        ensure_dashboard()
        if '--dsh' in sys.argv:
            import dsh_link
            dsh_link.start()
            if '--check' not in sys.argv:
                os.startfile(dsh_link.URL)
        elif '--check' not in sys.argv:
            os.startfile(URL + ('?chat=1' if '--chat' in sys.argv else '#flow'))
    except Exception as error:
        if '--check' in sys.argv:
            raise
        ctypes.windll.user32.MessageBoxW(None, str(error), '金衡 · 黄金看盘', 0x10)
        sys.exit(1)

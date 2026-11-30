"""Export the reviewed UI as a single, offline-capable HTML artifact."""
from pathlib import Path
import base64
import json
import re

root = Path(__file__).resolve().parents[1]
dist = root / 'ui-prototype' / 'dist'
html = (dist / 'index.html').read_text(encoding='utf-8')
assets = {name: 'data:image/png;base64,' + base64.b64encode((dist / 'assets' / filename).read_bytes()).decode('ascii') for name, filename in [('gym', 'gym.png'), ('athlete', 'athlete.png')]}
html = re.sub(r'<link rel="stylesheet" href="([^" :]+)">', lambda match: '<style>\n' + (dist / match[1]).read_text(encoding='utf-8') + '\n</style>', html)
html = html.replace('<script src="data/exercise-muscles.js">', '<script>window.UI_ASSETS=' + json.dumps(assets) + ';</script>\n<script src="data/exercise-muscles.js">')
html = re.sub(r'<script src="([^" :]+)"></script>', lambda match: '<script>\n' + (dist / match[1]).read_text(encoding='utf-8').replace('</script', '<\\/script') + '\n</script>', html)
# Preserve third-party notices when sharing this single-file copy.
notices = '\n\n'.join(path.name + '\n' + path.read_text(encoding='utf-8') for path in sorted((dist / 'licenses').glob('*')))
html = html.replace('</body>', '<script type="text/plain" id="third-party-notices">\n' + notices.replace('</script', '<\\/script') + '\n</script>\n</body>')
output = root / '移动端UI原型.html'
output.write_text(html, encoding='utf-8')
print(f'Exported {output} ({output.stat().st_size:,} bytes)')

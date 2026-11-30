"""Export the reviewed UI as a single, offline-capable HTML artifact."""
from pathlib import Path
import base64
import json

root = Path(__file__).resolve().parents[1]
dist = root / 'ui-prototype' / 'dist'
html = (dist / 'index.html').read_text(encoding='utf-8')
css = (dist / 'app.css').read_text(encoding='utf-8')
js = (dist / 'app.js').read_text(encoding='utf-8')
assets = {name: 'data:image/png;base64,' + base64.b64encode((dist / 'assets' / filename).read_bytes()).decode('ascii') for name, filename in [('gym', 'gym.png'), ('athlete', 'athlete.png')]}
html = html.replace('<link rel="stylesheet" href="app.css">', '<style>\n' + css + '\n</style>')
html = html.replace('<script src="app.js"></script>', '<script>window.UI_ASSETS=' + json.dumps(assets) + ';</script>\n<script>\n' + js + '\n</script>')
output = root / '移动端UI原型.html'
output.write_text(html, encoding='utf-8')
print(f'Exported {output} ({output.stat().st_size:,} bytes)')

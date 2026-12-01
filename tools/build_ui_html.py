"""Export the reviewed UI as a single, offline-capable HTML artifact."""
from pathlib import Path
import base64
import json
import re

root = Path(__file__).resolve().parents[1]
dist = root / 'ui-prototype' / 'dist'
html = (dist / 'index.html').read_text(encoding='utf-8')
asset_files = [('gym', 'gym-interior-v2.webp'), ('athlete', 'athlete.png'), ('recovery', 'recovery-garden.webp'), ('kitchen', 'meal-kitchen.webp')]
assets = {name: 'data:image/' + ('webp' if filename.endswith('.webp') else 'png') + ';base64,' + base64.b64encode((dist / 'assets' / filename).read_bytes()).decode('ascii') for name, filename in asset_files}
html = re.sub(r'<link rel="stylesheet" href="([^" :]+)">', lambda match: '<style>\n' + (dist / match[1].split('?', 1)[0]).read_text(encoding='utf-8') + '\n</style>', html)
sprites = {path.stem: 'data:image/webp;base64,' + base64.b64encode(path.read_bytes()).decode('ascii') for path in sorted((dist / 'assets' / 'sprites').glob('*.webp'))}
manifest = (dist / 'data' / 'actor-sprites.js').read_text(encoding='utf-8')
names_block = re.search(r'const names = \{(.*?)\n\s*\};', manifest, re.S)
if names_block is None:
    raise ValueError('Cannot read sprite names from the runtime manifest')
expected_sprites = set(re.findall(r"\b([a-z][a-z0-9_]*)\s*:\s*'[^']+'", names_block[1]))
if not expected_sprites or set(sprites) != expected_sprites:
    missing = sorted(expected_sprites - set(sprites))
    extra = sorted(set(sprites) - expected_sprites)
    raise ValueError(f'Sprite assets differ from the runtime manifest: missing={missing}, extra={extra}')
html = html.replace('</head>', '<script>window.UI_ASSETS=' + json.dumps(assets) + ';window.UI_SPRITES=' + json.dumps(sprites) + ';</script>\n</head>')
html = re.sub(r'<script src="([^" :]+)"></script>', lambda match: '<script>\n' + (dist / match[1].split('?', 1)[0]).read_text(encoding='utf-8').replace('</script', '<\\/script') + '\n</script>', html)
# Preserve third-party notices when sharing this single-file copy.
notices = '\n\n'.join(path.name + '\n' + path.read_text(encoding='utf-8') for path in sorted((dist / 'licenses').glob('*')))
html = html.replace('</body>', '<script type="text/plain" id="third-party-notices">\n' + notices.replace('</script', '<\\/script') + '\n</script>\n</body>')
output = root / '移动端UI原型.html'
output.write_text(html, encoding='utf-8')
print(f'Exported {output} ({output.stat().st_size:,} bytes)')

"""Export the reviewed UI as a single, offline-capable HTML artifact."""
from pathlib import Path
import base64
import json
import re
import subprocess

root = Path(__file__).resolve().parents[1]
dist = root / 'ui-prototype' / 'dist'
html = (dist / 'index.html').read_text(encoding='utf-8')
asset_files = [('gym', 'gym-interior-v2.webp'), ('athlete', 'athlete.png'), ('recovery', 'recovery-garden.webp'), ('kitchen', 'meal-kitchen.webp'), ('gymVignette', 'gym-vignette-atlas.webp')]
assets = {name: 'data:image/' + ('webp' if filename.endswith('.webp') else 'png') + ';base64,' + base64.b64encode((dist / 'assets' / filename).read_bytes()).decode('ascii') for name, filename in asset_files}
html = re.sub(r'<link rel="stylesheet" href="([^" :]+)">', lambda match: '<style>\n' + (dist / match[1].split('?', 1)[0]).read_text(encoding='utf-8') + '\n</style>', html)
# Read the same manifest the browser executes. Historical strips remain in the
# repository, but only the currently referenced variants belong in this export.
manifest_code = "const fs=require('node:fs'),vm=require('node:vm'),c=vm.createContext({});vm.runInContext(fs.readFileSync(process.argv[1],'utf8'),c);process.stdout.write(JSON.stringify(c.FitnessSpriteData));"
manifest = json.loads(subprocess.check_output(['node', '-e', manifest_code, str(dist / 'data' / 'actor-sprites.js')], text=True, encoding='utf-8'))
sprites = {}
for sprite_id, animation in manifest['animations'].items():
    source = animation['src']
    if not re.fullmatch(r'assets/sprites/[a-z0-9_-]+\.webp', source):
        raise ValueError(f'Unexpected sprite path: {source}')
    sprites[sprite_id] = 'data:image/webp;base64,' + base64.b64encode((dist / source).read_bytes()).decode('ascii')
if not sprites:
    raise ValueError('The runtime sprite manifest is empty')
html = html.replace('</head>', '<script>window.UI_ASSETS=' + json.dumps(assets) + ';window.UI_SPRITES=' + json.dumps(sprites) + ';</script>\n</head>')
html = re.sub(r'<script src="([^" :]+)"></script>', lambda match: '<script>\n' + (dist / match[1].split('?', 1)[0]).read_text(encoding='utf-8').replace('</script', '<\\/script') + '\n</script>', html)
# Preserve third-party notices when sharing this single-file copy.
notices = '\n\n'.join(path.name + '\n' + path.read_text(encoding='utf-8') for path in sorted((dist / 'licenses').glob('*')))
html = html.replace('</body>', '<script type="text/plain" id="third-party-notices">\n' + notices.replace('</script', '<\\/script') + '\n</script>\n</body>')
output = root / '移动端UI原型.html'
output.write_text(html, encoding='utf-8')
print(f'Exported {output} ({output.stat().st_size:,} bytes)')

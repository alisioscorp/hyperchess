import re
def read(p): return open(p).read()

def strip_module(src):
    out=[]
    for line in src.split('\n'):
        if re.match(r'^\s*import\b', line): continue
        if re.match(r'^\s*export\s*\{', line): continue
        line = re.sub(r'^\s*export\s+(function|const|class)\b', r'\1', line)
        out.append(line)
    return '\n'.join(out)

engine   = strip_module(read('src/js/engine.js'))
ai       = strip_module(read('src/js/ai.js'))
geometry = strip_module(read('src/js/geometry.js'))
game     = strip_module(read('src/js/game.js'))
view3d   = strip_module(read('src/js/view3d.js')).replace('new OrbitControls(', 'new THREE.OrbitControls(')

html = read('src/index.html')
entry = strip_module(re.search(r'<script type="module">(.*?)</script>', html, re.S).group(1))

names = "EventDispatcher, MOUSE, Quaternion, Spherical, TOUCH, Vector2, Vector3, Plane, Ray, MathUtils"
orbit = read('src/vendor/OrbitControls.js')
orbit = re.sub(r"import\s*\{[\s\S]*?\}\s*from\s*['\"]three['\"];?", f"const {{ {names} }} = THREE;", orbit, count=1)
orbit = re.sub(r"export\s*\{\s*OrbitControls\s*\};?", "THREE.OrbitControls = OrbitControls;", orbit, count=1)
orbit = "(function(){\n" + orbit + "\n})();"
import os
three = read('src/vendor/three.min.js') if os.path.exists('src/vendor/three.min.js') \
        else read('node_modules/three/build/three.min.js')

app = (
"const E = (function(){\n" + engine +
"\n  return { startPosition, legalMoves, statusOf, applyMove, pieceMoves, inCheck, kingSquare, fold, colorOf, typeOf };\n})();\n"
"const Geom = (function(){\n" + geometry +
"\n  return { surfacePoint, flatPoint, cellToUV, cellCornersUV, normalAt, TAU };\n})();\n"
"const AI = (function(){\n" + ai +
"\n  return { chooseMove };\n})();\n"
"const Game = (function(){\n" + game +
"\n  return { GLYPH, subscribe, snapshot, getTopo, seamTargetsFor, onCell, newGame, setTopo, flipView, pulseSeam, setMode, setLevel };\n})();\n"
"const View3D = (function(){\n  const { surfacePoint, flatPoint, normalAt, TAU } = Geom;\n" + view3d +
"\n  return { init, setActive, isInited };\n})();\n"
"(function(){\n" + entry + "\n})();\n"
)

html = re.sub(r'<script type="importmap">.*?</script>\s*', '', html, flags=re.S)
html = re.sub(r'<script type="module">.*?</script>\s*', '', html, flags=re.S)
inject = "<script>\n"+three+"\n</script>\n<script>\n"+orbit+"\n</script>\n<script>\n"+app+"\n</script>\n"
html = html.replace('</body>', inject + '</body>')

# If a logo sits beside this build, bake it into the file as a data URI so the
# single HTML is fully self-contained (no sidecar image needed).
import base64
for logo, mime in [('alisios-logo.png','image/png'), ('alisios-logo.svg','image/svg+xml')]:
    if os.path.exists(logo):
        data = base64.b64encode(open(logo,'rb').read()).decode()
        html = html.replace('src="./alisios-logo.png"', f'src="data:{mime};base64,{data}"')
        print("embedded logo:", logo)
        break

if os.path.exists('alisios-favicon.png'):
    data = base64.b64encode(open('alisios-favicon.png','rb').read()).decode()
    html = html.replace('href="./alisios-favicon.png"', f'href="data:image/png;base64,{data}"')
    print("embedded favicon")

open('index.html','w').write(html)
open('/tmp/app_only.js','w').write(app)
print("standalone written:", len(html), "bytes")

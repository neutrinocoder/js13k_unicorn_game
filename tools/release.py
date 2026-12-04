"""The release build shared by every games site: see poki_build.py and crazygames_build.py.

Compared with the game as it runs from this folder, a release build:

  - loads the site's SDK, which the game then reports to (see src/host.js);
  - has no developer console and no cheats (src/dev.js is replaced by an empty stand-in);
  - drops everything between DEV:BEGIN and DEV:END markers in the page and the code
    (the link to the old js13k version, test helpers);
  - makes no request to anywhere but the site: the fonts are in fonts/;
  - is minified when terser is installed (npm ci), and loads its modules by plain relative paths
    (every upload gets an address of its own, so the version stamps that stamp.py writes are not
    needed).
"""
import io
import os
import re
import shutil
import subprocess
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

DEV_STUB = """// Release build: there are no developer tools.
export const DEV_TOOLS = false;
export const dev = () => ({});
export const devOpen = () => false;
export function toggleDev() {}
export function initDev() {}
export function devLabel() { return ''; }
"""


def read(path):
    return io.open(path, encoding='utf-8').read()


def write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    io.open(path, 'w', encoding='utf-8', newline='\n').write(text)


def build(name, sdk_tag, allowed_host):
    """Write build/<name>/ and build/angel-ascent-<name>.zip, loading the SDK in sdk_tag and
    allowing no outside address but allowed_host."""
    out = os.path.join(ROOT, 'build', name)
    zip_path = os.path.join(ROOT, 'build', 'angel-ascent-' + name + '.zip')
    if os.path.isdir(out):
        shutil.rmtree(out)
    os.makedirs(os.path.join(out, 'src'))

    # ---- the page
    html = read(os.path.join(ROOT, 'index.html'))
    html, n = re.subn(r'[ \t]*<!-- DEV:BEGIN -->.*?<!-- DEV:END -->\n?', '', html, flags=re.S)
    assert n >= 3, 'expected the DEV blocks in index.html'
    html, n = re.subn(r'<!-- STAMP:BEGIN.*?<!-- STAMP:END -->', '<script type="module" src="src/main.js"></script>', html, flags=re.S)
    assert n == 1
    html, n = re.subn(r'href="style\.css(\?v=\w+)?"', 'href="style.css"', html)
    assert n == 1
    assert '</head>' in html
    html = html.replace('</head>', sdk_tag + '\n</head>', 1)
    write(os.path.join(out, 'index.html'), html)

    # ---- styles and fonts
    css = read(os.path.join(ROOT, 'style.css'))
    css, n = re.subn(r'/\* DEV:BEGIN \*/.*?/\* DEV:END \*/\s*', '', css, flags=re.S)
    assert n == 1
    write(os.path.join(out, 'style.css'), css)
    shutil.copytree(os.path.join(ROOT, 'fonts'), os.path.join(out, 'fonts'))

    # ---- the code
    for f in sorted(os.listdir(os.path.join(ROOT, 'src'))):
        if not f.endswith('.js'):
            continue
        code = DEV_STUB if f == 'dev.js' else read(os.path.join(ROOT, 'src', f))
        code = re.sub(r'[ \t]*// DEV:BEGIN.*?// DEV:END[^\n]*\n?', '', code, flags=re.S)
        write(os.path.join(out, 'src', f), code)
    if os.path.isdir(os.path.join(ROOT, 'node_modules', 'terser')):
        subprocess.run(['node', os.path.join(ROOT, 'tools', 'minify.cjs'), os.path.join(out, 'src')], check=True)
    else:
        print('terser is not installed (run npm ci): the code is left unminified')

    # ---- checks: nothing left that the site would reject
    problems = []
    for folder, _, files in os.walk(out):
        for f in files:
            path = os.path.join(folder, f)
            if not f.endswith(('.js', '.css', '.html')):
                continue
            text = read(path)
            for url in re.findall(r'https?://[^\s"\'<>)]+', text):
                if allowed_host not in url and 'www.w3.org' not in url:
                    problems.append(f'{os.path.relpath(path, out)}: outside address {url}')
            for word in ('devcon', 'selfTest', 'classic/'):
                if word in text:
                    problems.append(f'{os.path.relpath(path, out)}: still mentions {word}')
    if problems:
        print('\n'.join(problems))
        sys.exit('the build is not clean')

    # ---- the zip
    if os.path.exists(zip_path):
        os.remove(zip_path)
    total = 0
    count = 0
    with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for folder, _, files in os.walk(out):
            for f in sorted(files):
                path = os.path.join(folder, f)
                total += os.path.getsize(path)
                count += 1
                z.write(path, os.path.relpath(path, out).replace(os.sep, '/'))
    print(f'build/{name}: {total // 1024} KB in {count} files')
    print(f'build/angel-ascent-{name}.zip: {os.path.getsize(zip_path) // 1024} KB')

#!/usr/bin/env python3
"""Erzeugt aus dem PHP-Projekt (vylarisdb-editor) die statische, offline-fähige Oberfläche für die Windows-App.

Aufruf:  python3 tools/build_www.py <Pfad zu vylarisdb-editor> <Pfad zu boxicons-Paket> <Pfad zu tailwind-Paket>
Ergebnis: ./www  (wird von der App als https://app.vylarisdb/ ausgeliefert)
Benötigt: PHP (nur zum Erzeugen, die App selbst braucht kein PHP), curl.
"""
import os, re, shutil, subprocess, sys, tempfile, time

src, boxi, tw = (os.path.abspath(p) for p in sys.argv[1:4])
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www')
out = os.path.abspath(out)
shutil.rmtree(out, ignore_errors=True)
tmp = tempfile.mkdtemp()
app = os.path.join(tmp, 'app')
shutil.copytree(src, app, ignore=shutil.ignore_patterns('classdata', 'config.php', 'templates', '_backup', '.git'))
open(os.path.join(tmp, 'setup.php'), 'w').write("""<?php chdir(%r); require 'lib.php';
write_config(['app_name'=>'VylarisDB Studio','extension'=>'vylarisdb','wf_extension'=>'vylarisworkflow','admin_user'=>'x','admin_hash'=>password_hash('x',PASSWORD_DEFAULT)]);""" % app)
subprocess.check_call(['php', os.path.join(tmp, 'setup.php')])
port = 8097
srv = subprocess.Popen(['php', '-S', f'127.0.0.1:{port}', '-t', app], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.2)
def get(path):
    return subprocess.check_output(['curl', '-s', f'http://127.0.0.1:{port}/{path}']).decode('utf-8')
try:
    pages = {'index.html': get('index.php'), 'workflow/index.html': get('workflow/index.php'), 'normalform/index.html': get('normalform/index.php')}
finally:
    srv.terminate()

os.makedirs(os.path.join(out, 'workflow'))
os.makedirs(os.path.join(out, 'normalform'))
for d in ('assets/css', 'assets/js', 'assets/vendor'):
    shutil.copytree(os.path.join(app, d), os.path.join(out, d))
shutil.copytree(os.path.join(app, 'workflow/assets'), os.path.join(out, 'workflow/assets'))
shutil.copytree(os.path.join(app, 'normalform/assets'), os.path.join(out, 'normalform/assets'))
for f in ('admin.js', 'auth.js', 'classguide.js', 'classtour.js', 'classui.js'):
    p = os.path.join(out, 'assets/js', f)
    if os.path.exists(p): os.remove(p)
shutil.rmtree(os.path.join(out, 'assets/css'), ignore_errors=True) if False else None
for f in ('admin.css', 'class.css', 'auth.css'):
    p = os.path.join(out, 'assets/css', f)
    if os.path.exists(p): os.remove(p)

shutil.copy(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'www_src', 'desktop.js'), os.path.join(out, 'assets/js/desktop.js'))

# Bibliotheken lokal statt von unpkg
bx = os.path.join(out, 'assets/vendor/boxicons'); os.makedirs(bx + '/css')
shutil.copy(os.path.join(boxi, 'css/boxicons.min.css'), bx + '/css/')
shutil.copytree(os.path.join(boxi, 'fonts'), bx + '/fonts')
for f in ('boxicons.eot', 'boxicons.svg', 'boxicons.ttf'):
    os.remove(os.path.join(bx, 'fonts', f))   # woff2/woff genügen für WebView2
twd = os.path.join(out, 'assets/vendor/tailwind'); os.makedirs(twd)
shutil.copy(os.path.join(tw, 'dist/index.global.js'), twd + '/browser.js')

def fix(html, depth):
    up = '../' * depth
    html = html.replace('https://unpkg.com/boxicons@2.1.4/css/boxicons.min.css', up + 'assets/vendor/boxicons/css/boxicons.min.css')
    html = html.replace('https://unpkg.com/@tailwindcss/browser@4', up + 'assets/vendor/tailwind/browser.js')
    # Verwaltung und Server-Links gibt es in der App nicht
    html = re.sub(r'\s*<a class="icon-btn" href="(\.\./)?setup\.php"[^>]*>.*?</a>', '', html, flags=re.S)
    html = html.replace('href="workflow/"', 'href="workflow/index.html"').replace('href="../index.php"', 'href="../index.html"')
    html = html.replace('href="normalform/"', 'href="normalform/index.html"').replace('href="../normalform/"', 'href="../normalform/index.html"').replace('href="../workflow/"', 'href="../workflow/index.html"')
    html = html.replace('</head>', f'<script src="{up}assets/js/desktop.js"></script>\n</head>', 1)
    html = html.replace('<html lang="de" data-theme="light">', '<html lang="de" data-theme="light" data-desktop="1">', 1)
    return html
pages['index.html'] = fix(pages['index.html'], 0)
pages['workflow/index.html'] = fix(pages['workflow/index.html'], 1)
pages['normalform/index.html'] = fix(pages['normalform/index.html'], 1)
for name, html in pages.items():
    assert 'unpkg.com' not in html and '.php' not in re.sub(r'<script[^>]*>.*?</script>', '', html, flags=re.S).replace('index.php', ''), name
    open(os.path.join(out, name), 'w', encoding='utf-8').write(html)

# Der Workflow springt nach einem Import in den Editor
wf = os.path.join(out, 'workflow/assets/js/wf.js')
s = open(wf, encoding='utf-8').read().replace("'../index.php'", "'../index.html'")
open(wf, 'w', encoding='utf-8').write(s)
shutil.rmtree(tmp, ignore_errors=True)
print('ok:', out)

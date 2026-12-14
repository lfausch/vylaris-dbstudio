#!/usr/bin/env python3
"""Typprüfung des C#-Codes ohne Windows: kompiliert den Code-Behind gegen die WPF-Referenzassemblies
(XAML wird nur auf Wohlgeformtheit geprüft; Felder aus x:Name werden als Stubs erzeugt).
Aufruf: python3 tools/verify_cs.py <Projektordner mit .csproj> <Ordner mit WPF-Referenzen> <Ordner mit WebView2 lib/net462> [<weitere Dateien>...]"""
import os, re, subprocess, sys, shutil, xml.etree.ElementTree as ET, glob

proj, wpf, wv2 = (os.path.abspath(p) for p in sys.argv[1:4])
extra = [os.path.abspath(p) for p in sys.argv[4:]]
work = '/tmp/verify_' + os.path.basename(proj)
shutil.rmtree(work, ignore_errors=True); os.makedirs(work)
NS = {'x': 'http://schemas.microsoft.com/winfx/2006/xaml'}
X = '{http://schemas.microsoft.com/winfx/2006/xaml}'
WPF = 'http://schemas.microsoft.com/winfx/2006/xaml/presentation'
stubs = []
for xaml in glob.glob(os.path.join(proj, '*.xaml')):
    root = ET.parse(xaml).getroot()   # wirft bei nicht wohlgeformtem XAML
    cls = root.get(X + 'Class')
    if not cls: continue
    ns, name = cls.rsplit('.', 1)
    base = 'System.Windows.Application' if root.tag.endswith('Application') else None
    fields = []
    for el in root.iter():
        n = el.get(X + 'Name') or el.get('Name')
        if not n: continue
        tag = el.tag
        m = re.match(r'\{(.*)\}(.*)', tag)
        uri, local = m.group(1), m.group(2)
        if uri == WPF:
            t = 'System.Windows.Controls.' + local if local not in ('Border',) else 'System.Windows.Controls.Border'
            if local in ('Path',): t = 'System.Windows.Shapes.Path'
            if local in ('Window',): continue
            if local in ('ScaleTransform','TranslateTransform','LinearGradientBrush'): t = 'System.Windows.Media.' + local
        else:
            t = 'Microsoft.Web.WebView2.Wpf.WebView2'
        fields.append(f'    internal {t} {n} = null!;')
    stubs.append(f'namespace {ns} {{ partial class {name} {{\n' + '\n'.join(fields) + '\n    public void InitializeComponent() {}\n} }')
open(os.path.join(work, 'Stubs.g.cs'), 'w').write('\n'.join(stubs))
refs = ''.join(f'<Reference Include="{os.path.basename(d)[:-4]}"><HintPath>{d}</HintPath></Reference>' for d in glob.glob(wpf + '/*.dll'))
refs += ''.join(f'<Reference Include="{os.path.basename(d)[:-4]}"><HintPath>{d}</HintPath></Reference>' for d in glob.glob(wv2 + '/Microsoft.Web.WebView2.*.dll'))
srcs = ''.join(f'<Compile Include="{f}"/>' for f in extra)
open(os.path.join(work, 'v.csproj'), 'w').write(f'''<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup><TargetFramework>net8.0</TargetFramework><Nullable>enable</Nullable><ImplicitUsings>enable</ImplicitUsings>
<OutputType>Library</OutputType><EnableDefaultCompileItems>false</EnableDefaultCompileItems><NoWarn>CA1416;CS1591;NU1701;MSB3277</NoWarn></PropertyGroup>
<ItemGroup><Compile Include="{proj}/*.cs"/><Compile Include="{work}/Stubs.g.cs"/>{srcs}</ItemGroup><ItemGroup>{refs}</ItemGroup></Project>''')
r = subprocess.run(['dotnet', 'build', os.path.join(work, 'v.csproj'), '-nologo', '-v', 'q', '-clp:NoSummary'], capture_output=True, text=True)
out = (r.stdout + r.stderr)
errs = sorted(set(l for l in out.splitlines() if ': error ' in l))
print('\n'.join(errs) if errs else 'OK: keine Fehler')
sys.exit(1 if errs else 0)

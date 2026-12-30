"""Packt die Zeichen-Bausteine und Schriften als TypeScript, damit der Server zur Laufzeit nichts nachladen muss.

Nur nötig, wenn sich eine Version ändert:
  npm i @resvg/resvg-wasm@2.6.2 @jsquash/jpeg@1.6.0 @jsquash/webp@1.5.0 @fontsource/{mona-sans,fraunces,nunito,anton}
  pip install fonttools brotli && python3 bauen.py <Pfad zu node_modules>
"""
import base64, gzip, io, json, pathlib, shutil, sys
from fontTools.ttLib import TTFont

quelle, ziel = pathlib.Path(sys.argv[1]), pathlib.Path(__file__).parent
packen = lambda b: base64.b64encode(gzip.compress(b, 9, mtime=0)).decode()

for name, js, wasm in [
    ("resvg", "@resvg/resvg-wasm/index.mjs", "@resvg/resvg-wasm/index_bg.wasm"),
    ("jpeg", "@jsquash/jpeg/codec/dec/mozjpeg_dec.js", "@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm"),
    ("webp", "@jsquash/webp/codec/dec/webp_dec.js", "@jsquash/webp/codec/dec/webp_dec.wasm"),
]:
    shutil.copy(quelle / js, ziel / f"{name}.js")
    (ziel / f"{name}-wasm.ts").write_text(f'export default "{packen((quelle / wasm).read_bytes())}";\n')

dateien, breiten = [], {}
for paket, familie, staerken in [("mona-sans", "Mona Sans", [400, 700, 900]), ("fraunces", "Fraunces", [400, 700]), ("nunito", "Nunito", [400, 800]), ("anton", "Anton", [400])]:
    breiten[familie] = {}
    for s in staerken:
        t = TTFont(quelle / f"@fontsource/{paket}/files/{paket}-latin-{s}-normal.woff2")
        t.flavor = None
        for n in list(t["name"].names):
            if n.nameID in (1, 16): n.string = familie
            elif n.nameID in (2, 17, 21, 22): t["name"].removeNames(nameID=n.nameID)
        puffer = io.BytesIO(); t.save(puffer)
        dateien.append(packen(puffer.getvalue()))
        em = t["head"].unitsPerEm
        breiten[familie][s] = {chr(c): round(t["hmtx"][g][0] * 1000 / em) for c, g in sorted(t.getBestCmap().items()) if c >= 32}
(ziel / "schriften.ts").write_text(
    "// Mona Sans, Fraunces, Nunito, Anton: SIL Open Font License 1.1\n"
    f"export const DATEIEN: string[] = {json.dumps(dateien)};\n"
    f"/** Breite je Zeichen in Tausendsteln der Schriftgröße */\nexport const BREITEN: Record<string, Record<string, Record<string, number>>> = {json.dumps(breiten, ensure_ascii=True, separators=(',', ':'))};\n")

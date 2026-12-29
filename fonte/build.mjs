#!/usr/bin/env node
/* Gera ../enxuga-pdf-v4.html (arquivo único, offline) a partir de app.html,
   embutindo as bibliotecas fixadas abaixo em gzip+base64.
   Uso: node build.mjs [--vendor <pasta com os .tgz já baixados>]
   Sem --vendor, baixa os pacotes do npm (rede só no build, nunca no uso). */
import {execFileSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import {fileURLToPath} from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const PACKAGES = {
  pdfjs: {spec: "pdfjs-dist@6.5.438", version: "6.5.438"},
  pdflib: {spec: "pdf-lib@1.17.1", version: "1.17.1"},
  qpdf: {spec: "@neslinesli93/qpdf-wasm@0.3.1", version: "0.3.1"},
};

const vendorArg = process.argv.indexOf("--vendor");
let work;
if (vendorArg >= 0) {
  work = process.argv[vendorArg + 1];
} else {
  work = fs.mkdtempSync(path.join(os.tmpdir(), "enxuga-build-"));
  console.log("Baixando pacotes fixados para", work);
  execFileSync("npm", ["pack", ...Object.values(PACKAGES).map(p => p.spec)],
    {cwd: work, stdio: "inherit"});
}
const tgz = fs.readdirSync(work).filter(f => f.endsWith(".tgz"));
const roots = {};
for (const [key, pkg] of Object.entries(PACKAGES)) {
  const name = pkg.spec.replace("@", "").replace("/", "-") + "-" + pkg.version + ".tgz";
  const file = tgz.find(f => f === name) || tgz.find(f => f.includes(pkg.version) && f.includes(key === "qpdf" ? "qpdf" : key === "pdflib" ? "pdf-lib" : "pdfjs"));
  if (!file) throw new Error("Pacote não encontrado: " + pkg.spec);
  const dest = path.join(work, "extract-" + key);
  fs.mkdirSync(dest, {recursive: true});
  execFileSync("tar", ["xzf", path.join(work, file), "-C", dest]);
  roots[key] = path.join(dest, "package");
}
const read = p => fs.readFileSync(p);
const gz64 = buf => zlib.gzipSync(buf, {level: 9}).toString("base64");

const resources = {};
const fontsDir = path.join(roots.pdfjs, "standard_fonts");
for (const f of fs.readdirSync(fontsDir))
  if (/\.(pfb|ttf)$/.test(f)) resources[f] = gz64(read(path.join(fontsDir, f)));
const wasmDir = path.join(roots.pdfjs, "wasm");
for (const f of ["openjpeg.wasm", "jbig2.wasm", "qcms_bg.wasm"])
  resources[f] = gz64(read(path.join(wasmDir, f)));

const payloads = {
  pdfjs: gz64(read(path.join(roots.pdfjs, "build/pdf.min.mjs"))),
  worker: gz64(read(path.join(roots.pdfjs, "build/pdf.worker.min.mjs"))),
  pdflib: gz64(read(path.join(roots.pdflib, "dist/pdf-lib.min.js"))),
  qpdfjs: gz64(read(path.join(roots.qpdf, "dist/qpdf.js"))),
  qpdfwasm: gz64(read(path.join(roots.qpdf, "dist/qpdf.wasm"))),
  resources,
};

const licenseFiles = [
  ["PDF.js " + PACKAGES.pdfjs.version + " (Apache-2.0)", path.join(roots.pdfjs, "LICENSE")],
  ["Fontes padrão Foxit (licença no pacote PDF.js)", path.join(fontsDir, "LICENSE_FOXIT")],
  ["Fontes Liberation (licença no pacote PDF.js)", path.join(fontsDir, "LICENSE_LIBERATION")],
  ["Decodificador OpenJPEG (licença no pacote PDF.js)", path.join(wasmDir, "LICENSE_OPENJPEG")],
  ["Decodificador JBIG2 (licença no pacote PDF.js)", path.join(wasmDir, "LICENSE_JBIG2")],
  ["qcms (licença no pacote PDF.js)", path.join(wasmDir, "LICENSE_QCMS")],
  ["pdf-lib " + PACKAGES.pdflib.version + " (MIT)", path.join(roots.pdflib, "LICENSE.md")],
  ["@neslinesli93/qpdf-wasm " + PACKAGES.qpdf.version + " (ISC); qpdf é Apache-2.0", path.join(roots.qpdf, "LICENSE")],
];
let licenses = "<!--\nLicenças das bibliotecas embutidas neste arquivo:\n";
for (const [title, file] of licenseFiles) {
  if (!fs.existsSync(file)) { console.warn("Licença não encontrada:", file); continue; }
  licenses += "\n==== " + title + " ====\n" + read(file).toString("utf8").replace(/-->/g, "-- >") + "\n";
}
licenses += "-->";

let html = fs.readFileSync(path.join(here, "app.html"), "utf8");
html = html
  .replace("/*__PAYLOADS__*/null", JSON.stringify(payloads))
  .replaceAll("__PDFJS_VERSION__", PACKAGES.pdfjs.version)
  .replaceAll("__PDFLIB_VERSION__", PACKAGES.pdflib.version)
  .replaceAll("__QPDF_WASM_VERSION__", PACKAGES.qpdf.version)
  .replace("<!--__LICENSES__-->", licenses);

const out = path.join(here, "..", "enxuga-pdf-v4.html");
fs.writeFileSync(out, html);
console.log("Gerado:", out, (html.length / 1048576).toFixed(2), "MB");

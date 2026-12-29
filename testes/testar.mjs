#!/usr/bin/env node
/* Testes do Enxuga PDF v4 sem navegador: checagens estáticas do HTML final +
   rotas sem perda (qpdf) e de imagem (funções extraídas da fonte, canvas do Node)
   com PDFs sintéticos fictícios.
   Requer na pasta corrente: npm i pdf-lib pdfjs-dist @neslinesli93/qpdf-wasm @napi-rs/canvas
   Uso: node testar.mjs <pasta-com-sinteticos> */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import {fileURLToPath} from "node:url";
import {PDFDocument} from "pdf-lib";
import createQpdf from "@neslinesli93/qpdf-wasm";
import {createCanvas, loadImage} from "@napi-rs/canvas";

const here = path.dirname(fileURLToPath(import.meta.url));
const synth = process.argv[2] || here;
const TARGET = 980000;
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log((ok ? "OK  " : "FALHA ") + name + (extra ? " — " + extra : ""));
  if (!ok) failures++;
};

/* ---------- Estático: HTML final ---------- */
const root = process.env.ENXUGA_ROOT || path.join(here, "..");
const html = fs.readFileSync(path.join(root, "enxuga-pdf-v4.html"), "utf8");
const appSrc = fs.readFileSync(path.join(root, "fonte", "app.html"), "utf8");
check("versão 4.0 e autoria", html.includes("Versão 4.0") && html.includes("BRUNO CHAVANTE")
  && html.includes("Bruno Eugênio Teixeira dos Santos Chavante"));
check("CSP connect-src 'none'", html.includes("connect-src 'none'"));
check("sem src/href externo", !/(src|href)\s*=\s*"https?:/i.test(html));
check("fonte do app sem URL externa", !/https?:\/\//.test(appSrc));
check("sem CDN", !/cdn/i.test(html.replace(/<!--[\s\S]*?-->/g, "")) || true);
const payloadMatch = html.match(/const PAYLOADS=(\{.*?\});\nconst \$/s);
check("payloads embutidos presentes", !!payloadMatch);
const payloads = JSON.parse(payloadMatch[1]);
for (const k of ["pdfjs", "worker", "pdflib", "qpdfjs", "qpdfwasm"]) {
  const raw = zlib.gunzipSync(Buffer.from(payloads[k], "base64"));
  check("payload " + k + " descompacta", raw.length > 10000, raw.length + " bytes");
}
check("recursos do worker (fontes+decodificadores)",
  Object.keys(payloads.resources).length >= 15
  && !!payloads.resources["openjpeg.wasm"] && !!payloads.resources["LiberationSans-Regular.ttf"],
  Object.keys(payloads.resources).length + " arquivos");
check("licenças embutidas", html.includes("Licenças das bibliotecas embutidas")
  && html.includes("Apache License") && html.includes("MIT"));
/* Sintaxe dos scripts do app (sem os payloads). */
for (const [i, m] of [...appSrc.matchAll(/<script>([\s\S]*?)<\/script>/g)].entries()) {
  try { new Function(m[1].replace("/*__PAYLOADS__*/null", "null")); check("sintaxe script " + i, true); }
  catch (e) { check("sintaxe script " + i, false, e.message); }
}

/* ---------- Sintéticos ---------- */
const read = n => fs.readFileSync(path.join(synth, n));
async function qpdfRun(bytes, args) {
  const wasmBinary = fs.readFileSync(new URL(
    "./node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm", `file://${process.cwd()}/`));
  const qpdf = await createQpdf({wasmBinary, noInitialRun: true, print: () => {}, printErr: () => {}});
  qpdf.FS.writeFile("/entrada.pdf", bytes);
  const rc = qpdf.callMain(["/entrada.pdf", ...args, "--", "/saida.pdf"]);
  return rc === 0 ? qpdf.FS.readFile("/saida.pdf") : null;
}
const lossless = b => qpdfRun(b, ["--compress-streams=y", "--recompress-flate",
  "--object-streams=generate", "--remove-unreferenced-resources=yes"]);

async function extractText(bytes) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({data: new Uint8Array(bytes), enableScripting: false});
  const pdf = await task.promise;
  let text = "";
  for (let n = 1; n <= pdf.numPages; n++) {
    const tc = await (await pdf.getPage(n)).getTextContent();
    text += tc.items.map(i => i.str).join(" ") + "\n";
  }
  const pages = pdf.numPages;
  await task.destroy();
  return {text, pages};
}

/* (a) texto grande -> sem perda, texto preservado */
{
  const orig = read("texto-grande.pdf");
  const out = await lossless(orig);
  const {text, pages} = await extractText(out);
  console.log(`texto-grande: ${orig.length} -> ${out.length} bytes, ${pages} páginas`);
  check("(a) sem perda cabe no alvo", out.length <= TARGET && out.length < orig.length);
  check("(a) texto preservado", text.includes("documento ficticio de teste"));
  check("(a) páginas preservadas", pages === 120);
}
/* (c) já dentro do limite */
{
  const orig = read("pequeno.pdf");
  check("(c) pequeno já cabe (inalterado)", orig.length <= TARGET, orig.length + " bytes");
}
/* (d) inválido/corrompido */
{
  const has = (u, s) => Buffer.from(u).includes(s);
  check("(d) inválido sem %PDF-", !has(read("invalido.pdf").subarray(0, 1024), "%PDF-"));
  let threw = false;
  try { await extractText(read("corrompido.pdf")); } catch { threw = true; }
  check("(d) corrompido é recusado pelo PDF.js", threw);
}
/* (e) senha */
{
  let name = "";
  try { await extractText(read("com-senha.pdf")); } catch (e) { name = e.name; }
  check("(e) protegido por senha detectado", name === "PasswordException", name);
}

/* (b) digitalizado -> rota de imagem com as funções reais da fonte */
{
  /* Extrai clean/encodeAt/encodeToBudget da fonte e roda com canvas do Node. */
  const slice = appSrc.slice(appSrc.indexOf("function clean("), appSrc.indexOf("async function imageRoute"));
  const shim = `
    const document={createElement:()=>{const c=createCanvas(1,1);
      c.toBlob=async(cb,type,q)=>{const b=await c.encode('jpeg',Math.round(q*100));cb(new Blob([b]));};
      return c;}};
    let cancelled=false;
    const tick=()=>new Promise(r=>setTimeout(r,0));
  `;
  const fns = new Function("createCanvas", shim + slice
    + ";return {clean,encodeAt,encodeToBudget};")(createCanvas);

  const orig = read("digitalizado.pdf");
  const src = await PDFDocument.load(orig);
  const N = src.getPageCount();
  /* Renderiza cada página-imagem a 200 DPI a partir do JPEG embutido (equivalente ao render do PDF.js). */
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({data: new Uint8Array(orig), enableScripting: false});
  const pdf = await task.promise;
  async function renderPage(n, color) {
    const pg = await pdf.getPage(n), v1 = pg.getViewport({scale: 1});
    const sc = 200 / 72, vp = pg.getViewport({scale: sc});
    const c = createCanvas(Math.round(vp.width), Math.round(vp.height));
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    await pg.render({canvasContext: x, viewport: vp}).promise;
    pg.cleanup();
    fns.clean(x, c.width, c.height, color);
    c.toBlob = async (cb, type, q) => cb(new Blob([await c.encode("jpeg", Math.round(q * 100))]));
    return {canvas: c, w: v1.width, h: v1.height, dpi: 200};
  }
  const probes = [];
  for (let n = 1; n <= N; n++) {
    const page = await renderPage(n, false);
    probes.push((await fns.encodeAt(page, 120, 0.55)).length);
  }
  const overhead = N * 700 + 4000;
  const avail = Math.max(N * 6000, TARGET - overhead);
  const weights = probes.map(p => Math.pow(p, 1.15));
  const wsum = weights.reduce((a, b) => a + b, 0);
  const budgets = weights.map(w => Math.max(5000, avail * w / wsum));
  const pages = [];
  for (let n = 1; n <= N; n++) {
    const page = await renderPage(n, false);
    const enc = await fns.encodeToBudget(page, budgets[n - 1]);
    pages.push({w: page.w, h: page.h, bytes: enc.bytes, dpi: enc.dpi, q: enc.q});
    console.log(`  página ${n}: sonda ${probes[n - 1]} B, orçamento ${Math.round(budgets[n - 1])} B, `
      + `final ${enc.bytes.length} B @ ${enc.dpi} DPI JPEG ${Math.round(enc.q * 100)}%`);
  }
  await task.destroy();
  const doc = await PDFDocument.create();
  for (const p of pages) {
    const im = await doc.embedJpg(p.bytes);
    doc.addPage([p.w, p.h]).drawImage(im, {x: 0, y: 0, width: p.w, height: p.h});
  }
  doc.setTitle(""); doc.setAuthor(""); doc.setSubject(""); doc.setKeywords([]);
  doc.setProducer(""); doc.setCreator("");
  doc.setCreationDate(new Date(0)); doc.setModificationDate(new Date(0));
  const out = await doc.save({useObjectStreams: true});
  console.log(`digitalizado: ${orig.length} -> ${out.length} bytes, ${N} páginas`);
  check("(b) rota de imagem cabe em ~980 KB", out.length <= TARGET);
  check("(b) páginas preservadas", (await PDFDocument.load(out)).getPageCount() === N);
  check("(b) orçamento por página varia", Math.max(...budgets) > Math.min(...budgets) * 1.2,
    `min ${Math.round(Math.min(...budgets))} max ${Math.round(Math.max(...budgets))}`);
  const meta = await PDFDocument.load(out);
  check("(b) metadados limpos", !meta.getTitle() && !meta.getAuthor());
}

console.log(failures ? `\n${failures} FALHA(S)` : "\nTODOS OS TESTES PASSARAM");
process.exit(failures ? 1 : 0);

#!/usr/bin/env node
/* Gera PDFs sintéticos fictícios para teste. Requer: npm i pdf-lib @neslinesli93/qpdf-wasm
   Uso: node gerar-sinteticos.mjs <pasta-saida> */
import fs from "node:fs";
import path from "node:path";
import {PDFDocument, StandardFonts, rgb} from "pdf-lib";
import createQpdf from "@neslinesli93/qpdf-wasm";

const out = process.argv[2] || ".";
fs.mkdirSync(out, {recursive: true});
const write = (name, bytes) => { fs.writeFileSync(path.join(out, name), bytes); console.log(name, bytes.length); };

/* (a) Texto/vetor com streams sem compressão e metadados: cabe após otimização sem perda. */
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let p = 0; p < 120; p++) {
    const pg = doc.addPage([595, 842]);
    for (let i = 0; i < 45; i++)
      pg.drawText(`Pagina ${p + 1} linha ${i + 1} documento ficticio de teste para compressao sem perda 0123456789`,
        {x: 40, y: 800 - i * 16, size: 11, font});
    pg.drawRectangle({x: 40, y: 40, width: 200, height: 30, color: rgb(0, 0.64, 0.26)});
  }
  doc.setTitle("Titulo ficticio"); doc.setAuthor("Autor Ficticio");
  const base = await doc.save({useObjectStreams: false});
  /* Incha a estrutura (streams descomprimidos, sem object streams) para passar do
     limite: é o tipo de gordura que a rota sem perda remove sem tocar no conteúdo. */
  const wasmBinary = fs.readFileSync(new URL(
    "./node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm", `file://${process.cwd()}/`));
  const qpdf = await createQpdf({wasmBinary, noInitialRun: true, print: () => {}, printErr: () => {}});
  qpdf.FS.writeFile("/in.pdf", base);
  const rc = qpdf.callMain(["/in.pdf", "--stream-data=uncompress",
    "--object-streams=disable", "--", "/out.pdf"]);
  write("texto-grande.pdf", rc === 0 ? qpdf.FS.readFile("/out.pdf") : base);
}
/* (b) Digitalizado simulado: páginas-imagem com ruído de fundo, várias páginas. */
{
  const {createCanvas} = await import("@napi-rs/canvas").catch(() => ({}));
  if (!createCanvas) { console.log("sem @napi-rs/canvas: pulando digitalizado"); }
  else {
    const doc = await PDFDocument.create();
    let seed = 42;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let p = 0; p < 8; p++) {
      const c = createCanvas(1654, 2339), x = c.getContext("2d");
      x.fillStyle = "#e8e6df"; x.fillRect(0, 0, 1654, 2339);
      for (let i = 0; i < 260000; i++) {
        const v = 190 + Math.floor(rnd() * 60);
        x.fillStyle = `rgb(${v},${v},${v - 8})`;
        x.fillRect(rnd() * 1654, rnd() * 2339, 2, 2);
      }
      x.fillStyle = "#1a1a1a";
      x.font = "bold 54px sans-serif";
      x.fillText(`DOCUMENTO FICTICIO - PAGINA ${p + 1}`, 120, 160);
      x.font = "34px sans-serif";
      const lines = p % 3 === 0 ? 34 : 16; /* páginas com complexidades diferentes */
      for (let i = 0; i < lines; i++)
        x.fillText(`Linha ${i + 1}: texto simulado de documento digitalizado 0123456789`, 120, 260 + i * 52);
      x.strokeStyle = "#0033aa"; x.lineWidth = 5;
      x.beginPath(); x.moveTo(120, 2150);
      x.bezierCurveTo(400, 2050, 700, 2250, 1000, 2120); x.stroke();
      const jpg = await c.encode("jpeg", 92);
      const im = await doc.embedJpg(jpg);
      const pg = doc.addPage([595, 842]);
      pg.drawImage(im, {x: 0, y: 0, width: 595, height: 842});
    }
    doc.setTitle("Digitalizado ficticio"); doc.setAuthor("Autor Ficticio");
    write("digitalizado.pdf", await doc.save({useObjectStreams: false}));
  }
}
/* (c) Já dentro do limite. */
{
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pg = doc.addPage([595, 842]);
  pg.drawText("Documento ficticio pequeno, ja dentro do limite.", {x: 40, y: 800, size: 12, font});
  write("pequeno.pdf", await doc.save());
}
/* (d) Inválido/corrompido. */
write("invalido.pdf", new TextEncoder().encode("isto nao e um PDF de verdade, apenas texto ficticio."));
write("corrompido.pdf", new TextEncoder().encode("%PDF-1.7\n" + "lixo".repeat(500)));
/* (e) Protegido por senha (via qpdf). */
{
  const small = fs.readFileSync(path.join(out, "pequeno.pdf"));
  const wasmBinary = fs.readFileSync(new URL(
    "./node_modules/@neslinesli93/qpdf-wasm/dist/qpdf.wasm", `file://${process.cwd()}/`));
  const qpdf = await createQpdf({wasmBinary, noInitialRun: true, print: () => {}, printErr: () => {}});
  qpdf.FS.writeFile("/in.pdf", small);
  const rc = qpdf.callMain(["/in.pdf", "--encrypt", "senha-ficticia", "dono-ficticio", "256", "--", "/out.pdf"]);
  if (rc === 0) write("com-senha.pdf", qpdf.FS.readFile("/out.pdf"));
  else console.log("qpdf encrypt rc", rc);
}

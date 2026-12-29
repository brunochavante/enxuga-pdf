# Enxuga PDF v4.0

Compressor de PDF para o atendente caber no limite de 1 MB do sistema corporativo, **100% local e
offline em arquivo único**: basta abrir `enxuga-pdf-v4.html` (2,47 MB) no navegador.
Nenhum documento é enviado, nenhum rastro online é gerado e nada é armazenado pelo
aplicativo. O arquivo baixado fica na pasta de downloads do usuário — para não deixar
rastro no aparelho, apague-o depois de enviar.

## Como usar

1. Abra `enxuga-pdf-v4.html` no computador ou celular (funciona sem internet).
2. Selecione ou arraste o PDF.
3. Confira o tamanho máximo (padrão **980 KB**, margem de segurança abaixo do limite
   de 1 MB do sistema corporativo) e, se quiser, marque **Manter cores**.
4. Toque em **COMPRIMIR PDF**. O resultado baixa automaticamente como
   `nome-enxugado.pdf`, com prévia da primeira página para conferir a legibilidade.
5. Guarde o original: se a rota de imagem for usada, o texto deixa de ser selecionável.

Se o PDF tiver assinatura digital criptográfica, o aplicativo avisa e só comprime com
aceite explícito, porque qualquer compressão invalida essa assinatura.

## Arquitetura

Três rotas, nesta ordem:

1. **Já cabe** — se o arquivo já está dentro do alvo, ele é entregue sem alteração.
2. **Sem perda** — o qpdf (WebAssembly, embutido) reescreve a estrutura do PDF:
   streams recomprimidos, object streams gerados e recursos não usados removidos,
   sem tocar em texto, vetor ou imagem. Só é usado se couber no alvo e ficar menor;
   a tela informa “texto e vetor preservados”.
3. **Imagem** (digitalizados) — cada página é renderizada, o fundo do papel é limpo
   (achatar o ruído em branco puro é o que mais reduz o JPEG) e codificada com busca
   adaptativa de DPI/qualidade. Uma sonda mede a complexidade de cada página e o
   orçamento de bytes é repartido proporcionalmente: página cheia recebe mais bytes
   que página simples. O tamanho final real é verificado e, se passar do alvo, as
   páginas maiores são rebaixadas e o PDF é remontado. Se nem no nível mais agressivo
   (60 DPI, JPEG 28%) couber, a tela diz que não coube, sugere em quantas partes
   dividir e o download é identificado como ainda acima do limite — nunca é entregue
   acima do alvo dizendo que coube.

Privacidade e rede:

- CSP com `connect-src 'none'`: o navegador bloqueia qualquer conexão de rede.
- Trava adicional no código: `fetch` para fora do aparelho é recusado; o worker do
  PDF.js recebe fontes padrão e decodificadores de imagem dos recursos embutidos.
- Sem `localStorage`, cookies, analytics ou fontes externas. O documento vive só na
  memória da aba durante o processamento.
- Scripting de PDF desligado (`enableScripting:false`); o PDF.js atual não usa `eval`.

Memória: páginas são processadas uma a uma com limite de pixels por página e canvas
liberado ao fim de cada página; não são geradas variantes de todas as páginas em
memória. O cancelamento é atendido entre etapas (a etapa do qpdf é síncrona e curta).

## Bibliotecas embutidas (gzip + base64 dentro do HTML)

| Biblioteca | Versão | Licença | Papel |
|---|---|---|---|
| PDF.js (Mozilla) | 6.5.438 | Apache-2.0 | Ler e renderizar o PDF; worker embutido via Blob |
| Fontes padrão Foxit/Liberation | do pacote PDF.js | licenças no pacote | Texto com fontes não embutidas |
| Decodificadores OpenJPEG/JBIG2/qcms | do pacote PDF.js | licenças no pacote | Imagens JPEG2000/JBIG2 e cor |
| pdf-lib | 1.17.1 | MIT | Montar o PDF da rota de imagem |
| qpdf via @neslinesli93/qpdf-wasm | 0.3.1 | qpdf Apache-2.0; empacotamento ISC | Rota sem perda |

Os avisos de licença completos estão no fim do próprio HTML. A rota sem perda usa o
qpdf de verdade (não um equivalente): coube em arquivo único porque as bibliotecas são
embutidas comprimidas e descompactadas na memória ao abrir.

Não embutido: os CMaps do PDF.js (mapas de codificação CJK). PDF com texto chinês/
japonês/coreano em fonte não embutida pode renderizar errado na rota de imagem; a rota
sem perda não é afetada. Documentos em português não usam CMaps.

Requisito de navegador: Chrome, Edge ou Firefox atual (usa `DecompressionStream` para
abrir as bibliotecas embutidas). Em navegador antigo demais, o aplicativo avisa em vez
de falhar em silêncio.

## Fonte e build (manutenção)

- `fonte/app.html` — fonte legível do aplicativo, sem bibliotecas.
- `fonte/build.mjs` — baixa os pacotes nas versões fixadas (rede só no build),
  embute tudo e gera `enxuga-pdf-v4.html`. Com `--vendor <pasta>` usa `.tgz` já baixados.
- O entregável de uso continua sendo um HTML só; a fonte serve para manutenção.

## Critérios de aceitação

- CA-01: abrir e usar sem internet; nenhuma requisição de rede (CSP `connect-src 'none'`).
- CA-02: PDF já dentro do alvo é entregue sem alteração.
- CA-03: PDF de texto que cabe após otimização estrutural mantém texto selecionável e páginas.
- CA-04: digitalizado de várias páginas cabe em ~980 KB com orçamento maior nas páginas complexas.
- CA-05: resultado acima do alvo nunca é apresentado como dentro do limite.
- CA-06: arquivo inválido, corrompido e protegido por senha geram erro claro, sem travar.
- CA-07: assinatura criptográfica exige aceite explícito.
- CA-08: resultado mostra tamanhos, páginas, rota usada e, na rota de imagem, DPI/qualidade médios e prévia.
- CA-09: metadados do resultado da rota de imagem limpos (sem título/autor/datas herdadas).
- CA-10: autoria de Bruno e trava de autoria preservadas; identidade verde mantida.

## Testes executados (28/12/2026, PDFs sintéticos fictícios)

Scripts em `testes/` (`npm install && node gerar-sinteticos.mjs sinteticos && node testar.mjs sinteticos`):

- Estático: versão/autoria, CSP, nenhum `src`/`href` externo, fonte sem URL externa,
  payloads descompactam, recursos do worker presentes, licenças embutidas, sintaxe.
- (a) Texto/vetor inchado estruturalmente: **1.534.794 → 148.696 bytes** pela rota sem
  perda, 120 páginas, texto extraído e conferido depois.
- (b) Digitalizado simulado com ruído de fundo, 8 páginas de complexidades diferentes:
  **4.374.948 → 948.239 bytes** (alvo 980.000), páginas preservadas, orçamentos de
  91 KB (página simples) a 172 KB (página cheia), DPI final 119–126, metadados limpos.
  As funções de limpeza/busca executadas foram as da fonte do aplicativo.
- (c) Pequeno (898 bytes): já cabe, inalterado. (d) Inválido sem `%PDF-` recusado;
  corrompido recusado pelo PDF.js. (e) Protegido por senha detectado
  (`PasswordException`) com mensagem própria.
- Hash do original v3.0 conferido antes/depois: inalterado.

**Não executado:** o aplicativo rodando num navegador de verdade (sem navegador
headless disponível no ambiente) e validação com documentos reais. A lógica das rotas
foi testada em Node com as mesmas bibliotecas; a conferência final é abrir o HTML e
testar com um documento de exemplo autorizado.

## Limitações conhecidas

- Rota de imagem perde texto selecionável, links, formulários, anotações e marcadores.
- Qualquer rota invalida assinatura digital criptográfica (com aviso e aceite).
- CMaps CJK não embutidos (ver acima).
- Documento muito longo/pesado pode estourar a memória do aparelho; o erro orienta dividir.
- A prévia é só da primeira página; confira o documento inteiro antes de enviar ao sistema corporativo.

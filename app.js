(() => {
'use strict';
const $ = id => document.getElementById(id);
const KEY = 'seriais-v1';
let itens = [];
try { itens = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { itens = []; }
const guardar = () => localStorage.setItem(KEY, JSON.stringify(itens));

/* ---------- som e avisos ---------- */
let audio;
function haptico(n) {
  if (navigator.vibrate) { navigator.vibrate(n === 1 ? 40 : [60, 40, 60]); return; }   // Android
  const lab = $('hapt');                                                              // iOS 18+: interruptor nativo
  for (let i = 0; i < n; i++) setTimeout(() => lab && lab.click(), i * 110);
}
function bip(tipo) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === 'suspended') audio.resume();
    const notas = tipo === 'ok' ? [[1400, 0.09]] : [[330, 0.12], [250, 0.18]];
    let t = audio.currentTime;
    for (const [f, d] of notas) {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f; o.type = 'square';
      g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + d); t += d;
    }
  } catch {}
  haptico(tipo === 'ok' ? 1 : 3);
}
const ICO_OK = '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" pathLength="30"/></svg>';
const ICO_X = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" pathLength="30"/></svg>';
let fbT;
function flash(tipo, serial) {
  const f = $('fb'), u = $('ultimo');
  const ok = tipo === 'ok';
  f.className = 'fb ' + tipo;
  f.querySelector('.fb-ic').innerHTML = ok ? ICO_OK : ICO_X;
  f.querySelector('.fb-tt').textContent = ok ? 'LIDO' : 'JÁ LIDO';
  f.querySelector('.fb-sr').textContent = serial || '';
  void f.offsetWidth;                       // reinicia a animação
  f.className = 'fb ' + tipo + ' on';
  clearTimeout(fbT); fbT = setTimeout(() => { f.className = 'fb'; }, ok ? 600 : 1150);
  u.className = 'ultimo ' + tipo;
  u.querySelector('.u-ic').innerHTML = ok ? ICO_OK : ICO_X;
  u.querySelector('.u-lb').textContent = ok ? 'Último · lido' : 'Último · já estava na lista';
  $('uSerial').textContent = serial || '';
}
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 1800);
}

/* ---------- lista ---------- */
const hora = ts => new Date(ts).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function desenhar(novo) {
  const ol = $('lista'); ol.textContent = '';
  const n = itens.length;
  for (let i = n - 1; i >= 0; i--) {              // mais recente no topo
    const it = itens[i], li = document.createElement('li');
    if (novo && i === n - 1) li.className = 'novo';
    li.innerHTML = '<span class="n"></span><span class="s"></span><span class="t"></span><button class="x" aria-label="Apagar">×</button>';
    li.children[0].textContent = (i + 1) + '.';
    li.children[1].textContent = it.s;
    li.children[2].textContent = hora(it.t);
    li.children[3].onclick = () => { itens.splice(i, 1); guardar(); desenhar(); };
    ol.appendChild(li);
  }
  const c = $('contador'); c.textContent = n; c.setAttribute('aria-label', n + (n === 1 ? ' lido' : ' lidos'));
  if (novo) { c.classList.add('pop'); setTimeout(() => c.classList.remove('pop'), 180); }
  $('vazio').hidden = n > 0;
}
function adicionar(codigo) {
  const s = String(codigo).trim().replace(/[\r\n]+/g, ' ');
  if (!s) return false;
  if (itens.some(x => x.s === s)) { bip('dup'); flash('dup', s); return false; }
  itens.push({ s, t: Date.now() });
  guardar(); desenhar(true); bip('ok'); flash('ok', s);
  return true;
}

/* ---------- câmara e leitura ---------- */
const video = $('video');
let stream, track, pausado = false, ativo = false;
let ultimo = '', ultimoT = 0;
const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
let leitor;
function criarLeitor() {
  const Z = window.ZXing;
  const hints = new Map();
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  leitor = new Z.MultiFormatReader();
  leitor.setHints(hints);
}
function aviso(msg) { const a = $('aviso'); a.textContent = msg || ''; a.hidden = !msg; }

async function iniciar() {
  aviso('');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    aviso('Este navegador não dá acesso à câmara. Abre a app por HTTPS.'); return;
  }
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
    });
  } catch (e) {
    aviso('Sem acesso à câmara (' + (e.name || 'erro') + '). Em Definições › Safari › Câmara, permite o acesso.'); return;
  }
  track = stream.getVideoTracks()[0];
  try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
  video.srcObject = stream; await video.play().catch(() => {});
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  $('lanterna').hidden = !caps.torch;
  $('pausa').hidden = false; $('iniciar').hidden = true;
  if (!leitor) criarLeitor();
  ativo = true; ciclo();
}

function ler() {
  const w = video.videoWidth, h = video.videoHeight;
  if (!w || !h) return null;
  const Z = window.ZXing;
  // recorta o centro (a zona da mira) e limita a resolução: mais rápido e mais fiável
  const sw = Math.round(w * 0.8), sh = Math.round(h * 0.7);
  const sx = Math.round((w - sw) / 2), sy = Math.round((h - sh) / 2);
  const esc = Math.min(1, 1280 / sw);
  canvas.width = Math.round(sw * esc); canvas.height = Math.round(sh * esc);
  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  try {
    const src = new Z.HTMLCanvasElementLuminanceSource(canvas);
    const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(src));
    return leitor.decodeWithState(bmp).getText();
  } catch { return null; }
}

function ciclo() {
  if (!ativo) return;
  if (!pausado && document.visibilityState === 'visible') {
    const c = ler();
    if (c) {
      const agora = Date.now();
      // o mesmo código parado à frente da câmara não conta outra vez
      if (!(c === ultimo && agora - ultimoT < 2000)) adicionar(c);
      ultimo = c; ultimoT = agora;
    }
  }
  setTimeout(ciclo, 90);
}

$('iniciar').onclick = iniciar;
$('pausa').onclick = () => {
  pausado = !pausado;
  $('pausa').innerHTML = '<svg><use href="#' + (pausado ? 'i-play' : 'i-pause') + '"/></svg>';
  $('pausa').setAttribute('aria-label', pausado ? 'Retomar' : 'Pausar');
  pausado ? video.pause() : video.play();
};
let luz = false;
$('lanterna').onclick = async () => {
  try { luz = !luz; await track.applyConstraints({ advanced: [{ torch: luz }] }); } catch { luz = false; }
  $('lanterna').classList.toggle('lig', luz);
};
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState === 'visible' && ativo && stream && !stream.active) { ativo = false; iniciar(); }
});

/* ---------- escrever à mão ---------- */
$('manual').onsubmit = e => {
  e.preventDefault();
  const i = $('manualInput');
  if (adicionar(i.value)) i.value = '';
  i.focus();
};

/* ---------- exportar ---------- */
const texto = () => itens.map(x => x.s).join('\n') + (itens.length ? '\n' : '');
const carimbo = () => { const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };

async function copiar() {
  if (!itens.length) return toast('Lista vazia');
  const t = itens.map(x => x.s).join('\n');
  try { await navigator.clipboard.writeText(t); }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta);
    ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('Copiado: ' + itens.length + (itens.length === 1 ? ' linha' : ' linhas'));
}

async function entregar(blob, nome) {
  const ficheiro = new File([blob], nome, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [ficheiro] })) {
    try { await navigator.share({ files: [ficheiro] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function exportarTxt() {
  if (!itens.length) return toast('Lista vazia');
  entregar(new Blob([texto()], { type: 'text/plain' }), `seriais_${carimbo()}.txt`);
}

/* xlsx mínimo: zip sem compressão + XML */
const tabelaCrc = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = tabelaCrc[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zip(ficheiros) {
  const enc = new TextEncoder(), partes = [], central = []; let desloc = 0;
  const u16 = n => [n & 255, (n >> 8) & 255], u32 = n => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const [nome, conteudo] of ficheiros) {
    const nb = enc.encode(nome), d = enc.encode(conteudo), crc = crc32(d);
    const base = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(d.length), ...u32(d.length), ...u16(nb.length), ...u16(0)];
    partes.push(new Uint8Array([0x50, 0x4b, 3, 4, ...base]), nb, d);
    central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...base.slice(0, 26), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(desloc)]), nb);
    desloc += 30 + nb.length + d.length;
  }
  const tamC = central.reduce((s, p) => s + p.length, 0);
  const fim = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(ficheiros.length), ...u16(ficheiros.length), ...u32(tamC), ...u32(desloc), 0, 0]);
  return new Blob([...partes, ...central, fim], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
const esc = s => String(s).replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
function exportarXlsx() {
  if (!itens.length) return toast('Lista vazia');
  const cel = (r, c, v) => `<c r="${c}${r}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`;
  const num = (r, c, v) => `<c r="${c}${r}"><v>${v}</v></c>`;
  let linhas = `<row r="1">${cel(1, 'A', 'Nº')}${cel(1, 'B', 'Serial')}${cel(1, 'C', 'Hora da leitura')}</row>`;
  itens.forEach((it, i) => {
    const r = i + 2, d = new Date(it.t), p = n => String(n).padStart(2, '0');
    const dh = `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    linhas += `<row r="${r}">${num(r, 'A', i + 1)}${cel(r, 'B', it.s)}${cel(r, 'C', dh)}</row>`;
  });
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const blob = zip([
    ['[Content_Types].xml', X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
    ['_rels/.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', X + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Seriais" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
    ['xl/worksheets/sheet1.xml', X + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="6" customWidth="1"/><col min="2" max="2" width="24" customWidth="1"/><col min="3" max="3" width="22" customWidth="1"/></cols><sheetData>${linhas}</sheetData></worksheet>`]
  ]);
  entregar(blob, `seriais_${carimbo()}.xlsx`);
}

$('copiar').onclick = copiar;
$('txt').onclick = exportarTxt;
$('xlsx').onclick = exportarXlsx;
$('limpar').onclick = () => {
  if (!itens.length) return;
  if (confirm('Apagar as ' + itens.length + ' leituras?')) { itens = []; guardar(); desenhar(); }
};

desenhar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
window.__leitor = { adicionar, itens: () => itens, zip, exportarXlsx };   // para testes
})();

(() => {
'use strict';
const $ = id => document.getElementById(id);
const KEY = 'seriais-v1', LOTES_KEY = 'lotes-v1';
let estado;
try { estado = JSON.parse(localStorage.getItem(LOTES_KEY)); } catch { estado = null; }
if (!estado || !Array.isArray(estado.lotes) || !estado.lotes.length) {
  let velhos = []; try { velhos = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch {}
  estado = { atual: 1, prox: 2, lotes: [{ id: 1, nome: 'Lote 1', itens: velhos }] };
}
const lote = () => estado.lotes.find(l => l.id === estado.atual) || estado.lotes[0];
let itens = lote().itens;
const hist = [];                                                   // o que entrou em cada ação, para o Desfazer
const guardar = () => { lote().itens = itens; localStorage.setItem(LOTES_KEY, JSON.stringify(estado)); };

/* ---------- configuração guardada ---------- */
const CFG_KEY = 'cfg-v1';
const cfg = Object.assign({ sep: 'linha', som: true, dup: true, ligado: true, ordem: 'recente', pre: '', suf: '' }, (() => { try { return JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch { return {}; } })());
const salvarCfg = () => localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
const SEPS = { linha: '\n', virgula: ',', pontovirgula: ';', tab: '\t' };
const sepChar = () => SEPS[cfg.sep] || '\n';
const fmt = s => (cfg.pre || '') + s + (cfg.suf || '');

/* ---------- tema claro / escuro / automático ---------- */
const mqClaro = matchMedia('(prefers-color-scheme: light)');
const modoTema = () => localStorage.getItem('tema') || 'auto';                       // auto | claro | escuro
const temaAtual = () => { const m = modoTema(); return m === 'auto' ? (mqClaro.matches ? 'claro' : 'escuro') : m; };
function aplicarTema(t) {
  document.documentElement.dataset.tema = t;
  document.querySelector('meta[name=theme-color]').content = '#0050C3';
}
function definirTema(modo) {
  if (modo === 'auto') localStorage.removeItem('tema'); else localStorage.setItem('tema', modo);
  const troca = () => aplicarTema(temaAtual());
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) document.startViewTransition(troca);
  else troca();
}
mqClaro.addEventListener && mqClaro.addEventListener('change', () => { if (modoTema() === 'auto') aplicarTema(temaAtual()); });
aplicarTema(temaAtual());

/* ---------- ecrã ligado enquanto se lê ---------- */
let wl = null;
async function manterLigado() {
  try {
    if (cfg.ligado && ativo && 'wakeLock' in navigator && document.visibilityState === 'visible' && !wl) {
      wl = await navigator.wakeLock.request('screen');
      wl.addEventListener('release', () => { wl = null; });
    }
  } catch { wl = null; }
}
function soltarLigado() { if (wl) wl.release().catch(() => {}); wl = null; }

/* ---------- som e avisos ---------- */
let audio;
function haptico(n) {
  if (navigator.vibrate) { navigator.vibrate(n === 1 ? 40 : [60, 40, 60]); return; }   // Android
  const lab = $('hapt');                                                              // iOS 18+: interruptor nativo
  for (let i = 0; i < n; i++) setTimeout(() => lab && lab.click(), i * 110);
}
function bip(tipo) {
  if (!cfg.som) return;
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
function flash(tipo, serial, titulo) {
  const f = $('fb'), u = $('ultimo');
  const ok = tipo === 'ok';
  f.className = 'fb ' + tipo;
  f.querySelector('.fb-ic').innerHTML = ok ? ICO_OK : ICO_X;
  f.querySelector('.fb-tt').textContent = titulo || (ok ? 'LIDO' : 'JÁ LIDO');
  f.querySelector('.fb-sr').textContent = serial || '';
  void f.offsetWidth;                       // reinicia a animação
  f.className = 'fb ' + tipo + (titulo ? ' lote' : '') + ' on';
  clearTimeout(fbT); fbT = setTimeout(() => { f.className = 'fb'; }, titulo ? 1150 : ok ? 400 : 900);
  u.className = 'ultimo ' + tipo;
  u.querySelector('.u-ic').innerHTML = ok ? ICO_OK : ICO_X;
  u.querySelector('.u-lb').textContent = titulo ? 'Foto · ' + titulo.toLowerCase() : ok ? 'Último · lido' : 'Último · já estava na lista';
  $('uSerial').textContent = serial || '';
}
let toastT;
function toast(msg, ms = 1800) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms);
}

/* ---------- lista ---------- */
const hora = ts => new Date(ts).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
function desenhar(novo) {
  const ol = $('lista'); ol.textContent = '';
  const n = itens.length;
  for (let k = 0; k < n; k++) {
    const i = cfg.ordem === 'antigo' ? k : n - 1 - k;              // por defeito, o mais recente no topo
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
  $('desfazer').hidden = !hist.length;
  $('loteNome').textContent = lote().nome;
}
function adicionar(codigo) {
  const s = String(codigo).trim().replace(/[\r\n]+/g, ' ');
  if (!s) return false;
  if (cfg.dup && itens.some(x => x.s === s)) { bip('dup'); flash('dup', s); return false; }
  itens.push({ s, t: Date.now() }); hist.push([s]);
  guardar(); desenhar(true); bip('ok'); flash('ok', s);
  return true;
}

/* ---------- câmara e leitura ---------- */
const video = $('video');
let stream, track, pausado = false, ativo = false, luz = false;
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

let ciclando = false, reiniciando = false, vigiaT = null, tempoAnt = -1, paradoDesde = 0;
async function abrirCamera() {
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
  });
  track = stream.getVideoTracks()[0];
  try { await track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch {}
  video.srcObject = stream; await video.play().catch(() => {});
  const caps = track.getCapabilities ? track.getCapabilities() : {};
  $('lanterna').hidden = !caps.torch;
  luz = false; $('lanterna').classList.remove('lig');
}

async function iniciar() {
  aviso('');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    aviso('Este navegador não dá acesso à câmara. Abre a app por HTTPS.'); return;
  }
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
    await abrirCamera();
  } catch (e) {
    aviso('Sem acesso à câmara (' + (e.name || 'erro') + '). Em Definições › Safari › Câmara, permite o acesso.'); return;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => $('cam').classList.add('ativa')));
  if (!leitor) criarLeitor();
  ativo = true;
  if (!ciclando) { ciclando = true; ciclo(); }
  vigiar();
  manterLigado();
}

/* o Safari pode pausar ou congelar o vídeo (ex.: ao fazer scroll na lista): retoma, e reinicia se ficar parado */
async function reiniciarCamera() {
  if (reiniciando) return;
  reiniciando = true;
  try {
    if (stream) stream.getTracks().forEach(t => t.stop());
    await abrirCamera();
  } catch (e) { aviso('A câmara parou e não reabriu (' + (e.name || 'erro') + '). Toca em Pausar e Retomar.'); }
  finally { reiniciando = false; paradoDesde = 0; }
}
function vigiar() {
  clearInterval(vigiaT);
  vigiaT = setInterval(() => {
    if (!ativo || pausado || reiniciando || document.visibilityState !== 'visible') { paradoDesde = 0; return; }
    if (video.paused) video.play().catch(() => {});
    const morta = !track || track.readyState === 'ended' || !stream || !stream.active;
    const t = video.currentTime;
    if (morta || t === tempoAnt) {
      paradoDesde = paradoDesde || Date.now();
      if (Date.now() - paradoDesde > 1500) reiniciarCamera();
    } else paradoDesde = 0;
    tempoAnt = t;
  }, 700);
}
video.addEventListener('pause', () => { if (ativo && !pausado && !reiniciando) video.play().catch(() => {}); });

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
$('lanterna').onclick = async () => {
  try { luz = !luz; await track.applyConstraints({ advanced: [{ torch: luz }] }); } catch { luz = false; }
  $('lanterna').classList.toggle('lig', luz);
};
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ativo && !pausado) { video.play().catch(() => {}); manterLigado(); }
});

/* ---------- importar por foto (uma ou várias fotos, vários códigos por foto) ---------- */
const MAX_LADO = 2600, MIN_LEN = 4;
const tcanvas = document.createElement('canvas');
const tctx = tcanvas.getContext('2d', { willReadFrequently: true });
const pausaUI = () => new Promise(r => setTimeout(r, 0));

async function carregarImagem(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, e = Math.min(1, MAX_LADO / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * e); c.height = Math.round(h * e);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
function lerBloco(fonte, x, y, w, h, achados) {
  const Z = window.ZXing, m = Math.max(w, h), alvo = Math.min(1400, Math.max(m, 900)), s = alvo / m;
  tcanvas.width = Math.round(w * s); tcanvas.height = Math.round(h * s);
  tctx.imageSmoothingQuality = 'high';
  tctx.drawImage(fonte, x, y, w, h, 0, 0, tcanvas.width, tcanvas.height);
  try {
    const r = leitor.decodeWithState(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(tcanvas))));
    const txt = String(r.getText()).trim();
    if (txt.length < MIN_LEN || achados.has(txt)) return;
    const pts = r.getResultPoints() || [];
    const xs = pts.map(p => p.getX() / s + x), ys = pts.map(p => p.getY() / s + y);
    if (!pts.length) { xs.push(x, x + w); ys.push(y, y + h); }
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
    achados.set(txt, { x: (bx0 + bx1) / 2, y: (by0 + by1) / 2, bx0, bx1, by0, by1 });
  } catch {}
}
async function lerFoto(file, progresso) {
  const c = await carregarImagem(file), W = c.width, H = c.height, achados = new Map();
  let n = 0;
  for (const f of [1, 0.5, 0.34, 0.25]) {                   // imagem inteira e blocos cada vez mais pequenos, com 50 % de sobreposição
    const bw = Math.round(W * f), bh = Math.round(H * f);
    const pasX = f === 1 ? W : Math.max(1, Math.round(bw / 2)), pasY = f === 1 ? H : Math.max(1, Math.round(bh / 2));
    for (let y = 0; y + bh <= H + 1; y += pasY) for (let x = 0; x + bw <= W + 1; x += pasX) {
      lerBloco(c, Math.min(x, W - bw), Math.min(y, H - bh), bw, bh, achados);
      if (++n % 5 === 0) { progresso(achados.size); await pausaUI(); }
    }
  }
  // verificação: um código só vale se, ao reler uma zona apertada à volta dele, sair exatamente o mesmo texto (evita leituras falsas de pedaços de códigos)
  for (const [txt, p] of [...achados]) {
    let ok = false;
    for (const k of [0.4, 1.2]) {
      const pad = Math.max(0.04 * Math.max(W, H), 1), px = Math.max((p.bx1 - p.bx0) * k, pad), py = Math.max((p.by1 - p.by0) * k, pad);
      const x0 = Math.max(0, p.bx0 - px), y0 = Math.max(0, p.by0 - py);
      const x1 = Math.min(W, p.bx1 + px), y1 = Math.min(H, p.by1 + py), tmp = new Map();
      lerBloco(c, x0, y0, Math.max(8, x1 - x0), Math.max(8, y1 - y0), tmp);
      if (tmp.has(txt)) { ok = true; break; }
    }
    if (!ok) achados.delete(txt);
  }
  // ordem de leitura: de cima para baixo, da esquerda para a direita
  const l = [...achados].map(([s, p]) => ({ s, ...p })).sort((a, b) => a.y - b.y), linhas = [], tol = H * 0.04;
  for (const it of l) { const u = linhas[linhas.length - 1]; if (u && it.y - u.y0 <= tol) u.it.push(it); else linhas.push({ y0: it.y, it: [it] }); }
  return linhas.flatMap(r => r.it.sort((a, b) => a.x - b.x).map(i => i.s));
}
let lendoFoto = false;
async function importarFotos(files) {
  if (!files.length || lendoFoto) return;
  if (!leitor) criarLeitor();
  lendoFoto = true;
  const todos = [];
  try {
    for (let i = 0; i < files.length; i++) {
      const pref = files.length > 1 ? `Foto ${i + 1}/${files.length} · ` : 'A ler a foto · ';
      toast(pref + todos.length + ' códigos…', 120000);
      await pausaUI();
      try {
        const cods = await lerFoto(files[i], n => toast(pref + (todos.length + n) + ' códigos…', 120000));
        for (const s of cods) if (!todos.includes(s)) todos.push(s);
      } catch { toast('Não consegui abrir a foto ' + (i + 1), 2500); await new Promise(r => setTimeout(r, 1200)); }
    }
  } finally { lendoFoto = false; $('toast').hidden = true; }
  let novos = 0, rep = 0, ultimoNovo = '';
  const entrou = [];
  for (const s of todos) { if (cfg.dup && itens.some(x => x.s === s)) rep++; else { itens.push({ s, t: Date.now() }); entrou.push(s); novos++; ultimoNovo = s; } }
  if (novos) { hist.push(entrou); guardar(); desenhar(true); }
  if (novos) { bip('ok'); flash('ok', rep ? rep + (rep === 1 ? ' já estava na lista' : ' já estavam na lista') : ultimoNovo, '+' + novos + (novos === 1 ? ' LIDO' : ' LIDOS')); }
  else if (rep) { bip('dup'); flash('dup', 'Todos já estavam na lista', 'JÁ LIDOS'); }
  else { bip('dup'); flash('dup', 'Tenta com mais luz ou mais perto', 'NADA LIDO'); }
}
$('foto').onclick = () => { if (!lendoFoto) $('fotoIn').click(); };
$('fotoIn').onchange = async e => { const fs = [...e.target.files]; e.target.value = ''; await importarFotos(fs); };

/* ---------- diagnóstico do ecrã (aparece no fim da Configuração) ---------- */
function medirApp() {
  const d = $('diag');
  if (d) d.textContent = 'v14 · janela ' + innerWidth + '×' + innerHeight + ' · ecrã ' + screen.width + '×' + screen.height + (navigator.standalone ? ' · app instalada' : ' · no Safari');
}
addEventListener('resize', medirApp); addEventListener('orientationchange', () => setTimeout(medirApp, 200));
medirApp();

/* ---------- folha de configuração ---------- */
const folha = $('cfg');
function pintarCfg() {
  document.querySelectorAll('#grpSep button').forEach(b => b.classList.toggle('sel', b.dataset.sep === cfg.sep));
  document.querySelectorAll('#segTema button').forEach(b => b.classList.toggle('sel', b.dataset.modo === modoTema()));
  document.querySelectorAll('#segOrdem button').forEach(b => b.classList.toggle('sel', b.dataset.ordem === cfg.ordem));
  $('cfgPre').value = cfg.pre; $('cfgSuf').value = cfg.suf;
  $('cfgSom').checked = cfg.som; $('cfgDup').checked = cfg.dup; $('cfgLigado').checked = cfg.ligado;
  const vis = s => s.replace(/\n/g, '↵').replace(/\t/g, '⇥');
  const ex = ['861965075016800', '861965075016801', '861965075016802'];
  $('prevSep').textContent = vis(ex.map(fmt).join(sepChar()) + (cfg.sep === 'linha' ? '\n' : ''));
  medirApp();
}
function fundoInerte(v) { for (const s of ['.rolagem', '.acoes', '.dir-topo', '.barra-topo']) { const e = document.querySelector(s); if (e) e.inert = v; } }
function abrirCfg() { fundoInerte(true); pintarCfg(); folha.classList.add('aberto'); folha.setAttribute('aria-hidden', 'false'); setTimeout(() => $('cfgFechar').focus({ preventScroll: true }), 50); }
function fecharCfg() { fundoInerte(false); folha.classList.remove('aberto'); folha.setAttribute('aria-hidden', 'true'); $('ajustes').focus({ preventScroll: true }); }
addEventListener('scroll', () => { const o = Math.max(0, Math.min(1, (scrollY - 30) / 60)); document.documentElement.style.setProperty('--barra', o.toFixed(2)); document.body.classList.toggle('rolado', o > 0.5); }, { passive: true });
$('ajustes').onclick = abrirCfg;
$('cfgFechar').onclick = fecharCfg;
$('cfgScrim').onclick = fecharCfg;
addEventListener('keydown', e => { if (e.key === 'Escape' && folha.classList.contains('aberto')) fecharCfg(); });
document.querySelectorAll('#grpSep button').forEach(b => b.onclick = () => { cfg.sep = b.dataset.sep; salvarCfg(); pintarCfg(); });
document.querySelectorAll('#segTema button').forEach(b => b.onclick = () => { definirTema(b.dataset.modo); pintarCfg(); });
document.querySelectorAll('#segOrdem button').forEach(b => b.onclick = () => { cfg.ordem = b.dataset.ordem; salvarCfg(); pintarCfg(); desenhar(); });
$('cfgPre').oninput = e => { cfg.pre = e.target.value; salvarCfg(); pintarCfg2(); };
$('cfgSuf').oninput = e => { cfg.suf = e.target.value; salvarCfg(); pintarCfg2(); };
function pintarCfg2() { const vis = s => s.replace(/\n/g, '↵').replace(/\t/g, '⇥'); $('prevSep').textContent = vis(['861965075016800', '861965075016801', '861965075016802'].map(fmt).join(sepChar()) + (cfg.sep === 'linha' ? '\n' : '')); }
$('cfgSom').onchange = e => { cfg.som = e.target.checked; salvarCfg(); if (cfg.som) bip('ok'); };
$('cfgDup').onchange = e => { cfg.dup = e.target.checked; salvarCfg(); };
$('cfgLigado').onchange = e => { cfg.ligado = e.target.checked; salvarCfg(); if (cfg.ligado) manterLigado(); else soltarLigado(); };

/* ---------- desfazer ---------- */
$('desfazer').onclick = () => {
  const g = hist.pop(); if (!g) return;
  let tirados = 0;
  for (const s of g) { const i = itens.map(x => x.s).lastIndexOf(s); if (i >= 0) { itens.splice(i, 1); tirados++; } }
  guardar(); desenhar();
  const u = $('ultimo'); u.className = 'ultimo'; u.querySelector('.u-ic').innerHTML = ''; u.querySelector('.u-lb').textContent = 'Desfeito';
  $('uSerial').textContent = tirados + (tirados === 1 ? ' leitura retirada' : ' leituras retiradas');
  toast('Desfeito: ' + tirados);
};

/* ---------- lotes ---------- */
const fLotes = $('lotes');
function pintarLotes() {
  const g = $('lotesLista'); g.textContent = '';
  for (const l of estado.lotes) {
    const row = document.createElement('div'); row.className = 'lote-row' + (l.id === estado.atual ? ' sel' : '');
    row.innerHTML = '<button class="lote-sel"><span></span><em></em><i></i></button><button class="lote-ic ren" aria-label="Renomear"><svg><use href="#i-lapis"/></svg></button><button class="lote-ic del" aria-label="Apagar"><svg><use href="#i-trash"/></svg></button>';
    row.querySelector('span').textContent = l.nome;
    row.querySelector('em').textContent = l.itens.length + (l.itens.length === 1 ? ' serial' : ' seriais');
    row.querySelector('.lote-sel').onclick = () => { mudarLote(l.id); fecharLotes(); };
    row.querySelector('.ren').onclick = () => { const n = (prompt('Nome do lote', l.nome) || '').trim().slice(0, 40); if (n) { l.nome = n; guardar(); desenhar(); pintarLotes(); } };
    row.querySelector('.del').onclick = () => {
      if (estado.lotes.length === 1) { toast('Tem de ficar pelo menos um lote'); return; }
      if (!confirm('Apagar o lote «' + l.nome + '» e os seus ' + l.itens.length + ' seriais?')) return;
      estado.lotes = estado.lotes.filter(x => x.id !== l.id);
      if (estado.atual === l.id) { estado.atual = estado.lotes[0].id; itens = lote().itens; hist.length = 0; }
      guardar(); desenhar(); pintarLotes();
    };
    g.appendChild(row);
  }
}
function mudarLote(id) {
  if (id === estado.atual) return;
  guardar(); estado.atual = id; itens = lote().itens; hist.length = 0;
  const u = $('ultimo'); u.className = 'ultimo'; u.querySelector('.u-ic').innerHTML = ''; u.querySelector('.u-lb').textContent = 'Último'; $('uSerial').textContent = 'à espera…';
  ultimo = ''; guardar(); desenhar();
}
function abrirLotes() { fundoInerte(true); pintarLotes(); fLotes.classList.add('aberto'); fLotes.setAttribute('aria-hidden', 'false'); setTimeout(() => $('lotesFechar').focus({ preventScroll: true }), 50); }
function fecharLotes() { fundoInerte(false); fLotes.classList.remove('aberto'); fLotes.setAttribute('aria-hidden', 'true'); $('loteBtn').focus({ preventScroll: true }); }
$('loteBtn').onclick = abrirLotes;
$('lotesFechar').onclick = fecharLotes;
$('lotesScrim').onclick = fecharLotes;
$('loteNovo').onclick = () => {
  const n = (prompt('Nome do novo lote', 'Lote ' + estado.prox) || '').trim().slice(0, 40); if (!n) return;
  const novo = { id: estado.prox++, nome: n, itens: [] }; estado.lotes.push(novo);
  guardar(); mudarLote(novo.id); fecharLotes();
};
addEventListener('keydown', e => { if (e.key === 'Escape' && fLotes.classList.contains('aberto')) fecharLotes(); });

/* ---------- escrever à mão ---------- */
$('manual').onsubmit = e => {
  e.preventDefault();
  const i = $('manualInput');
  if (adicionar(i.value)) i.value = '';
  i.focus();
};

/* ---------- exportar ---------- */
const texto = () => itens.map(x => fmt(x.s)).join(sepChar()) + (cfg.sep === 'linha' && itens.length ? '\n' : '');
const carimbo = () => { const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };

const nomeArq = () => 'seriais_' + (lote().nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'lote') + '_' + carimbo();
async function copiar() {
  if (!itens.length) return toast('Lista vazia');
  const t = itens.map(x => fmt(x.s)).join(sepChar());
  try { await navigator.clipboard.writeText(t); }
  catch {
    const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta);
    ta.select(); document.execCommand('copy'); ta.remove();
  }
  toast('Copiado: ' + itens.length + (itens.length === 1 ? ' serial' : ' seriais'));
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
  entregar(new Blob([texto()], { type: 'text/plain' }), `${nomeArq()}.txt`);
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
  entregar(blob, `${nomeArq()}.xlsx`);
}

$('copiar').onclick = copiar;
$('txt').onclick = exportarTxt;
$('xlsx').onclick = exportarXlsx;
$('limpar').onclick = () => {
  if (!itens.length) return;
  if (confirm('Apagar as ' + itens.length + ' leituras do lote «' + lote().nome + '»?')) { itens = []; hist.length = 0; guardar(); desenhar(); }
};

desenhar();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
window.__leitor = { adicionar, itens: () => itens, estado: () => estado, zip, exportarXlsx, importarFotos };   // para testes
})();

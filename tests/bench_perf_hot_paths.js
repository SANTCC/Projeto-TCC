#!/usr/bin/env node
/**
 * Benchmark dos caminhos quentes tocados pelas otimizações de índice.
 *
 * Mede apenas o trabalho algorítmico (as funções puras extraídas do código real de
 * js/pages/embarcacoes.js), comparando cada índice novo com a busca linear equivalente que
 * existia antes — assim o número não é mascarado pelo parser de DOM do jsdom.
 *
 * Uso: npm run perf:bench            (escala padrão)
 *      N=200 M=1000 K=300 npm run perf:bench
 *
 * Para comparar com o código anterior: `git stash` e rode de novo (as buscas lineares são
 * reproduzidas aqui, então o campo "antes" já é a implementação antiga).
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const N_NAVIOS = Number(process.env.N || 150);
const N_CARGAS = Number(process.env.M || 750);
const N_CONTS = Number(process.env.K || 200);

const uid = (p, n) => `${p}${String(n).padStart(7, '0')}-1111-4111-8111-111111111111`;
const navios = Array.from({ length: N_NAVIOS }, (_, i) => ({
  id: uid('0', i + 1), nome: `Navio ${i}`, imo: `IMO-${i}`,
  localizacao: ['DENTRO_DO_PORTO', 'FORA_DO_PORTO', 'NO_PORTO_DE_DESTINO'][i % 3]
}));
const containers = Array.from({ length: N_CONTS }, (_, i) => ({
  id: uid('1', i + 1), rawDbId: uid('1', i + 1), identificacao: `CONT-${i}`,
  navio_id: navios[i % N_NAVIOS].id, navio: navios[i % N_NAVIOS].nome, estado: 'OPERANTE'
}));
const cargas = Array.from({ length: N_CARGAS }, (_, i) => ({
  id: `CRG-${i}`, rawDbId: uid('2', i + 1),
  status: i % 9 === 0 ? 'ENTREGUE' : 'ARMAZENAGEM',
  container: containers[i % N_CONTS].identificacao, container_id: containers[i % N_CONTS].id,
  navio: navios[i % N_NAVIOS].nome, navio_id: navios[i % N_NAVIOS].id
}));

// ---------------------------------------------------------------- código antigo
const STATUS_TERMINAIS = ['ENTREGUE', 'CANCELADA', 'RECUSADA'];
const chaveVinculo = (v) => String(v || '').trim().toLowerCase();
const cargaPertenceAoNavio = (c, n) => {
  const navioIdCarga = c.navioId || c.navio_id;
  if (navioIdCarga && n.id) return String(navioIdCarga) === String(n.id);
  const nomeNavio = String(n.nome || '').trim().toLowerCase();
  return !!nomeNavio && String(c.navio || '').trim().toLowerCase() === nomeNavio;
};

function antigo() {
  let total = 0;
  // (a) entrega automática: um find por carga
  cargas.forEach((c) => {
    if (navios.find((n) => n.localizacao === 'NO_PORTO_DE_DESTINO' && cargaPertenceAoNavio(c, n))) total++;
  });
  // (b) coluna de cargas/contêiner de cada navio
  navios.forEach((n) => {
    cargas.filter((c) => c.navio && c.navio.toLowerCase() === n.nome.toLowerCase()).forEach((c) => {
      const refCont = String(c.container || c.container_id || '').trim();
      if (refCont && containers.find((ct) => ct && (String(ct.id) === refCont || String(ct.rawDbId) === refCont
        || String(ct.identificacao).toLowerCase() === refCont.toLowerCase()))) total++;
    });
  });
  // (c) tabela de contêineres: um filtro por linha (com parse do cache por linha)
  containers.forEach((c) => {
    total += cargas.filter((crg) => !STATUS_TERMINAIS.includes(crg.status) && crg.container
      && (crg.container.toLowerCase() === String(c.identificacao).toLowerCase()
        || crg.container.toLowerCase() === String(c.id).toLowerCase())).length;
  });
  // (d) navio atual de cada contêiner (renderContainersTable + travas de vínculo)
  containers.forEach((ct) => {
    const refs = [ct.navio_id, ct.navioId, ct.navio_nome].filter(Boolean).map(chaveVinculo);
    const nome = String(ct.navio || '').trim();
    if (nome) refs.push(chaveVinculo(nome));
    if (new Set(refs).size === 0) return;
    if (navios.find((n) => [n.id, n.rawDbId, n.nome, n.imo].filter(Boolean)
      .some((k) => refs.includes(chaveVinculo(k))))) total++;
  });
  return total;
}

// ---------------------------------------------------------------- código novo
const src = fs.readFileSync(path.join(ROOT, 'js/pages/embarcacoes.js'), 'utf-8');
function extrair(nome) {
  const inicio = src.indexOf(`  function ${nome}(`);
  if (inicio < 0) throw new Error(`função ${nome} não encontrada em js/pages/embarcacoes.js`);
  let i = src.indexOf('{', inicio);
  let nivel = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') nivel++;
    else if (src[i] === '}') { nivel--; if (nivel === 0) return src.slice(inicio, i + 1); }
  }
  throw new Error(`função ${nome} sem fechamento`);
}
const nomes = ['indexarNaviosPorCarga', 'indexarContainersPorReferencia', 'agruparCargasPorNomeNavio',
  'agruparCargasAtivasPorContainer', 'indexarNaviosPorChave'];
const mod = new Function(`const chaveVinculo = ${chaveVinculo.toString()};\n${nomes.map((n) => extrair(n)).join('\n')}\nreturn {${nomes.join(',')}};`)();

function novo() {
  let total = 0;
  const naviosDestino = navios.filter((n) => n.localizacao === 'NO_PORTO_DE_DESTINO');
  const destinoDaCarga = mod.indexarNaviosPorCarga(cargas, naviosDestino);
  cargas.forEach((c) => { if (destinoDaCarga.get(c)) total++; });
  const cargasPorNome = mod.agruparCargasPorNomeNavio(cargas);
  const contsPorRef = mod.indexarContainersPorReferencia(containers);
  navios.forEach((n) => {
    (cargasPorNome.get(String(n.nome || '').toLowerCase()) || []).forEach((c) => {
      const refCont = String(c.container || c.container_id || '').trim();
      if (refCont && contsPorRef.buscar(refCont)) total++;
    });
  });
  const ativasPorCont = mod.agruparCargasAtivasPorContainer(cargas);
  containers.forEach((c) => { total += ativasPorCont.listar(c).length; });
  const naviosPorChave = mod.indexarNaviosPorChave(navios);
  containers.forEach((ct) => {
    const refs = [ct.navio_id, ct.navioId, ct.navio_nome].filter(Boolean).map(chaveVinculo);
    const nome = String(ct.navio || '').trim();
    if (nome) refs.push(chaveVinculo(nome));
    if (Array.from(new Set(refs)).some((r) => naviosPorChave.get(r))) total++;
  });
  return total;
}

// ------------------------------------------- produtividade (relatorios.js) -----
const N_FUNC = Number(process.env.F || 150);
const N_LOGS = Number(process.env.L || 1500);
const funcs = Array.from({ length: N_FUNC }, (_, i) => ({
  id: uid('4', i + 1), nome: `Func ${i}`, matricula: `MAT-${i}`, codigo_individual: `NX-${i}`
}));
const logs = Array.from({ length: N_LOGS }, (_, i) => ({
  codigo_individual: `NX-${i % N_FUNC}`, funcionario_id: funcs[i % N_FUNC].id,
  codigo_usuario: `NX-${(i * 7) % N_FUNC}`, created_at: new Date(Date.now() - i * 60000).toISOString()
}));

function produtividadeAntigo() {
  let soma = 0;
  funcs.map((func) => {
    const userLogs = logs.filter((l) => l.codigo_individual === func.codigo_individual
      || l.funcionario_id === func.id || l.codigo_usuario === func.codigo_individual
      || l.codigo_usuario === func.matricula);
    const count = userLogs.length;
    let ultima = 'Sem operações no histórico';
    if (userLogs.length > 0) {
      const ordenado = userLogs.sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      if (ordenado[0].created_at) ultima = new Date(ordenado[0].created_at).toLocaleString('pt-BR');
    }
    soma += count + ultima.length;
    return { count, ultima };
  });
  return soma;
}

const srcRel = fs.readFileSync(path.join(ROOT, 'js/pages/relatorios.js'), 'utf-8');
const inicioAgregacao = srcRel.indexOf('    const chaveLog =');
const fimAgregacao = srcRel.indexOf('    ultimoProdData = prodData;');
if (inicioAgregacao < 0 || fimAgregacao < 0) throw new Error('bloco de produtividade não encontrado em js/pages/relatorios.js');
const bloco = srcRel.slice(inicioAgregacao, fimAgregacao);
const produtividadeNovo = new Function('todosLogs', 'targetFuncs', `${bloco}\n return prodData;`);

function novoProdutividade() {
  const prodData = produtividadeNovo(logs, funcs);
  return prodData.reduce((acc, item) => acc + item.volume.length + item.ultima.length, 0);
}

function medir(fn, repeticoes) {
  for (let i = 0; i < 3; i++) fn();
  const t0 = process.hrtime.bigint();
  let r;
  for (let i = 0; i < repeticoes; i++) r = fn();
  const ms = Number(process.hrtime.bigint() - t0) / 1e6 / repeticoes;
  return { ms: +ms.toFixed(3), resultado: r };
}

const antes = medir(antigo, 5);
const depois = medir(novo, 20);
const equivalente = antes.resultado === depois.resultado;

const antesProd = medir(produtividadeAntigo, 5);
const depoisProd = medir(novoProdutividade, 20);
// O acumulado difere na forma (contagem x texto), então a equivalência da produtividade é
// verificada em tests/test_perf_indices_equivalencia.js; aqui só se mede o tempo.
console.log(JSON.stringify({
  embarcacoes: {
    escala: { navios: N_NAVIOS, cargas: N_CARGAS, containers: N_CONTS },
    antes_ms: antes.ms,
    depois_ms: depois.ms,
    speedup: +(antes.ms / depois.ms).toFixed(1),
    resultados_iguais: equivalente
  },
  produtividade: {
    escala: { funcionarios: N_FUNC, logs: N_LOGS },
    antes_ms: antesProd.ms,
    depois_ms: depoisProd.ms,
    speedup: +(antesProd.ms / depoisProd.ms).toFixed(1)
  }
}, null, 2));

if (!equivalente) {
  console.error(`❌ Resultados divergem: antes=${antes.resultado} depois=${depois.resultado}`);
  process.exit(1);
}

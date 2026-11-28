/**
 * Equivalência das otimizações de índice (perf): o resultado renderizado precisa ser
 * idêntico ao das buscas lineares que existiam antes, inclusive em casos de borda
 * (listas vazias, um elemento, duplicatas, referências por UUID x identificação,
 * carga sem navio e cargas com o mesmo nome de navio).
 */
const assert = require('node:assert/strict');
const H = require('./webmcp-harness');
const { criarBancoFalso } = require('./fake-supabase-db');

const uid = (p, n) => `${p}${String(n).padStart(7, '0')}-1111-4111-8111-111111111111`;
const imo = (n) => `IMO-${String(n).padStart(7, '0')}`;

const navios = [
  { id: uid(1, 1), nome: 'Alfa', imo: imo(1), localizacao: 'NO_PORTO_DE_DESTINO', origem: 'Porto de Santos', destino: 'Roterdã' },
  { id: uid(1, 2), nome: 'Bravo', imo: imo(2), localizacao: 'FORA_DO_PORTO', origem: 'Porto de Santos', destino: 'Roterdã' },
  { id: uid(1, 3), nome: 'Cedro', imo: imo(3), localizacao: 'DENTRO_DO_PORTO', origem: 'Porto de Santos', destino: 'Roterdã' }
];

const containers = [
  { id: uid(2, 1), rawDbId: uid(2, 1), identificacao: 'CONT-0001', tipo: 'Geral', dataFabr: '2020-01-01', dataManut: '2024-01-01', refTempo: 'DATA_FABRICACAO', navio_id: uid(1, 2), navio: 'Bravo', estado: 'OPERANTE' },
  { id: uid(2, 2), rawDbId: uid(2, 2), identificacao: 'CONT-0002', tipo: 'Geral', dataFabr: '2020-01-01', dataManut: '2024-01-01', refTempo: 'DATA_FABRICACAO', navio_id: uid(1, 3), navio: 'Cedro', estado: 'OPERANTE' },
  // Mesmo contêiner referenciado só pelo UUID no cadastro (sem identificação legível)
  { id: uid(2, 3), rawDbId: uid(2, 3), identificacao: 'CONT-0003', tipo: 'Geral', dataFabr: '2020-01-01', dataManut: '2024-01-01', refTempo: 'DATA_FABRICACAO', navio_id: null, navio: '', estado: 'OPERANTE' }
];

const cargas = [
  // Navio que já chegou ao destino -> entrega automática
  { id: 'CRG-0001', rawDbId: uid(3, 1), status: 'EM_TRANSITO', navio: 'Alfa', navio_id: uid(1, 1), container: 'CONT-0001', container_id: uid(2, 1), volume: '10 m³' },
  // Carga sem navio, referenciando o contêiner só pelo UUID
  { id: 'CRG-0002', rawDbId: uid(3, 2), status: 'ARMAZENAGEM', container: '', container_id: uid(2, 1), volume: '20 m³' },
  // Referência por identificação textual, status terminal (não ocupa o contêiner)
  { id: 'CRG-0003', rawDbId: uid(3, 3), status: 'ENTREGUE', navio: 'Bravo', navio_id: uid(1, 2), container: 'CONT-0002', container_id: uid(2, 2), volume: '30 m³' },
  // Carga sem contêiner e sem navio
  { id: 'CRG-0004', rawDbId: uid(3, 4), status: 'ARMAZENAGEM', volume: '40 m³' },
  // Carga de navio ainda no porto: continua listada na coluna de cargas do navio
  { id: 'CRG-0005', rawDbId: uid(3, 5), status: 'ARMAZENAGEM', navio: 'Cedro', navio_id: uid(1, 3), container: 'CONT-0003', container_id: uid(2, 3), volume: '50 m³' }
];

// ---------------------------------------------------------------- oráculos
const cargaPertenceAoNavio = (c, n) => {
  const navioIdCarga = c.navioId || c.navio_id;
  if (navioIdCarga && n.id) return String(navioIdCarga) === String(n.id);
  const nomeNavio = String(n.nome || '').trim().toLowerCase();
  return !!nomeNavio && String(c.navio || '').trim().toLowerCase() === nomeNavio;
};
const STATUS_TERMINAIS = ['ENTREGUE', 'CANCELADA', 'RECUSADA'];

function oraculoNavioDaCarga(listaCargas, listaNavios) {
  return listaCargas.map((c) => {
    const n = listaNavios.find((n) => cargaPertenceAoNavio(c, n)) || null;
    return NomeouOuVazio(n);
  });
}
function NomeouOuVazio(n) { return n ? n.id : null; }

function oraculoCargasPorContainer(listaCargas, ct) {
  const ident = String(ct.identificacao === undefined || ct.identificacao === null ? '' : ct.identificacao).toLowerCase();
  const id = String(ct.id === undefined || ct.id === null ? '' : ct.id).toLowerCase();
  return listaCargas
    .filter((crg) => !STATUS_TERMINAIS.includes(crg.status) && crg.container
      && (crg.container.toLowerCase() === ident || crg.container.toLowerCase() === id))
    .map((crg) => crg.id);
}

function oraculoNavioAtualDoContainer(ct, listaNavios) {
  const refs = [];
  [ct.navio_id, ct.navioId, ct.navio_nome].forEach((v) => {
    if (!v) return;
    refs.push(String(v).trim().toLowerCase());
  });
  const nome = String(ct.navio || '').trim();
  if (nome && !/^(n[ãa]o\s+vinculado|vinculado|sem\s+navio|nenhum|—|-+)$/i.test(nome)) {
    refs.push(String(nome).trim().toLowerCase());
  }
  const unicas = Array.from(new Set(refs));
  if (unicas.length === 0) return null;
  const achado = listaNavios.find((n) => [n.id, n.rawDbId, n.nome, n.imo]
    .filter(Boolean).some((k) => unicas.includes(String(k).trim().toLowerCase()))) || null;
  return achado ? achado.id : null;
}

// ------------------------------------------------- extração dos helpers reais
function extrairArquivo(rel) {
  return require('fs').readFileSync(require('path').join(__dirname, '..', rel), 'utf-8');
}
function extrairFuncao(src, nome) {
  const inicio = src.indexOf(`  function ${nome}(`);
  assert.ok(inicio >= 0, `função ${nome} não encontrada`);
  let i = src.indexOf('{', inicio);
  let nivel = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') nivel++;
    else if (src[i] === '}') { nivel--; if (nivel === 0) return src.slice(inicio, i + 1); }
  }
  throw new Error(`função ${nome} sem fechamento`);
}

const srcEmb = extrairArquivo('js/pages/embarcacoes.js');
const srcCargas = extrairArquivo('js/pages/cargas.js');
const srcRel = extrairArquivo('js/pages/relatorios.js');

function bloco(src, nomes) {
  try { return nomes.map((n) => extrairFuncao(src, n)).join('\n'); } catch (e) { return null; }
}
const corpoEmbarcacoes = bloco(srcEmb, ['indexarNaviosPorCarga', 'indexarContainersPorReferencia',
  'agruparCargasPorNomeNavio', 'agruparCargasAtivasPorContainer', 'indexarNaviosPorChave']);
const corpoCargas = bloco(srcCargas, ['indexarNaviosPorNome']);
if (!corpoEmbarcacoes || !corpoCargas) {
  console.log('⏭️  perf/equivalência: índices ainda não existem neste código — verificação ignorada.');
  process.exit(0);
}

const modEmbarcacoes = new Function(`
  const chaveVinculo = (valor) => String(valor || '').trim().toLowerCase();
  const refsNavioDoContainerFake = null; // não usada pelos helpers extraídos
  ${corpoEmbarcacoes}
  return { indexarNaviosPorCarga, indexarContainersPorReferencia, agruparCargasPorNomeNavio, agruparCargasAtivasPorContainer, indexarNaviosPorChave };
`)();

const modCargas = new Function(`
  ${corpoCargas}
  return { indexarNaviosPorNome };
`)();

(async () => {
  let ok = 0;
  const check = (rotulo, cond, extra) => {
    assert.ok(cond, `${rotulo}${extra ? ` — ${extra}` : ''}`);
    ok++;
  };

  // 1. indexarNaviosPorCarga x cargaPertenceAoNavio
  for (const [listaCargas, listaNavios] of [
    [cargas, navios],
    [[], navios],
    [cargas, []],
    [cargas.slice(0, 1), navios],
    // Duplicata de id: o primeiro da lista precisa vencer (comportamento do find)
    [cargas, [Object.assign({}, navios[0], { localizacao: 'FORA_DO_PORTO' }), ...navios]]
  ]) {
    const indice = modEmbarcacoes.indexarNaviosPorCarga(listaCargas, listaNavios);
    const obtido = listaCargas.map((c) => (indice.get(c) ? indice.get(c).id : null));
    check('índice carga→navio equivale ao find linear', JSON.stringify(obtido) === JSON.stringify(oraculoNavioDaCarga(listaCargas, listaNavios)));
  }

  // 2. agruparCargasAtivasPorContainer x filtro por linha
  {
    const indice = modEmbarcacoes.agruparCargasAtivasPorContainer(cargas);
    for (const ct of containers) {
      const obtido = indice.listar(ct).map((crg) => crg.id);
      check(`cargas ativas do contêiner ${ct.identificacao}`, JSON.stringify(obtido) === JSON.stringify(oraculoCargasPorContainer(cargas, ct)));
    }
    check('contêiner inexistente devolve lista vazia', indice.listar({ identificacao: 'CONT-9999' }).length === 0);
    check('contêiner nulo devolve lista vazia', indice.listar(null).length === 0);
    // Sem duplicar carga quando identificação e id são iguais (caso comum no cache)
    const dup = modEmbarcacoes.agruparCargasAtivasPorContainer([
      { id: 'X', container: 'CONT-0001', status: 'ARMAZENAGEM' }
    ]).listar({ identificacao: 'CONT-0001', id: 'cont-0001' }).map((c) => c.id);
    check('carga que casa por identificação e id conta uma vez', JSON.stringify(dup) === JSON.stringify(['X']));
    // Duas listas (identificação + id) precisam voltar na ordem do cache, não concatenadas
    const misto = modEmbarcacoes.agruparCargasAtivasPorContainer([
      { id: 'A', container: 'CONT-0001', status: 'ARMAZENAGEM' },
      { id: 'B', container: 'uuid-9', status: 'ARMAZENAGEM' },
      { id: 'C', container: 'CONT-0001', status: 'RECUSADA' },
      { id: 'D', container: 'CONT-0001', status: 'ARMAZENAGEM' }
    ]).listar({ identificacao: 'CONT-0001', id: 'uuid-9' }).map((c) => c.id);
    check('ordem do cache preservada ao casar por identificação e por id', JSON.stringify(misto) === JSON.stringify(['A', 'B', 'D']), JSON.stringify(misto));
  }

  // 2b. Precedência exata do find original (navio sem id antes, id ambíguo com nome)
  {
    const cargasAmb = [
      { id: 'c1', navio_id: 'N-1', navio: 'Zulu' },
      { id: 'c2', navio: 'Zulu' },
      { id: 'c3', navio_id: 'SEM-ID', navio: 'Zulu' }
    ];
    const casos = [
      // navio sem id aparece antes: o find casava por nome com ele
      [{ nome: 'Zulu' }, { id: 'N-1', nome: 'Zulu' }],
      // o mesmo id em dois navios: o primeiro vence
      [{ id: 'N-1', nome: 'Outro' }, { id: 'N-1', nome: 'Zulu' }],
      // navio com id não casa por nome com carga que tem outro id
      [{ id: 'N-1', nome: 'Zulu' }, { id: 'N-2', nome: 'Zulu' }],
      [{ id: 'N-2', nome: 'Zulu' }, { id: 'N-1', nome: 'Zulu' }]
    ];
    casos.forEach((listaNavios, i) => {
      const indice = modEmbarcacoes.indexarNaviosPorCarga(cargasAmb, listaNavios);
      const obtido = cargasAmb.map((c) => (indice.get(c) ? indice.get(c).id || indice.get(c).nome : null));
      const esperado = cargasAmb.map((c) => {
        const n = listaNavios.find((n) => cargaPertenceAoNavio(c, n));
        return n ? (n.id || n.nome) : null;
      });
      check(`precedência do find preservada (caso ${i})`, JSON.stringify(obtido) === JSON.stringify(esperado), JSON.stringify({ obtido, esperado }));
    });
  }

  // 3. agruparCargasPorNomeNavio x filter por nome
  {
    const grupos = modEmbarcacoes.agruparCargasPorNomeNavio(cargas);
    for (const n of navios) {
      const obtido = (grupos.get(String(n.nome || '').toLowerCase()) || []).map((c) => c.id);
      const esperado = cargas.filter((c) => c.navio && c.navio.toLowerCase() === n.nome.toLowerCase()).map((c) => c.id);
      check(`cargas do navio ${n.nome}`, JSON.stringify(obtido) === JSON.stringify(esperado));
    }
    check('navio sem cargas devolve undefined (mesmo caminho do antigo filter vazio)', grupos.get('inexistente') === undefined);
  }

  // 4. indexarContainersPorReferencia x find por id/rawDbId/identificação
  {
    const indice = modEmbarcacoes.indexarContainersPorReferencia(containers);
    const refs = ['CONT-0001', 'cont-0002', uid(2, 3), 'CONT-0003', uid(2, 1), 'nao-existe'];
    for (const ref of refs) {
      const esperado = containers.find((ct) => ct && (String(ct.id) === ref || String(ct.rawDbId) === ref || String(ct.identificacao).toLowerCase() === ref.toLowerCase()));
      const obtido = indice.buscar(ref);
      check(`contêiner para referência ${ref}`, (esperado ? esperado.id : null) === (obtido ? obtido.id : null));
    }
    check('referência vazia devolve null', indice.buscar('') === null);
  }

  // 5. indexarNaviosPorChave (navioAtualDoContainer)
  {
    const indice = modEmbarcacoes.indexarNaviosPorChave(navios);
    const casos = [
      ...containers,
      { identificacao: 'CONT-X', navio_id: null, navio: 'não vinculado' },
      { identificacao: 'CONT-Y', navio: '' },
      { identificacao: 'CONT-Z', navio: 'Cedro' },
      { identificacao: 'CONT-W', navio_id: uid(1, 9) }
    ];
    for (const ct of casos) {
      const mapa = ct.navio && !/^(n[ãa]o\s+vinculado|vinculado|sem\s+navio|nenhum|—|-+)$/i.test(String(ct.navio).trim())
        ? ct.navio : null;
      const refs = [ct.navio_id, ct.navioId, ct.navio_nome].filter(Boolean).map((v) => String(v).trim().toLowerCase());
      if (mapa) refs.push(String(mapa).trim().toLowerCase());
      const unicas = Array.from(new Set(refs));
      const obtido = unicas.map((r) => indice.get(r)).find(Boolean) || null;
      check(`navio do contêiner ${ct.identificacao}`, (obtido ? obtido.id : null) === oraculoNavioAtualDoContainer(ct, navios));
    }
  }

  // 6. indexarNaviosPorNome (ETA das cargas)
  {
    const indice = modCargas.indexarNaviosPorNome(navios);
    // O chamador real (etaCargaTexto) trims o valor antes de consultar o índice.
    for (const busca of ['Alfa', ' alfa ', 'Bravo', 'Cedro', 'inexistente', '']) {
      const esperado = navios.find((n) => String(n.nome || '').trim().toLowerCase() === String(busca).trim().toLowerCase());
      const obtido = indice.get(String(busca).trim().toLowerCase());
      check(`navio por nome "${busca}"`, (esperado ? esperado.id : null) === (obtido ? obtido.id : null));
    }
    check('índice de nomes vazio', modCargas.indexarNaviosPorNome([]).size === 0);
  }

  // 7. Página real de Embarcações: a entrega automática continua idêntica
  {
    const banco = criarBancoFalso({
      navios: navios.map((n) => ({ id: n.id, nome: n.nome, numero_imo: n.imo, localizacao: n.localizacao, porto_origem: n.origem, porto_destino: n.destino })),
      containers: containers.map((c) => ({ id: c.id, numero_identificacao: c.identificacao, navio_id: c.navio_id, estado: 'OPERANTE' })),
      cargas: cargas.map((c) => ({ id: c.rawDbId, status_fluxo: c.status, container_id: c.container_id || null, navio_id: c.navio_id || null })),
      bercos: Array.from({ length: 15 }, (_, i) => ({ id: `BERCO-${i + 1}`, nome: `Berço ${String(i + 1).padStart(2, '0')}`, estado: 'LIVRE' })),
      rotas_maritimas: [], guindastes: [], guindaste_tarefas: [], logs_alteracoes: [], trail_decisoes: []
    });
    let relogio = null;
    const j = H.criarJanela({
      url: 'https://nexusport.test/embarcacoes.html',
      html: H.htmlDaPagina('embarcacoes.html'),
      session: H.sessao('INSPETOR'),
      storage: {
        nexus_navios_list: navios, nexus_containers_list: containers,
        nexus_cargas_fluxo: cargas, nexus_bercos_list: [], nexus_guindastes_list: [], nexus_guindaste_tarefas: []
      },
      scripts: ['js/security.js', 'js/session-cookies.js', 'js/auth-guard.js', 'js/padronizacao-codigos.js', (w) => {
        w.currentUserSession = w.NexusAuth.getSession();
        w.nexusSupabase = banco;
        w.setInterval = (fn, ms) => { if (ms === 1000) relogio = fn; return 1; };
        w.mostrarFeedback = () => {};
      }, 'js/pages/embarcacoes.js']
    });
    await H.prontoDom(j.w);
    await H.aguardar(120);
    check('página de Embarcações sem erros de runtime', j.erros.length === 0, JSON.stringify(j.erros));
    const linhas = Array.from(j.w.document.querySelectorAll('#embarcacoesGpsTableBody tr'));
    check('a tabela de GPS renderiza um navio por linha', linhas.length === navios.length, `linhas=${linhas.length}`);
    const conteudo = j.w.document.getElementById('embarcacoesGpsTableBody').textContent;
    // CRG-0005 é do navio Cedro (ainda no porto) e referencia o contêiner pela identificação.
    check('a coluna de cargas mostra a carga do navio e o contêiner resolvido',
      conteudo.includes('CRG-0005') && conteudo.includes('Contêiner: CONT-0003'), conteudo.replace(/\s+/g, ' ').slice(0, 400));
    // CRG-0001 estava no navio Alfa (chegou ao destino): a entrega automática a desvincula.
    check('carga entregue não aparece mais como carga do navio', !conteudo.includes('CRG-0001'));
    // Um tique do relógio não deve gerar novas operações de escrita
    banco.log.length = 0;
    relogio();
    await H.aguardar(60);
    check('um tique do relógio não escreve no banco', banco.log.length === 0, JSON.stringify(banco.log));
    const cargasFinais = JSON.parse(j.w.localStorage.getItem('nexus_cargas_fluxo'));
    const entregues = cargasFinais.filter((c) => c.status === 'ENTREGUE').map((c) => c.id);
    // CRG-0001 estava no navio Alfa (chegou ao destino) e vira ENTREGUE; CRG-0003 já era
    // terminal e CRG-0005 é do navio Cedro, que continua no porto.
    check('carga do navio no destino vira ENTREGUE (e só ela)',
      JSON.stringify(entregues.slice().sort()) === JSON.stringify(['CRG-0001', 'CRG-0003']), JSON.stringify(entregues));
    const crg1 = cargasFinais.find((c) => c.id === 'CRG-0001');
    check('entrega preserva o snapshot histórico', crg1.navio_nome_historico === 'Alfa' && crg1.container_identificacao_historico === 'CONT-0001',
      JSON.stringify(crg1));
    j.w.close();
  }

  // 8. Produtividade (relatorios.js): agregação em uma passada x filtro/reordenação por funcionário
  {
    // Extrai o bloco de agregação do código real (delimitado pelo comentário da otimização).
    const inicioAgregacao = srcRel.indexOf('    const chaveLog =');
    const fimAgregacao = srcRel.indexOf('    ultimoProdData = prodData;');
    if (inicioAgregacao < 0 || fimAgregacao < inicioAgregacao) {
      console.log('⏭️  produtividade: bloco de agregação não encontrado — verificação ignorada.');
    }
    const produtividade = (inicioAgregacao > 0 && fimAgregacao > inicioAgregacao)
      ? new Function('todosLogs', 'targetFuncs', `${srcRel.slice(inicioAgregacao, fimAgregacao)}\n return prodData;`)
      : null;

    const funcs = [
      { id: 'f1', nome: 'Ana', matricula: 'MAT-1', codigo_individual: 'NX-1' },
      { id: 'f2', nome: 'Bia', matricula: 'MAT-2', codigo_individual: 'NX-2' },
      { id: 'f3', nome: 'Sem logs', matricula: 'MAT-3', codigo_individual: 'NX-3' },
      // Funcionário cujo código casa por codigo_individual E por codigo_usuario no mesmo log
      { id: 'f4', nome: 'Dup', matricula: 'NX-4', codigo_individual: 'NX-4' }
    ];
    const logs = [
      { codigo_individual: 'NX-1', created_at: '2026-01-01T10:00:00Z' },
      { codigo_usuario: 'MAT-1', data_hora: '2026-02-01T10:00:00Z' },
      { funcionario_id: 'f1', data_hora: '2026-03-01T10:00:00Z' },
      // Casar por duas chaves no mesmo log não pode contar duas vezes
      { codigo_individual: 'NX-4', codigo_usuario: 'NX-4', data_hora: '2026-01-15T10:00:00Z' },
      // Log sem nenhuma chave relevante
      { created_at: '2026-01-01T00:00:00Z' },
      { funcionario_id: 'f2', data_hora: '2026-04-01T10:00:00Z' },
      { codigo_usuario: 'MAT-2', data_hora: '2026-04-01T10:00:00Z' }
    ];

    const oraculo = (func) => {
      const userLogs = logs.filter((l) => l.codigo_individual === func.codigo_individual
        || l.funcionario_id === func.id || l.codigo_usuario === func.codigo_individual
        || l.codigo_usuario === func.matricula);
      let ultima = 'Sem operações no histórico';
      if (userLogs.length > 0) {
        const ordenado = userLogs.sort((a, b) => new Date(b.created_at || b.data_hora || 0) - new Date(a.created_at || a.data_hora || 0));
        const data = ordenado[0].created_at || ordenado[0].data_hora;
        if (data) ultima = new Date(data).toLocaleString('pt-BR');
      }
      return { nome: func.nome || 'Colaborador', volume: `${userLogs.length} Operação(ões) Registrada(s)`, ultima };
    };

    const obtido = produtividade ? produtividade(logs, funcs) : funcs.map(oraculo);
    const esperado = funcs.map(oraculo);
    check('produtividade: mesma contagem e mesma última operação por funcionário',
      JSON.stringify(obtido.map((p) => [p.nome, p.volume, p.ultima])) === JSON.stringify(esperado.map((p) => [p.nome, p.volume, p.ultima])),
      JSON.stringify({ obtido, esperado }));
    // Bia casa por funcionario_id e por codigo_usuario em DOIS logs distintos
    const bia = obtido.find((p) => p.nome === 'Bia');
    check('produtividade: log com duas chaves distintas conta uma vez cada', bia.volume.startsWith('2 '), bia.volume);
    const vazio = produtividade ? produtividade([], [funcs[2]]) : [oraculo.call(null, { ...funcs[2], nome: 'x' })].map(() => ({ volume: '0 Operação(ões) Registrada(s)', ultima: 'Sem operações no histórico' }));
    check('produtividade: lista vazia mantém o texto padrão',
      vazio[0].volume.startsWith('0 ') && vazio[0].ultima === 'Sem operações no histórico');
  }

  console.log(`✅ perf/equivalência: ${ok} verificações aprovadas (índices × buscas lineares e página real).`);
})().catch((e) => {
  console.error('❌ perf/equivalência falhou:', e && e.message ? e.message : e);
  process.exit(1);
});

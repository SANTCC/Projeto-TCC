#!/usr/bin/env node
/** Integração da página real em jsdom: menu, sessão existente, busca e download. */
const assert = require('node:assert/strict');
const H = require('./webmcp-harness');

const base = ['js/security.js', 'js/session-cookies.js', 'js/auth-guard.js'];
const html = H.read('exportacoes.html');
const guarda = [...html.matchAll(/<script>([\s\S]*?)<\/script>/gi)]
  .map(m => m[1]).find(s => s.includes('NexusAuth.requireAuth(diretores)'));
assert(guarda, 'a página deve verificar seu próprio acesso sem mudar o guard geral');
const carregarGuarda = (w) => w.eval(guarda);

async function verificarMenus() {
  for (const [cargo, permitido, extra] of [
    ['DIRETOR_OPERACOES_LOGISTICA', true], ['DIRETOR_PRESIDENTE_SUPERINTENDENTE', true],
    ['SUPERVISOR_GERENTE_OPERACOES', false], ['INSPETOR', false], ['TECNICO_PORTOS', false],
    ['CONSELHO_ADMINISTRACAO', false], ['ESTIVADOR', false],
    ['DIRETOR_OPERACOES_LOGISTICA', false, { matricula: 'MAT-1111', codigo_individual: 'MAT-1111', nome: 'Espectador', somente_leitura: true }]
  ]) {
    const { w, erros } = H.criarJanela({
      url: 'https://nexusport.test/dashboard.html', html: H.htmlDaPagina('dashboard.html'),
      session: H.sessao(cargo, extra), scripts: [...base, 'js/layout.js']
    });
    try {
      await H.prontoDom(w);
      assert.equal(Boolean(w.document.querySelector('#appSidebar a[href="exportacoes.html"]')), permitido, cargo);
      assert.deepEqual(erros, []);
    } finally { w.close(); }
  }
}

async function verificarAcessoDireto() {
  for (const [cargo, extra] of [
    ['SUPERVISOR_GERENTE_OPERACOES'], ['CONSELHO_ADMINISTRACAO'], ['ESTIVADOR'],
    ['DIRETOR_OPERACOES_LOGISTICA', { codigo_individual: 'MAT-1111', nome: 'Espectador', somente_leitura: true }]
  ]) {
    let chamadas = 0;
    const { w, erros } = H.criarJanela({
      url: 'https://nexusport.test/exportacoes.html', html: H.htmlDaPagina('exportacoes.html'),
      session: H.sessao(cargo, extra), native(w) { w.fetch = () => { chamadas++; }; },
      scripts: [...base, carregarGuarda, 'js/pages/exportacoes.js']
    });
    try {
      await H.prontoDom(w); await H.aguardar(10);
      assert.equal(w.currentUserSession, null, `acesso direto negado para ${cargo}`);
      assert.equal(chamadas, 0, 'não faz requisições após acesso negado');
      assert(erros.every(e => e.includes('Not implemented: navigation')), 'apenas a navegação do jsdom pode falhar');
    } finally { w.close(); }
  }
  let chamadas = 0;
  const { w } = H.criarJanela({
    url: 'https://nexusport.test/exportacoes.html', html: H.htmlDaPagina('exportacoes.html'),
    native(w) { w.fetch = () => { chamadas++; }; },
    scripts: [...base, carregarGuarda, 'js/pages/exportacoes.js']
  });
  try { await H.prontoDom(w); assert.equal(w.currentUserSession, null); assert.equal(chamadas, 0); }
  finally { w.close(); }
}

async function verificarTela() {
  const chamadas = [];
  const downloads = [];
  let falhaBerco = false;
  let recusado = false;
  let catalogo = [
    { tabela: 'navios', colunas: 4 },
    { tabela: 'bercos', colunas: 2 },
    { tabela: '<img src=x onerror=alert(1)>', colunas: 1 }
  ];
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  const { w, erros } = H.criarJanela({
    url: 'https://nexusport.test/exportacoes.html', html: H.htmlDaPagina('exportacoes.html'),
    session: H.sessao('DIRETOR_OPERACOES_LOGISTICA'),
    native(w) {
      w.NEXUS_CONFIG = { SUPABASE_URL: 'https://projeto.supabase.co', SUPABASE_ANON_KEY: 'chave-publica' };
      w.supabase = { createClient() { throw new Error('não deve criar outro cliente de login'); } };
      w.fetch = async (url, opcoes) => {
        const corpo = JSON.parse(opcoes.body);
        chamadas.push({ url, corpo, opcoes });
        if (recusado) return json({ erro: 'Acesso recusado pelo servidor.' }, 403);
        if (corpo.acao === 'catalogo') return json({ tabelas: catalogo });
        if (corpo.acao === 'gerar') {
          if (falhaBerco && corpo.tabela === 'bercos') return json({ erro: 'Falha ao salvar.' }, 503);
          return new Response('\ufeffid;nome\r\n1;Navio\r\n', { status: 200, headers: {
            'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="navios_2026.csv"'
          } });
        }
        throw new Error('ação não esperada: ' + corpo.acao);
      };
      w.URL.createObjectURL = () => 'blob:https://nexusport.test/teste';
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push(this.download); };
    },
    scripts: [...base, carregarGuarda, 'js/layout.js', 'js/pages/exportacoes.js']
  });
  try {
    await H.prontoDom(w); await H.aguardar(20);
    const d = w.document;
    assert(w.currentUserSession, 'usa a sessão de diretor já estabelecida');
    assert.equal(d.querySelector('input[type="password"]'), null, 'não há login adicional');
    assert.equal(d.getElementById('exportLoginPanel'), null);
    assert.equal(d.querySelectorAll('#exportTables article').length, 3, 'carrega o catálogo automaticamente');
    assert.equal(d.querySelector('#exportTables img'), null, 'nome de tabela malicioso é texto, não HTML');
    assert(d.getElementById('exportTables').textContent.includes('<img src=x'));
    assert(chamadas.every(c => c.url === 'https://projeto.supabase.co/functions/v1/exportacao-csv'));
    assert(chamadas.every(c => c.opcoes.headers.Authorization === 'Bearer chave-publica'));
    assert(chamadas.every(c => c.corpo.codigo_individual === 'NX-9001-SP'));
    assert(chamadas.every(c => !('cargo' in c.corpo)), 'o cargo é consultado no servidor, não enviado pela tela');

    const buscar = d.getElementById('exportSearch');
    buscar.value = 'bercos'; buscar.dispatchEvent(new w.Event('input'));
    assert.equal(d.querySelectorAll('#exportTables article').length, 1);
    assert(d.getElementById('exportTables').textContent.includes('Berços'));
    buscar.value = 'barcos'; buscar.dispatchEvent(new w.Event('input'));
    assert(d.getElementById('exportTables').textContent.includes('Embarcações'));
    buscar.value = 'navios'; buscar.dispatchEvent(new w.Event('input'));
    d.querySelector('#exportTables button').click();
    await H.aguardar(25);
    assert.equal(chamadas.filter(c => c.corpo.acao === 'gerar')[0].corpo.tabela, 'navios');
    assert.deepEqual(downloads, ['navios_2026.csv']);
    assert.match(d.getElementById('exportStatus').textContent, /salvo.*Download iniciado/);
    assert.equal(d.getElementById('exportContent').getAttribute('aria-busy'), 'false');

    falhaBerco = true;
    buscar.value = 'bercos'; buscar.dispatchEvent(new w.Event('input'));
    d.querySelector('#exportTables button').click(); await H.aguardar(25);
    assert.equal(d.getElementById('exportStatus').textContent, 'Falha ao salvar.');
    assert.equal(downloads.length, 1, 'erro não inicia download');
    buscar.value = 'não existe'; buscar.dispatchEvent(new w.Event('input'));
    assert(!d.getElementById('exportNoTables').classList.contains('hidden'));

    recusado = true;
    d.getElementById('exportRefreshButton').click(); await H.aguardar(25);
    assert.equal(d.getElementById('exportStatus').textContent, 'Acesso recusado pelo servidor.');
    assert(w.NexusAuth.getSession(), 'erro da função não altera nem encerra a sessão existente');
    recusado = false; catalogo = [];
    buscar.value = ''; buscar.dispatchEvent(new w.Event('input'));
    d.getElementById('exportRefreshButton').click(); await H.aguardar(25);
    assert.equal(d.querySelectorAll('#exportTables article').length, 0);
    assert(!d.getElementById('exportNoTables').classList.contains('hidden'));

    w.NexusSessionCookies.limparSessao();
    const chamadasAntes = chamadas.length;
    d.getElementById('exportRefreshButton').click(); await H.aguardar(25);
    assert.match(d.getElementById('exportStatus').textContent, /Sessão de diretor indisponível/);
    assert.equal(chamadas.length, chamadasAntes, 'cookie removido impede nova chamada');
    assert.deepEqual(erros, []);
  } finally { w.close(); }
}

(async () => {
  const codigoTela = H.read('js/pages/exportacoes.js');
  assert(!/signInWithPassword|signOut|auth\.getUser|createClient/.test(codigoTela), 'tela não cria autenticação adicional');
  assert(!/exportLoginForm|exportPassword/.test(html));
  await verificarMenus();
  await verificarAcessoDireto();
  await verificarTela();
  console.log('✅ Tela CSV: menu e rota de diretor, sessão existente, busca, download e XSS.');
})().catch(erro => { console.error(erro); process.exitCode = 1; });

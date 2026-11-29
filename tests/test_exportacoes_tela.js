#!/usr/bin/env node
/** Integração da página real em jsdom: navegação, autenticação e ações. */
const assert = require('node:assert/strict');
const H = require('./webmcp-harness');

const base = ['js/security.js', 'js/session-cookies.js', 'js/auth-guard.js', 'js/layout.js'];
const ID1 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000001';
const ID2 = 'aaaaaaaa-aaaa-4aaa-8aaa-000000000002';

async function verificarMenus() {
  for (const [cargo, permitido, extra] of [
    ['DIRETOR_OPERACOES_LOGISTICA', true], ['DIRETOR_PRESIDENTE_SUPERINTENDENTE', true],
    ['SUPERVISOR_GERENTE_OPERACOES', false], ['INSPETOR', false], ['TECNICO_PORTOS', false],
    ['CONSELHO_ADMINISTRACAO', false], ['ESTIVADOR', false],
    ['CONSELHO_ADMINISTRACAO', false, { matricula: 'MAT-1111', codigo_individual: 'MAT-1111', nome: 'Espectador', somente_leitura: true }]
  ]) {
    const { w, erros } = H.criarJanela({
      url: 'https://nexusport.test/dashboard.html', html: H.htmlDaPagina('dashboard.html'),
      session: H.sessao(cargo, extra), scripts: base
    });
    try {
      await H.prontoDom(w);
      assert.equal(w.NexusAuth.canAccessPage('exportacoes.html'), permitido, cargo);
      assert.equal(Boolean(w.document.querySelector('#appSidebar a[href="exportacoes.html"]')), permitido, cargo);
      assert.deepEqual(erros, []);
    } finally { w.close(); }
  }
  for (const cargo of ['SUPERVISOR_GERENTE_OPERACOES', 'CONSELHO_ADMINISTRACAO', 'ESTIVADOR']) {
    const { w } = H.criarJanela({ url: 'https://nexusport.test/exportacoes.html', session: H.sessao(cargo), scripts: base.slice(0, 3) });
    try { assert.equal(w.NexusAuth.requireAuth(), null, `acesso direto negado para ${cargo}`); }
    finally { w.close(); }
  }
  const { w } = H.criarJanela({ url: 'https://nexusport.test/exportacoes.html', session: H.sessao('CONSELHO_ADMINISTRACAO', { matricula: 'MAT-1111', codigo_individual: 'MAT-1111', nome: 'Espectador' }), scripts: base.slice(0, 3) });
  try { assert.equal(w.NexusAuth.requireAuth(), null, 'espectador não pode abrir a tela'); } finally { w.close(); }
}

async function verificarTela() {
  const chamadas = [];
  const downloads = [];
  const autent = { opcoes: null, logins: [], encerramentos: 0 };
  let expirado = false;
  let falhaBerco = false;
  let contador = 0;
  let arquivos = [];
  const catalogo = [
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
      w.supabase = { createClient(_url, _chave, opcoes) {
        autent.opcoes = opcoes;
        return { auth: {
          async signInWithPassword(credenciais) { autent.logins.push(credenciais); return { data: { session: { access_token: 'token-diretor' } }, error: null }; },
          async signOut() { autent.encerramentos++; return { error: null }; }
        } };
      } };
      w.fetch = async (url, opcoes) => {
        const corpo = JSON.parse(opcoes.body);
        chamadas.push({ url, corpo, opcoes });
        if (expirado) return json({ erro: 'Sessão expirada.' }, 401);
        if (corpo.acao === 'catalogo') return json({ tabelas: catalogo });
        if (corpo.acao === 'historico') return json({ arquivos: arquivos.slice().reverse() });
        if (corpo.acao === 'gerar') {
          if (falhaBerco && corpo.tabela === 'bercos') return json({ erro: 'Falha ao salvar.' }, 503);
          const arquivo = { id: ++contador === 1 ? ID1 : ID2, tabela: corpo.tabela, nome_arquivo: 'teste.csv', registros: 2, tamanho_bytes: 42, criado_em: '2026-11-28T12:00:00Z' };
          arquivos.push(arquivo);
          return json({ arquivo }, 201);
        }
        if (corpo.acao === 'baixar') return new Response('\ufeffid;nome\r\n1;Navio\r\n', { status: 200, headers: { 'Content-Type': 'text/csv' } });
        if (corpo.acao === 'excluir') { arquivos = arquivos.filter(a => a.id !== corpo.id); return json({ ok: true }); }
        throw new Error('ação não esperada: ' + corpo.acao);
      };
      w.URL.createObjectURL = () => 'blob:https://nexusport.test/teste';
      w.URL.revokeObjectURL = () => {};
      w.HTMLAnchorElement.prototype.click = function () { if (this.download) downloads.push(this.download); };
    },
    scripts: [...base, 'js/pages/exportacoes.js']
  });
  try {
    await H.prontoDom(w);
    w.nexusConfirm = async () => true;
    const d = w.document;
    assert(d.getElementById('exportContent').classList.contains('hidden'));
    assert.equal(chamadas.length, 0, 'sem consultas antes da confirmação segura');
    assert.equal(autent.opcoes.auth.persistSession, false);
    assert.equal(autent.opcoes.auth.autoRefreshToken, false);
    d.getElementById('exportEmail').value = 'diretora@exemplo.test';
    d.getElementById('exportPassword').value = 'senha-de-teste';
    d.getElementById('exportLoginForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await H.aguardar(40);
    assert.equal(autent.logins.length, 1);
    assert.equal(d.getElementById('exportPassword').value, '', 'senha apagada após uso');
    assert(!d.getElementById('exportContent').classList.contains('hidden'));
    assert.equal(d.querySelectorAll('#exportTables article').length, 3);
    assert.equal(d.querySelector('#exportTables img'), null, 'nome de tabela malicioso é texto, não HTML');
    assert(d.getElementById('exportTables').textContent.includes('<img src=x'));
    assert(chamadas.every(c => c.url === 'https://projeto.supabase.co/functions/v1/exportacao-csv'));
    assert(chamadas.every(c => c.opcoes.headers.Authorization === 'Bearer token-diretor'));
    assert(chamadas.every(c => !c.opcoes.body.includes('senha-de-teste') && !c.opcoes.body.includes('codigo_individual')));
    assert(!JSON.stringify(w.localStorage).includes('token-diretor'));

    const buscar = d.getElementById('exportSearch');
    buscar.value = 'bercos'; buscar.dispatchEvent(new w.Event('input'));
    assert.equal(d.querySelectorAll('#exportTables article').length, 1);
    assert(d.getElementById('exportTables').textContent.includes('Berços'));
    buscar.value = 'barcos'; buscar.dispatchEvent(new w.Event('input'));
    assert(d.getElementById('exportTables').textContent.includes('Embarcações'));
    buscar.value = 'navios'; buscar.dispatchEvent(new w.Event('input'));
    d.querySelector('#exportTables button').click();
    await H.aguardar(50);
    assert.equal(chamadas.filter(c => c.corpo.acao === 'gerar')[0].corpo.tabela, 'navios');
    assert.equal(chamadas.filter(c => c.corpo.acao === 'baixar').length, 1);
    assert.deepEqual(downloads, ['teste.csv']);
    assert(d.getElementById('exportStatus').textContent.includes('salvo e baixado'));
    assert.equal(d.querySelectorAll('#exportHistory [data-export-action="baixar"]').length, 1);

    falhaBerco = true;
    d.getElementById('exportAllButton').click();
    await H.aguardar(50);
    assert(d.getElementById('exportStatus').textContent.includes('2 de 3 CSVs foram salvos'));
    assert(d.getElementById('exportStatus').textContent.includes('Berços'));
    assert.equal(chamadas.filter(c => c.corpo.acao === 'gerar').length, 4, 'gerar todos cobre o catálogo completo, mesmo com filtro');
    assert.equal(downloads.length, 1, 'geração em lote não dispara múltiplos downloads involuntários');

    const excluir = d.querySelector('#exportHistory [data-export-action="excluir"]');
    excluir.click(); await H.aguardar(40);
    assert(chamadas.some(c => c.corpo.acao === 'excluir'));
    assert(d.getElementById('exportStatus').textContent.includes('excluído'));

    expirado = true;
    d.getElementById('exportRefreshButton').click(); await H.aguardar(40);
    assert(d.getElementById('exportContent').classList.contains('hidden'));
    assert(!d.getElementById('exportLoginPanel').classList.contains('hidden'));
    assert(d.getElementById('exportStatus').textContent.includes('Sessão expirada'));
    assert(autent.encerramentos >= 1);
    assert.deepEqual(erros, []);
  } finally { w.close(); }
}

(async () => {
  await verificarMenus();
  await verificarTela();
  console.log('✅ Tela CSV: menu e rota exclusivos, sessão isolada, autenticação, busca, download, lote, exclusão e XSS.');
})().catch(erro => { console.error(erro); process.exitCode = 1; });

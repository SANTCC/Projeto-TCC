#!/usr/bin/env node
/** Handler real da Edge Function: sessão existente, paginação, CSV e Storage. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

function criarBackend() {
  const colunas = [
    { nome: 'id', numerico: true }, { nome: 'nome', numerico: false },
    { nome: 'valor', numerico: true }, { nome: 'observacao', numerico: false }
  ];
  const navios = Array.from({ length: 1201 }, (_, i) => [String(i + 1), `Navio ${i + 1}`, String(i), null]);
  navios[0] = ['1', 'São Paulo; "Atlântico"\nLinha 2', '12345678901234567890.12345', '=SOMA(1;2)'];
  navios[1] = ['2', '  +2+3', '-42.50', ''];
  navios[2] = ['3', '\tmalicioso', '0', '@perigo'];
  const estado = {
    catalogo: [
      { tabela: 'navios', colunas, chave: ['id'] },
      { tabela: 'bercos', colunas: [{ nome: 'id', numerico: false }, { nome: 'nome', numerico: false }], chave: ['id'] },
      { tabela: 'sem_chave', colunas: [{ nome: 'texto', numerico: false }], chave: [] }
    ],
    tabelas: { navios, bercos: [], sem_chave: [['um'], ['dois']] },
    funcionarios: [
      { id: 'f1', codigo_individual: 'DIR-1', cargo: 'DIRETOR_OPERACOES_LOGISTICA', ativo: true },
      { id: 'f2', codigo_individual: 'DIR-2', cargo: 'DIRETOR_PRESIDENTE_SUPERINTENDENTE', ativo: true },
      { id: 'f3', codigo_individual: 'SUP', cargo: 'SUPERVISOR_GERENTE_OPERACOES', ativo: true },
      { id: 'f4', codigo_individual: 'CONS', cargo: 'CONSELHO_ADMINISTRACAO', ativo: true },
      { id: 'f5', codigo_individual: 'INATIVO', cargo: 'DIRETOR_OPERACOES_LOGISTICA', ativo: false }
    ],
    arquivos: new Map(), paginas: [], consultas: [], validacoes: [],
    falhaFuncionario: false, falhaUpload: false, falhaPagina: false, falhaCatalogo: false
  };
  const admin = {
    // Nenhum método Auth está disponível: a função não deve exigir uma conta adicional.
    from(tabela) {
      estado.consultas.push(tabela);
      assert.equal(tabela, 'funcionarios');
      let codigo;
      const q = {
        select(campos) { assert.equal(campos, 'id, cargo, ativo'); return q; },
        eq(campo, valor) { assert.equal(campo, 'codigo_individual'); codigo = valor; return q; },
        async maybeSingle() {
          estado.validacoes.push(codigo);
          if (estado.falhaFuncionario) return { data: null, error: { message: 'detalhe interno' } };
          const item = estado.funcionarios.find(f => f.codigo_individual === codigo);
          return { data: item || null, error: null };
        }
      };
      return q;
    },
    async rpc(nome, args) {
      if (nome === 'nexus_exportacao_csv_catalogo') {
        return estado.falhaCatalogo ? { data: null, error: { message: 'indisponível' } } : { data: estado.catalogo, error: null };
      }
      assert.equal(nome, 'nexus_exportacao_csv_pagina');
      estado.paginas.push({ ...args });
      if (estado.falhaPagina && args.p_offset >= estado.falhaPagina) return { data: null, error: { message: 'falha interna' } };
      const tabela = estado.catalogo.find(t => t.tabela === args.p_tabela);
      assert.deepEqual(args.p_colunas, tabela.colunas.map(c => c.nome));
      const dados = estado.tabelas[args.p_tabela];
      const inicio = tabela.chave.length && args.p_cursor ? Number(args.p_cursor[0]) : args.p_offset;
      return { data: dados.slice(inicio, inicio + args.p_limite), error: null };
    },
    storage: { from(bucket) {
      assert.equal(bucket, 'exportacoes-csv');
      return {
        async upload(caminho, bytes, opcoes) {
          assert.equal(opcoes.contentType, 'text/csv');
          assert.equal(opcoes.upsert, false);
          if (estado.falhaUpload) return { error: { message: 'falha privada' } };
          estado.arquivos.set(caminho, new Uint8Array(bytes));
          return { error: null };
        }
      };
    } }
  };
  return { estado, admin };
}

function requisicao(acao, codigo = 'DIR-1', extra = {}) {
  return new Request('https://supabase.test/functions/v1/exportacao-csv', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ acao, codigo_individual: codigo, ...extra })
  });
}
function lerCsv(texto) {
  const linhas = [];
  let linha = [], campo = '', aspas = false;
  texto = texto.replace(/^\ufeff/, '');
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas && c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
    else if (c === '"') aspas = !aspas;
    else if (!aspas && c === ';') { linha.push(campo); campo = ''; }
    else if (!aspas && c === '\r' && texto[i + 1] === '\n') { linha.push(campo); linhas.push(linha); linha = []; campo = ''; i++; }
    else campo += c;
  }
  return linhas;
}

(async () => {
  const modulo = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/exportacao-csv/handler.js')));
  const { estado, admin } = criarBackend();
  let contadorId = 0;
  const handler = modulo.criarHandler({
    criarCliente: (_url, chave) => { assert.equal(chave, 'service-secreta'); return admin; },
    env: nome => ({ SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'service-secreta' })[nome] || '',
    agora: () => new Date('2026-11-28T13:00:00.000Z'),
    novoId: () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++contadorId).padStart(12, '0')}`
  });
  const chamar = (acao, codigo, extra) => handler(requisicao(acao, codigo, extra));

  assert.equal((await handler(new Request('https://x', { method: 'OPTIONS' }))).status, 204);
  assert.equal((await handler(new Request('https://x', { method: 'GET' }))).status, 405);
  assert.equal((await chamar('catalogo', '')).status, 401);
  assert.equal((await chamar('catalogo', 'x'.repeat(65))).status, 401);
  for (const codigo of ['SUP', 'CONS', 'INATIVO', 'INEXISTENTE']) {
    assert.equal((await chamar('gerar', codigo, { tabela: 'navios', cargo: 'DIRETOR_OPERACOES_LOGISTICA' })).status, 403, codigo);
  }
  assert.equal(estado.arquivos.size, 0);
  assert.equal(estado.paginas.length, 0, 'perfis não autorizados não iniciam leituras');
  assert.equal((await chamar('catalogo', 'DIR-2')).status, 200, 'os dois cargos de diretor podem acessar');
  assert(estado.validacoes.includes('DIR-2'), 'código é conferido no banco');
  const catalogo = await (await chamar('catalogo')).json();
  assert.deepEqual(catalogo.tabelas.map(x => x.tabela), ['navios', 'bercos', 'sem_chave']);
  assert.equal((await chamar('gerar', 'DIR-1', { tabela: 'inexistente' })).status, 400);
  assert.equal((await chamar('gerar', 'DIR-1', { tabela: 'navios; DROP TABLE funcionarios' })).status, 400);
  assert.equal((await chamar('historico')).status, 400);
  assert.equal((await chamar('baixar')).status, 400);
  assert.equal((await chamar('acao-desconhecida')).status, 400);
  assert.equal((await handler(new Request('https://x', { method: 'POST', body: '{' }))).status, 400);
  assert.equal((await handler(new Request('https://x', { method: 'POST', body: 'x'.repeat(8193) }))).status, 413);

  const resposta = await chamar('gerar', 'DIR-1', { tabela: 'navios', funcionario_id: 'OUTRO' });
  assert.equal(resposta.status, 200);
  assert.match(resposta.headers.get('content-type'), /text\/csv/);
  assert.match(resposta.headers.get('content-disposition'), /^attachment; filename="navios_.*\.csv"$/);
  assert.match(resposta.headers.get('cache-control'), /no-store/);
  assert.equal(resposta.headers.get('x-export-registros'), '1201');
  assert.deepEqual(estado.paginas.map(p => p.p_offset), [0, 500, 1000]);
  assert.deepEqual(estado.paginas.map(p => p.p_cursor), [null, ['500'], ['1000']], 'cursor segue a chave primária');
  assert.equal(estado.arquivos.size, 1);
  const [[caminho, bytes]] = estado.arquivos.entries();
  assert.match(caminho, /^f1\/.*\.csv$/, 'caminho usa o funcionário consultado, não dados enviados pelo cliente');
  assert(!caminho.includes('DIR-1'), 'código não é usado no nome do objeto');
  assert.deepEqual(new Uint8Array(await resposta.arrayBuffer()), bytes, 'o arquivo entregue é o salvo');
  assert.deepEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM UTF-8');
  const linhas = lerCsv(new TextDecoder().decode(bytes));
  assert.equal(linhas.length, 1202);
  assert.deepEqual(linhas[0], ['id', 'nome', 'valor', 'observacao']);
  assert.deepEqual(linhas[1], ['1', 'São Paulo; "Atlântico"\nLinha 2', '12345678901234567890.12345', "'=SOMA(1;2)"]);
  assert.equal(linhas[2][1], "'  +2+3");
  assert.equal(linhas[2][2], '-42.50', 'número negativo não vira fórmula/texto');
  assert.equal(linhas[3][1], "'\tmalicioso");
  assert.equal(linhas[3][3], "'@perigo");
  assert.equal(linhas[1201][1], 'Navio 1201');

  estado.arquivos.clear(); estado.paginas = [];
  const vazio = await chamar('gerar', 'DIR-2', { tabela: 'bercos' });
  assert.equal(vazio.status, 200);
  assert.equal(vazio.headers.get('x-export-registros'), '0');
  assert.deepEqual(lerCsv(new TextDecoder().decode(estado.arquivos.values().next().value)), [['id', 'nome']]);
  estado.arquivos.clear();
  const semChave = await chamar('gerar', 'DIR-1', { tabela: 'sem_chave' });
  assert.equal(semChave.status, 200);
  assert.deepEqual(lerCsv(await semChave.text()), [['texto'], ['um'], ['dois']]);
  estado.arquivos.clear();

  estado.falhaFuncionario = true;
  const falhaAuth = await chamar('catalogo');
  assert.equal(falhaAuth.status, 500);
  assert(!JSON.stringify(await falhaAuth.json()).includes('detalhe interno'));
  estado.falhaFuncionario = false; estado.falhaCatalogo = true;
  assert.equal((await chamar('catalogo')).status, 500);
  estado.falhaCatalogo = false; estado.falhaPagina = 500;
  assert.equal((await chamar('gerar', 'DIR-1', { tabela: 'navios' })).status, 500);
  assert.equal(estado.arquivos.size, 0, 'falha na segunda página nunca salva arquivo parcial');
  estado.falhaPagina = false; estado.falhaUpload = true;
  const uploadFalho = await chamar('gerar', 'DIR-1', { tabela: 'navios' });
  assert.equal(uploadFalho.status, 503);
  assert(!JSON.stringify(await uploadFalho.json()).includes('falha privada'));
  assert.equal(estado.arquivos.size, 0, 'não entrega o CSV se não foi salvo');
  estado.falhaUpload = false;

  const limite = modulo.criarHandler({ criarCliente: () => admin, env: n => ({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'secret' })[n], limiteArquivo: 50 });
  assert.equal((await limite(requisicao('gerar', 'DIR-1', { tabela: 'navios' }))).status, 413);
  assert.equal(estado.arquivos.size, 0, 'limite não produz arquivo truncado');
  assert.equal(modulo.campoCsv('="planilha"'), '"\'=\"\"planilha\"\""');
  console.log('✅ Edge CSV: sessão existente, cargos, 1.201 linhas, precisão, Storage e falhas.');
})().catch(erro => { console.error(erro); process.exitCode = 1; });

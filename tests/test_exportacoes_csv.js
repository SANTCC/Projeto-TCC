#!/usr/bin/env node
/** Handler real da Edge Function: autenticação, paginação, CSV, Storage e erros. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const UID1 = '10000000-0000-4000-8000-000000000001';
const UID2 = '10000000-0000-4000-8000-000000000002';
const UID3 = '10000000-0000-4000-8000-000000000003';
const UID4 = '10000000-0000-4000-8000-000000000004';
const UID5 = '10000000-0000-4000-8000-000000000005';
const UID6 = '10000000-0000-4000-8000-000000000006';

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
      { tabela: 'bercos', colunas: [{ nome: 'id', numerico: false }, { nome: 'nome', numerico: false }], chave: ['id'] }
    ],
    tabelas: { navios, bercos: [] },
    vinculos: [
      { auth_user_id: UID1, funcionario_id: 'f1' }, { auth_user_id: UID2, funcionario_id: 'f2' },
      { auth_user_id: UID3, funcionario_id: 'f3' }, { auth_user_id: UID4, funcionario_id: 'f4' },
      { auth_user_id: UID5, funcionario_id: 'f5' }
    ],
    funcionarios: [
      { id: 'f1', cargo: 'DIRETOR_OPERACOES_LOGISTICA', ativo: true },
      { id: 'f2', cargo: 'DIRETOR_PRESIDENTE_SUPERINTENDENTE', ativo: true },
      { id: 'f3', cargo: 'SUPERVISOR_GERENTE_OPERACOES', ativo: true },
      { id: 'f4', cargo: 'CONSELHO_ADMINISTRACAO', ativo: true },
      { id: 'f5', cargo: 'DIRETOR_OPERACOES_LOGISTICA', ativo: false }
    ],
    usuarios: {
      dir: { id: UID1, email_confirmed_at: '2026-01-01' },
      dir2: { id: UID2, email_confirmed_at: '2026-01-01' },
      supervisor: { id: UID3, email_confirmed_at: '2026-01-01' },
      conselho: { id: UID4, email_confirmed_at: '2026-01-01' },
      inativo: { id: UID5, email_confirmed_at: '2026-01-01' },
      semVinculo: { id: UID6, email_confirmed_at: '2026-01-01' },
      naoConfirmado: { id: UID1, email_confirmed_at: null },
      banido: { id: UID1, email_confirmed_at: '2026-01-01', banned_until: '2999-01-01' },
      anonimo: { id: UID1, email_confirmed_at: '2026-01-01', is_anonymous: true }
    },
    arquivos: new Map(), registros: [], paginas: [], validacoes: [], falhaUpload: false,
    falhaRegistro: false, falhaPagina: false, falhaCatalogo: false, falhaRemocao: false
  };

  function consulta(tabela) {
    const filtros = [];
    let modo = 'select';
    let campos = '*';
    let limite = Infinity;
    const dados = () => tabela === 'funcionarios' ? estado.funcionarios
      : tabela === 'nexus_exportacao_diretores' ? estado.vinculos
        : tabela === 'nexus_exportacoes_csv' ? estado.registros : [];
    const filtrados = () => dados().filter(item => filtros.every(([k, v]) => item[k] === v));
    const projetar = (item) => {
      if (campos === '*') return { ...item };
      const saida = {};
      campos.split(',').map(x => x.trim()).forEach(k => { saida[k] = item[k]; });
      return saida;
    };
    const executar = () => {
      if (modo === 'delete') {
        const selecionados = filtrados();
        estado.registros = estado.registros.filter(item => !selecionados.includes(item));
        return { data: null, error: null };
      }
      const rows = filtrados().slice().reverse().slice(0, limite).map(projetar);
      return { data: rows, error: null };
    };
    const q = {
      select(c) { campos = c; return q; },
      eq(k, v) { filtros.push([k, v]); return q; },
      order() { return q; },
      limit(n) { limite = n; return q; },
      delete() { modo = 'delete'; return q; },
      async maybeSingle() { return { data: filtrados()[0] ? projetar(filtrados()[0]) : null, error: null }; },
      async insert(registro) {
        if (estado.falhaRegistro) return { error: { message: 'detalhe interno não deve vazar' } };
        estado.registros.push({ ...registro });
        return { error: null };
      },
      then(resolve, rejeitar) { return Promise.resolve(executar()).then(resolve, rejeitar); }
    };
    return q;
  }
  const admin = {
    auth: { async getUser(token) {
      estado.validacoes.push(token);
      return estado.usuarios[token] ? { data: { user: estado.usuarios[token] }, error: null } : { data: { user: null }, error: { message: 'invalid' } };
    } },
    from: consulta,
    async rpc(nome, args) {
      if (nome === 'nexus_exportacao_csv_catalogo') return estado.falhaCatalogo ? { data: null, error: { message: 'indisponível' } } : { data: estado.catalogo, error: null };
      assert.equal(nome, 'nexus_exportacao_csv_pagina');
      estado.paginas.push({ ...args });
      if (estado.falhaPagina && args.p_offset >= estado.falhaPagina) return { data: null, error: { message: 'falha interna' } };
      return { data: estado.tabelas[args.p_tabela].slice(args.p_offset, args.p_offset + args.p_limite), error: null };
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
        },
        async download(caminho) {
          const bytes = estado.arquivos.get(caminho);
          return bytes ? { data: new Blob([bytes]), error: null } : { data: null, error: { message: 'ausente' } };
        },
        async remove(caminhos) {
          if (estado.falhaRemocao) return { error: { message: 'falha privada' } };
          caminhos.forEach(c => estado.arquivos.delete(c));
          return { error: null };
        }
      };
    } }
  };
  return { estado, admin };
}

function requisicao(acao, token = 'dir', extra = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request('https://supabase.test/functions/v1/exportacao-csv', {
    method: 'POST', headers, body: JSON.stringify({ acao, ...extra })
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
  const chamar = (acao, token, extra) => handler(requisicao(acao, token, extra));

  assert.equal((await handler(new Request('https://x', { method: 'OPTIONS' }))).status, 204);
  assert.equal((await handler(new Request('https://x', { method: 'GET' }))).status, 405);
  assert.equal((await chamar('catalogo', null)).status, 401);
  assert.equal((await chamar('catalogo', 'token-falso', { cargo: 'DIRETOR_OPERACOES_LOGISTICA' })).status, 401);
  for (const token of ['naoConfirmado', 'banido', 'anonimo']) assert.equal((await chamar('gerar', token, { tabela: 'navios' })).status, 401, token);
  for (const token of ['supervisor', 'conselho', 'inativo', 'semVinculo']) {
    assert.equal((await chamar('gerar', token, { tabela: 'navios', cargo: 'DIRETOR_OPERACOES_LOGISTICA', codigo_individual: 'DIR' })).status, 403, token);
  }
  assert.equal(estado.arquivos.size, 0, 'perfis não autorizados não iniciam geração');
  assert.equal((await chamar('catalogo', 'dir2')).status, 200, 'ambos os diretores ativos');
  assert(estado.validacoes.includes('dir2'), 'JWT é conferido em Auth');
  const catalogo = await (await chamar('catalogo')).json();
  assert.deepEqual(catalogo.tabelas.map(x => x.tabela), ['navios', 'bercos']);
  assert.equal((await chamar('gerar', 'dir', { tabela: 'nexus_exportacao_diretores' })).status, 400);
  assert.equal((await chamar('gerar', 'dir', { tabela: 'navios; DROP TABLE funcionarios' })).status, 400);
  assert.equal((await chamar('baixar', 'dir', { id: '../outra-pasta' })).status, 400);
  assert.equal((await chamar('acao-desconhecida')).status, 400);
  assert.equal((await handler(new Request('https://x', { method: 'POST', headers: { authorization: 'Bearer dir' }, body: '{' }))).status, 400);

  const resposta = await chamar('gerar', 'dir', { tabela: 'navios' });
  assert.equal(resposta.status, 201);
  const arquivo = (await resposta.json()).arquivo;
  assert.equal(arquivo.registros, 1201);
  assert(!('caminho' in arquivo) && !('auth_user_id' in arquivo));
  assert.deepEqual(estado.paginas.map(p => p.p_offset), [0, 500, 1000]);
  assert.deepEqual(estado.paginas.map(p => p.p_cursor), [null, ['500'], ['1000']], 'cursor segue a chave primária');
  assert.equal(estado.arquivos.size, 1);
  assert.equal(estado.registros.length, 1);
  const bytes = estado.arquivos.values().next().value;
  assert.deepEqual(Array.from(bytes.slice(0, 3)), [0xef, 0xbb, 0xbf], 'BOM UTF-8');
  const csv = new TextDecoder().decode(bytes);
  const linhas = lerCsv(csv);
  assert.equal(linhas.length, 1202);
  assert.deepEqual(linhas[0], ['id', 'nome', 'valor', 'observacao']);
  assert.deepEqual(linhas[1], ['1', 'São Paulo; "Atlântico"\nLinha 2', '12345678901234567890.12345', "'=SOMA(1;2)"]);
  assert.equal(linhas[2][1], "'  +2+3");
  assert.equal(linhas[2][2], '-42.50', 'número negativo não vira fórmula/texto');
  assert.equal(linhas[3][1], "'\tmalicioso");
  assert.equal(linhas[3][3], "'@perigo");
  assert.equal(linhas[1201][1], 'Navio 1201');

  const download = await chamar('baixar', 'dir', { id: arquivo.id });
  assert.equal(download.status, 200);
  assert.match(download.headers.get('content-type'), /text\/csv/);
  assert.match(download.headers.get('cache-control'), /no-store/);
  assert.deepEqual(new Uint8Array(await download.arrayBuffer()), bytes);
  assert.equal((await chamar('baixar', 'dir2', { id: arquivo.id })).status, 404, 'diretor não acessa arquivo de outra conta');
  assert.equal((await chamar('excluir', 'dir2', { id: arquivo.id })).status, 404);
  assert.equal((await (await chamar('historico', 'dir2')).json()).arquivos.length, 0);
  assert.equal((await (await chamar('historico', 'dir')).json()).arquivos.length, 1);
  assert.equal((await chamar('excluir', 'dir', { id: arquivo.id })).status, 200);
  assert.equal(estado.arquivos.size, 0);
  assert.equal(estado.registros.length, 0);
  assert.equal((await chamar('baixar', 'dir', { id: arquivo.id })).status, 404);

  const vazio = await chamar('gerar', 'dir', { tabela: 'bercos' });
  assert.equal(vazio.status, 201);
  assert.equal((await vazio.json()).arquivo.registros, 0);
  assert.deepEqual(lerCsv(new TextDecoder().decode(estado.arquivos.values().next().value)), [['id', 'nome']]);
  estado.arquivos.clear(); estado.registros = [];

  estado.falhaPagina = 500;
  assert.equal((await chamar('gerar', 'dir', { tabela: 'navios' })).status, 500);
  assert.equal(estado.arquivos.size, 0, 'falha na segunda página nunca salva arquivo parcial');
  estado.falhaPagina = false; estado.falhaUpload = true;
  const uploadFalho = await chamar('gerar', 'dir', { tabela: 'navios' });
  assert.equal(uploadFalho.status, 503);
  assert(!JSON.stringify(await uploadFalho.json()).includes('falha privada'));
  assert.equal(estado.registros.length, 0);
  estado.falhaUpload = false; estado.falhaRegistro = true;
  assert.equal((await chamar('gerar', 'dir', { tabela: 'bercos' })).status, 500);
  assert.equal(estado.arquivos.size, 0, 'upload é removido se não for possível registrar');
  estado.falhaRegistro = false;

  const limite = modulo.criarHandler({ criarCliente: () => admin, env: n => ({ SUPABASE_URL: 'https://x', SUPABASE_SERVICE_ROLE_KEY: 'secret' })[n], limiteArquivo: 50 });
  assert.equal((await limite(requisicao('gerar', 'dir', { tabela: 'navios' }))).status, 413);
  assert.equal(estado.arquivos.size, 0, 'limite não produz arquivo truncado');
  assert.equal(modulo.campoCsv('="planilha"'), '"\'=\"\"planilha\"\""');
  console.log('✅ Edge CSV: JWT e RBAC, 1.201 linhas, escape, precisão, isolamento, Storage e falhas.');
})().catch(erro => { console.error(erro); process.exitCode = 1; });

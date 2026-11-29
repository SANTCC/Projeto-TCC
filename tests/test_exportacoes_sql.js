#!/usr/bin/env node
/** Executa a migration real em PostgreSQL/PGlite, inclusive permissões do bucket. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { PGlite } = require('@electric-sql/pglite');

(async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id text primary key, bucket_id text not null);
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon, authenticated, service_role;
      grant select, insert, update, delete on storage.objects to anon, authenticated, service_role;
      create policy outra_policy_generica on storage.objects for all to anon, authenticated using (true) with check (true);
      create table public.funcionarios (id uuid primary key, cargo text not null, ativo boolean not null, codigo_individual text unique);
      insert into public.funcionarios values ('00000000-0000-4000-8000-000000000001', 'DIRETOR_OPERACOES_LOGISTICA', true, 'DIR-EXEMPLO');
      grant select, update on public.funcionarios to anon;
      grant select on public.funcionarios to service_role;
      create table public.navios (id integer primary key, nome text, peso numeric, observacoes jsonb);
      insert into public.navios values
        (1, 'São Paulo; "Teste"', 12345678901234567890.12345, '{"detalhe":"linha"}'),
        (2, E'Outro\\nNavio', -42.50, null);
      create table public.bercos (id text primary key, nome text);
      create table public.sem_chave (texto text);
      insert into public.sem_chave values ('a'), ('b');
      create table public.composta (grupo text, numero int, valor text, primary key (grupo, numero));
      insert into public.composta values ('a', 1, 'um'), ('a', 2, 'dois'), ('b', 1, 'três');
      create table public.paginas (id integer primary key, conteudo text);
      insert into public.paginas select i, 'registro ' || i from generate_series(1, 1201) i;
      create table public.tipos (id integer primary key, json_valor jsonb, arr text[], texto text);
      insert into public.tipos values (1, 'null'::jsonb, array['um','dois'], ''),
        (2, '"abc"'::jsonb, null, null), (3, null, null, 'texto');
      create table public.nomes_reservados (valores int primary key, posicao text, linha text);
      insert into public.nomes_reservados values (2, 'b', 'segundo'), (1, 'a', 'primeiro');
    `);
    const antes = (await db.query("select tgname from pg_trigger where tgrelid = 'public.funcionarios'::regclass and not tgisinternal")).rows;
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261128000000_exportacoes_csv.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration); // Reaplicar não altera os dados nem depende de Supabase Auth.
    const depois = (await db.query("select tgname from pg_trigger where tgrelid = 'public.funcionarios'::regclass and not tgisinternal")).rows;
    assert.deepEqual(depois, antes, 'a migration não acrescenta triggers ao cadastro ou login');
    assert.equal((await db.query("select to_regclass('public.nexus_exportacao_diretores') as vinculo")).rows[0].vinculo, null);
    assert.equal((await db.query("select to_regclass('public.nexus_exportacoes_csv') as historico")).rows[0].historico, null);

    const bucket = (await db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'exportacoes-csv'")).rows[0];
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 40 * 1024 * 1024);
    assert.deepEqual(bucket.allowed_mime_types, ['text/csv']);

    // Uma tabela posterior à migration entra automaticamente no catálogo; nomes
    // de tabela e de coluna são sempre citados como identificadores pelo SQL.
    await db.exec(`create table public."nome esquisito" (id int primary key, "coluna""citada" text);
                   insert into public."nome esquisito" values (1, 'conteúdo');`);
    const catalogo = (await db.query('select * from public.nexus_exportacao_csv_catalogo()')).rows;
    for (const nome of ['navios', 'bercos', 'sem_chave', 'funcionarios', 'nome esquisito']) {
      assert(catalogo.some(t => t.tabela === nome), nome);
    }
    const navios = catalogo.find(t => t.tabela === 'navios');
    assert.deepEqual(navios.colunas.map(c => c.nome), ['id', 'nome', 'peso', 'observacoes']);
    assert.equal(navios.colunas[2].numerico, true);
    assert.deepEqual(navios.chave, ['id']);
    const pagina = async (tabela, offset, limite, colunas, cursor = null) => (await db.query(
      'select public.nexus_exportacao_csv_pagina($1, $2, $3, $4, $5) as dados', [tabela, offset, limite, colunas, cursor]
    )).rows[0].dados;
    const linhas = await pagina('navios', 0, 500, navios.colunas.map(c => c.nome));
    assert.deepEqual(linhas[0], ['1', 'São Paulo; "Teste"', '12345678901234567890.12345', '{"detalhe": "linha"}']);
    assert.equal(linhas[1][1], 'Outro\nNavio');
    assert.equal(linhas[1][2], '-42.50');
    assert.deepEqual(await pagina('bercos', 0, 500, ['id', 'nome']), []);
    assert.deepEqual(await pagina('sem_chave', 0, 500, ['texto']), [['a'], ['b']]);
    assert.deepEqual(await pagina('nome esquisito', 0, 500, ['id', 'coluna"citada']), [['1', 'conteúdo']]);
    assert.deepEqual(await pagina('nomes_reservados', 0, 500, ['valores', 'posicao', 'linha']),
      [['1', 'a', 'primeiro'], ['2', 'b', 'segundo']]);
    assert.deepEqual(await pagina('nomes_reservados', 1, 500, ['valores', 'posicao', 'linha'], ['1']),
      [['2', 'b', 'segundo']]);
    assert.deepEqual(await pagina('tipos', 0, 500, ['id', 'json_valor', 'arr', 'texto']), [
      ['1', 'null', '{um,dois}', ''], ['2', '"abc"', null, null], ['3', null, null, 'texto']
    ], 'texto de JSON e null SQL são distintos');
    assert.deepEqual(catalogo.find(t => t.tabela === 'composta').chave, ['grupo', 'numero']);
    assert.deepEqual(await pagina('composta', 1, 2, ['grupo', 'numero', 'valor'], ['a', '1']), [['a', '2', 'dois'], ['b', '1', 'três']]);
    assert.deepEqual(await pagina('composta', 1, 2, ['grupo', 'numero', 'valor'], ["a'); drop table public.navios; --", '1']), [['b', '1', 'três']]);
    let todas = [];
    let cursor = null;
    for (let offset = 0; offset < 1500; offset += 500) {
      const lote = await pagina('paginas', offset, 500, ['id', 'conteudo'], cursor);
      todas = todas.concat(lote);
      cursor = lote.length ? [lote[lote.length - 1][0]] : cursor;
    }
    assert.equal(todas.length, 1201);
    assert.deepEqual(todas[1200], ['1201', 'registro 1201']);
    await db.exec('delete from public.paginas where id = 1');
    assert.deepEqual((await pagina('paginas', 500, 2, ['id', 'conteudo'], ['500'])).map(x => x[0]), ['501', '502']);
    await assert.rejects(() => pagina('paginas', 500, 2, ['id', 'conteudo'], null), /Cursor de exportação inválido/);
    await assert.rejects(() => pagina('navios', 0, 500, ['id']), /colunas da tabela foram alteradas/);
    await assert.rejects(() => pagina('navios; DROP TABLE public.navios;--', 0, 500, ['id']), /não disponível/);
    await assert.rejects(() => pagina('navios', 0, 501, ['id', 'nome', 'peso', 'observacoes']), /Página de exportação inválida/);
    assert.equal((await db.query("select to_regclass('public.navios') as tabela")).rows[0].tabela, 'navios');

    // Mesmo com outra policy genérica, anon/authenticated não conseguem ler nem
    // gravar os objetos privados e tampouco chamar as funções privilegiadas.
    await db.exec("insert into storage.objects values ('privado', 'exportacoes-csv'), ('outro', 'outro-bucket')");
    for (const papel of ['anon', 'authenticated']) {
      await db.exec(`set role ${papel}`);
      try {
        assert.deepEqual((await db.query('select id from storage.objects')).rows.map(x => x.id), ['outro']);
        await assert.rejects(() => db.exec("insert into storage.objects values ('invasao', 'exportacoes-csv')"), /row-level security/);
        await assert.rejects(() => db.exec("update storage.objects set bucket_id = 'exportacoes-csv' where id = 'outro'"), /row-level security/);
        await assert.rejects(() => db.exec('select * from public.nexus_exportacao_csv_catalogo()'), /permission denied/);
        await assert.rejects(() => db.exec("select public.nexus_exportacao_csv_pagina('navios', 0, 1, array['id'], null)"), /permission denied/);
      } finally { await db.exec('reset role'); }
    }
    await db.exec('set role service_role');
    try {
      assert((await db.query('select * from public.nexus_exportacao_csv_catalogo()')).rows.length >= 1);
      assert.equal((await db.query('select * from storage.objects')).rows.length, 2);

      // Exercita o handler real junto às funções SQL reais, sob service_role,
      // confirmando que várias páginas chegam ao mesmo CSV salvo no bucket.
      const { criarHandler } = await import(pathToFileURL(path.join(__dirname, '../supabase/functions/exportacao-csv/handler.js')));
      const arquivos = new Map();
      const cliente = {
        from(nome) {
          assert.equal(nome, 'funcionarios');
          let codigo;
          const q = {
            select() { return q; },
            eq(campo, valor) { assert.equal(campo, 'codigo_individual'); codigo = valor; return q; },
            async maybeSingle() {
              const resultado = await db.query('select id, cargo, ativo from public.funcionarios where codigo_individual = $1', [codigo]);
              return { data: resultado.rows[0] || null, error: null };
            }
          };
          return q;
        },
        async rpc(nome, args) {
          if (nome === 'nexus_exportacao_csv_catalogo') {
            return { data: (await db.query('select * from public.nexus_exportacao_csv_catalogo()')).rows, error: null };
          }
          assert.equal(nome, 'nexus_exportacao_csv_pagina');
          const resultado = await db.query('select public.nexus_exportacao_csv_pagina($1,$2,$3,$4,$5) as dados',
            [args.p_tabela, args.p_offset, args.p_limite, args.p_colunas, args.p_cursor]);
          return { data: resultado.rows[0].dados, error: null };
        },
        storage: { from(nome) {
          assert.equal(nome, 'exportacoes-csv');
          return { async upload(caminho, bytes) { arquivos.set(caminho, new Uint8Array(bytes)); return { error: null }; } };
        } }
      };
      const handler = criarHandler({ criarCliente: () => cliente, env: nome => nome === 'SUPABASE_URL' ? 'https://teste' : 'service',
        agora: () => new Date('2026-11-28T00:00:00Z'), novoId: () => 'teste' });
      const resposta = await handler(new Request('https://teste', { method: 'POST',
        body: JSON.stringify({ acao: 'gerar', codigo_individual: 'DIR-EXEMPLO', tabela: 'paginas' }) }));
      assert.equal(resposta.status, 200);
      assert.equal(resposta.headers.get('x-export-registros'), '1200');
      const bytes = new Uint8Array(await resposta.arrayBuffer());
      assert.deepEqual(bytes, arquivos.values().next().value);
      const csv = new TextDecoder().decode(bytes);
      assert(csv.startsWith('id;conteudo\r\n2;registro 2\r\n'));
      assert(csv.endsWith('1201;registro 1201\r\n'));
    } finally { await db.exec('reset role'); }
    console.log('✅ Migration CSV: catálogo, PostgreSQL, paginação, precisão e Storage privado, sem alterações no login.');
  } finally { await db.close(); }
})().catch(erro => { console.error(erro); process.exitCode = 1; });

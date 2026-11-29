#!/usr/bin/env node
/** Executa a migration real em PostgreSQL (PGlite), inclusive RLS e triggers. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const DIRETOR = '00000000-0000-4000-8000-000000000001';
const SUPERVISOR = '00000000-0000-4000-8000-000000000002';
const CONSELHO = '00000000-0000-4000-8000-000000000003';
const USER = '10000000-0000-4000-8000-000000000001';
const USER2 = '10000000-0000-4000-8000-000000000002';
const USER3 = '10000000-0000-4000-8000-000000000003';

(async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key, email_confirmed_at timestamptz);
      create schema storage;
      create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects (id text primary key, bucket_id text not null);
      alter table storage.objects enable row level security;
      grant usage on schema storage to anon, authenticated;
      grant select, insert, update, delete on storage.objects to anon, authenticated;
      create policy outra_policy_generica on storage.objects for all to anon, authenticated using (true) with check (true);
      create table public.funcionarios (id uuid primary key, cargo text not null, ativo boolean not null);
      grant select, update on public.funcionarios to anon;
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
      insert into public.funcionarios values
        ('${DIRETOR}', 'DIRETOR_OPERACOES_LOGISTICA', true),
        ('${SUPERVISOR}', 'SUPERVISOR_GERENTE_OPERACOES', true),
        ('${CONSELHO}', 'CONSELHO_ADMINISTRACAO', true);
      insert into auth.users values ('${USER}', now()), ('${USER2}', now()), ('${USER3}', null);
    `);
    const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261128000000_exportacoes_csv.sql'), 'utf8');
    await db.exec(migration);
    // A migration deve ser reaplicável sem modificar dados existentes.
    await db.exec(migration);

    const bucket = (await db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'exportacoes-csv'")).rows[0];
    assert.equal(bucket.public, false);
    assert.equal(Number(bucket.file_size_limit), 40 * 1024 * 1024);
    assert.deepEqual(bucket.allowed_mime_types, ['text/csv']);

    const catalogo = (await db.query('select * from public.nexus_exportacao_csv_catalogo()')).rows;
    assert(catalogo.some(t => t.tabela === 'navios'));
    assert(catalogo.some(t => t.tabela === 'bercos'));
    assert(catalogo.some(t => t.tabela === 'sem_chave'));
    assert(!catalogo.some(t => ['nexus_exportacao_diretores', 'nexus_exportacoes_csv'].includes(t.tabela)));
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
    // Remover uma linha anterior não desloca a página seguinte do cursor.
    await db.exec('delete from public.paginas where id = 1');
    const aposRemocao = await pagina('paginas', 500, 2, ['id', 'conteudo'], ['500']);
    assert.deepEqual(aposRemocao.map(x => x[0]), ['501', '502']);
    await assert.rejects(() => pagina('paginas', 500, 2, ['id', 'conteudo'], null), /Cursor de exportação inválido/);
    await assert.rejects(() => pagina('navios', 0, 500, ['id']), /colunas da tabela foram alteradas/);
    await assert.rejects(() => pagina('nexus_exportacao_diretores', 0, 500, ['auth_user_id']), /não disponível/);
    await assert.rejects(() => pagina('navios; DROP TABLE public.navios;--', 0, 500, ['id']), /não disponível/);
    await assert.rejects(() => pagina('navios', 0, 501, ['id', 'nome', 'peso', 'observacoes']), /Página de exportação inválida/);
    assert.equal((await db.query("select to_regclass('public.navios') as tabela")).rows[0].tabela, 'navios');

    await assert.rejects(() => db.query('insert into public.nexus_exportacao_diretores values ($1, $2, now())', [USER2, SUPERVISOR]), /diretor ativo/);
    await assert.rejects(() => db.query('insert into public.nexus_exportacao_diretores values ($1, $2, now())', [USER2, CONSELHO]), /diretor ativo/);
    await assert.rejects(() => db.query('insert into public.nexus_exportacao_diretores values ($1, $2, now())', [USER3, DIRETOR]), /e-mail confirmado/);
    await db.query('insert into public.nexus_exportacao_diretores (auth_user_id, funcionario_id) values ($1, $2)', [USER, DIRETOR]);

    // A policy restritiva continua eficaz mesmo com policy ampla já existente.
    await db.exec("insert into storage.objects values ('privado', 'exportacoes-csv'), ('outro', 'outro-bucket')");
    await db.exec('set role anon');
    try {
      assert.deepEqual((await db.query('select id from storage.objects')).rows.map(x => x.id), ['outro']);
      await assert.rejects(() => db.exec("insert into storage.objects values ('invasao', 'exportacoes-csv')"), /row-level security/);
      await assert.rejects(() => db.exec('select * from public.nexus_exportacao_diretores'), /permission denied/);
      await assert.rejects(() => db.exec('select * from public.nexus_exportacoes_csv'), /permission denied/);
      await assert.rejects(() => db.exec('select * from public.nexus_exportacao_csv_catalogo()'), /permission denied/);
      await assert.rejects(() => db.exec("select public.nexus_exportacao_csv_pagina('navios', 0, 1, array['id'], null)"), /permission denied/);
      // O cadastro antigo aceita update anônimo: a revogação não pode depender
      // da próxima leitura da sessão nem ser contornada reativando o cargo.
      await db.query('update public.funcionarios set cargo = $1 where id = $2', ['SUPERVISOR_GERENTE_OPERACOES', DIRETOR]);
      await db.query('update public.funcionarios set cargo = $1 where id = $2', ['DIRETOR_OPERACOES_LOGISTICA', DIRETOR]);
    } finally { await db.exec('reset role'); }
    assert.equal((await db.query('select count(*)::int as n from public.nexus_exportacao_diretores')).rows[0].n, 0);
    await db.query('insert into public.nexus_exportacao_diretores (auth_user_id, funcionario_id) values ($1, $2)', [USER, DIRETOR]);
    await db.query('update public.funcionarios set ativo = false where id = $1', [DIRETOR]);
    assert.equal((await db.query('select count(*)::int as n from public.nexus_exportacao_diretores')).rows[0].n, 0);

    console.log('✅ Migration CSV: catálogo, paginação PostgreSQL, precisão, RLS, bucket privado e revogação de diretor.');
  } finally { await db.close(); }
})().catch(erro => { console.error(erro); process.exitCode = 1; });

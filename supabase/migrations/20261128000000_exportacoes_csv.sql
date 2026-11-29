-- Exportações CSV integrais para diretores.
-- O login operacional por matrícula não é uma credencial segura para dados integrais:
-- uma conta Supabase Auth deve ser vinculada MANUALMENTE a um diretor ativo por um
-- administrador. Nenhuma associação é criada automaticamente por e-mail/cookie.

create table if not exists public.nexus_exportacao_diretores (
  auth_user_id uuid primary key references auth.users(id) on delete cascade,
  funcionario_id uuid not null unique references public.funcionarios(id) on delete cascade,
  criado_em timestamptz not null default now()
);

alter table public.nexus_exportacao_diretores enable row level security;
revoke all on public.nexus_exportacao_diretores from public, anon, authenticated;
grant select on public.nexus_exportacao_diretores to service_role;

-- Mesmo um administrador não deve vincular uma conta ainda não confirmada ou um
-- funcionário que não seja um dos dois cargos de diretor ativos.
create or replace function public.nexus_validar_diretor_exportacao()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if not exists (
    select 1 from public.funcionarios f
     where f.id = new.funcionario_id and f.ativo is true
       and f.cargo::text in ('DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE')
  ) then
    raise exception 'O funcionário vinculado deve ser um diretor ativo.';
  end if;
  if not exists (
    select 1 from auth.users u
     where u.id = new.auth_user_id and u.email_confirmed_at is not null
  ) then
    raise exception 'A conta Supabase Auth deve ter o e-mail confirmado.';
  end if;
  return new;
end;
$$;
revoke all on function public.nexus_validar_diretor_exportacao() from public, anon, authenticated;

drop trigger if exists nexus_validar_diretor_exportacao on public.nexus_exportacao_diretores;
create trigger nexus_validar_diretor_exportacao
before insert or update on public.nexus_exportacao_diretores
for each row execute function public.nexus_validar_diretor_exportacao();

-- O cadastro legado permite atualizações via anon. Ao desativar ou destituir um
-- diretor, a autorização protegida é revogada na mesma transação; voltar a alterar
-- o cargo pelo cadastro legado NÃO recria a autorização. A concessão é sempre manual.
create or replace function public.nexus_revogar_diretor_exportacao()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.ativo is distinct from true or new.cargo::text not in
     ('DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE') then
    delete from public.nexus_exportacao_diretores where funcionario_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.nexus_revogar_diretor_exportacao() from public, anon, authenticated;

drop trigger if exists nexus_revogar_diretor_exportacao on public.funcionarios;
create trigger nexus_revogar_diretor_exportacao
after update of cargo, ativo on public.funcionarios
for each row execute function public.nexus_revogar_diretor_exportacao();

-- Metadados e trilha dos arquivos: acesso apenas à Edge Function com service role.
-- Não há FK para auth.users: apagar uma conta não apaga a trilha nem o arquivo.
create table if not exists public.nexus_exportacoes_csv (
  id uuid primary key,
  auth_user_id uuid not null,
  funcionario_id uuid references public.funcionarios(id) on delete set null,
  cargo text not null,
  tabela text not null,
  nome_arquivo text not null,
  caminho text not null unique,
  registros bigint not null check (registros >= 0),
  tamanho_bytes integer not null check (tamanho_bytes > 0),
  criado_em timestamptz not null default now()
);
create index if not exists idx_nexus_exportacoes_csv_usuario
  on public.nexus_exportacoes_csv (auth_user_id, criado_em desc);
alter table public.nexus_exportacoes_csv enable row level security;
revoke all on public.nexus_exportacoes_csv from public, anon, authenticated;
grant select, insert, delete on public.nexus_exportacoes_csv to service_role;

-- Um bucket separado, privado e limitado a CSV. O handler só entrega o arquivo
-- após upload bem-sucedido; não são criadas URLs públicas ou assinadas.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('exportacoes-csv', 'exportacoes-csv', false, 41943040, array['text/csv'])
on conflict (id) do update set
  public = false,
  file_size_limit = 41943040,
  allowed_mime_types = array['text/csv'];

-- Uma policy RESTRICTIVE impede que uma futura policy genérica de storage torne
-- estes objetos acessíveis diretamente por anon/authenticated. A service role
-- ignora RLS e é usada apenas pela função no servidor.
drop policy if exists nexus_exportacoes_csv_privadas on storage.objects;
create policy nexus_exportacoes_csv_privadas on storage.objects as restrictive
for all to anon, authenticated
using (bucket_id <> 'exportacoes-csv')
with check (bucket_id <> 'exportacoes-csv');

-- Catálogo de tabelas físicas da aplicação, inclusive as adicionadas futuramente.
-- As duas tabelas internas da própria funcionalidade não são dados operacionais;
-- auth.*, storage.* e demais schemas também não são expostos. O catálogo inclui
-- todas as colunas e marca números para preservar valores negativos em planilhas.
create or replace function public.nexus_exportacao_csv_catalogo()
returns table (tabela text, colunas jsonb, chave text[])
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select c.relname::text,
         jsonb_agg(jsonb_build_object(
           'nome', a.attname::text,
           'numerico', coalesce((case when t.typtype = 'd' then base.typcategory else t.typcategory end) = 'N', false)
         ) order by a.attnum),
         coalesce((select array_agg(pk.attname::text order by k.posicao)
                     from pg_index i
                     join lateral unnest(i.indkey) with ordinality as k(attnum, posicao) on k.posicao <= i.indnkeyatts
                     join pg_attribute pk on pk.attrelid = i.indrelid and pk.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary), array[]::text[])
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
    join pg_type t on t.oid = a.atttypid
    left join pg_type base on base.oid = t.typbasetype
   where n.nspname = 'public'
     and c.relkind in ('r', 'p') and not c.relispartition
     and c.relname not in ('nexus_exportacao_diretores', 'nexus_exportacoes_csv')
   group by c.oid, c.relname
   order by c.relname;
$$;
revoke all on function public.nexus_exportacao_csv_catalogo() from public, anon, authenticated;
grant execute on function public.nexus_exportacao_csv_catalogo() to service_role;

-- Cada página é um JSON de arrays de TEXTO: bigint/numeric nunca passam por
-- Number do JavaScript e não perdem precisão. A seleção é validada pelo catálogo,
-- nomes são citados com %I. Quando há PK, a paginação usa cursor tipado para que
-- alterações em linhas anteriores não desloquem a próxima página; sem PK usa
-- tableoid/ctid e offset. Não há snapshot transacional entre as requisições.
-- A lista de colunas é verificada novamente para não produzir um CSV desalinhado
-- se uma migration modificar a tabela durante a exportação.
create or replace function public.nexus_exportacao_csv_pagina(
  p_tabela text, p_offset integer, p_limite integer, p_colunas text[], p_cursor text[]
)
returns jsonb
language plpgsql stable security definer
set search_path = pg_catalog, public
as $$
declare
  v_oid oid;
  v_colunas text[];
  v_chave text[];
  v_ordem text;
  v_valores_cursor text;
  v_filtro text := '';
  v_resultado jsonb;
begin
  if p_offset is null or p_offset < 0 or p_limite is null or p_limite < 1 or p_limite > 500 then
    raise exception 'Página de exportação inválida.';
  end if;
  if not exists (select 1 from public.nexus_exportacao_csv_catalogo() where tabela = p_tabela) then
    raise exception 'Tabela não disponível para exportação.';
  end if;

  select c.oid into v_oid
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = p_tabela and c.relkind in ('r', 'p') and not c.relispartition;
  select array_agg(a.attname::text order by a.attnum) into v_colunas
    from pg_attribute a where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped;
  if v_colunas is distinct from p_colunas then
    raise exception 'As colunas da tabela foram alteradas durante a exportação.';
  end if;

  select array_agg(a.attname::text order by k.posicao),
         string_agg(format('%I', a.attname), ', ' order by k.posicao),
         string_agg(format('($4::text[])[%s]::%s', k.posicao, format_type(a.atttypid, a.atttypmod)), ', ' order by k.posicao)
    into v_chave, v_ordem, v_valores_cursor
    from pg_index i
    join lateral unnest(i.indkey) with ordinality as k(attnum, posicao) on k.posicao <= i.indnkeyatts
    join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
   where i.indrelid = v_oid and i.indisprimary;

  if v_chave is not null then
    if (p_cursor is null and p_offset <> 0) or
       (p_cursor is not null and (cardinality(p_cursor) <> cardinality(v_chave) or array_position(p_cursor, null) is not null)) then
      raise exception 'Cursor de exportação inválido.';
    end if;
    if p_cursor is not null then
      v_filtro := format('where row(%s) > row(%s)', v_ordem, v_valores_cursor);
    end if;
    -- A comparação pela chave já define o início da página, sem OFFSET.
    p_offset := 0;
  else
    if p_cursor is not null then raise exception 'Cursor de exportação inválido.'; end if;
    v_ordem := 'tableoid, ctid';
  end if;

  execute format($sql$
    select coalesce(jsonb_agg(pagina.valores order by pagina.posicao), '[]'::jsonb)
    from (
      select row_number() over () as posicao,
             (select jsonb_agg(to_jsonb(registro) ->> coluna.nome order by coluna.posicao)
                from unnest($3::text[]) with ordinality as coluna(nome, posicao)) as valores
        from (select * from public.%I %s order by %s limit $1 offset $2) as registro
    ) as pagina
  $sql$, p_tabela, v_filtro, v_ordem)
  into v_resultado using p_limite, p_offset, v_colunas, p_cursor;
  return v_resultado;
end;
$$;
revoke all on function public.nexus_exportacao_csv_pagina(text, integer, integer, text[], text[]) from public, anon, authenticated;
grant execute on function public.nexus_exportacao_csv_pagina(text, integer, integer, text[], text[]) to service_role;

notify pgrst, 'reload schema';

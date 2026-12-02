-- Exportações CSV: bucket privado e funções de leitura usadas apenas no servidor.
-- Não altera o login nem os cadastros existentes.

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
-- auth.*, storage.* e demais schemas não são expostos. O catálogo inclui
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
  v_colunas_texto text;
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
  select array_agg(a.attname::text order by a.attnum),
         string_agg(format('(%s, linha.%I::text)', a.attnum, a.attname), ', ' order by a.attnum)
    into v_colunas, v_colunas_texto
    from pg_attribute a where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped;
  if v_colunas is distinct from p_colunas then
    raise exception 'As colunas da tabela foram alteradas durante a exportação.';
  end if;

  select array_agg(a.attname::text order by k.posicao),
         string_agg(format('linha.%I', a.attname), ', ' order by k.posicao),
         string_agg(format('($3::text[])[%s]::%s', k.posicao, format_type(a.atttypid, a.atttypmod)), ', ' order by k.posicao)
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
    v_ordem := 'linha.tableoid, linha.ctid';
  end if;

  execute format($sql$
    select coalesce(jsonb_agg(pagina.valores order by pagina.posicao), '[]'::jsonb)
    from (
      select row_number() over (order by %s) as posicao,
             (select jsonb_agg(coluna.valor order by coluna.posicao)
                from (values %s) as coluna(posicao, valor)) as valores
        from public.%I as linha %s order by %s limit $1 offset $2
    ) as pagina
  $sql$, v_ordem, v_colunas_texto, p_tabela, v_filtro, v_ordem)
  into v_resultado using p_limite, p_offset, p_cursor;
  return v_resultado;
end;
$$;
revoke all on function public.nexus_exportacao_csv_pagina(text, integer, integer, text[], text[]) from public, anon, authenticated;
grant execute on function public.nexus_exportacao_csv_pagina(text, integer, integer, text[], text[]) to service_role;

notify pgrst, 'reload schema';

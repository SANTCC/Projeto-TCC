/**
 * Exportação integral das tabelas públicas do NexusPort, exclusiva de diretores.
 * O navegador nunca fornece dados nem cargo: JWT Supabase Auth é verificado no
 * servidor e associado a um diretor ativo em uma tabela protegida. Toda leitura,
 * conversão e gravação no bucket privado acontecem aqui/no Postgres.
 */
export const BUCKET = 'exportacoes-csv';
export const CARGOS_DIRETOR = ['DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE'];
export const LIMITE_ARQUIVO = 40 * 1024 * 1024;
const TAMANHO_PAGINA = 500;
const LIMITE_CORPO = 8192;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Disposition',
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff'
};

function respostaJson(status, corpo) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' }
  });
}
function erro(status, mensagem) { return respostaJson(status, { erro: mensagem }); }

/** Células suspeitas de fórmula recebem apóstrofo; números negativos reais não. */
export function campoCsv(valor, numerico = false) {
  if (valor === null || valor === undefined) return '';
  let texto = String(valor);
  if (texto === '') return '""';
  const numeroReal = numerico && /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(texto);
  if (!numeroReal && (/^[\s\uFEFF\u0000-\u001f]*[=+\-@]/u.test(texto) || /^[\t\r\n]/.test(texto))) {
    texto = "'" + texto;
  }
  return /[;"\r\n]/.test(texto) ? '"' + texto.replace(/"/g, '""') + '"' : texto;
}

function linhaCsv(valores, colunas) {
  return valores.map((v, i) => campoCsv(v, Boolean(colunas[i] && colunas[i].numerico))).join(';') + '\r\n';
}
function nomeSeguro(tabela, data) {
  const nome = String(tabela).replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 80) || 'tabela';
  return `${nome}_${data.replace(/[:.]/g, '-')}.csv`;
}
function juntarBytes(partes, tamanho) {
  const bytes = new Uint8Array(tamanho);
  let posicao = 0;
  for (const parte of partes) { bytes.set(parte, posicao); posicao += parte.length; }
  return bytes;
}

async function autorizar(admin, token) {
  const { data, error } = await admin.auth.getUser(token);
  const usuario = data && data.user;
  if (error || !usuario || !usuario.id || !usuario.email_confirmed_at || usuario.is_anonymous ||
      (usuario.banned_until && Date.parse(usuario.banned_until) > Date.now())) {
    return { status: 401, mensagem: 'Sessão de direção inválida ou expirada. Entre novamente.' };
  }
  const vinculacao = await admin.from('nexus_exportacao_diretores')
    .select('funcionario_id').eq('auth_user_id', usuario.id).maybeSingle();
  if (vinculacao.error) return { status: 500, mensagem: 'Não foi possível validar a autorização de direção.' };
  if (!vinculacao.data) return { status: 403, mensagem: 'Esta conta não está autorizada a exportar dados.' };
  const consulta = await admin.from('funcionarios')
    .select('id, cargo, ativo').eq('id', vinculacao.data.funcionario_id).maybeSingle();
  if (consulta.error) return { status: 500, mensagem: 'Não foi possível validar a autorização de direção.' };
  const funcionario = consulta.data;
  if (!funcionario || funcionario.ativo !== true || !CARGOS_DIRETOR.includes(funcionario.cargo)) {
    return { status: 403, mensagem: 'Esta conta não está autorizada a exportar dados.' };
  }
  return { usuario, funcionario };
}

async function buscarCatalogo(admin) {
  const { data, error } = await admin.rpc('nexus_exportacao_csv_catalogo');
  if (error || !Array.isArray(data)) throw new Error('catalogo');
  // Não se aceita um catálogo malformado, evitando arquivos com colunas ausentes.
  for (const tabela of data) {
    if (!tabela || typeof tabela.tabela !== 'string' || !Array.isArray(tabela.colunas) ||
        tabela.colunas.length === 0 || tabela.colunas.some(c => !c || typeof c.nome !== 'string') ||
        !Array.isArray(tabela.chave) || tabela.chave.some(nome => !tabela.colunas.some(c => c.nome === nome))) {
      throw new Error('catalogo');
    }
  }
  return data;
}

async function montarCsv(admin, tabela, limiteArquivo = LIMITE_ARQUIVO) {
  const encoder = new TextEncoder();
  const partes = [];
  let tamanho = 0;
  let registros = 0;
  const acrescentar = (texto) => {
    const parte = encoder.encode(texto);
    tamanho += parte.length;
    if (tamanho > limiteArquivo) throw new Error('limite');
    partes.push(parte);
  };
  // BOM UTF-8 e separador ponto e vírgula para planilhas em pt-BR.
  acrescentar('\ufeff' + linhaCsv(tabela.colunas.map(c => c.nome), tabela.colunas.map(() => ({ numerico: false }))));
  let offset = 0;
  let cursor = null;
  const indicesChave = tabela.chave.map(nome => tabela.colunas.findIndex(c => c.nome === nome));
  while (true) {
    const { data, error } = await admin.rpc('nexus_exportacao_csv_pagina', {
      p_tabela: tabela.tabela,
      p_offset: offset,
      p_limite: TAMANHO_PAGINA,
      p_colunas: tabela.colunas.map(c => c.nome),
      p_cursor: cursor
    });
    if (error || !Array.isArray(data) || data.length > TAMANHO_PAGINA ||
        data.some(linha => !Array.isArray(linha) || linha.length !== tabela.colunas.length ||
          linha.some(valor => valor !== null && typeof valor !== 'string'))) {
      throw new Error('pagina');
    }
    if (data.length) {
      acrescentar(data.map(linha => linhaCsv(linha, tabela.colunas)).join(''));
      registros += data.length;
      offset += data.length;
      if (indicesChave.length) {
        const proximo = indicesChave.map(i => data[data.length - 1][i]);
        if (proximo.some(v => v === null) || JSON.stringify(proximo) === JSON.stringify(cursor)) throw new Error('pagina');
        cursor = proximo;
      }
    }
    if (data.length < TAMANHO_PAGINA) break;
    // Offset é um integer do PostgreSQL; falhar é melhor que truncar silenciosamente.
    if (offset > 2147483647 - TAMANHO_PAGINA) throw new Error('limite');
  }
  return { bytes: juntarBytes(partes, tamanho), registros, tamanho };
}

/** `criarCliente` e `env` são injetados para testar o mesmo handler usado no Deno. */
export function criarHandler({ criarCliente, env, agora = () => new Date(), novoId = () => crypto.randomUUID(), limiteArquivo = LIMITE_ARQUIVO }) {
  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return erro(405, 'Método não permitido.');
    const token = /^Bearer\s+([^\s]{1,8192})$/i.exec(req.headers.get('authorization') || '');
    if (!token) return erro(401, 'Confirme sua conta de direção para continuar.');
    if (Number(req.headers.get('content-length') || 0) > LIMITE_CORPO) return erro(413, 'Requisição grande demais.');
    const url = env('SUPABASE_URL');
    const chave = env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SECRET_KEY');
    if (!url || !chave) return erro(500, 'Configuração do servidor ausente.');

    try {
      const texto = await req.text();
      if (new TextEncoder().encode(texto).length > LIMITE_CORPO) return erro(413, 'Requisição grande demais.');
      let corpo;
      try { corpo = JSON.parse(texto); } catch (_) { return erro(400, 'Requisição inválida.'); }
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo) ||
          !['catalogo', 'historico', 'gerar', 'baixar', 'excluir'].includes(corpo.acao)) {
        return erro(400, 'Ação de exportação inválida.');
      }

      const admin = criarCliente(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
      const acesso = await autorizar(admin, token[1]);
      if (acesso.status) return erro(acesso.status, acesso.mensagem);
      const usuarioId = acesso.usuario.id;
      const armazenamento = admin.storage.from(BUCKET);

      if (corpo.acao === 'catalogo') {
        const tabelas = await buscarCatalogo(admin);
        return respostaJson(200, { tabelas: tabelas.map(t => ({ tabela: t.tabela, colunas: t.colunas.length })) });
      }
      if (corpo.acao === 'historico') {
        const { data, error } = await admin.from('nexus_exportacoes_csv')
          .select('id, tabela, nome_arquivo, registros, tamanho_bytes, criado_em')
          .eq('auth_user_id', usuarioId).order('criado_em', { ascending: false }).limit(100);
        if (error) return erro(500, 'Não foi possível consultar o histórico de exportações.');
        return respostaJson(200, { arquivos: data || [] });
      }
      if (corpo.acao === 'gerar') {
        if (typeof corpo.tabela !== 'string' || corpo.tabela.length > 255) return erro(400, 'Tabela inválida.');
        const catalogo = await buscarCatalogo(admin);
        const tabela = catalogo.find(item => item.tabela === corpo.tabela);
        if (!tabela) return erro(400, 'Tabela não disponível para exportação.');
        let csv;
        try { csv = await montarCsv(admin, tabela, limiteArquivo); }
        catch (e) {
          if (e.message === 'limite') return erro(413, 'O CSV excede o limite de 40 MB. Nenhum arquivo parcial foi salvo.');
          return erro(500, 'Não foi possível ler a tabela completa. Nenhum arquivo parcial foi salvo.');
        }
        const id = novoId();
        const data = agora().toISOString();
        const nomeArquivo = nomeSeguro(tabela.tabela, data);
        const caminho = `${usuarioId}/${id}.csv`;
        const upload = await armazenamento.upload(caminho, csv.bytes, { contentType: 'text/csv', upsert: false });
        if (upload.error) return erro(503, 'Não foi possível salvar o CSV no armazenamento. Tente novamente.');
        const registro = {
          id, auth_user_id: usuarioId, funcionario_id: acesso.funcionario.id, cargo: acesso.funcionario.cargo,
          tabela: tabela.tabela, nome_arquivo: nomeArquivo, caminho,
          registros: csv.registros, tamanho_bytes: csv.tamanho, criado_em: data
        };
        try {
          const { error } = await admin.from('nexus_exportacoes_csv').insert(registro);
          if (error) throw new Error('historico');
        } catch (_) {
          // Não disponibiliza um arquivo sem histórico. Um eventual objeto órfão
          // continua privado e deve ser removido por um administrador do Storage.
          try { await armazenamento.remove([caminho]); } catch (_) { /* continua privado */ }
          return erro(500, 'Não foi possível registrar a exportação. Tente novamente.');
        }
        const { caminho: _caminho, auth_user_id: _usuario, funcionario_id: _funcionario, cargo: _cargo, ...publico } = registro;
        return respostaJson(201, { arquivo: publico });
      }
      if (typeof corpo.id !== 'string' || !UUID.test(corpo.id)) return erro(400, 'Identificador de arquivo inválido.');
      const { data: arquivo, error: erroArquivo } = await admin.from('nexus_exportacoes_csv')
        .select('id, nome_arquivo, caminho').eq('id', corpo.id).eq('auth_user_id', usuarioId).maybeSingle();
      if (erroArquivo) return erro(500, 'Não foi possível consultar o arquivo.');
      if (!arquivo) return erro(404, 'Arquivo não encontrado.');
      if (corpo.acao === 'excluir') {
        const removido = await armazenamento.remove([arquivo.caminho]);
        if (removido.error) return erro(503, 'Não foi possível excluir o arquivo do armazenamento.');
        const { error } = await admin.from('nexus_exportacoes_csv').delete().eq('id', arquivo.id).eq('auth_user_id', usuarioId);
        if (error) return erro(500, 'O arquivo foi removido, mas não foi possível atualizar o histórico.');
        return respostaJson(200, { ok: true });
      }
      const { data: blob, error: erroDownload } = await armazenamento.download(arquivo.caminho);
      if (erroDownload || !blob) return erro(404, 'Arquivo indisponível no armazenamento.');
      const nome = String(arquivo.nome_arquivo || 'exportacao.csv').replace(/[^a-zA-Z0-9_.-]/g, '_');
      return new Response(blob, {
        status: 200,
        headers: { ...CORS, 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${nome}"` }
      });
    } catch (_) {
      // Não repassar mensagens internas, chaves ou dados do banco ao navegador.
      return erro(500, 'Não foi possível processar a exportação. Verifique a configuração do servidor.');
    }
  };
}

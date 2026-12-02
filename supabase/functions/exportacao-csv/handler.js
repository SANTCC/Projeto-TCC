/**
 * Exportação das tabelas do NexusPort. Usa a sessão operacional existente:
 * a função consulta o código individual no banco e verifica se o cargo é de
 * diretor ativo. CSV e upload são feitos exclusivamente no servidor.
 * O código é uma credencial do modelo legado e não equivale a um JWT assinado.
 */
export const BUCKET = 'exportacoes-csv';
export const CARGOS_DIRETOR = ['DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE'];
export const LIMITE_ARQUIVO = 40 * 1024 * 1024;
const TAMANHO_PAGINA = 500;
const LIMITE_CORPO = 8192;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Expose-Headers': 'Content-Disposition, X-Export-Registros',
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

async function buscarCatalogo(admin) {
  const { data, error } = await admin.rpc('nexus_exportacao_csv_catalogo');
  if (error || !Array.isArray(data)) throw new Error('catalogo');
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
    if (offset > 2147483647 - TAMANHO_PAGINA) throw new Error('limite');
  }
  return { bytes: juntarBytes(partes, tamanho), registros };
}

/** `criarCliente` e `env` são injetados para testar o mesmo handler usado no Deno. */
export function criarHandler({ criarCliente, env, agora = () => new Date(), novoId = () => crypto.randomUUID(), limiteArquivo = LIMITE_ARQUIVO }) {
  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return erro(405, 'Método não permitido.');
    if (Number(req.headers.get('content-length') || 0) > LIMITE_CORPO) return erro(413, 'Requisição grande demais.');
    const url = env('SUPABASE_URL');
    const chave = env('SUPABASE_SERVICE_ROLE_KEY') || env('SUPABASE_SECRET_KEY');
    if (!url || !chave) return erro(500, 'Configuração do servidor ausente.');

    try {
      const texto = await req.text();
      if (new TextEncoder().encode(texto).length > LIMITE_CORPO) return erro(413, 'Requisição grande demais.');
      let corpo;
      try { corpo = JSON.parse(texto); } catch (_) { return erro(400, 'Requisição inválida.'); }
      if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo) || !['catalogo', 'gerar'].includes(corpo.acao)) {
        return erro(400, 'Ação de exportação inválida.');
      }
      const codigo = typeof corpo.codigo_individual === 'string' ? corpo.codigo_individual.trim() : '';
      if (!codigo || codigo.length > 64) return erro(401, 'Sessão inválida. Entre novamente no sistema.');

      const admin = criarCliente(url, chave, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: funcionario, error: erroFuncionario } = await admin.from('funcionarios')
        .select('id, cargo, ativo').eq('codigo_individual', codigo).maybeSingle();
      if (erroFuncionario) return erro(500, 'Não foi possível validar o acesso.');
      if (!funcionario || funcionario.ativo !== true || !CARGOS_DIRETOR.includes(funcionario.cargo)) {
        return erro(403, 'Acesso permitido apenas a diretores ativos.');
      }

      const catalogo = await buscarCatalogo(admin);
      if (corpo.acao === 'catalogo') {
        return respostaJson(200, { tabelas: catalogo.map(t => ({ tabela: t.tabela, colunas: t.colunas.length })) });
      }
      if (typeof corpo.tabela !== 'string' || corpo.tabela.length > 255) return erro(400, 'Tabela inválida.');
      const tabela = catalogo.find(item => item.tabela === corpo.tabela);
      if (!tabela) return erro(400, 'Tabela não disponível para exportação.');
      let csv;
      try { csv = await montarCsv(admin, tabela, limiteArquivo); }
      catch (e) {
        if (e.message === 'limite') return erro(413, 'O CSV excede o limite de 40 MiB. Nenhum arquivo parcial foi salvo.');
        return erro(500, 'Não foi possível ler a tabela completa. Nenhum arquivo parcial foi salvo.');
      }
      const nomeArquivo = nomeSeguro(tabela.tabela, agora().toISOString());
      const caminho = `${funcionario.id}/${novoId()}-${nomeArquivo}`;
      const upload = await admin.storage.from(BUCKET).upload(caminho, csv.bytes, { contentType: 'text/csv', upsert: false });
      if (upload.error) return erro(503, 'Não foi possível salvar o CSV no armazenamento. Tente novamente.');
      return new Response(csv.bytes, {
        status: 200,
        headers: {
          ...CORS,
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
          'X-Export-Registros': String(csv.registros)
        }
      });
    } catch (_) {
      return erro(500, 'Não foi possível processar a exportação. Verifique a configuração do servidor.');
    }
  };
}

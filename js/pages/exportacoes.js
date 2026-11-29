/** Tela de exportações: apenas solicita e baixa arquivos processados no servidor. */
(function (window) {
  'use strict';

  const rotulos = {
    navios: ['Embarcações', 'Cadastro, localização e estado dos navios.'],
    bercos: ['Berços', 'Posições de atracação e vínculos com navios.'],
    cargas: ['Cargas', 'Dados, movimentação e histórico das cargas.'],
    containers: ['Contêineres', 'Cadastro, manutenção e vínculos dos contêineres.'],
    guindastes: ['Guindastes', 'Identificação e estado dos equipamentos.'],
    funcionarios: ['Funcionários', 'Cadastro e dados dos funcionários.'],
    visitantes: ['Visitantes', 'Registros de entrada e saída.'],
    agendamentos: ['Agendamentos', 'Previsões de entrega das cargas.'],
    tipos_carga: ['Tipos de carga', 'Categorias e requisitos das cargas.'],
    rotas_maritimas: ['Rotas marítimas', 'Origens, destinos e distâncias.'],
    manutencoes: ['Manutenções', 'Solicitações, aprovação e conclusão.'],
    historico_manutencoes: ['Histórico de manutenção', 'Serviços realizados nos equipamentos.'],
    inspecoes: ['Inspeções', 'Inspeções e resultados de cargas.'],
    inspecao_itens: ['Itens de inspeção', 'Respostas dos checklists realizados.'],
    checklist_modelos: ['Modelos de checklist', 'Modelos de verificação por carga.'],
    checklist_itens: ['Itens de checklist', 'Itens cadastrados nos modelos.'],
    estivador_cargas: ['Operações de estivadores', 'Cargas e estados de carregamento.'],
    delegacoes_supervisor: ['Delegações', 'Substituições e períodos de supervisão.'],
    emergencias: ['Emergências', 'Acionamentos e resoluções.'],
    leituras_qr_code: ['Leituras de QR Code', 'Histórico de leituras registradas.'],
    logs_alteracoes: ['Log de alterações', 'Histórico de alterações do sistema.'],
    trail_decisoes: ['Decisões', 'Trilha de decisões operacionais.'],
    retificacoes_trail: ['Retificações', 'Correções anexadas às decisões.'],
    cargo_niveis: ['Níveis de cargo', 'Cargos e níveis de acesso.'],
    tentativas_login: ['Tentativas de login', 'Registros de segurança do acesso.'],
    log_acessos_usuarios: ['Acessos de usuários', 'Registros de acesso ao sistema.'],
    panic_webhook_config: ['Configuração de emergência', 'Configurações do alerta de emergência.']
  };

  function iniciar() {
    // Isso protege apenas a navegação: a Edge Function nunca confia neste cookie.
    if (!window.NexusAuth || !window.NexusAuth.canAccessPage('exportacoes.html')) return;
    const el = (id) => document.getElementById(id);
    const login = el('exportLoginPanel');
    const conteudo = el('exportContent');
    const formulario = el('exportLoginForm');
    const email = el('exportEmail');
    const senha = el('exportPassword');
    const aviso = el('exportStatus');
    const lista = el('exportTables');
    const busca = el('exportSearch');
    const historico = el('exportHistory');
    const configuracao = window.NEXUS_CONFIG || {};
    const url = String(configuracao.SUPABASE_URL || '').replace(/\/+$/, '');
    const chavePublica = configuracao.SUPABASE_ANON_KEY || '';
    let cliente = null;
    let token = '';
    let tabelas = [];
    let ocupado = false;

    if (window.supabase && typeof window.supabase.createClient === 'function' &&
        /^https?:\/\//i.test(url) && !url.includes('sua-url-supabase') && chavePublica && chavePublica !== 'sua-chave-anon-aqui') {
      // Cliente isolado: não sobrescreve a sessão operacional nem grava o token
      // no localStorage/cookies. Fechar ou recarregar a página pede nova confirmação.
      cliente = window.supabase.createClient(url, chavePublica, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'nexus-exportacoes-direcao' }
      });
    }

    function mostrarAviso(tipo, mensagem) {
      aviso.textContent = mensagem;
      aviso.className = tipo === 'erro'
        ? 'rounded-xl border px-4 py-3 text-sm bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
        : tipo === 'sucesso'
          ? 'rounded-xl border px-4 py-3 text-sm bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
          : 'rounded-xl border px-4 py-3 text-sm bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900/60 text-indigo-900 dark:text-indigo-200';
      aviso.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    }
    function limparAviso() { aviso.classList.add('hidden'); aviso.textContent = ''; }
    function mostrarLogin() {
      token = '';
      tabelas = [];
      login.classList.remove('hidden');
      conteudo.classList.add('hidden');
      lista.replaceChildren();
      historico.replaceChildren();
    }
    async function encerrarConta() {
      mostrarLogin();
      if (cliente && cliente.auth && typeof cliente.auth.signOut === 'function') {
        try { await cliente.auth.signOut({ scope: 'local' }); } catch (_) { /* token removido da memória */ }
      }
    }
    function setOcupado(valor) {
      ocupado = valor;
      el('exportLoginButton').disabled = valor;
      el('exportAllButton').disabled = valor || !tabelas.length;
      el('exportRefreshButton').disabled = valor;
      el('exportLogoutButton').disabled = valor;
      document.querySelectorAll('[data-export-action]').forEach((botao) => { botao.disabled = valor; });
      conteudo.setAttribute('aria-busy', String(valor));
    }
    function nomeTabela(nome) {
      return (rotulos[nome] && rotulos[nome][0]) || String(nome).replace(/_/g, ' ');
    }
    function normalizar(valor) {
      return String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    }
    function criar(tag, classe, texto) {
      const elemento = document.createElement(tag);
      if (classe) elemento.className = classe;
      if (texto !== undefined) elemento.textContent = texto;
      return elemento;
    }

    async function requisitar(acao, dados, binario) {
      if (!token) throw new Error('Confirme sua conta de direção para continuar.');
      let resposta;
      try {
        resposta = await window.fetch(`${url}/functions/v1/exportacao-csv`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: chavePublica, Authorization: `Bearer ${token}` },
          credentials: 'omit',
          cache: 'no-store',
          body: JSON.stringify(Object.assign({ acao }, dados || {}))
        });
      } catch (_) {
        throw new Error('Não foi possível conectar ao servidor de exportação. Verifique sua conexão.');
      }
      if (!resposta.ok) {
        let mensagem = 'Não foi possível processar a exportação. Tente novamente.';
        try {
          const corpo = await resposta.json();
          if (corpo && typeof corpo.erro === 'string') mensagem = corpo.erro;
        } catch (_) { /* resposta não é JSON */ }
        if (resposta.status === 401 || resposta.status === 403) await encerrarConta();
        throw new Error(mensagem);
      }
      return binario ? resposta : resposta.json();
    }

    async function baixar(id, nome) {
      const resposta = await requisitar('baixar', { id }, true);
      const blob = await resposta.blob();
      const endereco = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = endereco;
      link.download = String(nome || 'exportacao.csv').replace(/[^a-zA-Z0-9_.-]/g, '_');
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(endereco), 1000);
    }

    function renderizarTabelas() {
      const filtro = normalizar(busca.value).trim();
      const apelidos = { navios: 'barcos embarcacoes', bercos: 'atracacao' };
      const visiveis = tabelas.filter(t => normalizar(`${t.tabela} ${nomeTabela(t.tabela)} ${apelidos[t.tabela] || ''}`).includes(filtro));
      lista.replaceChildren();
      el('exportTableCount').textContent = `${visiveis.length} de ${tabelas.length} tabelas`;
      el('exportNoTables').classList.toggle('hidden', visiveis.length > 0);
      visiveis.forEach((tabela) => {
        const artigo = criar('article', 'border border-nexus-border dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 rounded-xl p-4 flex flex-col gap-3');
        const topo = criar('div', 'flex items-start gap-3');
        const icone = criar('span', 'material-symbols-outlined fa-solid fa-table text-[20px] text-nexus-500 dark:text-indigo-300');
        icone.setAttribute('data-icon', 'table_chart');
        icone.setAttribute('aria-hidden', 'true');
        const textos = criar('div', 'min-w-0 flex-1');
        const titulo = nomeTabela(tabela.tabela);
        textos.appendChild(criar('h3', 'text-sm font-bold text-nexus-900 dark:text-white', titulo));
        textos.appendChild(criar('p', 'text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed', (rotulos[tabela.tabela] || [null, 'Todos os dados desta tabela.'])[1]));
        topo.append(icone, textos);
        artigo.appendChild(topo);
        artigo.appendChild(criar('p', 'text-[11px] font-mono text-slate-600 dark:text-slate-400', `${tabela.tabela} · ${tabela.colunas} colunas`));
        const botao = criar('button', 'w-full min-h-[44px] px-3 py-2 rounded-lg border border-nexus-border dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-700 text-nexus-500 dark:text-indigo-300 text-xs font-bold transition-colors', 'Gerar e baixar CSV');
        botao.type = 'button';
        botao.setAttribute('data-export-action', 'gerar');
        botao.setAttribute('aria-label', `Gerar e baixar CSV de ${titulo}`);
        botao.disabled = ocupado;
        botao.addEventListener('click', () => gerarUm(tabela));
        artigo.appendChild(botao);
        lista.appendChild(artigo);
      });
    }

    function formatarData(data) {
      const instante = new Date(data);
      return Number.isNaN(instante.getTime()) ? 'Data indisponível' : instante.toLocaleString('pt-BR');
    }
    function formatarTamanho(bytes) {
      const n = Number(bytes) || 0;
      return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB` : `${(n / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
    }
    function botaoHistorico(texto, acao, arquivo, callback) {
      const botao = criar('button', 'min-h-[44px] px-3 py-2 rounded-lg border border-nexus-border dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-bold text-nexus-500 dark:text-indigo-300 transition-colors', texto);
      botao.type = 'button';
      botao.setAttribute('data-export-action', acao);
      botao.setAttribute('aria-label', `${texto} ${nomeTabela(arquivo.tabela)}, ${formatarData(arquivo.criado_em)}`);
      botao.disabled = ocupado;
      botao.addEventListener('click', () => callback(arquivo));
      return botao;
    }
    function renderizarHistorico(arquivos) {
      historico.replaceChildren();
      el('exportHistoryEmpty').classList.toggle('hidden', arquivos.length > 0);
      arquivos.forEach((arquivo) => {
        const linha = criar('div', 'py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3');
        const dados = criar('div', 'min-w-0');
        dados.appendChild(criar('p', 'text-sm font-bold text-nexus-900 dark:text-white', nomeTabela(arquivo.tabela)));
        dados.appendChild(criar('p', 'text-xs text-slate-600 dark:text-slate-400 mt-1', `${formatarData(arquivo.criado_em)} · ${Number(arquivo.registros).toLocaleString('pt-BR')} registros · ${formatarTamanho(arquivo.tamanho_bytes)}`));
        dados.appendChild(criar('p', 'text-[11px] font-mono text-slate-600 dark:text-slate-400 mt-1', arquivo.nome_arquivo));
        const acoes = criar('div', 'flex flex-wrap items-center gap-2 shrink-0');
        acoes.append(botaoHistorico('Baixar', 'baixar', arquivo, baixarHistorico), botaoHistorico('Excluir', 'excluir', arquivo, excluirHistorico));
        linha.append(dados, acoes);
        historico.appendChild(linha);
      });
    }
    async function atualizarHistorico() {
      const resultado = await requisitar('historico');
      if (!resultado || !Array.isArray(resultado.arquivos)) throw new Error('O histórico de exportações está indisponível.');
      renderizarHistorico(resultado.arquivos);
    }
    async function atualizarComAviso() {
      try { await atualizarHistorico(); return true; }
      catch (_) { return false; }
    }

    async function gerarUm(tabela) {
      if (ocupado) return;
      setOcupado(true);
      mostrarAviso('info', `Gerando ${nomeTabela(tabela.tabela)} no servidor. Aguarde...`);
      try {
        const resultado = await requisitar('gerar', { tabela: tabela.tabela });
        if (!resultado.arquivo || !resultado.arquivo.id) throw new Error('O servidor não retornou o arquivo gerado.');
        const arquivo = resultado.arquivo;
        let baixou = false;
        try { await baixar(arquivo.id, arquivo.nome_arquivo); baixou = true; } catch (_) { /* permanece salvo no histórico */ }
        const atualizou = token ? await atualizarComAviso() : false;
        if (!baixou) mostrarAviso('erro', 'O CSV foi salvo, mas o download falhou. Reentre, se necessário, e baixe pelo histórico.');
        else if (!atualizou) mostrarAviso('erro', 'O CSV foi salvo e baixado, mas não foi possível atualizar o histórico.');
        else mostrarAviso('sucesso', `CSV de ${nomeTabela(tabela.tabela)} gerado, salvo e baixado com sucesso.`);
      } catch (erro) { mostrarAviso('erro', erro.message); }
      finally { setOcupado(false); }
    }
    async function gerarTodos() {
      if (ocupado || !tabelas.length) return;
      const confirmou = window.nexusConfirm
        ? await window.nexusConfirm('Gerar todos os CSVs', `Serão gerados ${tabelas.length} arquivos, inclusive tabelas com dados sensíveis. Eles permanecerão no armazenamento privado até serem excluídos. Continuar?`)
        : window.confirm('Gerar e armazenar os CSVs de todas as tabelas?');
      if (!confirmou) return;
      setOcupado(true);
      const falhas = [];
      let concluidos = 0;
      const total = tabelas.length;
      // Uma tabela por requisição evita manter todos os arquivos na memória do navegador.
      try {
        for (const tabela of tabelas.slice()) {
          mostrarAviso('info', `Gerando ${concluidos + falhas.length + 1} de ${total}: ${nomeTabela(tabela.tabela)}...`);
          try { await requisitar('gerar', { tabela: tabela.tabela }); concluidos += 1; }
          catch (_) { falhas.push(nomeTabela(tabela.tabela)); if (!token) break; }
        }
        const atualizou = token ? await atualizarComAviso() : false;
        if (falhas.length || concluidos !== total) {
          mostrarAviso('erro', `${concluidos} de ${total} CSVs foram salvos. Falha em: ${falhas.join(', ') || 'sessão expirada'}. Reentre e tente novamente as tabelas restantes.`);
        } else if (!atualizou) {
          mostrarAviso('erro', `${concluidos} CSVs foram salvos, mas não foi possível atualizar o histórico.`);
        } else {
          mostrarAviso('sucesso', `${concluidos} CSVs foram salvos. Baixe cada arquivo no histórico abaixo.`);
        }
      } finally { setOcupado(false); }
    }
    async function baixarHistorico(arquivo) {
      if (ocupado) return;
      setOcupado(true);
      try { await baixar(arquivo.id, arquivo.nome_arquivo); mostrarAviso('sucesso', 'Download iniciado.'); }
      catch (erro) { mostrarAviso('erro', erro.message); }
      finally { setOcupado(false); }
    }
    async function excluirHistorico(arquivo) {
      if (ocupado) return;
      const confirmou = window.nexusConfirm
        ? await window.nexusConfirm('Excluir exportação', `Excluir permanentemente o CSV de ${nomeTabela(arquivo.tabela)} do armazenamento?`)
        : window.confirm('Excluir este CSV permanentemente?');
      if (!confirmou) return;
      setOcupado(true);
      try {
        await requisitar('excluir', { id: arquivo.id });
        const atualizou = await atualizarComAviso();
        mostrarAviso(atualizou ? 'sucesso' : 'erro', atualizou ? 'Arquivo excluído do armazenamento.' : 'Arquivo excluído, mas não foi possível atualizar o histórico.');
      } catch (erro) { mostrarAviso('erro', erro.message); }
      finally { setOcupado(false); }
    }

    formulario.addEventListener('submit', async (evento) => {
      evento.preventDefault();
      if (ocupado) return;
      if (!cliente) { mostrarAviso('erro', 'Configure a conexão com o Supabase para usar a exportação. Não há modo offline.'); return; }
      setOcupado(true);
      limparAviso();
      try {
        const resultado = await cliente.auth.signInWithPassword({ email: email.value.trim(), password: senha.value });
        senha.value = '';
        if (resultado.error || !resultado.data || !resultado.data.session || !resultado.data.session.access_token) {
          throw new Error('Não foi possível confirmar a conta. Verifique o e-mail e a senha ou procure o administrador.');
        }
        token = resultado.data.session.access_token;
        const catalogo = await requisitar('catalogo');
        if (!catalogo || !Array.isArray(catalogo.tabelas)) throw new Error('O catálogo de tabelas está indisponível.');
        tabelas = catalogo.tabelas;
        renderizarTabelas();
        login.classList.add('hidden');
        conteudo.classList.remove('hidden');
        if (!await atualizarComAviso()) mostrarAviso('erro', 'A conta foi confirmada, mas o histórico está indisponível.');
      } catch (erro) {
        await encerrarConta();
        mostrarAviso('erro', erro.message || 'Não foi possível confirmar a conta de direção.');
      } finally { senha.value = ''; setOcupado(false); }
    });
    busca.addEventListener('input', renderizarTabelas);
    el('exportAllButton').addEventListener('click', gerarTodos);
    el('exportRefreshButton').addEventListener('click', async () => {
      if (ocupado) return;
      setOcupado(true);
      try { await atualizarHistorico(); mostrarAviso('sucesso', 'Histórico atualizado.'); }
      catch (erro) { mostrarAviso('erro', erro.message); }
      finally { setOcupado(false); }
    });
    el('exportLogoutButton').addEventListener('click', async () => {
      if (ocupado) return;
      await encerrarConta();
      limparAviso();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})(window);

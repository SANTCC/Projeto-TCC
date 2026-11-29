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

  const CARGOS_DIRETOR = ['DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE'];

  function iniciar() {
    const auth = window.NexusAuth;
    const sessaoInicial = window.currentUserSession || (auth && auth.getSession());
    if (!auth || !sessaoInicial || !CARGOS_DIRETOR.includes(sessaoInicial.cargo) || auth.isReadOnly(sessaoInicial)) return;

    const el = (id) => document.getElementById(id);
    const conteudo = el('exportContent');
    const aviso = el('exportStatus');
    const lista = el('exportTables');
    const busca = el('exportSearch');
    const configuracao = window.NEXUS_CONFIG || {};
    const url = String(configuracao.SUPABASE_URL || '').replace(/\/+$/, '');
    const chavePublica = configuracao.SUPABASE_ANON_KEY || '';
    let tabelas = [];
    let ocupado = false;

    function mostrarAviso(tipo, mensagem) {
      aviso.textContent = mensagem;
      aviso.className = tipo === 'erro'
        ? 'rounded-xl border px-4 py-3 text-sm bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
        : tipo === 'sucesso'
          ? 'rounded-xl border px-4 py-3 text-sm bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
          : 'rounded-xl border px-4 py-3 text-sm bg-indigo-50 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-900/60 text-indigo-900 dark:text-indigo-200';
      aviso.setAttribute('role', tipo === 'erro' ? 'alert' : 'status');
    }
    function setOcupado(valor) {
      ocupado = valor;
      el('exportRefreshButton').disabled = valor;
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

    async function requisitar(acao, dados) {
      // Lê novamente a sessão operacional em cada chamada. O servidor verifica o
      // código e o cargo no banco, sem criar outra conta ou mudar o login.
      const sessao = auth.getSession();
      if (!sessao || !CARGOS_DIRETOR.includes(sessao.cargo) || auth.isReadOnly(sessao) || !sessao.codigo_individual) {
        throw new Error('Sessão de diretor indisponível. Entre novamente no sistema.');
      }
      if (!/^https?:\/\//i.test(url) || url.includes('sua-url-supabase') || !chavePublica || chavePublica === 'sua-chave-anon-aqui') {
        throw new Error('Configure a conexão com o Supabase para usar a exportação.');
      }
      let resposta;
      try {
        resposta = await window.fetch(`${url}/functions/v1/exportacao-csv`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: chavePublica, Authorization: `Bearer ${chavePublica}` },
          credentials: 'omit',
          cache: 'no-store',
          body: JSON.stringify(Object.assign({ acao, codigo_individual: sessao.codigo_individual }, dados || {}))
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
        throw new Error(mensagem);
      }
      return resposta;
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

    async function carregarTabelas() {
      if (ocupado) return;
      setOcupado(true);
      mostrarAviso('info', 'Carregando as tabelas disponíveis...');
      try {
        const resposta = await requisitar('catalogo');
        const catalogo = await resposta.json();
        if (!catalogo || !Array.isArray(catalogo.tabelas) || catalogo.tabelas.some(t =>
          !t || typeof t.tabela !== 'string' || !Number.isInteger(t.colunas) || t.colunas < 1)) {
          throw new Error('O catálogo de tabelas está indisponível.');
        }
        tabelas = catalogo.tabelas;
        renderizarTabelas();
        aviso.classList.add('hidden');
      } catch (erro) { mostrarAviso('erro', erro.message); }
      finally { setOcupado(false); }
    }

    async function gerarUm(tabela) {
      if (ocupado) return;
      setOcupado(true);
      mostrarAviso('info', `Gerando ${nomeTabela(tabela.tabela)} no servidor. Aguarde...`);
      let salva = false;
      try {
        const resposta = await requisitar('gerar', { tabela: tabela.tabela });
        if (!/^text\/csv(?:;|$)/i.test(resposta.headers.get('Content-Type') || '')) {
          throw new Error('O servidor não retornou um arquivo CSV.');
        }
        salva = true; // A função só retorna sucesso depois de salvar no Storage.
        const blob = await resposta.blob();
        const cabecalho = resposta.headers.get('Content-Disposition') || '';
        const achouNome = /filename="([^"]+)"/i.exec(cabecalho);
        const nome = String(achouNome ? achouNome[1] : `${tabela.tabela}.csv`).replace(/[^a-zA-Z0-9_.-]/g, '_');
        const endereco = window.URL.createObjectURL(blob);
        try {
          const link = document.createElement('a');
          link.href = endereco;
          link.download = nome || 'exportacao.csv';
          document.body.appendChild(link);
          link.click();
          link.remove();
        } finally {
          window.setTimeout(() => window.URL.revokeObjectURL(endereco), 1000);
        }
        mostrarAviso('sucesso', `CSV de ${nomeTabela(tabela.tabela)} gerado e salvo. Download iniciado.`);
      } catch (erro) {
        mostrarAviso('erro', salva ? 'O CSV foi salvo, mas não foi possível iniciar o download. Tente novamente.' : erro.message);
      } finally { setOcupado(false); }
    }

    busca.addEventListener('input', renderizarTabelas);
    el('exportRefreshButton').addEventListener('click', carregarTabelas);
    carregarTabelas();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})(window);

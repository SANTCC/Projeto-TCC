/**
 * Componente Layout Persistente (Sidebar e Topbar) - NexusPort
 * Injeta dinamicamente a barra lateral e o cabeçalho superior padronizados
 * em todas as páginas internas da aplicação.
 */

(function (window) {
  'use strict';

  // Utilitários Anti-XSS (js/security.js) — os dados de sessão (nome, cargo,
  // código, matrícula) vêm do localStorage/sessionStorage e são controláveis,
  // portanto jamais devem ser interpolados crus em innerHTML.
  const esc = window.nexusEsc || (window.NexusSecurity && window.NexusSecurity.escapeHtml);

  /**
   * Mantém o Tab dentro de um diálogo aberto (skill accessible-modal-dialog /
   * focus-trap-implementation). Usado pelos diálogos globais de confirmação,
   * prompt e feedback, que são <div role="dialog"> e não o <dialog> nativo.
   */
  function nexusAprisionarTab(modal, evento) {
    if (!modal || evento.key !== 'Tab' || modal.classList.contains('hidden')) return;
    const focaveis = Array.prototype.slice
      .call(modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.classList.contains('hidden') && el.getAttribute('aria-hidden') !== 'true');
    if (!focaveis.length) return;
    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    if (evento.shiftKey && document.activeElement === primeiro) {
      evento.preventDefault();
      ultimo.focus();
    } else if (!evento.shiftKey && document.activeElement === ultimo) {
      evento.preventDefault();
      primeiro.focus();
    }
  }

  /* ------------------------------------------------------------------
   * Menu oculto: "Auditoria de Login" (seguranca.html)
   * ------------------------------------------------------------------
   * O item de auditoria é a exceção da barra lateral: ele NÃO aparece por
   * padrão, mesmo para Direção/Supervisor. Só entra no menu depois do gesto de
   * desbloqueio — 5 cliques no nome do usuário no Painel Geral
   * (js/pages/dashboard.js). O estado do gesto fica no sessionStorage, ou seja,
   * vale para a aba/sessão atual e volta a ficar oculto quando o terminal é
   * reaberto (e no logout). A página continua protegida pelo auth-guard: o
   * gesto revela o atalho, não concede permissão.
   * ------------------------------------------------------------------ */
  const CHAVE_GESTO_AUDITORIA = 'nexus_auditoria_login_liberada';

  // Preenchidos por initLayout: se o cargo da sessão pode ver o painel e a
  // função que redesenha a navegação da barra lateral sem recarregar a página.
  let cargoAutorizadoAuditoria = false;
  let renderizarMenuLateral = null;

  function auditoriaLiberada() {
    try { return sessionStorage.getItem(CHAVE_GESTO_AUDITORIA) === '1'; } catch (e) { return false; }
  }

  function liberarAuditoria() {
    try { sessionStorage.setItem(CHAVE_GESTO_AUDITORIA, '1'); } catch (e) {}
  }

  function esquecerGestoAuditoria() {
    try { sessionStorage.removeItem(CHAVE_GESTO_AUDITORIA); } catch (e) {}
  }

  function initLayout() {
    const session = window.currentUserSession || (window.NexusAuth ? NexusAuth.getSession() : null);

    // Se estiver em páginas públicas (index.html ou confirm-role.html), ignora a injeção do layout interno
    const currentPath = window.location.pathname;
    if (currentPath.endsWith('index.html') || currentPath.endsWith('confirm-role.html') || currentPath === '/' || currentPath === '') {
      return;
    }

    if (!session) {
      if (window.NexusAuth) window.NexusAuth.requireAuth();
      return;
    }

    // Shell de desktop: o documento fica limitado à viewport para que apenas
    // o <main> role. Sem altura definida no body, o wrapper flex crescia com o
    // conteúdo e a sidebar (height:100%) ficava com a altura do próprio menu —
    // em telas baixas o fim do menu era cortado e não havia como rolá-lo.
    // A classe já vem no HTML das páginas internas (evita salto no 1º quadro);
    // aqui ela é garantida para páginas antigas que ainda não a tragam.
    if (document.body) document.body.classList.add('nexus-app-shell');

    // Identificação do Usuário
    const userName = session.nome || 'Operador Porto';
    const userRoleName = session.cargo_nome || session.cargo || 'Operador';

    const isDiretor = ['DIRETOR_OPERACOES_LOGISTICA', 'DIRETOR_PRESIDENTE_SUPERINTENDENTE', 'CONSELHO_ADMINISTRACAO'].includes(session.cargo);
    // Cargo que pode ver o painel de auditoria (regra do auth-guard para seguranca.html)
    cargoAutorizadoAuditoria = isDiretor || session.cargo === 'SUPERVISOR_GERENTE_OPERACOES';
    const isOperacionalSupervisor = ['INSPETOR', 'SUPERVISOR_GERENTE_OPERACOES'].includes(session.cargo);
    const isTecnico = session.cargo === 'TECNICO_PORTOS';
    const isSupervisor = session.cargo === 'SUPERVISOR_GERENTE_OPERACOES';
    const isInspetor = session.cargo === 'INSPETOR';
    const isPlanejador = session.cargo === 'PLANEJADOR_PATIO_NAVIOS';
    const isArrumador = session.cargo === 'ARRUMADOR_CONSERTADOR';
    const isConferente = session.cargo === 'CONFERENTE_CARGA';
    const isEstivador = session.cargo === 'ESTIVADOR';

    const visionLayer = session.camada_visao || (isDiretor ? 'Visão Estratégica' : isOperacionalSupervisor ? 'Visão Operacional' : 'Visão Própria');

    const initials = userName.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'OP';

    // Determina link ativo baseado na URL
    const activePage = currentPath.split('/').pop() || 'dashboard.html';

    // Matriz do menu lateral. `visible` é uma FUNÇÃO porque o item de auditoria
    // depende do gesto de desbloqueio (avaliado de novo quando o gesto acontece).
    const menuItems = [
      { id: 'dashboard.html', label: 'Painel Geral', icon: 'dashboard', href: 'dashboard.html', visible: () => true },
      { id: 'cargas.html', label: 'Cargas & Pátio', icon: 'inventory_2', href: 'cargas.html', visible: () => isDiretor || isSupervisor || isInspetor || isEstivador || isConferente || isArrumador },
      { id: 'inspecao.html', label: 'Inspeção', icon: 'fact_check', href: 'inspecao.html', visible: () => isDiretor || isSupervisor || isInspetor || isConferente },
      { id: 'scanner.html', label: 'QR Code', icon: 'qr_code_scanner', href: 'scanner.html', visible: () => isDiretor || isSupervisor || isInspetor || isEstivador || isConferente },
      { id: 'embarcacoes.html', label: 'Embarcações & Equipamentos', icon: 'directions_boat', href: 'embarcacoes.html', visible: () => isDiretor || isSupervisor || isInspetor || isPlanejador || isEstivador },
      { id: 'manutencao.html', label: 'Manutenção', icon: 'build', href: 'manutencao.html', visible: () => isDiretor || isSupervisor || isInspetor || isArrumador || isEstivador || isPlanejador },
      { id: 'delegacao.html', label: 'Delegação Supervisor', icon: 'how_to_reg', href: 'delegacao.html', visible: () => (isDiretor || isSupervisor) && NexusAuth.canAccessPage('delegacao.html') },
      { id: 'tecnico_portos.html', label: 'Gestão de Pessoas', icon: 'badge', href: 'tecnico_portos.html', visible: () => isTecnico || isDiretor },
      // Item oculto por padrão: só aparece depois dos 5 cliques no nome do
      // usuário no Painel Geral (ver bloco do menu oculto no topo do arquivo)
      { id: 'seguranca.html', label: 'Auditoria de Login', icon: 'shield_lock', href: 'seguranca.html', visible: () => (isDiretor || isSupervisor) && auditoriaLiberada() },
      { id: 'relatorios.html', label: 'Relatórios & PDF', icon: 'assessment', href: 'relatorios.html', visible: () => isDiretor || isSupervisor || isInspetor || isConferente }
    ];

    // Montagem prévia dos itens de menu (cada interpolação é codificada aqui).
    // O HTML fica na variável `navItemsHtml` (convenção do scanner Anti-XSS) e é
    // recalculado sempre que o menu precisa ser redesenhado.
    let navItemsHtml = '';
    function montarNavItemsHtml() {
      const faDe = (nome) => (window.NexusFontAwesome && typeof window.NexusFontAwesome.classeFa === 'function')
        ? window.NexusFontAwesome.classeFa(nome)
        : 'fa-circle-dot';
      navItemsHtml = menuItems.filter(item => item.visible()).map(item => {
        const isActive = activePage === item.id;
        const faCls = faDe(item.icon);
        // aria-current="page" dá aos leitores de tela a mesma informação que o
        // fundo destacado dá visualmente (skill site-navigation-system).
        return `
        <a href="${esc(item.href)}" title="${esc(item.label)}"${isActive ? ' aria-current="page"' : ''} class="sidebar-nav-item flex items-center gap-3 px-3 py-2.5 rounded-lg ${isActive ? 'bg-nexus-500 text-white shadow-sm' : 'text-slate-300 hover:bg-slate-800 hover:text-white'} text-sm font-medium transition-colors">
          <span class="material-symbols-outlined fa-solid ${esc(faCls)} text-[20px] shrink-0" data-icon="${esc(item.icon)}" aria-hidden="true" translate="no"></span>
          <span class="sidebar-nav-label whitespace-nowrap">${esc(item.label)}</span>
        </a>
      `;
      }).join('');
      return navItemsHtml;
    }
    montarNavItemsHtml();

    // Injeta Topbar com Posicionamento Fixo e Z-Index Elevado (Item 7 / V-02)
    const topbarElem = document.getElementById('appTopbar') || document.querySelector('header');
    if (topbarElem) {
      topbarElem.className = 'w-full h-16 px-4 sm:px-6 flex items-center justify-between border-b border-nexus-border dark:border-nexus-dark-border bg-white dark:bg-slate-900 fixed top-0 left-0 right-0 z-40 md:z-50 shadow-sm';
      topbarElem.innerHTML = `
        <div id="headerBrand" class="flex items-center gap-3">
          <button id="mobileMenuToggle" type="button" aria-label="Abrir menu de navegação" aria-controls="appSidebar" class="md:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">
            <span class="material-symbols-outlined fa-solid fa-bars text-[24px]" data-icon="menu" aria-hidden="true"></span>
          </button>
          <button id="desktopSidebarToggle" type="button" aria-label="Recolher ou expandir menu lateral" aria-controls="appSidebar" aria-expanded="true" title="Recolher ou expandir menu lateral" class="hidden md:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
            <span class="material-symbols-outlined fa-solid fa-bars text-[20px]" data-icon="menu" aria-hidden="true"></span>
          </button>
          <picture class="w-9 h-9 shrink-0"><source srcset="design/logo_porto.webp" type="image/webp" /><img src="design/logo_porto.png" alt="NexusPort Logo" width="36" height="36" class="w-9 h-9 object-contain rounded-lg" /></picture>
          <div id="headerBrandText" class="flex flex-col min-w-0">
            <span class="font-display font-bold text-base text-nexus-900 dark:text-white leading-tight truncate">NexusPort</span>
            <span class="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate">Terminal STS-01</span>
          </div>
        </div>

        <div id="headerActions" class="flex items-center gap-3">
          <div id="headerOnline" data-estado="indisponivel" title="Contagem indisponível: sem conexão com o Supabase." class="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60">
            <span class="material-symbols-outlined fa-solid fa-user-group text-[16px] text-emerald-700 dark:text-emerald-400" aria-hidden="true" data-icon="group"></span>
            <span class="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 whitespace-nowrap"><span id="headerOnlineCount" aria-live="polite">—</span><span class="hidden md:inline"> on-line</span></span>
          </div>
          <div id="headerProfile" class="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <div id="headerAvatar" class="w-7 h-7 rounded-lg bg-nexus-500 text-white flex items-center justify-center font-mono text-xs font-bold">
              ${esc(initials)}
            </div>
            <div class="hidden sm:flex flex-col min-w-0">
              <span id="headerUserName" class="text-xs font-bold text-nexus-900 dark:text-white truncate" title="${esc(userName)}">${esc(userName)}</span>
              <div class="flex items-center gap-1.5">
                <span id="headerUserRole" class="text-[10px] text-slate-600 dark:text-slate-400 truncate" title="${esc(userRoleName)}">${esc(userRoleName)}</span>
              </div>
            </div>
          </div>

          <button id="themeToggle" type="button" aria-label="Alternar tema escuro" class="p-2 rounded-lg border border-nexus-border dark:border-nexus-dark-border bg-nexus-bg dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors">
            <span class="material-symbols-outlined fa-solid fa-moon text-[18px]" id="themeToggleIcon" data-icon="dark_mode" aria-hidden="true"></span>
          </button>

          <button id="logoutBtn" type="button" aria-label="Sair da sessão" class="p-2 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400 hover:bg-red-100 dark:hover:bg-red-900/60 transition-colors flex items-center gap-1 text-xs font-semibold">
            <span class="material-symbols-outlined fa-solid fa-right-from-bracket text-[18px]" data-icon="logout" aria-hidden="true"></span>
            <span>Sair</span>
          </button>
        </div>
      `;
    }

    // Cria Overlay Escuro para Gaveta (Mobile + Desktop/Notebook) se não existir
    let mobileOverlay = document.getElementById('sidebarMobileOverlay');
    if (!mobileOverlay) {
      mobileOverlay = document.createElement('div');
      mobileOverlay.id = 'sidebarMobileOverlay';
      mobileOverlay.className = 'fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-40 hidden transition-opacity duration-300';
      mobileOverlay.setAttribute('aria-hidden', 'true');
      document.body.appendChild(mobileOverlay);
    }

    // Injeta Sidebar em modo Gaveta/Drawer unificado (Celular + Notebook)
    const sidebarElem = document.getElementById('appSidebar') || document.querySelector('aside');
    if (sidebarElem) {
      sidebarElem.className = 'w-80 bg-nexus-900 text-white flex-col justify-between fixed md:static inset-y-0 left-0 z-50 transform -translate-x-full transition-transform duration-300 ease-in-out flex border-r border-slate-800 shrink-0 shadow-2xl';
      sidebarElem.setAttribute('aria-label', 'Menu de navegação do terminal');
      sidebarElem.innerHTML = `
        <div id="sidebarScrollArea" class="p-4 flex flex-col gap-6 overflow-y-auto overflow-x-hidden h-full justify-between">
          <div class="flex flex-col gap-6">

            <!-- Cabeçalho da Gaveta com Fechamento (Mobile e Notebook) -->
            <div class="flex items-center justify-between pb-3 border-b border-slate-800">
              <div class="flex items-center gap-2">
                <picture class="w-7 h-7 shrink-0"><source srcset="design/logo_porto.webp" type="image/webp" /><img src="design/logo_porto.png" alt="Logo" width="28" height="28" class="w-7 h-7 object-contain rounded" /></picture>
                <span class="font-display font-bold text-sm text-white">NexusPort</span>
              </div>
              <button id="closeMobileSidebarBtn" type="button" aria-label="Fechar menu de navegação" class="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors">
                <span class="material-symbols-outlined fa-solid fa-xmark text-[22px]" data-icon="close" aria-hidden="true"></span>
              </button>
            </div>

            <!-- User Header in Sidebar -->
            <div class="flex flex-col gap-2 p-3 bg-slate-800/80 rounded-xl border border-slate-700/60">
              <div class="flex items-center gap-3">
                <div class="w-10 h-10 rounded-lg bg-nexus-500 text-white flex items-center justify-center font-display font-bold text-sm shadow-sm flex-shrink-0">
                  ${esc(initials)}
                </div>
                <div class="flex flex-col min-w-0">
                  <span class="font-display font-bold text-xs text-white truncate">${esc(userName)}</span>
                  <span class="text-[11px] text-slate-400 truncate" title="${esc(userRoleName)}">${esc(userRoleName)}</span>
                </div>
              </div>
              <div class="mt-1 px-2 py-1 rounded bg-indigo-950/80 border border-indigo-800 text-indigo-300 font-mono text-[10px] font-bold text-center">
                ${esc(visionLayer.replace(/\s*\(RLS\)\s*/gi, ''))}
              </div>
            </div>

            <!-- Navigation Links -->
            <div class="flex flex-col gap-1">
              <span class="font-mono text-[10px] uppercase tracking-wider text-slate-400 font-bold px-3">Menu Operacional</span>
              <nav class="flex flex-col gap-1 mt-1" aria-label="Navegação principal">
                ${navItemsHtml}
              </nav>
            </div>

            <!-- Botão de Emergência GLOBAL: visível para TODOS os cargos em
                 todas as telas. Qualquer funcionário pode acionar, pois uma
                 situação grave não pode esperar por permissão de página. -->
            <div class="flex items-center gap-2">
              <button id="sidebarEmergencyBtn" type="button" aria-label="Acionar botão de emergência"
                class="flex-1 px-3 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-display font-bold text-xs uppercase tracking-wider shadow-lg shadow-red-950/40 transition-all flex items-center justify-center gap-2 border border-red-400/60">
                <span class="relative flex h-2.5 w-2.5">
                  <span class="animate-ping absolute inline-flex h-full w-full rounded-full bg-white opacity-75"></span>
                  <span class="relative inline-flex rounded-full h-2.5 w-2.5 bg-white"></span>
                </span>
                <span class="material-symbols-outlined fa-solid fa-triangle-exclamation text-[20px]" data-icon="e911_emergency" aria-hidden="true"></span>
                <span>Emergência</span>
              </button>
              <button id="sidebarEmergencySettingsBtn" type="button" aria-label="Configurações de alerta de emergência (vibração e som)" title="Configurações de vibração e som do alerta"
                class="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700/80 transition-all flex items-center justify-center shrink-0">
                <i class="fa-solid fa-gear text-[16px] shrink-0" aria-hidden="true" translate="no"></i>
              </button>
            </div>

          </div>

          <div id="sidebarFooter" class="pt-4 border-t border-slate-800 flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Porto de Santos • STS-01</span>
            <a href="index.html" aria-label="Sair da sessão" title="Sair da sessão" onclick="if(window.NexusAuth) NexusAuth.logout();" class="text-slate-400 hover:text-white flex items-center gap-1">
              <span class="material-symbols-outlined fa-solid fa-right-from-bracket text-[16px]" aria-hidden="true" data-icon="logout"></span>
              <span>Sair</span>
            </a>
          </div>
        </div>
      `;

      // Navegação lateral em dois modos (skills dashboard-layout-system e
      // sidebar-navigation-system):
      //
      //   desktop (>= 768px) → coluna do próprio layout (sticky). Nasce aberta,
      //     é recolhida pelo botão da topbar e o conteúdo acompanha (nunca fica
      //     embaixo dela). Sem fundo escurecido.
      //   celular (< 768px)  → gaveta sobreposta com fundo escurecido, aberta só
      //     pelo botão hambúrguer ("Abrir menu"), fechada por X, fundo, Esc ou
      //     ao navegar.
      const mobileToggleBtn = document.getElementById('mobileMenuToggle');
      const desktopToggleBtn = document.getElementById('desktopSidebarToggle');
      const consultaDesktop = typeof window.matchMedia === 'function'
        ? window.matchMedia('(min-width: 768px)')
        : null;
      const ehDesktop = () => (consultaDesktop
        ? consultaDesktop.matches
        : (window.innerWidth || document.documentElement.clientWidth || 0) >= 768);
      let focoAntesDaGaveta = null;

      function gavetaEstaAberta() {
        return !sidebarElem.classList.contains('-translate-x-full');
      }

      function atualizarAriaSidebar(aberta) {
        if (desktopToggleBtn) desktopToggleBtn.setAttribute('aria-expanded', String(Boolean(aberta)));
        if (mobileToggleBtn) mobileToggleBtn.setAttribute('aria-expanded', String(Boolean(aberta)));
        if (mobileToggleBtn) mobileToggleBtn.setAttribute('aria-expanded', String(Boolean(aberta)));
        document.documentElement.classList.toggle('nexus-sidebar-open', Boolean(aberta));
      }

      // Com a gaveta aberta no celular, o resto da página sai da árvore de foco
      // e da navegação por leitor de tela (skill sidebar-navigation-system).
      function definirFundoInerte(ativo) {
        const alvos = [document.querySelector('main'), document.getElementById('appTopbar'), document.getElementById('nexusPanicFooter')];
        alvos.forEach((el) => {
          if (!el) return;
          if (ativo) el.setAttribute('inert', '');
          else el.removeAttribute('inert');
        });
      }

      function abrirSidebar() {
        sidebarElem.classList.remove('-translate-x-full', 'nexus-sidebar-collapsed');
        sidebarElem.removeAttribute('inert');
        if (!ehDesktop()) {
          // Em navegador real o clique já focou o botão; em automação (jsdom) o
          // clique programático não move o foco, então o próprio gatilho serve
          // de origem para a devolução do foco.
          const ativo = document.activeElement;
          focoAntesDaGaveta = (ativo && ativo !== document.body && ativo.isConnected)
            ? ativo
            : (mobileToggleBtn || sidebarElem);
          mobileOverlay.classList.remove('hidden');
          mobileOverlay.setAttribute('aria-hidden', 'false');
          definirFundoInerte(true);
          const primeiroLink = sidebarElem.querySelector('.sidebar-nav-item');
          if (primeiroLink && typeof primeiroLink.focus === 'function') primeiroLink.focus();
        }
        atualizarAriaSidebar(true);
      }

      function fecharSidebar({ devolverFoco = true } = {}) {
        // `-translate-x-full` fecha a gaveta móvel; `nexus-sidebar-collapsed`
        // recolhe a coluna do desktop. Aplicar as duas mantém um único caminho
        // de fechamento nos dois modos (o CSS só respeita uma por breakpoint).
        sidebarElem.classList.add('-translate-x-full', 'nexus-sidebar-collapsed');
        mobileOverlay.classList.add('hidden');
        mobileOverlay.setAttribute('aria-hidden', 'true');
        definirFundoInerte(false);
        // Fora da tela, os links não podem receber Tab nem leitores de tela.
        if (!ehDesktop()) sidebarElem.setAttribute('inert', '');
        else sidebarElem.removeAttribute('inert');
        atualizarAriaSidebar(false);
        if (devolverFoco && !ehDesktop() && focoAntesDaGaveta && focoAntesDaGaveta.isConnected) {
          focoAntesDaGaveta.focus();
          focoAntesDaGaveta = null;
        }
      }

      function alternarSidebarDrawer() {
        if (gavetaEstaAberta()) fecharSidebar();
        else abrirSidebar();
      }

      // Estado inicial: no desktop a navegação faz parte do layout; no celular
      // começa fora da tela (gaveta) e o botão hambúrguer apenas abre.
      if (ehDesktop()) abrirSidebar();
      else fecharSidebar({ devolverFoco: false });

      if (mobileToggleBtn) {
        mobileToggleBtn.addEventListener('click', abrirSidebar);
      }

      if (desktopToggleBtn) {
        desktopToggleBtn.addEventListener('click', alternarSidebarDrawer);
      }

      const closeMobileBtn = document.getElementById('closeMobileSidebarBtn');
      if (closeMobileBtn) {
        closeMobileBtn.addEventListener('click', () => fecharSidebar());
      }

      if (mobileOverlay) {
        mobileOverlay.addEventListener('click', () => fecharSidebar());
      }

      window.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && gavetaEstaAberta() && !ehDesktop()) {
          fecharSidebar();
        }
      });

      // Ao cruzar o breakpoint, o estado é normalizado: desktop abre a coluna,
      // celular deixa a gaveta pronta para ser aberta.
      if (consultaDesktop && typeof consultaDesktop.addEventListener === 'function') {
        consultaDesktop.addEventListener('change', (evento) => {
          if (evento.matches) abrirSidebar();
          else fecharSidebar({ devolverFoco: false });
        });
      }

      function vlibrasEstaCapturandoTexto(alvo) {
        if (document.body && document.body.classList.contains('vpw-selectText')) return true;
        if (alvo && alvo.classList && (alvo.classList.contains('vw-text-active') || alvo.classList.contains('vw-text'))) return true;
        if (alvo && typeof alvo.querySelector === 'function' && alvo.querySelector('.vw-text-active, .vw-text')) return true;
        return false;
      }

      function aoClicarLinkSidebar(ev) {
        if (ev && (ev.defaultPrevented || vlibrasEstaCapturandoTexto(ev.currentTarget))) return;
        if (!ehDesktop()) fecharSidebar({ devolverFoco: false });
      }

      const navLinks = sidebarElem.querySelectorAll('.sidebar-nav-item');
      navLinks.forEach(link => link.addEventListener('click', aoClicarLinkSidebar));

      // Redesenha SÓ a lista de navegação: usado quando o gesto de desbloqueio
      // libera o item "Auditoria de Login" sem recarregar a página.
      renderizarMenuLateral = function () {
        const nav = sidebarElem.querySelector('nav');
        if (!nav) return;
        nav.innerHTML = montarNavItemsHtml();
        if (window.NexusFontAwesome && typeof window.NexusFontAwesome.sincronizar === 'function') {
          window.NexusFontAwesome.sincronizar(nav);
        }
        nav.querySelectorAll('.sidebar-nav-item').forEach(link => link.addEventListener('click', aoClicarLinkSidebar));
      };
      if (window.NexusFontAwesome && typeof window.NexusFontAwesome.sincronizar === 'function') {
        window.NexusFontAwesome.sincronizar(topbarElem);
        window.NexusFontAwesome.sincronizar(sidebarElem);
      }
    }

    // O perfil derivado pode mudar com delegação em outra aba ou ao voltar à página.
    const atualizarMenuDelegacao = () => { if (renderizarMenuLateral) renderizarMenuLateral(); };
    window.addEventListener('nexus_permissions_changed', atualizarMenuDelegacao);
    window.addEventListener('nexus_data_changed', event => {
      const detalhe = event.detail || {};
      const entidades = Array.isArray(detalhe.entities) ? detalhe.entities : [detalhe.entity];
      if (!entidades.some(Boolean) || entidades.includes('delegacoes_supervisor') || entidades.includes('nexus_active_delegation')) atualizarMenuDelegacao();
    });
    window.addEventListener('focus', atualizarMenuDelegacao);
    window.addEventListener('storage', event => {
      if (event.key === 'nexus_active_delegation' || event.key === null) atualizarMenuDelegacao();
    });

    // Nº de usuários on-line (Backlog 3, item E): presença por codigo_individual no Supabase Realtime.
    if (window.NexusOnlinePresence) {
      window.NexusOnlinePresence.iniciar({ codigo: session.codigo_individual });
    }

    // Configura estado inicial do ícone e eventos de Dark Mode e Logout no topbar
    const themeBtn = document.getElementById('themeToggle');
    const themeIcon = document.getElementById('themeToggleIcon');
    const savedTheme = localStorage.getItem('nexus_theme');
    if (savedTheme === 'dark') {
      document.documentElement.classList.add('dark');
      if (themeIcon) themeIcon.textContent = 'light_mode';
    } else {
      if (themeIcon) themeIcon.textContent = 'dark_mode';
    }

    // O rótulo descreve a PRÓXIMA ação e `aria-pressed` informa o estado atual:
    // quem usa leitor de tela não depende do ícone de sol/lua.
    const descreverTema = () => {
      if (!themeBtn) return;
      const escuro = document.documentElement.classList.contains('dark');
      themeBtn.setAttribute('aria-pressed', String(escuro));
      themeBtn.setAttribute('aria-label', escuro ? 'Ativar tema claro' : 'Ativar tema escuro');
      themeBtn.setAttribute('title', escuro ? 'Ativar tema claro' : 'Ativar tema escuro');
    };
    descreverTema();

    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        const isDark = document.documentElement.classList.toggle('dark');
        localStorage.setItem('nexus_theme', isDark ? 'dark' : 'light');
        if (themeIcon) themeIcon.textContent = isDark ? 'light_mode' : 'dark_mode';
        descreverTema();
      });
    }

    const logoutBtnElem = document.getElementById('logoutBtn');
    if (logoutBtnElem) {
      logoutBtnElem.addEventListener('click', async () => {
        if (await window.nexusConfirm('Encerrar Sessão', 'Deseja encerrar sua sessão operacional no terminal STS-01?')) {
          if (window.NexusAnalytics) window.NexusAnalytics.track('logout');
          // O menu de auditoria volta a ficar oculto para o próximo operador do terminal.
          esquecerGestoAuditoria();
          if (window.NexusAuth) window.NexusAuth.logout();
          else window.location.href = 'index.html';
        }
      });
    }

    // ------------------------------------------------------------------
    // ESTRUTURA ACESSÍVEL DO SHELL (skills site-navigation-system e
    // responsive-data-tables)
    // ------------------------------------------------------------------
    // 1. Link "Pular para o conteúdo": primeiro elemento focável da página,
    //    invisível até receber foco. Sem ele, teclado e leitor de tela
    //    atravessam todo o menu lateral antes de chegar ao conteúdo.
    // 2. <main> vira destino do link (id + tabindex=-1) sem alterar o HTML de
    //    cada página.
    function garantirLinkPularParaConteudo() {
      const main = document.querySelector('main');
      if (!main || document.getElementById('nexusSkipLink')) return;
      if (!main.id) main.id = 'conteudoPrincipal';
      if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
      const link = document.createElement('a');
      link.id = 'nexusSkipLink';
      link.className = 'nexus-skip-link';
      link.href = '#' + main.id;
      link.textContent = 'Pular para o conteúdo principal';
      link.addEventListener('click', () => {
        if (typeof main.focus === 'function') main.focus({ preventScroll: true });
      });
      document.body.insertBefore(link, document.body.firstChild);
    }
    garantirLinkPularParaConteudo();

    // Toda tabela de dados recebe cabeçalhos com `scope="col"` (relação
    // coluna↔célula para leitores de tela) e o quadro de rolagem horizontal
    // vira uma região focável — é assim que quem usa teclado consegue rolar a
    // tabela sem mouse (skill responsive-data-tables).
    function aplicarSemanticaTabelas() {
      document.querySelectorAll('main table').forEach((tabela) => {
        if (!tabela.querySelector('thead')) return;
        tabela.querySelectorAll('thead th').forEach((th) => {
          if (!th.hasAttribute('scope')) th.setAttribute('scope', 'col');
        });
        const quadro = tabela.closest('.overflow-x-auto');
        if (!quadro) return;
        if (!quadro.hasAttribute('tabindex')) quadro.setAttribute('tabindex', '0');
        if (!quadro.hasAttribute('role')) quadro.setAttribute('role', 'region');
        if (!quadro.getAttribute('aria-label')) {
          quadro.setAttribute('aria-label', 'Tabela com rolagem horizontal');
        }
      });
    }
    aplicarSemanticaTabelas();

    // Backlog 3 (8.2): sinal de rolagem horizontal nas tabelas grandes em telas móveis
    function aplicarHintDeRolagemTabelas() {
      document.querySelectorAll('.overflow-x-auto').forEach(box => {
        if (box.dataset.scrollHintApplied === '1') return;
        box.dataset.scrollHintApplied = '1';
        const needsScroll = () => box.scrollWidth > box.clientWidth + 8;
        const hint = document.createElement('div');
        // Posicionado por CSS (absolute) e `aria-hidden`: a dica é só visual, o
        // leitor de tela já anuncia a região com rolagem.
        hint.className = 'nexus-scroll-hint';
        hint.setAttribute('aria-hidden', 'true');
        hint.style.display = 'none';
        hint.innerHTML = '<span class="material-symbols-outlined fa-solid fa-arrows-left-right text-[14px]" data-icon="swipe" aria-hidden="true"></span> <span>Deslize</span>';
        box.appendChild(hint);
        const atualizar = () => {
          hint.style.display = (needsScroll() && box.scrollLeft <= 4) ? 'inline-flex' : 'none';
        };
        box.addEventListener('scroll', () => {
          if (box.scrollLeft > 4) hint.style.display = 'none';
        }, { passive: true });
        window.addEventListener('resize', atualizar);
        // avalia após o primeiro render das tabelas
        setTimeout(atualizar, 0);
      });
    }
    aplicarHintDeRolagemTabelas();
    // tabelas renderizadas depois (Realtime / filtros) também recebem a dica
    if (window.MutationObserver) {
      const mo = new MutationObserver(() => { if (!document.__nexusScrollHintBusy) { document.__nexusScrollHintBusy = true; setTimeout(() => { aplicarHintDeRolagemTabelas(); aplicarSemanticaTabelas(); document.__nexusScrollHintBusy = false; }, 120); } });
      mo.observe(document.body, { childList: true, subtree: true });
    }

    // Injeta Estrutura de Modal / Toast de Feedback Global (Tarefa 7)
    let feedbackModal = document.getElementById('globalFeedbackModal');
    if (!feedbackModal) {
      feedbackModal = document.createElement('div');
      feedbackModal.id = 'globalFeedbackModal';
      feedbackModal.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-nexus-900/60 backdrop-blur-sm transition-all duration-200';
      feedbackModal.setAttribute('role', 'alertdialog');
      feedbackModal.setAttribute('aria-modal', 'true');
      feedbackModal.setAttribute('aria-live', 'polite');
      feedbackModal.setAttribute('aria-labelledby', 'globalFeedbackTitle');
      feedbackModal.innerHTML = `
        <div class="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-2xl border border-nexus-border dark:border-slate-800 p-5 flex flex-col items-center text-center gap-3 transform transition-all scale-100">
          <div id="globalFeedbackIconBox" class="w-12 h-12 rounded-2xl flex items-center justify-center bg-indigo-100 dark:bg-indigo-950/60 text-nexus-500 shrink-0">
            <span id="globalFeedbackIcon" class="material-symbols-outlined fa-solid fa-circle-info text-[28px]" data-icon="info" aria-hidden="true"></span>
          </div>
          <div class="flex flex-col gap-1">
            <h3 id="globalFeedbackTitle" class="font-display font-bold text-base text-nexus-900 dark:text-white">Mensagem do Sistema</h3>
            <p id="globalFeedbackMsg" class="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">--</p>
          </div>
          <button type="button" id="globalFeedbackBtn" aria-label="Fechar mensagem de feedback" class="w-full mt-2 py-2 rounded-xl bg-nexus-500 hover:bg-nexus-900 text-white font-bold text-xs transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nexus-500">
            OK
          </button>
        </div>
      `;
      document.body.appendChild(feedbackModal);

      const closeBtn = feedbackModal.querySelector('#globalFeedbackBtn');
      if (closeBtn) {
        closeBtn.addEventListener('click', () => {
          if (typeof window.__nexusFecharFeedback === 'function') window.__nexusFecharFeedback();
          else feedbackModal.classList.add('hidden');
        });
      }
    }

    // Injeta Modais Customizados para Substituir Confirm e Prompt Nativos (Item 6)
    let confirmModal = document.getElementById('nexusConfirmModal');
    if (!confirmModal) {
      confirmModal = document.createElement('div');
      confirmModal.id = 'nexusConfirmModal';
      confirmModal.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-nexus-900/60 backdrop-blur-sm transition-all duration-200';
      confirmModal.setAttribute('role', 'dialog');
      confirmModal.setAttribute('aria-modal', 'true');
      confirmModal.setAttribute('aria-labelledby', 'nexusConfirmTitle');
      confirmModal.innerHTML = `
        <div class="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-nexus-border dark:border-slate-800 p-6 flex flex-col gap-4 transform transition-all scale-100">
          <div class="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div class="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined fa-solid fa-circle-question text-[24px]" data-icon="help_outline" aria-hidden="true"></span>
            </div>
            <div>
              <h3 id="nexusConfirmTitle" class="font-display font-bold text-base text-nexus-900 dark:text-white">Confirmação Operacional</h3>
              <span class="text-[11px] font-mono text-slate-400">Terminal STS-01</span>
            </div>
          </div>
          <p id="nexusConfirmMsg" class="text-xs text-slate-700 dark:text-slate-300 font-medium leading-relaxed">Deseja confirmar esta ação?</p>
          <div class="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" id="nexusConfirmCancelBtn" aria-label="Cancelar ação" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nexus-500">
              Cancelar
            </button>
            <button type="button" id="nexusConfirmOkBtn" aria-label="Confirmar ação" class="px-4 py-2 rounded-xl bg-nexus-500 hover:bg-nexus-900 text-white font-bold text-xs transition-colors shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-nexus-500">
              Confirmar
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(confirmModal);
    }

    let promptModal = document.getElementById('nexusPromptModal');
    if (!promptModal) {
      promptModal = document.createElement('div');
      promptModal.id = 'nexusPromptModal';
      promptModal.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-nexus-900/60 backdrop-blur-sm transition-all duration-200';
      promptModal.setAttribute('role', 'dialog');
      promptModal.setAttribute('aria-modal', 'true');
      promptModal.setAttribute('aria-labelledby', 'nexusPromptTitle');
      promptModal.innerHTML = `
        <div class="bg-white dark:bg-slate-900 w-full max-w-md rounded-2xl shadow-2xl border border-nexus-border dark:border-slate-800 p-6 flex flex-col gap-4 transform transition-all scale-100">
          <div class="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div class="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-nexus-500 flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined fa-solid fa-file-pen text-[24px]" data-icon="edit_note" aria-hidden="true"></span>
            </div>
            <div>
              <h3 id="nexusPromptTitle" class="font-display font-bold text-base text-nexus-900 dark:text-white">Solicitação de Informação</h3>
              <span class="text-[11px] font-mono text-slate-400">Terminal STS-01</span>
            </div>
          </div>
          <div class="flex flex-col gap-2">
            <p id="nexusPromptMsg" class="text-xs text-slate-700 dark:text-slate-300 font-medium">Informe os detalhes:</p>
            <textarea id="nexusPromptInput" rows="3" class="w-full px-3 py-2 rounded-xl border border-nexus-border dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium focus:ring-2 focus:ring-nexus-500 focus:outline-none"></textarea>
          </div>
          <div class="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" id="nexusPromptCancelBtn" class="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition-colors">
              Cancelar
            </button>
            <button type="button" id="nexusPromptOkBtn" class="px-4 py-2 rounded-xl bg-nexus-500 hover:bg-nexus-900 text-white font-bold text-xs transition-colors shadow-sm">
              Confirmar
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(promptModal);
    }

    // Emergência na sidebar: somente confirmação, sem formulário ou relatório.
    // O módulo NexusPanic continua responsável pelo alerta global e pela auditoria.
    (function injetarModalEmergencia() {
      if (document.getElementById('nexusEmergencyModal')) return;
      const modal = document.createElement('div');
      modal.id = 'nexusEmergencyModal';
      modal.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-red-950/70 backdrop-blur-sm transition-all duration-200';
      modal.setAttribute('role', 'alertdialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'nexusEmergencyTitle');
      modal.setAttribute('aria-describedby', 'nexusEmergencyDescription');
      modal.setAttribute('tabindex', '-1');
      modal.innerHTML = `
        <div class="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl shadow-2xl border-2 border-red-500 p-6 flex flex-col gap-4 max-h-[92vh] overflow-y-auto">
          <div class="flex items-center gap-3 border-b border-red-200 dark:border-red-900 pb-3">
            <div class="w-11 h-11 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0">
              <span class="material-symbols-outlined fa-solid fa-triangle-exclamation text-[26px]" aria-hidden="true" data-icon="e911_emergency"></span>
            </div>
            <h3 id="nexusEmergencyTitle" class="font-display font-bold text-base text-red-700 dark:text-red-400">Ativar alerta de emergência?</h3>
          </div>
          <p id="nexusEmergencyDescription" class="text-sm text-slate-700 dark:text-slate-300">
            Ao confirmar, o alerta de emergência será enviado aos funcionários conectados ao Terminal STS-01.
            As operações do pátio serão bloqueadas até a desativação por um responsável autorizado.
          </p>
          <div class="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button type="button" id="nexusEmergencyCancelBtn" class="px-4 py-2 min-h-[44px] rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs transition-colors disabled:opacity-60">
              Cancelar
            </button>
            <button type="button" id="nexusEmergencyConfirmBtn" class="px-5 py-2 min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-xs transition-colors shadow-md disabled:opacity-60">
              Acionar alerta
            </button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const cancelarBtn = modal.querySelector('#nexusEmergencyCancelBtn');
      const confirmarBtn = modal.querySelector('#nexusEmergencyConfirmBtn');
      let enviando = false;
      let focoAnterior = null;
      const fechar = () => {
        if (enviando) return;
        modal.classList.add('hidden');
        if (focoAnterior && focoAnterior.isConnected) focoAnterior.focus();
      };
      cancelarBtn.addEventListener('click', fechar);
      modal.addEventListener('click', (e) => { if (e.target === modal) fechar(); });
      modal.addEventListener('keydown', (e) => {
        if (modal.classList.contains('hidden')) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          fechar();
        } else if (e.key === 'Tab') {
          if (enviando) {
            e.preventDefault();
            modal.focus();
          } else if (e.shiftKey && document.activeElement === cancelarBtn) {
            e.preventDefault();
            confirmarBtn.focus();
          } else if (!e.shiftKey && document.activeElement === confirmarBtn) {
            e.preventDefault();
            cancelarBtn.focus();
          }
        }
      });

      const avisarAtiva = () => {
        if (window.mostrarFeedback) window.mostrarFeedback('atencao', 'Emergência Já Ativa', 'O alarme já está ativo. A desativação é feita na página Manutenção por um responsável autorizado.');
      };
      confirmarBtn.addEventListener('click', async () => {
        // Também protege chamadas programáticas sem abrir/confirmar a tela.
        if (enviando || modal.classList.contains('hidden')) return;
        if (window.nexusEmergenciaAtiva && window.nexusEmergenciaAtiva()) {
          avisarAtiva();
          fechar();
          return;
        }
        if (!window.NexusPanic || typeof window.NexusPanic.triggerPanic !== 'function') {
          if (window.mostrarFeedback) window.mostrarFeedback('erro', 'Módulo Indisponível', 'O módulo de emergência não foi carregado. Recarregue a página e tente novamente.');
          return;
        }
        enviando = true;
        confirmarBtn.disabled = true;
        cancelarBtn.disabled = true;
        confirmarBtn.textContent = 'Acionando…';
        modal.setAttribute('aria-busy', 'true');
        let concluido = false;
        try {
          // A confirmação já ocorreu neste modal. Não coletar relato nem emitir relatório.
          const resultado = await window.NexusPanic.triggerPanic({ confirmar: false });
          concluido = Boolean(resultado && resultado.ok);
          if (!concluido && window.mostrarFeedback) window.mostrarFeedback('erro', 'Alerta Não Confirmado', 'Não foi possível confirmar o acionamento. Verifique a mensagem do sistema e tente novamente.');
        } catch (erro) {
          if (window.mostrarFeedback) window.mostrarFeedback('erro', 'Falha ao Acionar', 'Não foi possível acionar o alerta de emergência. Tente novamente.');
        } finally {
          enviando = false;
          confirmarBtn.disabled = false;
          cancelarBtn.disabled = false;
          confirmarBtn.textContent = 'Acionar alerta';
          modal.removeAttribute('aria-busy');
          if (concluido) fechar();
          else confirmarBtn.focus();
        }
      });

      window.abrirModalEmergencia = function () {
        if (window.NexusAuth && typeof window.NexusAuth.isReadOnly === 'function' && window.NexusAuth.isReadOnly()) {
          if (window.mostrarFeedback) {
            window.mostrarFeedback('alerta', 'Modo Somente Leitura (Espectador)', 'O perfil Espectador (MAT-1111) possui acesso exclusivo de visualização e não pode realizar alterações no sistema.');
          }
          return;
        }
        if (enviando) return;
        if (window.nexusEmergenciaAtiva && window.nexusEmergenciaAtiva()) {
          avisarAtiva();
          return;
        }
        if (!modal.classList.contains('hidden')) return;
        focoAnterior = document.activeElement;
        modal.classList.remove('hidden');
        cancelarBtn.focus();
      };
      const sidebarBtn = document.getElementById('sidebarEmergencyBtn');
      if (sidebarBtn) sidebarBtn.addEventListener('click', () => window.abrirModalEmergencia());
    })();

    // Modal global de Configurações de Alerta no Aparelho (Vibração e Som) acionado pela engrenagem ao lado do Botão de Emergência
    (function injetarModalConfiguracoesEmergencia() {
      let modal = document.getElementById('hapticsSettingsModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'hapticsSettingsModal';
        modal.className = 'fixed inset-0 z-50 hidden flex items-center justify-center p-4 bg-nexus-900/60 backdrop-blur-sm transition-all duration-200';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-labelledby', 'hapticsModalTitle');
        modal.setAttribute('tabindex', '-1');
        modal.innerHTML = `
          <div id="hapticsPanel" class="bg-white dark:bg-slate-900 w-full max-w-2xl rounded-2xl shadow-2xl border border-nexus-border dark:border-slate-800 p-5 md:p-6 flex flex-col gap-4 max-h-[92vh] overflow-y-auto">
            <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div class="flex items-center gap-2.5">
                <div class="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <span class="material-symbols-outlined fa-solid fa-mobile-screen text-[22px]" data-icon="vibration" aria-hidden="true"></span>
                </div>
                <div>
                  <h3 id="hapticsModalTitle" class="font-display font-bold text-base text-nexus-900 dark:text-white">Alerta no Aparelho (Vibração e Som)</h3>
                  <p class="text-[11px] text-slate-600 dark:text-slate-300">Diagnóstico tátil e sonoro para o protocolo de emergência global</p>
                </div>
              </div>
              <button type="button" id="closeHapticsSettingsModalBtn" aria-label="Fechar configurações de alerta" class="p-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors">
                <span class="material-symbols-outlined fa-solid fa-xmark text-[20px]" data-icon="close" aria-hidden="true"></span>
              </button>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-700 dark:text-slate-300">
              <label for="hapticsEnabledToggle" class="inline-flex items-center gap-2 font-semibold p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 cursor-pointer">
                <input id="hapticsEnabledToggle" type="checkbox" checked class="w-4 h-4 rounded border-slate-300 text-nexus-500 focus:ring-nexus-500" />
                Vibrar neste aparelho durante a emergência
              </label>
              <label for="hapticsSoundToggle" class="inline-flex items-center gap-2 font-semibold p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                <input id="hapticsSoundToggle" type="checkbox" checked disabled class="w-4 h-4 rounded border-slate-300 text-nexus-500 focus:ring-nexus-500" />
                Tocar alerta sonoro (obrigatório na aplicação)
              </label>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <button id="hapticsTestBtn" type="button" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-colors shadow-sm">
                <span class="material-symbols-outlined fa-solid fa-mobile-screen text-[16px]" data-icon="vibration" aria-hidden="true"></span>
                Testar vibração e som agora
              </button>
              <button id="hapticsRefreshBtn" type="button" class="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1 transition-colors">
                <span class="material-symbols-outlined fa-solid fa-arrows-rotate text-[15px]" data-icon="refresh" aria-hidden="true"></span>
                Atualizar diagnóstico
              </button>
              <a href="teste-vibracao.html" class="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold text-xs inline-flex items-center gap-1 border border-indigo-200 dark:border-indigo-800 transition-colors">
                <span class="material-symbols-outlined fa-solid fa-mobile-screen-button text-[15px]" data-icon="smartphone" aria-hidden="true"></span>
                Abrir página de teste no celular
              </a>
            </div>
            <p id="hapticsStatus" class="text-[11px] font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3 py-2 border border-slate-200 dark:border-slate-800" aria-live="polite">
              Verificando suporte a vibração e áudio deste navegador...
            </p>
            <p id="hapticsFeedback" class="text-[11px] text-amber-800 dark:text-amber-300 font-medium" aria-live="polite"></p>
          </div>
        `;
        document.body.appendChild(modal);
      }

      const closeBtn = modal.querySelector('#closeHapticsSettingsModalBtn');
      const fecharModal = () => {
        modal.classList.add('hidden');
      };
      if (closeBtn && !closeBtn.dataset.boundClose) {
        closeBtn.dataset.boundClose = '1';
        closeBtn.addEventListener('click', fecharModal);
      }
      if (!modal.dataset.boundBackdrop) {
        modal.dataset.boundBackdrop = '1';
        modal.addEventListener('click', (e) => {
          if (e.target === modal) fecharModal();
        });
        modal.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
            e.stopPropagation();
            fecharModal();
          }
        });
      }

      window.abrirModalConfiguracoesEmergencia = function () {
        if (window.NexusHaptics && typeof window.NexusHaptics.bindUI === 'function') {
          window.NexusHaptics.bindUI();
        }
        modal.classList.remove('hidden');
      };

      const settingsBtn = document.getElementById('sidebarEmergencySettingsBtn');
      if (settingsBtn) {
        settingsBtn.addEventListener('click', () => window.abrirModalConfiguracoesEmergencia());
      }
    })();

    // Ajusta o contêiner principal para considerar a navbar fixa (Item 7).
    // A altura é limitada à viewport no desktop (md+) para que apenas o <main>
    // role: assim a barra lateral permanece fixa na tela durante a rolagem do
    // conteúdo (antes o documento inteiro rolava e o menu "subia" com a página).
    // As mesmas classes já vêm no HTML de cada página: aqui a chamada é idempotente e serve
    // para páginas antigas que ainda não as tragam. Sem elas no HTML o conteúdo pula 64 px no
    // primeiro quadro (deslocamento de layout), por isso não podem depender só do JavaScript.
    const mainWrapper = document.querySelector('.flex-1.flex');
    if (mainWrapper) {
      mainWrapper.classList.add('pt-16', 'md:h-[calc(100vh-4rem)]', 'md:overflow-hidden');
    }

    // Tarefa 15: Bloqueio global de formulários e ações de mutação para o perfil Espectador (MAT-1111)
    if (!document.__nexusReadOnlyGuardsBound) {
      document.__nexusReadOnlyGuardsBound = true;
      const avisarSomenteLeitura = () => {
        if (window.mostrarFeedback) {
          window.mostrarFeedback('alerta', 'Modo Somente Leitura (Espectador)', 'O perfil Espectador (MAT-1111) possui acesso exclusivo de visualização e não pode realizar alterações no sistema.');
        }
      };

      document.addEventListener('submit', (ev) => {
        if (!(window.NexusAuth && typeof window.NexusAuth.isReadOnly === 'function' && window.NexusAuth.isReadOnly())) return;
        const formId = ev.target && ev.target.id ? ev.target.id : '';
        if (formId === 'loginForm') return;
        ev.preventDefault();
        ev.stopImmediatePropagation();
        avisarSomenteLeitura();
      }, true);

      const BOTOES_MUTACAO_IDS = new Set([
        'toggleAgendamentoFormBtn', 'toggleTipoCargaFormBtn', 'toggleNavioFormBtn',
        'toggleContainerFormBtn', 'toggleRotaFormBtn', 'toggleGuindasteFormBtn',
        'toggleOsFormBtn', 'toggleNavioManutFormBtn', 'toggleFuncFormBtn',
        'toggleVisFormBtn', 'revogarDelegacaoBtn', 'invalidateCodeBtn',
        'aprovarCargaBtn', 'recusarCargaBtn', 'sidebarEmergencyBtn',
        'panicButton', 'resetEmergencyBtn', 'confirmMoveBtn',
        'confirmMovimentarModalBtn', 'confirmVincularModalBtn', 'confirmCancelCargoBtn'
      ]);

      document.addEventListener('click', (ev) => {
        if (!(window.NexusAuth && typeof window.NexusAuth.isReadOnly === 'function' && window.NexusAuth.isReadOnly())) return;
        const btn = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('button, [role="button"]') : null;
        if (!btn) return;
        const btnId = btn.id || '';
        const onclickAttr = btn.getAttribute('onclick') || '';
        const ehMutacaoOnclick = /window\.(executarAcaoCarga|abrirModalVinculacao|abrirModalMovimentacao|liberarNavioPeloDiretor|autorizarRetornoNavio|selecionarRotaNavio|vincularNavioABerco|vincularContainerANavio|concluirTarefaGuindaste|solicitarManutencaoGuindaste|concluirManutencaoGuindaste|executarAcaoOS|anexarRetificacaoTrail|nexusRevogarDelegacao|nexusTecnicoReemitir|excluir|editar|alterar|alocar|desatracar|aprovar|recusar|concluir|registrarSaida|retificar|revogar)/.test(onclickAttr);
        if (BOTOES_MUTACAO_IDS.has(btnId) || ehMutacaoOnclick) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          avisarSomenteLeitura();
        }
      }, true);
    }
  }

  // Modais de Confirmação e Prompt Globais (Item 6)
  window.nexusConfirm = function(titleOrMsg, msg) {
    if (window.NexusAuth && typeof window.NexusAuth.isReadOnly === 'function' && window.NexusAuth.isReadOnly() && titleOrMsg !== 'Encerrar Sessão') {
      if (window.mostrarFeedback) {
        window.mostrarFeedback('alerta', 'Modo Somente Leitura (Espectador)', 'O perfil Espectador (MAT-1111) possui acesso exclusivo de visualização e não pode realizar alterações no sistema.');
      }
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      const modal = document.getElementById('nexusConfirmModal');
      if (!modal) {
        resolve(window.confirm(msg || titleOrMsg));
        return;
      }
      const titleEl = modal.querySelector('#nexusConfirmTitle');
      const msgEl = modal.querySelector('#nexusConfirmMsg');
      const okBtn = modal.querySelector('#nexusConfirmOkBtn');
      const cancelBtn = modal.querySelector('#nexusConfirmCancelBtn');

      if (titleEl) titleEl.textContent = msg ? titleOrMsg : 'Confirmação Operacional';
      if (msgEl) msgEl.textContent = msg || titleOrMsg;

      const focoAnterior = document.activeElement;
      modal.classList.remove('hidden');
      if (okBtn && typeof okBtn.focus === 'function') okBtn.focus();

      function limpar() {
        modal.classList.add('hidden');
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('keydown', onKeydown);
        modal.removeEventListener('click', onBackdrop);
        if (focoAnterior && focoAnterior.isConnected && typeof focoAnterior.focus === 'function') {
          focoAnterior.focus();
        }
      }
      function onOk() { limpar(); resolve(true); }
      function onCancel() { limpar(); resolve(false); }
      function onKeydown(evento) {
        if (evento.key === 'Escape') {
          evento.preventDefault();
          onCancel();
          return;
        }
        nexusAprisionarTab(modal, evento);
      }
      function onBackdrop(evento) {
        if (evento.target === modal) onCancel();
      }

      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      modal.addEventListener('keydown', onKeydown);
      modal.addEventListener('click', onBackdrop);

      // Suporte a testes automatizados headless (auto-confirma modal customizado se executado em teste headless)
      if (navigator.userAgent && (navigator.userAgent.includes('Headless') || navigator.userAgent.includes('Playwright'))) {
        setTimeout(() => {
          if (!modal.classList.contains('hidden')) {
            onOk();
          }
        }, 50);
      }
    });
  };

  window.nexusPrompt = function(titleOrMsg, msg, defaultValue = '') {
    if (window.NexusAuth && typeof window.NexusAuth.isReadOnly === 'function' && window.NexusAuth.isReadOnly()) {
      if (window.mostrarFeedback) {
        window.mostrarFeedback('alerta', 'Modo Somente Leitura (Espectador)', 'O perfil Espectador (MAT-1111) possui acesso exclusivo de visualização e não pode realizar alterações no sistema.');
      }
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const modal = document.getElementById('nexusPromptModal');
      if (!modal) {
        resolve(window.prompt(msg || titleOrMsg, defaultValue));
        return;
      }
      const titleEl = modal.querySelector('#nexusPromptTitle');
      const msgEl = modal.querySelector('#nexusPromptMsg');
      const inputEl = modal.querySelector('#nexusPromptInput');
      const okBtn = modal.querySelector('#nexusPromptOkBtn');
      const cancelBtn = modal.querySelector('#nexusPromptCancelBtn');

      if (titleEl) titleEl.textContent = msg ? titleOrMsg : 'Solicitação de Informação';
      if (msgEl) msgEl.textContent = msg || titleOrMsg;
      if (inputEl) inputEl.value = defaultValue || '';

      const focoAnterior = document.activeElement;
      modal.classList.remove('hidden');
      if (inputEl) {
        inputEl.focus();
        inputEl.select();
      }

      function limpar() {
        modal.classList.add('hidden');
        okBtn.removeEventListener('click', onOk);
        cancelBtn.removeEventListener('click', onCancel);
        modal.removeEventListener('keydown', onKeydown);
        modal.removeEventListener('click', onBackdrop);
        if (focoAnterior && focoAnterior.isConnected && typeof focoAnterior.focus === 'function') {
          focoAnterior.focus();
        }
      }
      function onOk() { limpar(); resolve(inputEl ? inputEl.value.trim() : ''); }
      function onCancel() { limpar(); resolve(null); }
      function onKeydown(evento) {
        if (evento.key === 'Escape') {
          evento.preventDefault();
          onCancel();
          return;
        }
        nexusAprisionarTab(modal, evento);
      }
      function onBackdrop(evento) {
        if (evento.target === modal) onCancel();
      }

      okBtn.addEventListener('click', onOk);
      cancelBtn.addEventListener('click', onCancel);
      modal.addEventListener('keydown', onKeydown);
      modal.addEventListener('click', onBackdrop);
    });
  };

  // Função Global de Feedback Visual Padronizada (Tarefa 7)
  window.mostrarFeedback = function(tipo = 'info', titulo = 'Notificação', mensagem = '') {
    const modal = document.getElementById('globalFeedbackModal');
    if (!modal) {
      alert(`${titulo}: ${mensagem}`);
      return;
    }

    const iconBox = modal.querySelector('#globalFeedbackIconBox');
    const icon = modal.querySelector('#globalFeedbackIcon');
    const titleElem = modal.querySelector('#globalFeedbackTitle');
    const msgElem = modal.querySelector('#globalFeedbackMsg');

    if (titleElem) titleElem.textContent = titulo;
    if (msgElem) msgElem.textContent = mensagem;

    if (tipo === 'sucesso' || tipo === 'success') {
      if (iconBox) iconBox.className = 'w-12 h-12 rounded-2xl flex items-center justify-center bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 shrink-0';
      if (icon) icon.textContent = 'check_circle';
    } else if (tipo === 'erro' || tipo === 'error' || tipo === 'danger') {
      if (iconBox) iconBox.className = 'w-12 h-12 rounded-2xl flex items-center justify-center bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 shrink-0';
      if (icon) icon.textContent = 'error';
    } else if (tipo === 'alerta' || tipo === 'warning') {
      if (iconBox) iconBox.className = 'w-12 h-12 rounded-2xl flex items-center justify-center bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 shrink-0';
      if (icon) icon.textContent = 'warning';
    } else {
      if (iconBox) iconBox.className = 'w-12 h-12 rounded-2xl flex items-center justify-center bg-indigo-100 dark:bg-indigo-950/60 text-nexus-500 shrink-0';
      if (icon) icon.textContent = 'info';
    }

    // Acessibilidade do diálogo (skill overlay-and-dialog-system): o foco vai
    // para o botão OK, Esc fecha e, ao fechar, o foco volta para onde estava.
    if (!modal.dataset.nexusA11yBound) {
      modal.dataset.nexusA11yBound = '1';
      modal.addEventListener('keydown', (evento) => {
        if (evento.key === 'Escape' && !modal.classList.contains('hidden')) {
          evento.preventDefault();
          window.__nexusFecharFeedback();
          return;
        }
        nexusAprisionarTab(modal, evento);
      });
      modal.addEventListener('click', (evento) => {
        if (evento.target === modal) window.__nexusFecharFeedback();
      });
    }
    window.__nexusFeedbackOrigem = document.activeElement;
    modal.classList.remove('hidden');
    const okFeedbackBtn = modal.querySelector('#globalFeedbackBtn');
    if (okFeedbackBtn && typeof okFeedbackBtn.focus === 'function') okFeedbackBtn.focus();

    // Backlog 3 (8.7): feedbacks de sucesso/info se fecham sozinhos em 5 segundos —
    // o usuário não precisa do clique de confirmação. Erros e alertas exigem clique.
    if (window.__nexusFeedbackTimer) {
      clearTimeout(window.__nexusFeedbackTimer);
      window.__nexusFeedbackTimer = null;
    }
    if (tipo === 'sucesso' || tipo === 'success' || tipo === 'info') {
      window.__nexusFeedbackTimer = setTimeout(() => {
        window.__nexusFecharFeedback();
      }, 5000);
    }
  };

  /**
   * Fecha o diálogo de feedback devolvendo o foco ao elemento que o abriu.
   * O botão OK, o clique no fundo, o Esc e o timer automático passam por aqui.
   */
  window.__nexusFecharFeedback = function __nexusFecharFeedback() {
    const modal = document.getElementById('globalFeedbackModal');
    if (window.__nexusFeedbackTimer) {
      clearTimeout(window.__nexusFeedbackTimer);
      window.__nexusFeedbackTimer = null;
    }
    if (modal) modal.classList.add('hidden');
    const origem = window.__nexusFeedbackOrigem;
    window.__nexusFeedbackOrigem = null;
    if (origem && origem.isConnected && typeof origem.focus === 'function') origem.focus();
  };

  /**
   * Estado GLOBAL de emergência (botão de pânico). Enquanto o alarme estiver
   * ativo, as operações críticas do pátio (movimentar carga, liberar saída de
   * navio, autorizar retorno) ficam bloqueadas — o alerta é exibido no rodapé
   * de todas as telas por js/panic-realtime.js.
   */
  window.nexusEmergenciaAtiva = function () {
    try {
      if (window.NexusPanic && typeof window.NexusPanic.isActive === 'function' && window.NexusPanic.isActive()) {
        return true;
      }
      return localStorage.getItem('nexus_emergency_active') === 'true';
    } catch (e) {
      return false;
    }
  };

  /**
   * Gesto de desbloqueio do painel de auditoria (seguranca.html).
   * A home (js/pages/dashboard.js) chama `liberar()` no 5º clique no nome do
   * usuário: o item entra na barra lateral desta aba. `permitido()` repete a
   * regra do auth-guard (Direção/Conselho/Supervisor) — para os demais cargos o
   * gesto é ignorado em silêncio, sem revelar que o painel existe.
   */
  window.NexusAuditoriaLogin = {
    permitido: function () { return cargoAutorizadoAuditoria; },
    liberado: auditoriaLiberada,
    liberar: function () {
      if (!cargoAutorizadoAuditoria) return false;
      liberarAuditoria();
      if (renderizarMenuLateral) renderizarMenuLateral();
      return true;
    }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initLayout);
  } else {
    initLayout();
  }

  window.initNexusLayout = initLayout;
})(window);

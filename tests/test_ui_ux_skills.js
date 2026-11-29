#!/usr/bin/env node
/**
 * TESTE — REVISÃO DE UI/UX COM AS SKILLS COASTAI
 * ---------------------------------------------------------------------------
 * As correções aplicadas a partir das skills de design/desenvolvimento do
 * pacote `coastdigitalgroup/coastai-skills` são verificáveis: este teste lê a
 * folha de estilo escrita à mão, o CSS compilado e o comportamento real do
 * layout em jsdom. Cobre:
 *
 *   1. Foco visível: anel de 3 px com contraste nos dois temas e fallback
 *      para forced-colors (focus-indicator-design-system).
 *   2. Shell: sidebar participa do layout no desktop (não cobre o conteúdo),
 *      gaveta com fundo escuro só no celular e coluna recolhível
 *      (dashboard-layout-system / sidebar-navigation-system).
 *   3. Navegação: link "Pular para o conteúdo", <nav> rotulado e
 *      aria-current="page" na página atual (site-navigation-system).
 *   4. Tabelas: scope="col", quadro de rolagem focável e cabeçalhos com
 *      contraste próprio (data-table-ui-system / responsive-data-tables).
 *   5. Estados vazios e ações compactas (empty-state-system, tabela de cargas).
 *   6. Formulário de login e diálogo de reemissão (form-design-system,
 *      overlay-and-dialog-system).
 *   7. Doca de agentes IA fora do caminho dos controles
 *      (sticky-and-floating-ui).
 *
 * Uso: node tests/test_ui_ux_skills.js
 */
'use strict';

const fs = require('fs');
const path = require('path');
const H = require('./webmcp-harness');

const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

let falhas = 0;
let total = 0;

function check(rotulo, condicao, extra) {
  total += 1;
  if (condicao) {
    console.log(`  ✅ [PASS] ${rotulo}`);
  } else {
    falhas += 1;
    console.error(`  ❌ [FAIL] ${rotulo}${extra ? ` — ${extra}` : ''}`);
  }
}

function secoesEntre(css, inicio, fim) {
  const i = css.indexOf(inicio);
  if (i < 0) return '';
  const j = fim ? css.indexOf(fim, i + inicio.length) : -1;
  return css.slice(i, j > 0 ? j : undefined);
}

// ---------------------------------------------------------------------------
// 1. Folha de estilo (origem + compilada)
// ---------------------------------------------------------------------------
function testarCSS() {
  console.log('\n[1] Folha de estilo e tokens de acessibilidade');
  const source = read('css/nexus.source.css');
  const compilado = read('css/nexus.css');

  check('foco visível com anel de 3 px (WCAG 2.2 Focus Appearance)',
    /:focus-visible:focus-visible:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--nexus-focus\)/s.test(source));
  check('anel de foco tem cor de alto contraste nos dois temas',
    /--nexus-focus:\s*#445987/.test(source) && /html\.dark\s*\{[^}]*--nexus-focus:\s*#c7d2fe/s.test(source));
  check('forced-colors usa a cor de sistema Highlight',
    /@media \(forced-colors: active\)[\s\S]*?outline: 3px solid Highlight/.test(source));
  const regraGlobal = compilado.search(/:focus-visible:focus-visible:focus-visible\s*\{/);
  const utilitarioSemAnel = compilado.search(/\.focus-visible\\:outline-none:focus-visible\s*\{/);
  check('utilitários focus-visible:outline-none perdem para o anel global',
    regraGlobal > 0 && utilitarioSemAnel > 0,
    `a regra global (0,3,0) precisa vencer o utilitário (0,2,0); global@${regraGlobal}, utilitário@${utilitarioSemAnel}`);

  check('tema claro eleva text-slate-400 para 4,5:1',
    /html:not\(\.dark\) \.text-slate-400\s*\{\s*color:\s*#64748b/.test(source));
  check('sidebar e faixa de emergência preservam o tom claro sobre fundo escuro',
    /#appSidebar \.text-slate-400[\s\S]*?color:\s*#94a3b8/.test(source));

  const blocoDesktop = secoesEntre(source, '@media (min-width: 768px) {\n  #mobileMenuToggle', '\n@media (max-width: 639px)');
  check('sidebar é sticky e participa do layout no desktop',
    /#appSidebar\s*\{[^}]*position:\s*sticky !important/s.test(blocoDesktop) && /width:\s*min\(20rem, 90vw\) !important/.test(blocoDesktop));
  check('sidebar recolhida zera a largura em vez de cobrir o conteúdo',
    /#appSidebar\.nexus-sidebar-collapsed\s*\{[^}]*width:\s*0 !important/s.test(blocoDesktop) &&
    !/#appSidebar\.-translate-x-full\s*\{[^}]*width:\s*0/s.test(blocoDesktop));
  check('fundo escuro da gaveta não aparece no desktop',
    /#sidebarMobileOverlay\s*\{\s*display:\s*none !important/.test(blocoDesktop));
  check('faixa de emergência só se desloca para a direita a partir de 768 px',
    /@media \(min-width: 768px\) \{\s*html\.nexus-sidebar-open #nexusPanicFooter/.test(source));

  check('conteúdo reserva a faixa inferior da doca de agentes',
    /main\.p-6\s*\{\s*padding-bottom:\s*calc\(4\.75rem \+ env\(safe-area-inset-bottom/.test(source));
  check('placeholders têm contraste de texto nos dois temas',
    /::placeholder\s*\{[^}]*color:\s*#64748b/s.test(source) &&
    /html\.dark[^{]*::placeholder[^{]*\{[^}]*color:\s*#94a3b8/s.test(source) &&
    compilado.includes('#64748b') && compilado.includes('::placeholder'));
  check('primeira coluna não quebra identificadores no meio',
    /td:first-child:not\(\[colspan\]\)\s*\{\s*white-space:\s*nowrap/s.test(source) &&
    /td:first-child:not\(\[colspan\]\)/.test(compilado));
  check('faixa de emergência soma respiro ao rodapé do conteúdo',
    /html\.nexus-panic-active main\.p-6[^{]*\{[^}]*--nexus-panic-footer-h/s.test(source) &&
    /nexus-panic-footer-h/.test(compilado));
  check('estado vazio padronizado existe na folha compartilhada',
    /\.nexus-empty-state\s*\{/.test(source) && /\.nexus-empty-state \.nexus-empty-icon/.test(source));
  check('link de salto tem estilo próprio (fora da tela até receber foco)',
    /\.nexus-skip-link\s*\{[^}]*translateY\(-220%\)/s.test(source));
  check('rótulos de ação só aparecem em telas muito largas',
    /@media \(max-width: 1535px\) \{\s*main table \.nexus-acao-label\s*\{\s*display:\s*none/.test(source));
  check('alvos de toque de 44 px para botões só com ícone',
    /\[role="dialog"\] button\[aria-label\^="Fechar"\][\s\S]{0,160}min-width:\s*44px;\s*min-height:\s*44px/.test(source));
}

// ---------------------------------------------------------------------------
// 2. Layout real em jsdom — desktop
// ---------------------------------------------------------------------------
async function testarLayoutDesktop() {
  console.log('\n[2] Shell no desktop (sidebar em fluxo, landmarks e tabelas)');
  const html = H.htmlDaPagina('dashboard.html');
  const { w, erros } = H.criarJanela({
    url: 'https://nexusport.test/dashboard.html',
    html,
    session: H.sessao('DIRETOR_PRESIDENTE_SUPERINTENDENTE'),
    native: (win) => {
      win.matchMedia = (query) => ({
        matches: /min-width: 768px/.test(String(query)),
        media: String(query),
        addEventListener() {},
        removeEventListener() {}
      });
    },
    scripts: ['js/security.js', 'js/session-cookies.js', 'js/auth-guard.js', (win) => {
      win.currentUserSession = win.NexusAuth.getSession();
    }, 'js/layout.js']
  });
  await H.prontoDom(w);
  await H.aguardar(30);

  const d = w.document;
  const sidebar = d.getElementById('appSidebar');
  const main = d.querySelector('main');
  const skip = d.getElementById('nexusSkipLink');

  check('sidebar nasce aberta no desktop (não exige clique para navegar)',
    sidebar && !sidebar.classList.contains('-translate-x-full') && !sidebar.classList.contains('nexus-sidebar-collapsed'));
  check('fundo escurecido permanece escondido no desktop',
    d.getElementById('sidebarMobileOverlay').classList.contains('hidden'));
  check('botão de recolher anuncia o estado expandido',
    d.getElementById('desktopSidebarToggle').getAttribute('aria-expanded') === 'true');

  d.getElementById('desktopSidebarToggle').click();
  check('recolher adiciona -translate-x-full (largura 0 via CSS) e atualiza aria-expanded',
    sidebar.classList.contains('-translate-x-full') &&
    d.getElementById('desktopSidebarToggle').getAttribute('aria-expanded') === 'false');
  d.getElementById('desktopSidebarToggle').click();
  check('expandir devolve a coluna ao layout', !sidebar.classList.contains('-translate-x-full'));

  check('link "Pular para o conteúdo" é o primeiro focável da página',
    skip && d.body.firstElementChild && d.body.firstElementChild.id === 'nexusSkipLink' &&
    skip.getAttribute('href') === '#conteudoPrincipal');
  check('main é o destino do salto e pode receber foco',
    main && main.id === 'conteudoPrincipal' && main.getAttribute('tabindex') === '-1');

  const nav = sidebar.querySelector('nav');
  const ativo = sidebar.querySelector('.sidebar-nav-item[aria-current="page"]');
  check('navegação lateral tem rótulo acessível', nav && nav.getAttribute('aria-label') === 'Navegação principal');
  check('página atual marcada com aria-current="page"',
    ativo && ativo.getAttribute('href') === 'dashboard.html');

  const ths = Array.from(d.querySelectorAll('main table thead th'));
  const thsComEscopo = ths.filter((th) => th.getAttribute('scope') === 'col');
  check('cabeçalhos de tabela declaram scope="col"',
    ths.length > 0 ? thsComEscopo.length === ths.length : true,
    `${thsComEscopo.length}/${ths.length}`);

  const quadros = Array.from(d.querySelectorAll('main table')).map((t) => t.closest('.overflow-x-auto'));
  check('quadro de rolagem horizontal é região focável',
    quadros.filter(Boolean).every((q) => q.getAttribute('tabindex') === '0' && q.getAttribute('role') === 'region' && q.getAttribute('aria-label')));

  const tema = d.getElementById('themeToggle');
  check('alternar tema informa estado e próxima ação',
    tema.getAttribute('aria-pressed') === 'false' && tema.getAttribute('aria-label') === 'Ativar tema escuro');
  tema.click();
  check('após alternar, aria-pressed e rótulo acompanham o tema',
    tema.getAttribute('aria-pressed') === 'true' && tema.getAttribute('aria-label') === 'Ativar tema claro');
  tema.click();

  const saida = d.getElementById('logoutBtn');
  saida.focus();
  const promessa = w.nexusConfirm('Teste', 'Confirma?');
  const modal = d.getElementById('nexusConfirmModal');
  check('diálogo de confirmação recebe o foco ao abrir',
    !modal.classList.contains('hidden') && d.activeElement === d.getElementById('nexusConfirmOkBtn'));
  modal.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('Esc cancela o diálogo e devolve o foco ao botão de origem',
    (await promessa) === false && modal.classList.contains('hidden') && d.activeElement === saida);

  check('nenhum erro de execução no layout', erros.length === 0, erros.join(' | '));
  w.close();
}

// ---------------------------------------------------------------------------
// 3. Layout real em jsdom — celular
// ---------------------------------------------------------------------------
async function testarLayoutCelular() {
  console.log('\n[3] Shell no celular (gaveta, foco e inert)');
  const { w, erros } = H.criarJanela({
    url: 'https://nexusport.test/cargas.html',
    html: H.htmlDaPagina('cargas.html'),
    session: H.sessao('SUPERVISOR_GERENTE_OPERACOES'),
    native: (win) => {
      win.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
    },
    scripts: ['js/security.js', 'js/session-cookies.js', 'js/auth-guard.js', (win) => {
      win.currentUserSession = win.NexusAuth.getSession();
    }, 'js/layout.js']
  });
  await H.prontoDom(w);
  await H.aguardar(30);

  const d = w.document;
  const sidebar = d.getElementById('appSidebar');
  const overlay = d.getElementById('sidebarMobileOverlay');

  check('gaveta começa fechada fora da tela', sidebar.classList.contains('-translate-x-full'));
  check('conteúdo fora da tela fica inerte (sem Tab para links ocultos)',
    sidebar.hasAttribute('inert'));

  d.getElementById('mobileMenuToggle').click();
  check('hambúrguer abre a gaveta com fundo escurecido',
    !sidebar.classList.contains('-translate-x-full') && !overlay.classList.contains('hidden'));
  check('gaveta aberta não é inerte e recebe o foco no primeiro link',
    !sidebar.hasAttribute('inert') && sidebar.querySelector('.sidebar-nav-item') === d.activeElement);
  check('fundo escurecido é anunciado como visível', overlay.getAttribute('aria-hidden') === 'false');
  check('resto da página fica inerte com a gaveta aberta (foco preso na navegação)',
    d.querySelector('main').hasAttribute('inert') &&
    d.getElementById('appTopbar').hasAttribute('inert'));
  check('hambúrguer anuncia o estado expandido', d.getElementById('mobileMenuToggle').getAttribute('aria-expanded') === 'true');

  const close = d.getElementById('closeMobileSidebarBtn');
  close.click();
  check('fechar devolve o foco ao botão que abriu a gaveta',
    sidebar.classList.contains('-translate-x-full') && d.activeElement === d.getElementById('mobileMenuToggle'));
  check('overlay escondido volta a ser aria-hidden', overlay.getAttribute('aria-hidden') === 'true');
  check('fechar devolve o conteúdo à navegação (inert removido)',
    !d.querySelector('main').hasAttribute('inert') &&
    !d.getElementById('appTopbar').hasAttribute('inert'));
  check('hambúrguer anuncia o estado recolhido', d.getElementById('mobileMenuToggle').getAttribute('aria-expanded') === 'false');
  check('nenhum erro de execução no celular', erros.length === 0, erros.join(' | '));
  w.close();
}

// ---------------------------------------------------------------------------
// 4. Markup e módulos de página
// ---------------------------------------------------------------------------
function testarPaginas() {
  console.log('\n[4] Markup das telas e módulos ajustados');

  const login = read('index.html');
  check('campo de código descreve o texto de ajuda',
    /id="operatorCode"[\s\S]{0,500}aria-describedby="operatorCodeHint"/.test(login));
  check('aviso de login é anunciado como status', /id="authNotice"[^>]*role="status"[^>]*aria-live="polite"/.test(login));
  check('selo "Intransferível" fica em linha que quebra sem esmagar o rótulo',
    /class="nexus-field-meta justify-between"/.test(login));
  check('modal de reemissão é um diálogo rotulado',
    /id="recoveryModal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="recoveryModalTitle"/.test(login));
  check('botão de fechar do modal tem nome acessível',
    /id="closeRecoveryModal"\s+aria-label="Fechar reemissão de credencial"/.test(login));

  const inspecao = read('inspecao.html');
  check('inspeção tem estado vazio com próxima ação',
    /id="checklistEmptyState"/.test(inspecao) && /id="emptyScanChecklistBtn"/.test(inspecao));
  check('estado vazio desaparece quando o checklist carrega',
    /#checklistFormContainer:not\(\.hidden\) ~ #checklistEmptyState/.test(read('css/nexus.source.css')));

  const cargas = read('js/pages/cargas.js');
  check('célula de ações não força 200 px (não estoura a linha)',
    !cargas.includes('flex-wrap min-w-[200px]') && cargas.includes('flex items-center justify-end gap-1.5 flex-wrap'));
  check('ações usam rótulo compacto acessível',
    cargas.includes('nexus-acao-label') && cargas.includes('min-h-[44px]'));
  check('estado vazio de filtros tem a frase esperada e ação de limpar',
    cargas.includes('Nenhuma carga encontrada') && cargas.includes("getElementById('limparFiltrosBtn')"));

  const filtros = read('cargas.html');
  check('data final do período tem nome acessível próprio',
    /id="filterDataFim"[^>]*aria-label="Data final do período"/.test(read('cargas.html')));
  check('filtros associam rótulo e campo (for/id)',
    ['filterBusca', 'filterCodigo', 'filterNavio', 'filterContainer', 'filterTipo', 'filterStatus']
      .every((id) => filtros.includes(`for="${id}"`) && filtros.includes(`id="${id}"`)));

  const webmcp = read('js/webmcp/webmcp-ui.js');
  check('doca de agentes respeita a faixa de emergência e a área segura',
    webmcp.includes('var(--nexus-panic-footer-h,0px)') && webmcp.includes('safe-area-inset-bottom'));
  check('doca vira botão compacto em telas estreitas',
    /@media \(max-width: 479px\)[\s\S]*?#nxmBotao \.nxm-rotulo\{display:none\}/.test(webmcp));

  const charts = read('js/pages/charts.js');
  check('gráficos encurtam rótulos longos e usam autoSkip',
    charts.includes('rotuloCurto') && charts.includes('autoSkipPadding'));

  const layout = read('js/layout.js');
  check('layout injeta link de salto, semântica de tabela e foco nos diálogos',
    layout.includes('garantirLinkPularParaConteudo') &&
    layout.includes('aplicarSemanticaTabelas') &&
    layout.includes('__nexusFecharFeedback') &&
    layout.includes('nexusAprisionarTab') &&
    (layout.match(/nexusAprisionarTab\(/g) || []).length >= 3);
}

// ---------------------------------------------------------------------------
(async () => {
  testarCSS();
  await testarLayoutDesktop();
  await testarLayoutCelular();
  testarPaginas();

  console.log(`\nResultado: ${total - falhas}/${total} verificações aprovadas.`);
  if (falhas > 0) {
    console.error(`❌ ${falhas} verificação(ões) falharam.`);
    process.exit(1);
  }
  console.log('✅ Revisão de UI/UX (skills coastai) validada com sucesso.');
})().catch((erro) => {
  console.error(erro);
  process.exit(1);
});

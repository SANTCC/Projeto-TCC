# Revisão de UI/UX — aplicação das skills coastai

Documento de apoio da revisão de interface do NexusPort. Cada item abaixo cita a
skill do pacote [`coastdigitalgroup/coastai-skills`](https://github.com/coastdigitalgroup/coastai-skills)
que orientou a decisão, o problema observado nas telas e o que mudou no código.

O ponto de partida foram as capturas de `docs/screenshots/` (1440 × 900, contas
MAT-0000 / MAT-2011 / MAT-9999) e a leitura de `css/nexus.source.css`,
`js/layout.js`, `js/pages/*.js` e do HTML das páginas internas.

Validação automatizada: `npm run test:ui-ux` (`tests/test_ui_ux_skills.js`).

---

## 1. Shell do aplicativo (sidebar e conteúdo)

**Skills:** `dashboard-layout-system`, `sidebar-navigation-system`,
`site-navigation-system`, `responsive-navigation-implementation`,
`inert-attribute-management`, `cumulative-layout-shift-mitigation`.

**Problemas encontrados**

- A sidebar mobile e a de desktop compartilhavam o mesmo CSS `position: fixed`.
  No desktop ela saía do fluxo: ao abrir, cobria o conteúdo em vez de empurrá-lo
  (contraria a regra “a sidebar não pode sobrepor o conteúdo no desktop”).
- O botão hambúrguer tinha `aria-label="Abrir menu"`, mas alternava abrir/fechar.
- Não havia `aria-current`, o `<nav>` não tinha nome acessível e os links fora da
  tela continuavam alcançáveis pelo Tab quando a gaveta estava fechada.
- Ao abrir a gaveta no celular o foco permanecia na página de fundo.

**O que mudou**

- Desktop (≥ 768 px): `#appSidebar` é `position: sticky` dentro da linha flex que
  já começa abaixo da topbar. A coluna participa do layout; `main` é empurrado.
  Recolher aplica `nexus-sidebar-collapsed` (largura 0), sem animar largura.
- O estado inicial vem do HTML/CSS: a página já abre com a coluna de 320 px, sem
  salto de layout quando `layout.js` roda (CLS).
- Mobile (< 768 px): gaveta sobreposta com fundo escurecido, `inert` enquanto
  fechada, foco no primeiro link ao abrir e devolução do foco ao gatilho ao
  fechar (`Esc`, overlay, X ou navegação). Com a gaveta aberta, `main`, topbar e
  rodapé ficam inertes: o Tab não escapa para a página de trás
  (`inert-attribute-management`).
- Botão hambúrguer apenas abre (como o rótulo promete); o X e o overlay fecham.
  O botão da topbar alterna recolher/expandir e mantém `aria-expanded`.
- `<nav aria-label="Navegação principal">`, `aria-current="page"` no item ativo e
  barra vertical clara marcando a página atual.
- `matchMedia` normaliza o estado ao cruzar o breakpoint.

**Arquivos:** `css/nexus.source.css` (bloco `@media (min-width: 768px)` do
`#appSidebar`), `js/layout.js` (`abrirSidebar`, `fecharSidebar`,
`alternarSidebarDrawer`).

---

## 2. Foco visível e alto contraste

**Skills:** `focus-indicator-design-system`, `focus-visible-styling-system`,
`high-contrast-forced-colors-implementation`, `accessible-color-system`.

**Problemas encontrados**

- O anel global era de 2 px e muitos componentes o apagavam com
  `focus-visible:outline-none` (utilitário com especificidade maior).
- No tema escuro o anel herdava `#a5b4fc`, mas os botões com `ring-nexus-500`
  ficavam com 1,9:1 sobre o cartão escuro (abaixo de 3:1).
- `text-slate-400` sobre branco tem 2,6:1 e `text-slate-600` sobre `slate-900`
  tem 2,6:1 — abaixo de 4,5:1 para texto.

**O que mudou**

- Tokens `--nexus-focus`: `#445987` (6,9:1 no claro) e `#c7d2fe` (12:1 no escuro).
- Regra `:focus-visible:focus-visible:focus-visible` com anel de **3 px** e
  `outline-offset: 2px`. A repetição da pseudo-classe eleva a especificidade para
  (0,3,0) e vence os utilitários do Tailwind sem `!important`; o `outline` nativo
  continua disponível para o modo de alto contraste.
- `@media (forced-colors: active)` troca o anel por `Highlight`.
- Contraste de texto: no tema claro `slate-400` → `#64748B`; sidebar e faixa de
  emergência (superfícies escuras que existem no tema claro) mantêm `#94A3B8`;
  no tema escuro `slate-500/600` dentro de `main` → `#94A3B8`.

**Arquivos:** `css/nexus.source.css` (bloco “FOCO VISÍVEL” e “CONTRASTE DE TEXTO
SECUNDÁRIO”).

---

## 3. Tabelas de dados

**Skills:** `data-table-ui-system`, `responsive-data-tables`.

**Problemas encontrados**

- Na tabela de cargas a célula de ações tinha `min-w-[200px]` e até cinco botões
  com rótulo. O conteúdo estourava a célula: os botões passavam por cima da linha
  seguinte e da borda do cartão (visível nas capturas `mat-0000-cargas.png`).
- Cabeçalhos gerados por JavaScript não tinham `scope`; os quadros com rolagem
  horizontal não eram focáveis pelo teclado.
- A dica “Deslize” era um `<div>` com `float` dentro do contêiner e acrescentava
  uma linha vazia ao quadro.

**O que mudou**

- Ações: removido o `min-w-[200px]`, alvo mínimo de 44 px e rótulo controlado por
  `.nexus-acao-label` (visível a partir de 1536 px; abaixo disso fica só o ícone,
  com `title` + `aria-label`). A célula pode quebrar linha sem estourar.
- `scope="col"` é aplicado a todos os `<th>` de `thead`; cada quadro de rolagem
  recebe `tabindex="0"`, `role="region"` e `aria-label` (feito em `layout.js`
  inclusive para tabelas redesenhadas pelo Realtime).
- Cabeçalhos com caixa alta discreta, alinhamento vertical central e
  `tabular-nums` em colunas numéricas/monoespaçadas.
- A dica “Deslize” virou `.nexus-scroll-hint` posicionada por CSS (`absolute`),
  `aria-hidden` e sem impacto no fluxo.
- A primeira coluna (identificador da linha) não quebra mais no meio de códigos
  como `OS-e778f8fe`.

**Arquivos:** `js/pages/cargas.js`, `js/layout.js`, `css/nexus.source.css`.

**Não aplicado (com motivo):** o padrão *stacked cards* (`display: block` em
`<td>` com `data-label`) exigiria reescrever todas as tabelas de 8 colunas e
restaurar `role` manualmente; o sistema já usa a rolagem horizontal com dica, que
preserva a comparação entre colunas — recomendação do próprio skill para dados
comparativos. Cabeçalho “sticky” também foi descartado: os quadros usam
`overflow-x: auto`, que cria um contêiner de rolagem e impediria o `sticky` de
funcionar em relação à página.

---

## 4. Estados vazios

**Skill:** `empty-state-system`.

**Problemas encontrados**

- A tela de inspeção (`inspecao.html`) mostrava dois cartões e um grande vazio até
  o operador carregar um checklist, sem indicar o próximo passo.
- A tabela de cargas sem resultados exibia apenas “Nenhuma carga encontrada para
  os filtros aplicados.” em itálico, sem oferecer saída.

**O que mudou**

- Componente `.nexus-empty-state` (âncora visual, contexto e **uma** ação),
  com variante escura.
- Inspeção: cartão com ícone, explicação e botão “Escanear etiqueta da carga”;
  desaparece automaticamente quando o checklist carrega
  (`#checklistFormContainer:not(.hidden) ~ #checklistEmptyState`).
- Cargas: mensagem “Nenhuma carga encontrada”, explicação e botão “Limpar
  filtros” que aciona o controle existente.

---

## 5. Formulário de login e diálogo de reemissão

**Skills:** `form-design-system`, `overlay-and-dialog-system`,
`accessible-modal-dialog`, `focus-trap-implementation`.

**Problemas encontrados**

- O rótulo “Código Individual Único (Matrícula)” e o selo “Intransferível”
  dividiam uma linha estreita e o rótulo quebrava no meio da frase.
- O campo não declarava o texto de ajuda; o aviso inline não era anunciado.
- O modal de reemissão não tinha `role="dialog"`, `aria-modal`, nome acessível,
  fechamento por `Esc` nem controle de foco; o botão X tinha alvo de ~28 px.
- O botão de tema não informava o estado (claro/escuro).

**O que mudou**

- Linha do rótulo com `.nexus-field-meta` (quebra sem esmagar o texto), selo com
  `whitespace-nowrap`.
- `aria-describedby="operatorCodeHint"`, `aria-required`, `autocapitalize`.
- Aviso inline com `role="status"` e `aria-live="polite"`.
- Modal com `role="dialog"`, `aria-modal`, `aria-labelledby/describedby`, foco
  inicial, `Tab` circular, `Esc`, clique no fundo e devolução do foco.
- Botões só com ícone (X do modal, olho do código, fechar da gaveta) com alvo de
  44 px.
- Tema com `aria-pressed` e rótulo dinâmico (“Ativar tema claro/escuro”) na tela
  de login e no shell interno.
- Rodapé do login respeita `env(safe-area-inset-bottom)`.
- Placeholders com 4,5:1 nos dois temas e campos de 44 px no celular.
- Os três diálogos globais (confirmação, prompt e feedback) também prendem o
  `Tab` dentro do painel enquanto estão abertos.

---

## 6. Doca flutuante de agentes IA

**Skills:** `sticky-and-floating-ui-system`, `toast-and-snackbar-system` (regras de
posicionamento), `toolbar-and-action-dock-system`.

**Problemas encontrados**

- O botão “Agentes IA” ficava fixo em `bottom: 1rem; right: 1rem` e cobria
  botões de filtro e a última linha de tabelas (visível em `mat-0000-relatorios.png`).
- Ele podia ficar embaixo da faixa de emergência global quando o alarme estava
  ativo, e ignorava a área segura de aparelhos com notch.

**O que mudou**

- `bottom` soma `env(safe-area-inset-bottom)` e `var(--nexus-panic-footer-h)`.
- Painel também sobe acima da faixa e limita a altura a
  `min(70vh, calc(100dvh - 9rem))`.
- Abaixo de 480 px o lançador vira um botão circular com contador; o nome
  permanece no `aria-label` e no `title`.
- O conteúdo das telas internas reserva a faixa inferior
  (`main.p-6 { padding-bottom: 4.75rem }`), então nada fica permanentemente
  escondido atrás da doca. Com o alarme global ativo, a faixa de emergência
  também é somada a esse respiro.
- Foco/Esc do painel já existiam e foram preservados.

---

## 7. Gráficos

**Skills:** `data-visualization-system`, `visual-hierarchy-system`.

**Problemas encontrados**

- Rótulos de categoria longos (nomes de navio, cargos) desenhavam na diagonal e
  se sobrepunham; `autoSkip: false` impedia qualquer alívio.

**O que mudou**

- Rótulos com mais de 16 caracteres são encurtados com reticências no eixo (o
  valor completo continua no tooltip), `autoSkip` + `autoSkipPadding` evitam
  colisões e a rotação máxima caiu de 45° para 30°.

**Arquivos:** `js/pages/charts.js`.

---

## 8. Espaçamento, tipografia e movimento

**Skills:** `fluid-spacing-system`, `fluid-typography-system`,
`interface-motion-system`, `interaction-performance-optimization`.

**O que mudou / foi preservado**

- `--nexus-space-section: clamp(0.875rem, 0.6rem + 0.9vw, 1.5rem)` aplicado ao
  empilhamento das seções (gap fixo de 1.5 rem espremia o tablet).
- O projeto já tinha `prefers-reduced-motion` global e animações só em
  `transform`/`opacity`; a nova dica de rolagem também é desativada nesse modo.
- Campos de formulário das telas internas ganham 44 px de altura abaixo de
  768 px (uso com luvas no pátio).

---

## 9. O que foi avaliado e não mudou

| Skill | Decisão |
| --- | --- |
| `toast-and-snackbar-system` | O feedback global é um `alertdialog` com auto-fechamento de 5 s para sucesso/info. Migrar para toasts mudaria o contrato usado por dezenas de chamadas e testes; nesta rodada o diálogo apenas ganhou foco gerenciado, `Esc` e devolução do foco. Fica como próxima evolução (toast não bloqueante para sucesso). |
| `native dialog` (`overlay-and-dialog-system`) | Os modais existentes são `<div role="dialog">` com foco próprio. Trocar por `<dialog>` simplificaria o top layer, mas exige revisar todos os fluxos de captura de tela e testes; a alternativa (foco, Esc, fundo, `aria-modal`) foi aplicada. |
| Tabelas empilhadas no celular | Ver seção 3 (dados comparativos). |
| `skeleton-state-system` | As telas usam estado “Carregando…” e placeholders `--`; um skeleton por tabela é desejável, mas depende de padronizar o carregamento assíncrono de cada página. Registrado como próxima etapa. |
| `onboarding-tour-system` | O sistema tem `about.html` e dicas por tooltip; um tour guiado não faz parte do escopo desta correção. |

---

## 10. Como validar

```bash
npm run assets -- --check     # css/nexus.css e demais recursos em sincronia
npm run test:ui-ux            # skills aplicadas + shell desktop/celular em jsdom
npm run test:backlog-logout-mobile
npm run test:backlog3
npm run test:webmcp
npm run audit:xss
```

Para atualizar as capturas de tela ilustradas (`docs/screenshots/` e
`about.html`) depois destas mudanças:

```bash
npm install --prefix tools/screenshots
CHROME_PATH=/usr/bin/chromium npm run screenshots
npm run about
```

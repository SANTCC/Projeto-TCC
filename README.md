# NexusPort - Sistema de Gestão Operacional Portuária

**Terminal STS-01 Santos**

NexusPort é uma plataforma web para gestão operacional de fluxos de cargas, navios, inspeções, pátio e rastreamento em tempo real no Terminal STS-01 do Porto de Santos.

---

## 🚀 Recursos Principais

- **Autenticação & Controle de Acesso Baseado em Modos (RLS):**
  - **Técnico em Portos:** Gestão de funcionários, visitantes, cadastros operacionais e liberação.
  - **Supervisor de Operações:** Visão tática, delegação de substitutos e trilha de decisões.
  - **Gerente de Operações / Direção:** Visão estratégica global, aprovação de relatórios e trilha crítica.
- **Fluxo Core de Cargas & Pátio:** Agendamento, recebimento, checklist de avarias, armazenamento em baia, vinculação e trânsito.
- **QR Code & Etiquetas:** Geração de QR Code com canvas em tempo real, download de etiqueta A4/PDF 10x10cm e scanner via câmera/simulação.
- **Dashboards & Relatórios:** KPIs em tempo real, busca operacional com 5 filtros e emissão de relatório PDF A4 com logotipo.
- **Exportação de dados:** diretores com conta Supabase Auth autorizada podem gerar CSVs integrais por tabela no servidor e salvá-los em um bucket privado.
- **Gráficos por Camada de Visão (Chart.js):** Painéis gráficos recortados por cargo (Visão Própria, Visão Operacional e Visão Estratégica).
- **Auditoria, Trail & Delegação:** Trilha imutável de decisões críticas com anexação de retificações e gestão de substituto ativo.
- **Localização & Tempos:** Posicionamento GPS dos navios, classificação automática de status e cálculo de ETA.
- **🚨 Botão de Pânico Global (Tempo Real):** Disparo de emergência via Supabase Realtime (WebSocket) com banner fixo em todas as telas conectadas e alerta tátil (vibração/áudio). O front-end não possui integração de webhook.
- **🤖 Agentes de IA (WebMCP):** Interface para agentes de IA do navegador com controle humano e permissões por cargo.

---

## 🛠️ Tecnologias Utilizadas

- **Frontend:** HTML5, Tailwind CSS, JavaScript (ES6 Modules)
- **Supabase Backend:** PostgreSQL com Row Level Security (RLS) e Auth Client (`@supabase/supabase-js`)
- **Supabase Edge Functions (Deno):** `panic-alert` (botão de pânico), `vpn-gate` (verificação de IP antes de revelar a interface)
- **Supabase Realtime (WebSocket):** Broadcast do alarme de emergência para todos os clientes conectados
- **Bibliotecas:** `Chart.js`, `qrcode.js`, `html5-qrcode`, `jsPDF`
- **Automação & Testes:** Node.js, `jsdom`, `Playwright`

---

## ⚙️ Configuração e Execução

### 1. Clonar o repositório
```bash
git clone <URL_DO_REPOSITORIO>
cd nexusport
```

### 2. Configurar o Supabase
Copie o arquivo de exemplo de configuração e insira as chaves do seu projeto Supabase:
```bash
cp js/config.example.js js/config.js
```
Edite `js/config.js`:
```javascript
window.NEXUS_CONFIG = {
  SUPABASE_URL: "https://seu-projeto.supabase.co",
  SUPABASE_ANON_KEY: "sua-chave-anon-aqui"
};
```
*Nota: Caso o Supabase não esteja configurado, o sistema executa automaticamente em modo de simulação/offline.*

### 3. Executar Localmente
```bash
npm start
```
Acesse `http://localhost:3000` no seu navegador.

### 4. Executar Testes Automatizados
```bash
npm test                    # Executa toda a suíte de testes (Node.js/jsdom)
npm run audit:xss          # Análise estática e regressão Anti-XSS
npm run test:panic         # Testes do módulo de pânico e resiliência de migração
npm run test:webmcp        # Testes de integração com agentes de IA (WebMCP)
npm run test:screenshots   # Dados de demonstração, PostgREST simulado e catálogo de telas
npm run test:about         # Conteúdo, imagens e links do about.html
```

---

## 📊 Gráficos e Camadas de Visão (js/charts.js)

Os gráficos são montados em tempo de execução recortados pela **camada de visão do cargo autenticado** (RF 1):

| Camada | Cargos | Indicadores exibidos |
|--------|--------|----------------------|
| **Visão Própria** | Estivador, Conferente, Arrumador, Planejador, Técnico em Portos | Operações próprias por dia, cargas/contêineres da própria atribuição e efetivo/visitantes (Técnico). |
| **Visão Operacional** | Inspetor, Supervisor | Inspeções técnicas, fluxo de cargas, manutenções, fila de liberação, ocupação de berços e trail de decisões. |
| **Visão Estratégica** | Diretor de Operações, Diretor-Presidente e Conselho | Aprovação/recusa, permanência média, embarcações utilizadas, produtividade, % de berços e valor declarado. |

- **Atualização:** Atualização automática a cada 60 s e suporte a recarga manual sem cache local (`#chartsRefreshBtn`).
- **Privacidade:** Indicadores financeiros (valor declarado) são restritos à Visão Estratégica. Dados pessoais de funcionários/visitantes não são expostos a cargos táticos.

---

## 🔒 Modelo de Segurança

1. **Autenticação e Sessão Client-Side:** Validação por código individual vinculada ao perfil/cargo do funcionário (`nexus_session`).
2. **Proteção Anti-XSS (DOM-based):** Módulo `js/security.js` expõe sanitização contextual obrigatoriamente aplicada antes da renderização HTML (`nexusEsc`, `nexusJsArg`, `nexusSafeUrl`).
3. **Row Level Security (RLS) no Supabase:** Políticas *Append-Only* para tabelas de auditoria (`logs_alteracoes`, `trail_decisoes`) e restrição de comandos destrutivos (`DELETE`) nas tabelas operacionais.

---

## 🕵️ Auditoria das Tentativas de Login (`tentativas_login` / `seguranca.html`)

- **O que é gravado:** a função `login_funcionario(p_codigo, p_veredito)` (migration `20261011000000_login_auditoria_tentativas.sql`) grava **duas linhas por tentativa errada** na tabela `tentativas_login`, no formato que já existia: `ip:<endereço>` — quantas vezes aquele IP tentou **qualquer** código errado — e `cod:<CÓDIGO>` — quantas vezes aquele código foi tentado. Cada linha carrega a contagem (`falhas`), o início da rajada (`janela_inicio`), o horário da última tentativa (`ultima_tentativa`) e o total histórico (`total_falhas`).
- **O log não é mais apagado:** até aqui a linha era apagada quando o login dava certo e a contagem reiniciava a cada janela de 15 min — o histórico do ataque sumia. Agora o acerto apenas zera `falhas` (liberando o bloqueio) e carimba `ultimo_sucesso`: a evidência permanece. Tentativas que já estavam **bloqueadas** também entram no log.
- **Janela de bloqueio mantida:** 5 falhas em 15 min travam um acesso humano, 3 travam um navegador suspeito e 2 travam um bot (um User-Agent com automação força o nível `bot`). O `total_falhas` nunca é zerado — é o número mostrado no painel.
- **Limpeza:** a migração remove uma única vez as linhas gravadas no formato antigo (`total_falhas = 0` e `ultima_tentativa IS NULL`), para o painel começar limpo. Reaplicar a migração não apaga o log atual. **Daqui em diante nada é apagado:** o histórico é permanente e a tabela cresce com o tempo.
- **Painel (`seguranca.html`, cargos de Direção/Conselho/Supervisor):** indicadores (tentativas erradas, IPs distintos, IPs em alerta, IPs bloqueados), gráfico de **IPs por total de tentativas erradas**, gráfico de **atividade por hora** e de **códigos mais tentados**, além da tabela completa por IP com data/hora. Renovação automática a cada 60 s e botão "Atualizar Log".
- **Menu oculto (gesto de desbloqueio):** o item **"Auditoria de Login"** não aparece na barra lateral por padrão, nem para a Direção. Ele é revelado por um gesto discreto: **5 cliques no nome do usuário no Painel Geral** (`#welcomeName`, `js/pages/dashboard.js`). A liberação vale para a aba/sessão atual (`sessionStorage` → `nexus_auditoria_login_liberada`, lida por `js/layout.js`, que expõe `window.NexusAuditoriaLogin` com `permitido()`, `liberado()` e `liberar()`) e é esquecida no logout; ao reabrir o terminal o item volta a ficar oculto. O gesto **revela o atalho, não concede permissão**: a rota continua restrita pelo `js/auth-guard.js` aos cargos de Direção/Conselho/Supervisor, e para os demais cargos os 5 cliques não liberam nada (nem avisam que a tela existe).
- **Leitura agregada no servidor:** o painel não consulta a tabela; chama `login_tentativas_relatorio(p_limite, p_horas)`, que devolve resumo, top IPs, códigos e série por hora já agregados. A tabela **não tem policies** (RLS sem leitura direta): a função é a única porta de entrada.
- **Ressalva de segurança:** o NexusPort não usa Supabase Auth, então o PostgREST entrega toda requisição como `anon` e o banco não consegue validar o cargo de quem chamou — quem restringe o painel é o app (`js/auth-guard.js`). Quem precisar do dado protegido no servidor precisa migrar a autenticação para o Supabase Auth (o mesmo pendente já apontado para as demais tabelas).
- **Implantação:** aplicar a migration `supabase/migrations/20261011000000_login_auditoria_tentativas.sql` (`supabase db push`, ou colando o arquivo no **SQL Editor** do painel — o `select` do final mostra o que ficou pronto). Sem ela, o login continua funcionando com o bloqueio antigo, mas a tela acusa a função ausente. O arquivo termina com `notify pgrst, 'reload schema'`; se ainda assim aparecer `PGRST202`, use **Settings → API → Restart server**. Nenhuma Edge Function nova e nenhum `grant` novo de tabela: a página entra no deploy junto com o build (`npm run build`).
- **Testes:** `npm run test:login-auditoria`.

---

## 🚫 Bloqueio de IPs de VPN e geográfico (`vpn-gate`)

- **Função:** `supabase/functions/vpn-gate` recebe uma chamada `GET`, obtém o IP dos cabeçalhos de proxy do Supabase e compara IPv4/IPv6 com listas CIDR públicas. Não aceita um IP enviado no corpo/query e não usa `service_role`. A resposta traz o cabeçalho de diagnóstico `X-Vpn-Gate-Motivo` (`geo-eua`, `proton`, `vpn`, `*-indisponivel`), útil para conferir qual camada decidiu.
- **Camada Proton (ASN + blocos BGP anunciados):** além das listas genéricas, a função bloqueia o espaço da Proton VPN de forma direcionada, porque a API da Proton publica apenas o IP de **entrada** de cada servidor: o endereço que o site vê é uma **saída NAT** diferente, que nunca aparece nas listas.
  - **ASNs próprias da Proton AG** ([ipverse/as-ip-blocks](https://github.com/ipverse/as-ip-blocks), CC0): `AS209103` (PROTONVPN) e `AS208172` (PV-HOSTED), IPv4 e IPv6. Todo o espaço anunciado por elas é da Proton, então é bloqueado por inteiro.
  - **Blocos anunciados da hospedagem:** os ASNs onde a Proton aluga servidores (AS212238 Datacamp, AS9009 M247, AS56704 Farice, AS8473 Bahnhof, AS49981 WorldStream, AS60068 CDN77, AS136557, AS206804 e outros; lista levantada pela origem ASN de cada IP anunciado) têm o **prefixo BGP anunciado que contém um IP anunciado pela Proton** bloqueado por inteiro — pega as saídas NAT nos `/24` vizinhos, que escapavam do recorte por `/24` sozinho. Nada maior que `/20` é herdado, para não bloquear backbones inteiros.
  - A lista de IPs anunciados vem de [tn3w/ProtonVPN-IPs](https://github.com/tn3w/ProtonVPN-IPs) (`protonvpn_ips.txt`, Apache-2.0).
  - **Modo agressivo (opcional):** `VPN_GATE_NIVEL=agressivo` bloqueia **todo** o espaço anunciado pelos ASNs de hospedagem, não só os blocos que contêm IP anunciado. É o modo mais completo contra a Proton (e outras VPNs hospedadas ali), mas também pode atingir clientes legítimos dessas operadoras — por isso o padrão é `padrao`.
- **Fontes de VPN genéricas atualizadas pelo GitHub:**
  - [X4BNet/lists_vpn](https://github.com/X4BNet/lists_vpn), arquivos `output/vpn/ipv4.txt` e `output/vpn/ipv6.txt` (redes de VPNs comerciais comuns; não a lista separada e mais abrangente de datacenters; licença MIT).
  - [tn3w/ProtonVPN-IPs](https://github.com/tn3w/ProtonVPN-IPs), `protonvpn_ip_ranges.txt` (atualização diária; blocos IPv4 `/24` de cada IP anunciado; licença Apache-2.0).
  - [antonme/ipranges](https://github.com/antonme/ipranges), `protonvpn/ipv6_merged.txt` (redes IPv6 da ProtonVPN; CC0).
- **Verificação manual (sem deploy):** `npm run check:ip -- 146.70.199.5 109.236.82.5` roda o **mesmo** `handler.js` com as fontes reais e imprime decisão e motivo por IP. Opções: `--sem-geo`, `--nivel agressivo`, `--json`; `VPN_GATE_FONTES_BASE` permite apontar para um espelho local das listas (usado nos testes).
- **Geobloqueio dos EUA ligado por padrão:** a função consulta os feeds IPv4/IPv6 de [ipverse/geo-ip-blocks](https://github.com/ipverse/geo-ip-blocks), `country/us/us-ipv4.txt` e `country/us/us-ipv6.txt` (CC0). A decisão geográfica ocorre antes de carregar/verificar as listas VPN; um IP correspondente recebe HTTP 403 com o texto simples exato `AQUI NÃO!! TICO-TICO!!!!!!!!`.
- **Toggle server-side:** se o secret `VPN_GATE_BLOCK_US` estiver ausente ou vazio, o bloqueio dos EUA fica ligado. Para desligar apenas o geobloqueio, defina `VPN_GATE_BLOCK_US=false` no projeto Supabase (por exemplo, `supabase secrets set VPN_GATE_BLOCK_US=false`). `false`, `0`, `off` e `no` desligam; definir `true` ou remover o secret restaura o padrão ligado. A verificação VPN continua ativa.
- **Atualização e latência:** as listas VPN e a camada Proton são atualizadas em cache por instância por até 60 min; o feed geográfico consultado para a família do IP é mantido em cache por até 24 h. Após o feed estar em cache, a checagem geográfica é feita primeiro e evita baixar as outras camadas quando o IP está em uma faixa dos EUA. Uma instância fria precisa buscar o feed geográfico no GitHub antes de decidir; se não houver snapshot válido e o feed estiver indisponível, a função falha fechada com HTTP 503 e a interface exibe somente a mesma mensagem simples. Falhas de atualização em instâncias aquecidas reutilizam o último snapshot validado. A camada Proton é um **reforço**: se ela ficar sem dados, as listas de VPN continuam decidindo (perder um reforço não pode liberar o app por engano).
- **Precisão:** os CIDRs do ipverse são atribuídos a países usando registros de rede/subalocações; não são uma localização física em tempo real. Uma faixa registrada nos EUA pode ser usada fora do país, e um IP usado fisicamente nos EUA pode estar registrado em outro lugar. Portanto, o geobloqueio é uma aproximação por dados públicos de alocação, não uma garantia perfeita de localização.
- **Deploy:**
  ```bash
  supabase functions deploy vpn-gate --no-verify-jwt
  npm run build
  ```
  O build injeta a espera visual em todas as páginas HTML publicadas. A configuração real de `js/config.js` (URL e chave pública do Supabase) precisa estar no deploy. O arquivo de exemplo mantém o modo offline/demonstração; `npm start` serve os arquivos-fonte e não ativa a espera de produção.
- **Limites importantes:** nenhuma lista pública contém literalmente *todos* os IPs de todas as VPNs. Serviços novos, IPs rotativos e VPNs residenciais podem escapar; por outro lado, o bloqueio do bloco anunciado pode alcançar IPs vizinhos não operados pela VPN. A camada Proton cobre as ASNs próprias da Proton AG e os blocos anunciados das hospedagens usadas por ela — na amostra de 2026-10-11 isso significou 257 blocos (~202 mil endereços IPv4, 0,005% do espaço), incluindo 141 `/24` que as listas antigas não cobriam. Se um IP da Proton ainda passar, rode `npm run check:ip -- <IP>` e compare com o modo `--nivel agressivo`. Revise falsos positivos e as licenças das fontes antes de uso operacional.
- **Não é bloqueio de rede:** a hospedagem atual serve arquivos estáticos. A Edge Function do Supabase só intercepta chamadas feitas a ela; portanto, o gate mantém a interface invisível até a decisão e navega para um documento `text/plain` quando bloqueia, mas o HTML/JS já foi entregue ao navegador e um cliente pode contornar JavaScript ou pedir os arquivos diretamente. Para negar até a resposta HTTP/entrega do HTML, todo o domínio precisa passar por um proxy de entrada que faça a verificação antes de servir os arquivos. Esta implementação **não** usa Vercel Edge Functions e não transforma a Edge Function do Supabase em middleware automático do domínio estático.
- **Testes:** `npm run test:vpn-gate` (ou `npm run test:edge-functions`).

---

## 🚨 Botão de Pânico Global

- **Mecanismo:** O acionamento via `manutencao.html` ou módulo global dispara a Edge Function `panic-alert` e transmite o alerta via WebSocket para todos os navegadores abertos.
- **Feedback Tátil & Sonoro (`js/haptics.js`):** Em dispositivos móveis e navegadores suportados, o alerta ativa vibração em padrão SOS e aviso sonoro.
- **Resiliência:** Se o banco ou a Edge Function estiverem indisponíveis, o front-end utiliza broadcast direto Realtime como fallback.
- **Sem webhook no cliente:** o front-end não configura, dispara nem testa webhooks (o painel que existia em `manutencao.html` foi removido). O disparo opcional permanece exclusivo da Edge Function, desativado por padrão na tabela `panic_webhook_config` — qualquer alteração nela é feita direto no banco (SQL Editor).
- **Implantação da Edge Function:**
  ```bash
  supabase functions deploy panic-alert --no-verify-jwt
  ```
- **Diagnóstico de Banco (404 / PGRST205):** Caso a tabela `emergencias` não esteja provisionada (erro PGRST205), aplique a migração `supabase/migrations/20261008000000_emergencias_fix_404.sql` e verifique:
  ```bash
  curl "<SUPABASE_URL>/rest/v1/emergencias?select=*&estado=eq.ATIVA&order=data_hora.desc&limit=1" \
       -H "apikey: <ANON_KEY>"
  ```
  Detalhes de solução de problemas e migrações de banco estão documentados em `SPECs/diagnostico/`.

---

## 🤖 Agentes de IA (WebMCP)

O NexusPort disponibiliza ferramentas seguras para agentes de IA via padrão WebMCP (`document.modelContext`).
- **Confirmação Humana:** Ações que alteram estado exigem confirmação explícita do operador na tela.
- **Controle de Acesso:** Ferramentas respeitam estritamente as permissões do cargo autenticado.
- **Documentação Detalhada:** Consulte `SPECs/webmcp.md` para a arquitetura completa e especificação de ferramentas.

---

## 🔄 Tempo Real das Tabelas

- **Mecanismo:** as telas assinam o Supabase Realtime das tabelas operacionais listadas em `NexusRepository.REALTIME_TABLES` (`js/data-repository.js`) e se recarregam quando um registro muda. Há também uma sincronização de segurança a cada 60 s.
- **Implantação:** aplique a migração `supabase/migrations/20261009000000_realtime_publication.sql` (`supabase db push`). Sem ela, o canal conecta mas não recebe eventos, e as telas atualizam só pela sincronização de 60 s.
- **Testes:** `npm run test:tempo-real`.

- **Usuários on-line:** o cabeçalho mostra quantos códigos de funcionário estão conectados (Supabase Realtime Presence, canal `nexus-online`), atualizado a cada 30 s. Sem Supabase, mostra "—". Teste: `npm run test:presenca`.

---

## 📈 Medição de Uso (Google Analytics 4)

- **Configuração:** `js/analytics.js` (comum a todas as páginas). O identificador do aparelho é o cookie `_ga` do próprio GA4; não há fingerprinting.
- **Carregamento:** o `gtag.js` (terceiro) só é baixado na primeira interação do visitante (ou no primeiro evento registrado), então a página abre sem depender de rede externa.
- **Eventos:** `NexusAnalytics.track(evento, parametros)`. Nunca envie nome, código ou matrícula: esses campos são descartados.
- **Pendência:** consentimento de cookies (LGPD) não implementado.
- **Testes:** `npm run test:analytics`.

---

## 📦 Build de Produção (minificação)

- **Comando:** `npm run build` gera `dist/` com JS (Terser) e CSS (clean-css) minificados. Os caminhos não mudam.
- **Deploy:** o `vercel.json` executa o mesmo comando (`buildCommand`) e publica `dist/` (`outputDirectory`).
- **Desenvolvimento:** `npm start` continua servindo o código-fonte.
- **Testes:** `npm run test:build`.

---

## 🎨 Recursos Locais (fontes, CSS e bibliotecas)

- **Comando:** `npm run assets` gera `css/nexus.css` (Tailwind compilado a partir de `tailwind.config.js`), `css/fonts.css`, as fontes `fonts/*.woff2` e copia as bibliotecas para `vendor/`.
- **Sem CDN:** as páginas não carregam Tailwind, Google Fonts, Chart.js, QRCode, jsPDF ou Supabase de terceiros. Os ícones usam um subconjunto da Material Symbols (`npm run assets:icones`, que exige `pip install fonttools brotli`); `npm run assets:icones:check` verifica se ele contém também os ícones trocados dinamicamente pelo JavaScript.
- **Bibliotecas sob demanda:** `js/asset-loader.js` (`NexusAssets.carregar`) baixa Chart.js, QRCode, html5-qrcode, jsPDF e o cliente do Supabase só quando a tela precisa delas.
- **Terceiros fora do caminho crítico:** o `gtag.js` (Analytics) e o plugin do VLibras entram na primeira interação do visitante.
- **Cabeçalhos:** `dist/_headers` (gerado pelo build) e `vercel.json` publicam cache longo para estáticos, `no-cache` para HTML e a política de segurança (CSP). O gate Lighthouse mede a mesma política.
- **Verificação:** `node tools/assets.js --check` acusa arquivos gerados fora de sincronia.

---

## 📦 Build de Produção (minificação)

- **CI:** `.github/workflows/lighthouse.yml` roda em todo PR. Os relatórios vão como artefato.
- **Local:** `npm run lighthouse` (precisa de Google Chrome ou Chromium; use `CHROME_PATH` se não estiver no PATH). Gera `lighthouse-report/`.
- **Limiares:** `lighthouse/limiares.json`. Cada página é medida em 3 rodadas (mediana). Não há mais exceções de dívida conhecida: `meta-viewport`, `color-contrast`, `label`, `select-name` e `aria-dialog-name` passam em todas as páginas. O `about.html` é medido como página pública (documentação ilustrada).
- **Rede:** o gate bloqueia o host do backend (`lighthouse.rede.bloquearHosts`) para não ler nem escrever dados reais. Falhas de rede desse host são do ambiente de medição, não da aplicação: só elas (e as já ignoradas pelo Lighthouse) entram em `lighthouse.rede.ignorarErrosDeConsole`. Erros de JavaScript continuam reprovando o gate.
- **Testes:** `npm run test:lighthouse`.

---

## 📄 Relatório PDF no Servidor

- **Função:** `supabase/functions/relatorio-pdf` gera o PDF A4 (pdf-lib). O navegador envia só o identificador da carga e recebe o arquivo do servidor.
- **Cache:** bucket privado `relatorios-pdf`. O nome do arquivo é o SHA-256 do conteúdo, então dados iguais reaproveitam o PDF.
- **Implantação:** `supabase db push` (migrações `20261009010000` e `20261009020000`) e `supabase functions deploy relatorio-pdf --no-verify-jwt`.
- **Testes:** `npm run test:relatorio-pdf`.

---

## 📊 Exportação integral em CSV para diretores

- **Tela:** `exportacoes.html` → menu **Exportar dados**. Os cargos `DIRETOR_OPERACOES_LOGISTICA` e `DIRETOR_PRESIDENTE_SUPERINTENDENTE` podem abrir a tela; Conselho, demais cargos e o perfil Espectador não podem. O botão individual gera e baixa um CSV; **Gerar todos os CSVs** gera um arquivo por tabela, para download individual no histórico. O processamento é inteiramente na Edge Function e no Postgres, sem dados montados pelo navegador.
- **Abrangência:** todas as tabelas físicas atuais e futuras do schema `public`, com todas as colunas e linhas, inclusive pessoas, auditoria e configurações. As tabelas internas de autorização e histórico de exportações ficam fora; schemas internos do Supabase, como `auth` e `storage`, e arquivos de outros buckets não fazem parte da exportação. CSV de tabela vazia contém cabeçalho. Tabelas com chave primária usam paginação por cursor; tabelas sem chave usam offset. A exportação consulta dados em tempo real e **não é um backup transacional**: mudanças durante a geração ainda podem alterar o resultado.
- **Formato e segurança:** UTF-8 com BOM, ponto e vírgula, aspas duplicadas e quebras de linha preservadas; valores numéricos de precisão arbitrária são convertidos no Postgres sem passar por `Number`. Células textuais que poderiam ser fórmulas de planilha recebem um apóstrofo de proteção; número negativo não é alterado. Ao importar códigos ou números muito longos em planilhas, escolha o tipo texto para evitar arredondamento automático. Os arquivos podem conter CPF, códigos de acesso e configurações sensíveis. Cada CSV tem limite de 40 MiB; se a leitura, o limite ou o upload falharem, nenhum CSV parcial é oferecido.
- **Armazenamento:** bucket `exportacoes-csv` privado, com policy restritiva para `anon`/`authenticated`. A função usa service role apenas no servidor. Não são criadas URLs públicas ou assinadas: o próprio servidor confere a autorização a cada geração, download, listagem e exclusão. Cada diretor acessa apenas o histórico da própria conta; a tela mostra os últimos 100 arquivos. Os arquivos ficam armazenados até serem excluídos pela tela ou por um administrador. Uma eventual falha de rede entre upload e gravação do histórico pode deixar um objeto órfão privado, que um administrador deve remover no Storage.
- **Autorização:** o cookie operacional é editável e os códigos individuais são acessíveis pelas políticas legadas. Portanto, a tela exige uma segunda autenticação com e-mail/senha de uma conta **Supabase Auth confirmada e vinculada manualmente** a um diretor ativo. O token fica apenas na memória da tela e é validado por `auth.getUser` em cada chamada. A associação fica na tabela protegida `nexus_exportacao_diretores`, sem acesso para `anon`/`authenticated`; não é criada automaticamente por e-mail. Ao desativar ou destituir um diretor, um trigger revoga a associação, que não é restaurada automaticamente.
- **Limitação de segurança legada:** esta funcionalidade protege o novo endpoint e seus arquivos, mas não corrige as políticas existentes de acesso amplo a tabelas como `funcionarios`. Enquanto essas políticas permanecerem, dados originais ainda poderão ser acessados por outras APIs do projeto; para proteger todo o sistema, é necessária uma migração geral de autenticação e RLS.

### Implantação e liberação de uma conta

1. Aplique `supabase/migrations/20261128000000_exportacoes_csv.sql` no projeto correto (por exemplo, pelo SQL Editor do Supabase). Se usar `supabase db push`, confira **todas** as migrações pendentes antes, pois o comando aplica todas elas, não apenas esta.
2. Publique a função com `supabase functions deploy exportacao-csv --no-verify-jwt`. O preflight não envia JWT; apesar dessa opção do gateway, o handler valida explicitamente o token no Supabase Auth e a autorização no banco. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` são variáveis de ambiente do servidor, nunca do navegador.
3. Em **Authentication → Users**, crie ou utilize uma conta do diretor, com e-mail confirmado e senha própria. Um administrador deve conferir a identidade e associar explicitamente o UUID dessa conta ao UUID do funcionário diretor ativo, pelo SQL Editor (substitua os valores pelos UUIDs reais, sem publicar senhas):

   ```sql
   insert into public.nexus_exportacao_diretores (auth_user_id, funcionario_id)
   values ('UUID_DA_CONTA_AUTH'::uuid, 'UUID_DO_FUNCIONARIO_DIRETOR'::uuid)
   on conflict (auth_user_id) do update set funcionario_id = excluded.funcionario_id;
   ```

   Cada funcionário pode ter apenas uma conta vinculada. Para revogar manualmente, um administrador pode excluir a linha correspondente dessa tabela; a desativação, a destituição ou a exclusão do funcionário também revogam o vínculo. Se uma conta Auth for excluída, os arquivos anteriores permanecem privados e um administrador deve decidir sua retenção no Storage.
4. Publique a versão atualizada do site. O diretor entra no sistema, abre **Exportar dados** e confirma a conta de direção. Não existe fallback offline para esta operação.

**Teste local:** `npm run test:exportacoes` executa a migration real em PostgreSQL/PGlite, testa RLS, políticas de Storage, vínculo e revogação, mais o handler e a tela em jsdom.

---

## 🖼️ Documentação Ilustrada (about.html)

- **Página:** `about.html` explica como o sistema funciona — fluxo operacional, arquitetura, perfis/camadas de visão, regras de negócio e o passo a passo de implantação — com **capturas de tela de todas as páginas**, abertas pelas contas de demonstração.
- **Contas usadas nas capturas:** `MAT-0000` (Diretor-Presidente/Superintendente — Visão Estratégica), `MAT-2011` (Supervisor/Gerente de Operações — Visão Operacional) e `MAT-9999` (Técnico em Portos — Visão Própria). Cada conta entra pelo fluxo real (login → confirmação de cargo) e navega apenas pelas telas liberadas ao seu cargo.
- **Imagens e manifesto:** `docs/screenshots/` (PNG de página inteira + `manifest.json` com a origem de cada captura).
- **Gerar novamente:**
  ```bash
  npm install --prefix tools/screenshots   # Tailwind, fontes e bibliotecas vendorizadas
  CHROME_PATH=/usr/bin/chromium npm run screenshots   # capturas → docs/screenshots/
  npm run about                                       # regenera o about.html
  ```
- **Como funciona:** o Chromium é dirigido por `tools/screenshots/capturar.js`, que sobe um **PostgREST simulado** (`tools/screenshots/mock-postgrest.js`) com os dados de `tools/screenshots/demo-data.js`, substitui os CDNs por arquivos locais (`tools/screenshots/vendor.js`) e percorre `tools/screenshots/paginas.js`. Nada é gravado no banco e nenhuma credencial real é usada.
- **Testes:** `npm run test:screenshots` (dados, PostgREST simulado e matriz de permissões) e `npm run test:about` (estrutura, conteúdo e imagens do `about.html`).

---

## 🧪 Dados de Demonstração (seed)

- **Arquivo:** `supabase/seed.sql`. Só para demonstração e desenvolvimento local. **Não aplicar em produção.**
- **Usuários de teste:** 2 por cargo, com nome `[CARGO]_mock123` e `[CARGO]_mock321`. Acesso pelo código individual `MOCK-[CARGO]-123` e `MOCK-[CARGO]-321`.
- **Dados:** 4 navios, 6 contêineres, 12 cargas (os 9 status do fluxo), tipos de carga, rotas a partir de Santos e histórico de alterações. IMOs e distâncias são fictícios.
- **Aplicar:** local com `supabase db reset`; projeto de demonstração com `psql "$DATABASE_URL" -f supabase/seed.sql`. Reexecutar não duplica nada.
- **Testes:** `npm run test:seed` (estrutura) e `python tests/verify_seed_demo.py` (PostgreSQL local; requer `pip install pgserver psycopg2-binary`).

---

## 🔒 Banco de Dados e Schemas

- **DDL Completo:** `SPECs/schema.sql`
- **Migrações Incrementais:** `supabase/migrations/`
- **Diagnósticos de banco:** `SPECs/diagnostico/`

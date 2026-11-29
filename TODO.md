# NexusPort — Prioritized Technical Improvement Backlog (`TODO.md`)

Prioritized engineering backlog covering **risky code (security, privacy & reliability)**, **bugs**, **missing tests & CI**, **documentation gaps**, and **developer-experience (DX) fixes**, ordered **highest-value items first**.

### Quick Index by Category
- **Risky Code (Security, Privacy & Reliability):** [#1](#1-risky-code--security--lgpd-live-supabase-config-tracked-in-git-wide-open-anon-rls-plaintext-credential-leakage--unsigned-client-sessions), [#2](#2-risky-code--bug--security--reliability-unauthenticated-panic-alert-takeover-ssrf-via-panic_webhook_config-role-mismatch--disabled-client-path), [#5](#5-bug--risky-code-frontend-uuid-cast-failures-postgrest-or-filter-injection--no-op-cpf-validator), [#6](#6-bug--build-deploy--csp-invalid-verceljson-production-csp-breaks-vlibras-1-year-html-caching--fail-closed-geovpn-gate), [#8](#8-risky-code--security-tooling-static-xss-scanner-whitelists-string-as-an-html-escaper)
- **Bugs (Runtime, SQL/Schema, Build/Deploy & CLI):** [#2](#2-risky-code--bug--security--reliability-unauthenticated-panic-alert-takeover-ssrf-via-panic_webhook_config-role-mismatch--disabled-client-path), [#3](#3-bug-edge-functions-crash-against-the-real-postgresql-schema--leak-restricted-financial-data), [#4](#4-bug-broken-trigger-sql-regressed-migration-incomplete-bootstrap-policies--destructive-audit-truncate), [#5](#5-bug--risky-code-frontend-uuid-cast-failures-postgrest-or-filter-injection--no-op-cpf-validator), [#6](#6-bug--build-deploy--csp-invalid-verceljson-production-csp-breaks-vlibras-1-year-html-caching--fail-closed-geovpn-gate), [#7](#7-bug--python-cli-unbound-variable-crash-silent-fake-success-on-http-errors--broken-edge-function-contract)
- **Missing Tests & CI:** [#9](#9-missing-tests--ci-ci-never-runs-tests-56-test-files-are-excluded-from-npm-test--mocks-diverge-from-schema)
- **Documentation Gaps:** [#10](#10-documentation-gaps-schemarls-drift-in-tablesmd-triplicated-migrationspec-folders--undocumented-flags)
- **Developer-Experience (DX) Fixes:** [#11](#11-dx-fix-72-process-sequential-npm-test-chain--duplicate-toolsscreenshotspackagejson), [#12](#12-dx-fix-global-consoleerror-monkey-patching-obscures-stack-traces-in-local-development)

---

## 1. `[Risky Code — Security & LGPD]` Live Supabase Config Tracked in Git, Wide-Open `anon` RLS, Plaintext Credential Leakage & Unsigned Client Sessions

**Files:**
- `js/config.js` (lines 1–12), `.gitignore` (line 4)
- `SPECs/schema.sql` (lines 413–473, 724–737), `TABLES.md` (lines 454–645)
- `js/online-presence.js` (line 90), `js/layout.js` (line 353)
- `js/auditoria.js` (lines 183, 388), `js/pages/tecnico_portos.js` (lines 256–281), `tools/nexus_api/tecnico.py` (lines 58–61)
- `js/session-cookies.js` (lines 1–120), `js/auth-guard.js` (lines 126–154, 285–315), `js/supabase-client.js` (lines 34–36, 104–162)

**Why it matters:**
- `js/config.js` is tracked in Git despite `.gitignore`, and because all PostgREST traffic runs as `anon` with `USING (true)` policies on `funcionarios`, `visitantes`, `cargas`, `navios`, `containers`, and `delegacoes_supervisor`, any unauthenticated HTTP client with the anon key can read or mutate PII (`cpf`, `data_nascimento`, `documentacao_interna`), cargo financial values (`valor_declarado`), and every employee's plaintext login secret (`codigo_individual`)—bypassing `login_funcionario()` rate limiting and client-side RBAC/LGPD filters.
- `js/layout.js:353` passes `session.codigo_individual` into `NexusOnlinePresence.iniciar()`, and `js/online-presence.js:90` uses it as `presence.key` on the shared `'nexus-online'` Realtime channel—broadcasting every online employee's plaintext login credential over WebSocket to all channel subscribers (including the public `MAT-1111` Espectador). `js/auditoria.js:183,388` and `js/pages/tecnico_portos.js:280` (`novo_codigo`) also persist `codigo_individual` in `logs_alteracoes` and `trail_decisoes`.
- Reissued credentials use non-cryptographic/predictable entropy (`Math.random()` 4-digit suffix in `js/pages/tecnico_portos.js:256`; Unix timestamp `COD-<epoch>` in `tools/nexus_api/tecnico.py:59`).
- `nexus_session` (`js/session-cookies.js`) is unsigned JSON in `document.cookie`, `js/auth-guard.js:130–149` trusts `localStorage.getItem('nexus_active_delegation')` to auto-elevate `session.cargo` to `'SUPERVISOR_GERENTE_OPERACOES'`, `MAT-1111` read-only enforcement is browser-only (`js/supabase-client.js:122`), and `js/supabase-client.js:34–36` accepts `?supabase_url=` / `?supabase_key=` query params.

**Action items:**
- [ ] Untrack `js/config.js` (`git rm --cached js/config.js`), rotate Supabase keys, and remove `?supabase_url=` / `?supabase_key=` query-parameter overrides in `js/supabase-client.js`.
- [ ] Store salted password hashes (bcrypt/argon2) instead of plaintext `codigo_individual`, issue signed server-verified JWTs on login, revoke direct `anon` table access, and enforce RBAC + `MAT-1111` read-only restrictions in PostgreSQL RLS policies and all Edge Functions.
- [ ] Replace `session.codigo_individual` in `js/online-presence.js` (`presence.key`), `js/auditoria.js`, and `js/pages/tecnico_portos.js` (`novo_codigo` log detail) with `funcionario_id` (UUID) or a non-reversible session hash.
- [ ] Generate reissued credentials using CSPRNG (`crypto.getRandomValues()` in JS and `secrets.token_urlsafe()` in `tools/nexus_api/tecnico.py`).
- [ ] Remove client-side privilege elevation from `localStorage.nexus_active_delegation` in `js/auth-guard.js` and validate active delegations server-side.

---

## 2. `[Risky Code & Bug — Security / Reliability]` Unauthenticated `panic-alert` Takeover, SSRF via `panic_webhook_config`, Role Mismatch & Disabled Client Path

**Files:**
- `supabase/functions/panic-alert/index.ts` (lines 43–60, 88–133, 194–230, 363–371)
- `supabase/config.toml` (lines 1–29)
- `SPECs/schema.sql` (lines 724–737)
- `js/supabase-client.js` (lines 182–195), `js/panic-realtime.js` (line 31), `js/config.js`, `js/config.example.js`

**Why it matters:**
- All Edge Functions set `verify_jwt = false` in `supabase/config.toml` and use `SUPABASE_SERVICE_ROLE_KEY`. In `panic-alert/index.ts:88–133`, `resolveAutor()` falls back to caller-supplied `acionado_por.cargo` when employee lookup fails or is omitted, allowing unauthenticated callers to activate or resolve port-wide emergency alerts.
- `panic_webhook_config` allows `anon` writes (`SPECs/schema.sql:735–737`), and `fireWebhook()` (`panic-alert/index.ts:194–230`) performs unvalidated `fetch(url)` on `activate`, `deactivate`, and `test-webhook`, echoing 500 bytes of upstream response body (SSRF).
- `ROLES_DESATIVAR` in `panic-alert/index.ts:59` lists all 10 roles instead of the 5 tactical/strategic roles enforced in `js/panic-realtime.js:31`.
- `js/supabase-client.js:182–195` short-circuits `functions.invoke('panic-alert')` unless undocumented `window.NEXUS_CONFIG.ENABLE_PANIC_EDGE_FUNCTION === true`, forcing browsers onto `CLIENT_FALLBACK`.

**Action items:**
- [ ] Reject requests in `panic-alert/index.ts` (`resolveAutor()`) when server-side authentication fails, when `ativo === false`, or when the user is `MAT-1111` (Espectador).
- [ ] Lock `panic_webhook_config` RLS to authorized server/admin writes only, restrict webhook targets in `fireWebhook()` to `https://` public IPs (blocking loopback, RFC1918, link-local, and cloud metadata IPs), and stop returning upstream response bodies.
- [ ] Align `ROLES_DESATIVAR` in `panic-alert/index.ts` with `js/panic-realtime.js` (`INSPETOR`, `SUPERVISOR_GERENTE_OPERACOES`, `DIRETOR_OPERACOES_LOGISTICA`, `DIRETOR_PRESIDENTE_SUPERINTENDENTE`, `CONSELHO_ADMINISTRACAO`).
- [ ] Document `ENABLE_PANIC_EDGE_FUNCTION` in `js/config.example.js` and enable the Edge Function path once deployed.

---

## 3. `[Bug]` Edge Functions Crash Against the Real PostgreSQL Schema & Leak Restricted Financial Data

**Files:**
- `supabase/functions/despacho-embarcacao/handler.js` (lines 95–99, 145–186)
- `supabase/functions/scanner-qr/handler.js` (lines 78–83, 100–120, 160–165)
- `supabase/functions/kpis-calculo/handler.js` (lines 55, 148–165)
- `supabase/functions/relatorio-pdf/relatorio.js` (lines 43–51, 313)
- `SPECs/schema.sql` (lines 25–75, 101–165)

**Why it matters:**
- `despacho-embarcacao/handler.js` casts numeric IMO strings to `Number` on UUID `navios.id`, queries non-existent `navios.imo` (column is `numero_imo`), writes invalid enum `'EM_TRANSITO'` and non-existent column `eta` to `navios`, writes `{ ocupado: false }` to `bercos` without `navio_id: null` (violating `bercos_vinculo_navio_check`), and writes invalid `'EM_TRANSITO'` to `containers.estado`.
- `scanner-qr/handler.js` casts numeric QR suffixes to `Number` on UUID `id` columns (`22P02`), queries non-existent table `equipamentos` (instead of `guindastes`) and `navios.imo`, writes invalid enum `'CONSULTA'` to `logs_alteracoes.tipo_alteracao` instead of inserting into `leituras_qr_code`, and serves entity data to unauthenticated `GUEST` requests.
- `kpis-calculo/handler.js:148` selects non-existent `navios.data_fabricacao` (actual columns: `data_registro_sistema`, `data_ultima_manutencao`), silently zeroing vessel fleet counts and 3-year maintenance alerts.
- `relatorio-pdf/relatorio.js:43–51,313` exposes `cargas.valor_declarado` to `CONFERENTE_CARGA`, `INSPETOR`, and `SUPERVISOR_GERENTE_OPERACOES`, violating `README.md:104` and `js/vision-layer.js`.

**Action items:**
- [ ] Fix `despacho-embarcacao/handler.js` to validate UUIDs, query `numero_imo`, update `navios.localizacao` to `'FORA_DO_PORTO'` without `eta`, clear `bercos` with `{ ocupado: false, navio_id: null }`, and keep valid `estado_container_enum` values.
- [ ] Fix `scanner-qr/handler.js` to use UUID checks, query `guindastes` and `numero_imo`, insert scan events into `leituras_qr_code`, and reject unauthenticated `GUEST` callers.
- [ ] Fix `kpis-calculo/handler.js` to query `data_registro_sistema` and `data_ultima_manutencao` on `navios` and require authentication.
- [ ] Restrict `valor_declarado` in `relatorio-pdf/relatorio.js` strictly to Strategic roles (`DIRETOR_OPERACOES_LOGISTICA`, `DIRETOR_PRESIDENTE_SUPERINTENDENTE`, `CONSELHO_ADMINISTRACAO`).

---

## 4. `[Bug]` Broken Trigger SQL, Regressed Migration, Incomplete Bootstrap Policies & Destructive Audit `TRUNCATE`

**Files:**
- `SPECs/schema.sql` (lines 416–473, 487, 491, 529, 534)
- `supabase/migrations/20261012000000_navio_entrega_cargas_destino.sql`
- `supabase/migrations/20261016000000_limpar_logs_e_trail.sql`
- `supabase/migrations/20261017000000_navios_data_ultima_manutencao.sql` (lines 47–178)

**Why it matters:**
- `SPECs/schema.sql:487,491,529` references non-existent `NEW.destino` (column is `porto_destino`) inside `fn_propagar_status_navio()`, throwing an exception swallowed by `WHEN OTHERS THEN NULL` and dropping departure `trail_decisoes` entries.
- `20261017000000_navios_data_ultima_manutencao.sql` overwrote `fn_propagar_status_navio()` with an older definition, regressing `20261012000000_navio_entrega_cargas_destino.sql` (`data_saida` preservation + `'ENTREGOU_CARGA'` / `'EDICAO'` audit logs).
- `SPECs/schema.sql` enables RLS on 21 tables (omitting `estivador_cargas`) but defines policies for only 11, leaving 12 tables default-deny on fresh provisioning while `supabase/migrations/` lacks a baseline migration (`supabase db reset` fails).
- `20261016000000_limpar_logs_e_trail.sql` runs `TRUNCATE TABLE public.retificacoes_trail, public.trail_decisoes, public.logs_alteracoes CASCADE;` inside the migration sequence.

**Action items:**
- [ ] Add a forward migration restoring the combined `fn_propagar_status_navio()` logic (`NEW.porto_destino`, `data_saida` preservation, `'ENTREGOU_CARGA'` / `'EDICAO'` audit inserts, and `data_ultima_manutencao` handling) without blanket `WHEN OTHERS THEN NULL`.
- [ ] Add `supabase/migrations/00000000000000_baseline.sql` and synchronize `SPECs/schema.sql` RLS (`estivador_cargas` + policies for all RLS-enabled tables) so `supabase db reset` works cleanly from scratch.
- [ ] Remove destructive `TRUNCATE ... CASCADE` from `supabase/migrations/20261016000000_limpar_logs_e_trail.sql` and move manual data resets to an explicit maintenance script.

---

## 5. `[Bug & Risky Code]` Frontend UUID Cast Failures, PostgREST `.or()` Filter Injection & No-Op CPF Validator

**Files:**
- `js/pages/cargas.js` (lines 2420–2425)
- `js/data-repository.js` (lines 853–864)
- `js/pages/scanner.js` (lines 145–147, 169–171, 610, 927)
- `js/pages/tecnico_portos.js` (lines 101, 126, 277)
- `js/pages/delegacao.js` (lines 47–55)

**Why it matters:**
- `js/pages/cargas.js:2420–2425` executes `.or(\`numero_identificacao.eq.${contIdentificacao},id.eq.${contUuid}\`)` exclusively inside `if (!finalContUuid && contIdentificacao)`—guaranteeing `contUuid` is *not* a valid UUID and causing PostgreSQL to abort every query with `22P02: invalid input syntax for type uuid`.
- `js/data-repository.js:858` (`deleteVisitante`) runs `.or(\`documento.eq.${docOuId},id.eq.${docOuId}\`)`, which fails with `22P02` whenever `docOuId` is a CPF/RG document, leaving the visitor row in Supabase.
- `js/pages/scanner.js:169–171` queries `containers` for crane codes (`GND`) instead of `guindastes`, and skips `containers` entirely for ISO 6346 container IDs (`MSCU1234567`, `DEMO0000001`) or `QR-DEMO-CNT-001`.
- Raw user/QR input is interpolated unescaped into PostgREST `.or(...)` strings in `tecnico_portos.js`, `scanner.js`, `despacho-embarcacao/handler.js`, and `scanner-qr/handler.js`.
- `validarCPF()` in `js/pages/delegacao.js:47–55` discards its partial checksum math and unconditionally returns `true` for any 11 digits.

**Action items:**
- [ ] Guard `id.eq.<value>` filters with `isUuidRegex.test(value)` in `js/pages/cargas.js` and `js/data-repository.js`, and check `{ error }` responses on Supabase deletes/updates.
- [ ] Fix `js/pages/scanner.js` to route `GND` QR codes to `guindastes` and query `containers` by `numero_identificacao` for ISO 6346 / `QR-DEMO-CNT-*` codes.
- [ ] Sanitize/quote values interpolated into PostgREST `.or(...)` filters (or replace `.or(...)` with `.eq()` / `.in()`).
- [ ] Extract a single shared CPF Modulo-11 validator (rejecting repeated-digit strings and verifying both check digits) for `js/pages/delegacao.js` and `js/pages/tecnico_portos.js`.

---

## 6. `[Bug — Build, Deploy & CSP]` Invalid `vercel.json`, Production CSP Breaks VLibras, 1-Year HTML Caching & Fail-Closed Geo/VPN Gate

**Files:**
- `vercel.json` (lines 6–57)
- `tools/build.js` (lines 58, 132–153, 185, 299)
- `js/security.js` (lines 647–653, 857–863)
- `supabase/functions/vpn-gate/handler.js` (lines 23–40, 367), `js/vpn-gate.js` (lines 88–103)
- `teste-vibracao.html`

**Why it matters:**
- `vercel.json:6–57` combines legacy `"routes"` with `"headers"` and `"cleanUrls"` (rejected by Vercel schema validation) and omits `css|js` from static asset cache headers.
- `tools/build.js:132–135,299` sets `/* Cache-Control: public, max-age=31536000, immutable` in `dist/_headers` while leaving `js/config.js` un-hashed, caching HTML documents and runtime configuration for 1 year.
- Production CSP in `vercel.json:18` and `tools/build.js:139–152` blocks `https://vlibras.gov.br` and `https://dicionario2.vlibras.gov.br` in `connect-src`, `style-src`, `img-src`, and WebGL worker/wasm directives, breaking VLibras on user interaction.
- `tools/build.js:185` injects `js/vpn-gate.js` into every HTML page; `vpn-gate` fetches 3 raw GitHub lists on cold start, blocks all US IPs, and fails closed (`bloquear('indisponivel')`) on timeout/5xx—causing full application lockouts if the Edge Function is unreachable.
- `teste-vibracao.html` is copied into `dist/` without `security.js`, `auth-guard.js`, or CSP headers.

**Action items:**
- [ ] Remove `"routes"` from `vercel.json` (use `"rewrites"` or `"cleanUrls": true`) and include `css|js` in hashed static asset caching.
- [ ] Update `tools/build.js` (`gerarHeaders()`) so `/*.html` and `/js/config.js` use `Cache-Control: no-cache`, reserving `max-age=31536000, immutable` for `/fonts/*` and versioned assets.
- [ ] Update CSP directives in `vercel.json` and `tools/build.js` to allow required `https://*.vlibras.gov.br` resources.
- [ ] Bundle IP/ASN lists at build time instead of fetching `raw.githubusercontent.com` in `vpn-gate/handler.js`, review `PAISES_BLOQUEADOS`, and fail open (or make `vpn-gate` opt-in) on upstream timeout/5xx.
- [ ] Exclude `teste-vibracao.html` from production `dist/` builds in `tools/build.js`.

---

## 7. `[Bug — Python CLI]` Unbound Variable Crash, Silent Fake-Success on HTTP Errors & Broken Edge Function Contract

**Files:**
- `tools/nexus_api/cli.py` (lines 118–124)
- `tools/nexus_api/client.py` (lines 66–77)
- `tools/nexus_api/panic.py` (lines 25–39)
- `tools/nexus_api/config.py` (line 38)
- `tools/nexus_api/auth.py` (lines 96–126)
- `tools/nexus_api/manutencao.py` (lines 140–159)

**Why it matters:**
- `python3 nexus_cli.py bercos --action save --json '{...}'` crashes with `UnboundLocalError: cannot access local variable 'bercos_api'` (`cli.py:118–124`).
- `NexusClient.request()` (`client.py:66–77`) catches `urllib.error.HTTPError` (4xx/5xx PostgREST errors) and falls back to in-memory `_mock_request()`, printing fake success JSON when database writes actually failed.
- `panic.py:25–39` sends `{"action": "TRIGGER" | "RESOLVE", "funcionario_id": ...}` instead of `{"action": "activate" | "deactivate", "acionado_por": {...}}`, failing every `panic-alert` call with HTTP 400.
- `config.py:38` checks `"SEU_PROJETO.supabase.co"` (underscore) while `js/config.example.js` uses `"SEU-PROJETO.supabase.co"` (hyphen).
- `auth.py:96–126` ignores `ativo == False` and fabricates an active `SUPERVISOR_GERENTE_OPERACOES` session for unknown IDs; `manutencao.py:140–159` ignores `navios.data_ultima_manutencao`.

**Action items:**
- [ ] Initialize `bercos_api = EmbarcacoesAPI(client)` before the `if/elif` block in `tools/nexus_api/cli.py`.
- [ ] Raise/report HTTP 4xx/5xx errors from `NexusClient.request()` with non-zero CLI exit codes instead of silently falling back to `_mock_request()`.
- [ ] Update `tools/nexus_api/panic.py` to match the `panic-alert` Edge Function contract (`activate` / `deactivate` + `acionado_por`).
- [ ] Fix placeholder detection in `tools/nexus_api/config.py`, reject inactive/unknown users in `tools/nexus_api/auth.py`, and check `data_ultima_manutencao` in `tools/nexus_api/manutencao.py`.

---

## 8. `[Risky Code — Security Tooling]` Static XSS Scanner Whitelists `String()` as an HTML Escaper

**Files:**
- `tools/xss-scan.js` (lines 120–145, 220–270)

**Why it matters:**
- `ESCAPADORES_HTML` (`tools/xss-scan.js:125`) includes `'String'`, allowing unescaped `${String(untrustedInput)}` inside `.innerHTML` template literals to pass `npm run audit:xss` silently.
- The scanner ignores `+` string concatenation on `innerHTML`/`outerHTML`, trusts any variable matching `*Html` / `*Safe`, and does not scan inline `<script>` blocks in `*.html`.

**Action items:**
- [ ] Remove `'String'` from `ESCAPADORES_HTML` in `tools/xss-scan.js` and audit any newly flagged call sites.
- [ ] Extend `tools/xss-scan.js` to flag non-literal `+` concatenations assigned to `innerHTML`/`outerHTML`/`insertAdjacentHTML` and scan inline `<script>` tags in `*.html`.
- [ ] Add negative unit tests in `tests/xss.test.js` asserting that unescaped `${String(x)}` and `+` concatenations fail the scanner.

---

## 9. `[Missing Tests & CI]` CI Never Runs Tests, 56 Test Files Are Excluded from `npm test` & Mocks Diverge from Schema

**Files:**
- `.github/workflows/lighthouse.yml` (lines 1–55)
- `package.json` (lines 8–70)
- `tests/test_edge_functions.js` (lines 1–120), `tests/fake-supabase-db.js`
- `tests/` (137 files total)

**Why it matters:**
- `.github/workflows/lighthouse.yml` only runs `node tools/assets.js --check` and unauthenticated Lighthouse checks; PRs never run `npm test`, `npm run audit:xss`, `npm run test:edge-functions`, or `npm run test:python`.
- 12 test suites in `package.json` (`test_edge_functions.js`, `test_relatorio_pdf.js`, `test_login_rate_limit.js`, `test_login_tentativas_relatorio.js`, `test_build.js`, `test_analytics.js`, etc.) and 44 orphaned `tests/test_*.js` / `tests/verify_*.js` files are excluded from `npm test`.
- `tests/test_edge_functions.js` uses integer IDs, a non-existent `equipamentos` table, and no enum/UUID/column validation—allowing schema-incompatible Edge Function queries (Item #3) to pass unit tests.
- `panic-alert/index.ts`, database migrations/triggers, CLI `bercos --action save` / `HTTPError` handling, and authenticated Lighthouse/Playwright flows have zero automated test coverage.

**Action items:**
- [ ] Create `.github/workflows/ci.yml` running `node tools/assets.js --check`, `npm run audit:xss`, all JS/build/Edge Function tests, Python CLI tests, and a PostgreSQL container job that applies migrations + `seed.sql`.
- [ ] Include the 12 omitted npm test scripts in the main test run and audit/consolidate or remove the 44 orphaned scripts in `tests/`.
- [ ] Enforce real `SPECs/schema.sql` table names, columns, UUID types, enums, and check constraints inside `tests/fake-supabase-db.js` and `tests/test_edge_functions.js`.
- [ ] Add unit and integration tests for `supabase/functions/panic-alert/index.ts`, `nexus_cli.py bercos --action save`, `NexusClient` HTTP error handling, and authenticated Playwright/Lighthouse page states.

---

## 10. `[Documentation Gaps]` Schema/RLS Drift in `TABLES.md`, Triplicated Migration/Spec Folders & Undocumented Flags

**Files:**
- `TABLES.md`, `SPECs/schema.sql`, `supabase/migrations/`
- `migrations/`, `SPECs/migrations/`
- `diagnostico/`, `SPECs/diagnostico/`
- `agents.md`, `SPECs/agents.md`, `ai.md`, `claude.md`
- `README.md` (line 104), `js/config.example.js`

**Why it matters:**
- `TABLES.md` omits `bercos` and `log_acessos_usuarios`, omits columns added by migrations (`funcionarios.cpf`, `data_nascimento`, `documentacao_interna`, `navios.data_ultima_manutencao`, `cargas.navio_nome_historico`, `container_identificacao_historico`), mislabels `delegacoes_supervisor.substituto_cpf` as `Primary` and `navios.tempo_fora_do_porto` as `timetz`, and omits `'ENTREGOU_CARGA'` and `'EXPORTACAO'` enum values.
- SQL migrations are split across three directories (`migrations/`, `SPECs/migrations/`, `supabase/migrations/`) with conflicting types (`001_create_bercos.sql` uses `VARCHAR(20)` vs `UUID` in `SPECs/schema.sql`), while `diagnostico/` and `agents.md` duplicate and drift from `SPECs/diagnostico/` and `SPECs/agents.md`.
- `js/config.example.js` and `README.md` omit `ENABLE_PANIC_EDGE_FUNCTION`, Edge Function environment variables, and local Supabase CLI setup steps.

**Action items:**
- [ ] Regenerate `TABLES.md` from the canonical PostgreSQL schema (and add a CI drift check).
- [ ] Consolidate all database migrations under `supabase/migrations/` and remove/archive duplicate `migrations/`, `SPECs/migrations/`, `diagnostico/`, and duplicate agent docs (`agents.md`, `SPECs/agents.md`, `ai.md`, `claude.md`).
- [ ] Document `ENABLE_PANIC_EDGE_FUNCTION`, Edge Function secrets/env vars, and local database bootstrap commands in `js/config.example.js` and `README.md`.

---

## 11. `[DX Fix]` 72-Process Sequential `npm test` Chain & Duplicate `tools/screenshots/package.json`

**Files:**
- `package.json` (line 13)
- `tools/screenshots/package.json` (lines 1–20)

**Why it matters:**
- `package.json`'s `"test"` script chains 72 `npm run test:...` invocations via `&&` (~140+ sequential process spawns), aborting on the first failure without running remaining suites and requiring manual edits to a 1,900-character line whenever tests are added.
- `tools/screenshots/package.json` duplicates frontend dependencies already managed in the root `package.json`.

**Action items:**
- [ ] Replace the 72-command `&&` chain in `package.json` with a unified `node --test` (or parallel worker) test runner that discovers suites automatically and reports all failures in one pass.
- [ ] Update `tools/screenshots/` to resolve dependencies from the root `node_modules` / `vendor/` directory and remove `tools/screenshots/package.json`.

---

## 12. `[DX Fix]` Global `console.error` Monkey-Patching Obscures Stack Traces in Local Development

**Files:**
- `js/security.js` (lines 647–653)

**Why it matters:**
- Overriding `window.console.error` globally to suppress third-party VLibras messages rewrites every browser DevTools error stack frame call site to `js/security.js:652`, hindering frontend debugging across all pages.

**Action items:**
- [ ] Remove the global `window.console.error` override in `js/security.js` once VLibras CSP directives (Item #6) are updated.

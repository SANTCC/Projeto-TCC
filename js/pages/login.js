/**
 * Lógica da Tela de Login (T1.1) - NexusPort
 * Responsável pelo tratamento do código individual único vinculado à matrícula,
 * validação, controle de tema (Dark Mode) e gestão de modal de contingência.
 */

document.addEventListener('DOMContentLoaded', () => {
  // Elementos do DOM
  const themeToggle = document.getElementById('themeToggle');
  const themeToggleIcon = document.getElementById('themeToggleIcon');
  const operatorCodeInput = document.getElementById('operatorCode');
  const toggleOperatorCodeBtn = document.getElementById('toggleOperatorCodeBtn');
  const toggleOperatorCodeIcon = document.getElementById('toggleOperatorCodeIcon');
  const codeStatusIcon = document.getElementById('codeStatusIcon');
  const loginForm = document.getElementById('loginForm');
  const loginSubmitBtn = document.getElementById('loginSubmitBtn');
  const authNotice = document.getElementById('authNotice');
  const authNoticeIcon = document.getElementById('authNoticeIcon');
  const authNoticeTitle = document.getElementById('authNoticeTitle');
  const authNoticeMessage = document.getElementById('authNoticeMessage');
  const honeypotField = document.getElementById('website');
  // Marca de tempo da carga da tela: envio mais rápido que 1 s é de robô (humano não digita código nesse tempo).
  const TEMPO_MINIMO_ENVIO_MS = 1000;
  const telaCarregadaEm = Date.now();

  // Detecção de navegador automatizado (js/vendor/bot-detector.iife.min.js, global BotDetectorLib).
  // Começa ao abrir a tela e é aguardada no envio. Veredito: 'humano' | 'suspeito' | 'bot' | 'desconhecido'.
  // O servidor usa esse nível para escolher o limite de tentativas (migration 20261010030000).
  const TEMPO_MAX_DETECCAO_MS = 3000;
  function detectarNivel() {
    const detector = window.BotDetectorLib;
    if (!detector || typeof detector.detectInstant !== 'function') return Promise.resolve('desconhecido');
    const niveis = { human: 'humano', suspicious: 'suspeito', bot: 'bot' };
    const deteccao = Promise.resolve()
      .then(() => detector.detectInstant())
      .then((r) => (r && niveis[r.verdict]) || 'desconhecido')
      .catch(() => 'desconhecido');
    const limite = new Promise((resolve) => setTimeout(() => resolve('desconhecido'), TEMPO_MAX_DETECCAO_MS));
    return Promise.race([deteccao, limite]);
  }
  const nivelPromise = detectarNivel();

  // Modal Elements
  const recoveryModal = document.getElementById('recoveryModal');
  const openRecoveryModal = document.getElementById('openRecoveryModal');
  const closeRecoveryModal = document.getElementById('closeRecoveryModal');
  const dismissRecoveryModal = document.getElementById('dismissRecoveryModal');

  // Removida base de dados mock fictícia (Etapa 3 - Plano de Correção)
  const mockEmployees = [];

  // Rótulo/estado do botão de tema para leitores de tela (o ícone sozinho não
  // informa se o tema atual é claro ou escuro).
  function descreverTema() {
    if (!themeToggle) return;
    const escuro = document.documentElement.classList.contains('dark');
    themeToggle.setAttribute('aria-pressed', String(escuro));
    themeToggle.setAttribute('aria-label', escuro ? 'Ativar tema claro' : 'Ativar tema escuro');
  }

  // 1. Gestão de Tema Claro / Escuro (Dark Mode)
  function initTheme() {
    const savedTheme = localStorage.getItem('nexus_theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (savedTheme === 'dark' || (!savedTheme && prefersDark)) {
      document.documentElement.classList.add('dark');
      if (themeToggleIcon) themeToggleIcon.textContent = 'light_mode';
    } else {
      document.documentElement.classList.remove('dark');
      if (themeToggleIcon) themeToggleIcon.textContent = 'dark_mode';
    }
    descreverTema();
  }

  if (themeToggle) {
    themeToggle.addEventListener('click', () => {
      const isDark = document.documentElement.classList.toggle('dark');
      localStorage.setItem('nexus_theme', isDark ? 'dark' : 'light');
      if (themeToggleIcon) {
        themeToggleIcon.textContent = isDark ? 'light_mode' : 'dark_mode';
      }
      descreverTema();
    });
  }

  initTheme();

  // 2. Exibição de Alertas de Feedback Inline
  function showAuthNotice(type, title, message) {
    if (type === 'error' && window.NexusAnalytics) window.NexusAnalytics.track('login_falha');
    if (!authNotice) return;
    authNotice.classList.remove('hidden', 'bg-red-50', 'bg-emerald-50', 'bg-amber-50', 'border-red-200', 'border-emerald-200', 'border-amber-200', 'text-red-800', 'text-emerald-800', 'text-amber-800', 'dark:bg-red-950/40', 'dark:bg-emerald-950/40', 'dark:bg-amber-950/40', 'dark:border-red-900', 'dark:border-emerald-900', 'dark:border-amber-900', 'dark:text-red-300', 'dark:text-emerald-300', 'dark:text-amber-300');

    if (type === 'error') {
      authNotice.classList.add('bg-red-50', 'border-red-200', 'text-red-800', 'dark:bg-red-950/40', 'dark:border-red-900', 'dark:text-red-300');
      if (authNoticeIcon) authNoticeIcon.textContent = 'error';
    } else if (type === 'success') {
      authNotice.classList.add('bg-emerald-50', 'border-emerald-200', 'text-emerald-800', 'dark:bg-emerald-950/40', 'dark:border-emerald-900', 'dark:text-emerald-300');
      if (authNoticeIcon) authNoticeIcon.textContent = 'check_circle';
    } else {
      authNotice.classList.add('bg-amber-50', 'border-amber-200', 'text-amber-800', 'dark:bg-amber-950/40', 'dark:border-amber-900', 'dark:text-amber-300');
      if (authNoticeIcon) authNoticeIcon.textContent = 'warning';
    }

    if (authNoticeTitle) authNoticeTitle.textContent = title;
    if (authNoticeMessage) authNoticeMessage.textContent = message;
  }

  function hideAuthNotice() {
    if (authNotice) authNotice.classList.add('hidden');
  }

  // Tarefa 5: Alternar visibilidade do código/matrícula digitado no login
  if (toggleOperatorCodeBtn && operatorCodeInput) {
    toggleOperatorCodeBtn.addEventListener('click', () => {
      const estavaOculto = operatorCodeInput.type === 'password';
      operatorCodeInput.type = estavaOculto ? 'text' : 'password';
      toggleOperatorCodeBtn.setAttribute('aria-pressed', String(estavaOculto));
      toggleOperatorCodeBtn.setAttribute('aria-label', estavaOculto ? 'Ocultar código digitado' : 'Mostrar código digitado');
      if (toggleOperatorCodeIcon) {
        toggleOperatorCodeIcon.classList.toggle('fa-eye', !estavaOculto);
        toggleOperatorCodeIcon.classList.toggle('fa-eye-slash', estavaOculto);
      }
      operatorCodeInput.focus();
    });
  }

  // 3. Formatação e Indicador Visual do Campo Código Individual
  if (operatorCodeInput) {
    operatorCodeInput.addEventListener('input', (e) => {
      const valorDigitado = e.target.value;
      const cursor = typeof e.target.selectionStart === 'number' ? e.target.selectionStart : valorDigitado.length;
      const digitandoNoFim = cursor >= valorDigitado.length;

      let val = valorDigitado.toUpperCase().replace(/\s+/g, '');

      // Auto-complete de UX: ao digitar o primeiro número logo após o prefixo
      // alfabético, o separador é inserido automaticamente ("MAT" + "1" → "MAT-1",
      // "NX8821" → "NX-8821"). Códigos já separados por hífen não são alterados.
      if (digitandoNoFim) {
        const prefixoNumerico = /^([A-Z]+)(\d.*)$/.exec(val);
        if (prefixoNumerico) {
          val = `${prefixoNumerico[1]}-${prefixoNumerico[2]}`;
        }
      }

      if (val !== valorDigitado) {
        e.target.value = val;
        // Mantém o cursor no fim do texto após a normalização/auto-complete
        try { e.target.setSelectionRange(val.length, val.length); } catch (err) {}
      }
      hideAuthNotice();

      if (val.length >= 4) {
        codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-hourglass-half text-amber-500 text-[22px] animate-spin';
        codeStatusIcon.textContent = 'hourglass_empty';
      } else {
        codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-fingerprint text-slate-300 dark:text-slate-600 text-[22px]';
        codeStatusIcon.textContent = 'fingerprint';
      }
    });

    operatorCodeInput.addEventListener('blur', () => {
      const val = operatorCodeInput.value.trim();
      if (val.length >= 4) {
        codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-certificate text-nexus-500 dark:text-indigo-400 text-[22px]';
        codeStatusIcon.textContent = 'verified';
      }
    });
  }

  // 4. Submissão do Formulário de Autenticação
  if (loginForm) {
    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();

      // Anti-bot silencioso: campo honeypot preenchido ou envio rápido demais são descartados sem mensagem.
      if (honeypotField && honeypotField.value) return;
      if (Date.now() - telaCarregadaEm < TEMPO_MINIMO_ENVIO_MS) return;

      const codeValue = operatorCodeInput ? operatorCodeInput.value.trim() : '';

      if (!codeValue) {
        showAuthNotice('error', 'Credencial Requerida', 'Por favor, informe seu código individual único para acessar o sistema.');
        if (operatorCodeInput) operatorCodeInput.focus();
        return;
      }

      // Estado de carregamento do botão
      if (loginSubmitBtn) {
        loginSubmitBtn.disabled = true;
        loginSubmitBtn.innerHTML = `
          <span class="material-symbols-outlined fa-solid fa-spinner text-[20px] animate-spin" data-icon="progress_activity" aria-hidden="true"></span>
          <span>Validando Credencial...</span>
        `;
      }

      let employeeFound = null;
      let bloqueado = false;

      try {
        const client = window.nexusSupabase;
        if (client) {
          // Validação no servidor (função login_funcionario, migration 20261010020000):
          // aceita código individual ou matrícula e bloqueia após 5 falhas em 15 min.
          const nivel = await nivelPromise;
          const { data, error } = await client.rpc('login_funcionario', { p_codigo: codeValue, p_veredito: nivel });
          if (error) throw error;
          if (data && data.error === 'bloqueado') {
            bloqueado = true;
          } else if (data && data.ok) {
            employeeFound = data;
          }
        }
      } catch (err) {
        console.warn('[NexusPort Login] Falha na consulta Supabase, recorrendo aos dados locais:', err);
      }

      if (bloqueado) {
        showAuthNotice('error', 'Acesso Temporariamente Bloqueado', 'Muitas tentativas inválidas. Aguarde 15 minutos e tente novamente.');
        if (codeStatusIcon) {
          codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-lock text-red-500 text-[22px]';
          codeStatusIcon.textContent = 'lock';
        }
        if (loginSubmitBtn) {
          loginSubmitBtn.disabled = false;
          loginSubmitBtn.innerHTML = `
            <span class="material-symbols-outlined fa-solid fa-right-to-bracket text-[20px]" data-icon="login" aria-hidden="true"></span>
            <span>Acessar Sistema Portuário</span>
          `;
        }
        return;
      }

      // 4.1 Validação de Invalidação e Reemissão de Códigos pelo Técnico em Portos (T1.8 / Spec.md RN 15)
      const storedOverrides = JSON.parse(localStorage.getItem('nexus_code_overrides') || '{}');

      // Verifica se o código digitado foi INVALIDADO pelo Técnico
      const isInvalidatedCode = Object.values(storedOverrides).some(ov => ov.old_codigo === codeValue);
      if (isInvalidatedCode) {
        showAuthNotice('error', 'Código Invalidado', 'Este código de acesso foi invalidado pelo Técnico em Portos. Por favor, utilize o novo código reemitido.');
        if (codeStatusIcon) {
          codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-circle-xmark text-red-500 text-[22px]';
          codeStatusIcon.textContent = 'cancel';
        }
        if (loginSubmitBtn) {
          loginSubmitBtn.disabled = false;
          loginSubmitBtn.innerHTML = `
            <span class="material-symbols-outlined fa-solid fa-right-to-bracket text-[20px]" data-icon="login" aria-hidden="true"></span>
            <span>Acessar Sistema Portuário</span>
          `;
        }
        return;
      }

      // Verifica se o código digitado é um novo código REEMITIDO pelo Técnico
      const reissuedEntry = Object.entries(storedOverrides).find(([mat, ov]) => ov.codigo === codeValue);

      // Se não encontrou via Supabase ou se não há Supabase conectado, busca exclusivamente nos cadastros dinâmicos locais (nexus_func_list)
      if (!employeeFound) {
        const customFuncList = JSON.parse(localStorage.getItem('nexus_func_list') || '[]');
        const allLocalEmployees = customFuncList.map(f => ({
          codigo: f.codigo,
          codigo_individual: f.codigo || f.codigo_individual,
          matricula: f.matricula,
          nome: f.nome,
          cargo: f.cargo,
          ativo: f.ativo !== false
        }));

        if (reissuedEntry) {
          const targetMatricula = reissuedEntry[0];
          const baseEmp = allLocalEmployees.find(emp => emp.matricula === targetMatricula && emp.ativo);
          if (baseEmp) {
            employeeFound = { ...baseEmp, codigo: codeValue, codigo_individual: codeValue };
          }
        } else {
          // Busca estrita apenas por código exato ou matrícula na base ativa
          employeeFound = allLocalEmployees.find(emp => (emp.codigo === codeValue || emp.codigo_individual === codeValue || emp.matricula === codeValue) && emp.ativo);
        }

        // Tarefa 15: Fallback local para o perfil de apresentação Espectador (MAT-1111)
        if (!employeeFound && codeValue.toUpperCase() === 'MAT-1111') {
          employeeFound = {
            id: '11111111-1111-4111-8111-111111111111',
            matricula: 'MAT-1111',
            codigo: 'MAT-1111',
            codigo_individual: 'MAT-1111',
            nome: 'Espectador',
            cargo: 'CONSELHO_ADMINISTRACAO',
            somente_leitura: true,
            ativo: true
          };
        }
      }

      if (employeeFound) {
        // Armazena temporariamente os dados da sessão identificada
        // Identificação pendente em cookie de curta duração (backlog 3). Só os campos
        // necessários à confirmação são gravados (sem e-mail/telefone).
        if (window.NexusSessionCookies) {
          window.NexusSessionCookies.gravarPendencia(employeeFound);
        } else {
          console.error('[NexusPort Login] js/session-cookies.js não carregado: a confirmação de cargo não terá a identificação.');
        }

        showAuthNotice('success', 'Credencial Reconhecida', `Credencial validada para ${employeeFound.nome || 'o operador'}. Redirecionando para confirmação...`);

        if (codeStatusIcon) {
          codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-circle-check text-emerald-500 text-[22px]';
          codeStatusIcon.textContent = 'check_circle';
        }

        setTimeout(() => {
          // O fluxo avança para a confirmação de cargo e guarda de autenticação (T1.2)
          window.location.href = 'confirm-role.html';
        }, 600);
      } else {
        showAuthNotice('error', 'Credencial Inválida ou Inativa', 'O código individual fornecido não foi localizado no cadastro ativo do terminal STS-01.');
        if (codeStatusIcon) {
          codeStatusIcon.className = 'material-symbols-outlined fa-solid fa-circle-xmark text-red-500 text-[22px]';
          codeStatusIcon.textContent = 'cancel';
        }
        if (loginSubmitBtn) {
          loginSubmitBtn.disabled = false;
          loginSubmitBtn.innerHTML = `
            <span class="material-symbols-outlined fa-solid fa-right-to-bracket text-[20px]" data-icon="login" aria-hidden="true"></span>
            <span>Acessar Sistema Portuário</span>
          `;
        }
      }
    });
  }

  // 5. Gestão do Modal de Contingência (RN 15 / T1.8)
  // Diálogo modal de verdade: foco entra no painel, Esc fecha, clique no fundo
  // fecha, Tab circular fica contido e o foco volta ao botão de origem.
  let focoAntesDoModal = null;
  function focaveisDoModal() {
    if (!recoveryModal) return [];
    return Array.from(recoveryModal.querySelectorAll('button, [href], input, textarea, select, [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.disabled && !el.classList.contains('hidden'));
  }

  function toggleRecoveryModal(show) {
    if (!recoveryModal) return;
    if (show) {
      focoAntesDoModal = document.activeElement;
      recoveryModal.classList.remove('hidden');
      const primeiro = focaveisDoModal()[0];
      if (primeiro) primeiro.focus();
    } else {
      recoveryModal.classList.add('hidden');
      if (focoAntesDoModal && focoAntesDoModal.isConnected && typeof focoAntesDoModal.focus === 'function') {
        focoAntesDoModal.focus();
      }
      focoAntesDoModal = null;
    }
  }

  if (openRecoveryModal) openRecoveryModal.addEventListener('click', () => toggleRecoveryModal(true));
  if (closeRecoveryModal) closeRecoveryModal.addEventListener('click', () => toggleRecoveryModal(false));
  if (dismissRecoveryModal) dismissRecoveryModal.addEventListener('click', () => toggleRecoveryModal(false));

  if (recoveryModal) {
    recoveryModal.addEventListener('click', (e) => {
      if (e.target === recoveryModal) toggleRecoveryModal(false);
    });
    recoveryModal.addEventListener('keydown', (e) => {
      if (recoveryModal.classList.contains('hidden')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        toggleRecoveryModal(false);
        return;
      }
      if (e.key !== 'Tab') return;
      const itens = focaveisDoModal();
      if (!itens.length) return;
      const primeiro = itens[0];
      const ultimo = itens[itens.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault();
        primeiro.focus();
      }
    });
  }
});

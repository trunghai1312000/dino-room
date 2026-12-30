// Sample ViewState for the dev preview: every message state the UI has to render.
function sampleState(empty) {
  const t0 = Date.now() - 18 * 60_000;
  const at = (min) => t0 + min * 60_000;
  const reset5h = Math.floor(Date.now() / 1000) + 2 * 3600;
  const resetWeek = Math.floor(Date.now() / 1000) + 4 * 86400;
  const text = (s) => ({ type: 'text', text: s });
  const tool = (id, name, detail, status = 'ok') => {
    const start = t0 + 12_000;
    return { type: 'tool', id, name, detail, status, startedAt: start, endedAt: status === 'running' ? undefined : start + 420 + (id.charCodeAt(1) % 7) * 280 };
  };

  const messages = [
    { id: 'u1', role: 'user', status: 'done', createdAt: at(0), parts: [text('Добавь в API healthcheck-эндпоинт и покрой его тестами')] },
    {
      id: 'a1', role: 'agent', agent: 'codex', kind: 'answer', replyTo: 'u1', status: 'done', createdAt: at(0.1), endedAt: at(1.6),
      route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'medium', tier: 'standard', domain: 'code', autonomy: 'auto', via: 'llm', reason: 'небольшая фича в бэкенде с тестами' },
      usage: { input: 48210, output: 2310, cached: 30500 },
      diffs: [
        {
          path: 'src/routes/health.ts',
          before: "import { Router } from 'express';\n\nexport const router = Router();\n",
          after: "import { Router } from 'express';\n\nexport const router = Router();\n\nrouter.get('/health', (_req, res) => {\n  res.json({ status: 'ok', version: '0.1.0' });\n});\n",
          added: 4,
          removed: 0,
        },
      ],
      parts: [
        tool('t1', 'Shell', "/bin/bash -lc 'rg -n \"router\" src | head'"),
        tool('t2', 'Edit', 'src/routes/health.ts'),
        tool('t3', 'Edit', 'src/routes/index.ts'),
        tool('t4', 'Edit', 'test/health.test.ts'),
        tool('t5', 'Shell', "/bin/bash -lc 'npm test -- health'"),
        text(
          'Готово. Добавил `GET /health`, он возвращает статус и версию:\n\n```ts\nrouter.get(\'/health\', (_req, res) => {\n  res.json({ status: \'ok\', version: pkg.version, uptime: process.uptime() });\n});\n```\n\n- Роут: `src/routes/health.ts:1`\n- Подключение: `src/routes/index.ts:14`\n- Тесты: `test/health.test.ts`, 3 кейса, все зелёные.',
        ),
      ],
    },
    {
      id: 'r1', role: 'agent', agent: 'claude', kind: 'review', replyTo: 'a1', status: 'done', createdAt: at(2), endedAt: at(2.7),
      route: { agent: 'claude', model: 'sonnet', resolvedModel: 'claude-sonnet-5-5', effort: 'medium', tier: 'standard', domain: 'code', autonomy: 'readonly', via: 'system', reason: 'ревью ответа Codex' },
      usage: { input: 39120, output: 640 },
      parts: [
        tool('c1', 'Bash', 'git diff --stat'),
        tool('c2', 'Read', 'src/routes/health.ts'),
        text('⚠️ **Есть замечания**\n\n1. `src/routes/health.ts:3`: `uptime` раскрывает время работы процесса публично. Для внешнего healthcheck лучше отдавать только `status`.\n2. Нет проверки зависимостей (БД, кэш). Стоит добавить `/health/ready` для оркестратора.\n3. Тесты не проверяют заголовок `Cache-Control: no-store`.'),
      ],
    },
    { id: 'u2', role: 'user', status: 'done', createdAt: at(4), parts: [text('Как лучше организовать мониторинг сервиса после запуска? Бюджет минимальный.')] },
    {
      id: 'b1', role: 'agent', agent: 'claude', kind: 'brainstorm', round: 'R1', replyTo: 'u2', status: 'done', createdAt: at(4.1), endedAt: at(5),
      route: { agent: 'claude', model: 'sonnet', effort: 'medium', tier: 'standard', domain: 'planning', autonomy: 'readonly', via: 'system', reason: 'брейншторм' },
      usage: { input: 31000, output: 820 },
      parts: [text('**Подход:** начать с бесплатного стека и метрик «четырёх золотых сигналов».\n\n**Варианты:**\n1. **Uptime Kuma** на самом дешёвом VPS: пинги, алерты в Telegram.\n2. **Grafana Cloud Free**: 10k метрик и 50 ГБ логов бесплатно, готовые дашборды.\n3. **Sentry Free** для ошибок фронта и бэка.\n\n**Риски:** у бесплатных тарифов маленький retention, а алерты из одного места создают единую точку отказа.\n\n**Рекомендация:** Kuma для внешних проверок и Grafana Cloud для метрик и логов. Пересмотреть через месяц по фактической нагрузке.\n\n'.repeat(1))],
    },
    {
      id: 'b2', role: 'agent', agent: 'codex', kind: 'brainstorm', round: 'R1', replyTo: 'u2', status: 'done', createdAt: at(4.1), endedAt: at(4.8),
      route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'medium', tier: 'standard', domain: 'planning', autonomy: 'readonly', via: 'system', reason: 'брейншторм' },
      usage: { input: 27000, output: 540 },
      parts: [text('**Идея:** OpenTelemetry с первого дня, чтобы не было vendor lock-in.\n\n- SDK OTel в сервис, экспорт в Grafana Cloud.\n- `/health` и `/health/ready` уже есть, повесить на них синтетику.\n- Алерты: p95 latency, error rate > 1%, saturation CPU/RAM.\n\n**Рекомендация:** OTel + Grafana Cloud Free, без самописных решений.')],
    },
    {
      id: 's1', role: 'agent', agent: 'claude', kind: 'synthesis', round: 'R1', replyTo: 'u2', status: 'done', createdAt: at(5.1), endedAt: at(5.5),
      route: { agent: 'claude', model: 'sonnet', effort: 'medium', tier: 'standard', domain: 'planning', autonomy: 'readonly', via: 'system', reason: 'модератор: сводка мнений' },
      usage: { input: 3100, output: 410 },
      parts: [text('**Консенсус:** Grafana Cloud Free как основа метрик и логов, алерты по error rate и латентности.\n\n**Расхождения:** Claude предлагает Uptime Kuma для внешних проверок, Codex предлагает OpenTelemetry с первого дня.\n\n**Рекомендация:** OTel SDK → Grafana Cloud; внешний пинг — встроенная синтетика Grafana (без отдельного VPS).\n\n**Вопросы к CEO:** нужен ли мониторинг фронтенда (Sentry) уже на старте?')],
    },
    { id: 'n1', role: 'system', kind: 'notice', status: 'done', createdAt: at(6), parts: [text('Недоступны: Gemini — пропускаю.')] },
    { id: 'u3', role: 'user', status: 'done', createdAt: at(7), parts: [text('Ок, внедряй OTel по рекомендации. Sentry пока не нужен.')] },
    {
      id: 'a3', role: 'agent', agent: 'claude', kind: 'answer', replyTo: 'u3', status: 'streaming', createdAt: Date.now() - 47_000,
      route: { agent: 'claude', model: 'opus', effort: 'high', tier: 'hard', domain: 'code', autonomy: 'auto', via: 'llm', reason: 'интеграция телеметрии во весь сервис' },
      parts: [
        text('Начну с зависимостей и инициализации SDK, затем добавлю экспорт.'),
        tool('d1', 'Read', 'package.json'),
        tool('d2', 'Write', 'src/telemetry.ts'),
        tool('d3', 'Bash', 'npm install @opentelemetry/sdk-node @opentelemetry/auto-instrumentations-node', 'running'),
      ],
    },
    {
      id: 'e1', role: 'agent', agent: 'codex', kind: 'answer', replyTo: 'u3', status: 'error', createdAt: at(7.2), endedAt: at(7.3),
      route: { agent: 'codex', model: 'gpt-6-luna', effort: 'low', tier: 'trivial', domain: 'code', autonomy: 'auto', via: 'mention', reason: 'по упоминанию' },
      parts: [],
      error: 'You have hit your usage limit. Try again in 42 minutes.',
    },
    {
      id: 'rt1', role: 'agent', agent: 'gemini', kind: 'answer', replyTo: 'u3', status: 'routing', createdAt: Date.now() - 8_000,
      parts: [],
    },
  ];

  // ?team=1: a team run in progress (plan card, parallel tasks).
  const teamMode = new URLSearchParams(location.search).has('team');
  const plan = [
    { id: 't1', title: 'API задач и проектов на Go', agent: 'codex', domain: 'code', tier: 'hard', scope: 'backend/', dependsOn: [], status: 'done', messageId: 'k1', task: '' },
    { id: 't2', title: 'Макеты доски, списка и диаграммы Ганта', agent: 'gemini', domain: 'design', tier: 'standard', scope: 'design/', dependsOn: [], status: 'running', startedAt: Date.now() - 85_000, messageId: 'k2', task: '' },
    { id: 't3', title: 'Nuxt: список задач и канбан поверх API', agent: 'claude', domain: 'frontend', tier: 'standard', scope: 'frontend/', dependsOn: ['t1', 't2'], status: 'pending', task: '' },
    { id: 't4', title: 'Docker Compose и CI в GitLab', agent: 'codex', domain: 'code', tier: 'standard', scope: 'deploy/, .gitlab-ci.yml', dependsOn: ['t1'], status: 'running', startedAt: Date.now() - 42_000, messageId: 'k3', task: '' },
  ];
  const teamMessages = [
    { id: 'tu', role: 'user', status: 'done', createdAt: at(0), parts: [text('Можете начинать, роли распределите сами')] },
    {
      id: 'tp', role: 'agent', agent: 'claude', kind: 'plan', replyTo: 'tu', status: 'done', createdAt: at(0.1), endedAt: at(1.2), plan,
      route: { agent: 'claude', model: 'sonnet', effort: 'medium', tier: 'hard', domain: 'planning', autonomy: 'readonly', via: 'llm', reason: 'командная задача: каркас трекера — бэкенд, фронтенд и дизайн' },
      usage: { input: 41200, output: 1830 },
      parts: [tool('p1', 'Read', 'docs/PLAN.md'), text('Делим по зонам: **Codex** — Go API и инфраструктура, **Gemini** — макеты, я — фронтенд на Nuxt, когда будут API и макеты. В конце проверю стыковку и отчитаюсь.')],
    },
    {
      id: 'k1', role: 'agent', agent: 'codex', kind: 'task', replyTo: 'tp', taskId: 't1', subtitle: '1/4 · API задач и проектов на Go', status: 'done', createdAt: at(1.3), endedAt: at(9),
      route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high', tier: 'hard', domain: 'code', autonomy: 'auto', via: 'system', reason: 'задача 1/4 из плана Claude' },
      usage: { input: 182000, output: 9400 },
      parts: [tool('x1', 'Edit', 'backend/internal/tasks/handler.go'), tool('x2', 'Edit', 'backend/internal/tasks/store.go'), tool('x3', 'Shell', 'go test ./...'), text('Готово: CRUD задач и проектов, `go test ./...` зелёный. Изменены файлы в `backend/internal/tasks/`.')],
    },
    {
      id: 'k2', role: 'agent', agent: 'gemini', kind: 'task', replyTo: 'tp', taskId: 't2', subtitle: '2/4 · Макеты доски, списка и диаграммы Ганта', status: 'streaming', createdAt: at(1.3),
      route: { agent: 'gemini', model: 'gemini-4-argon-low', effort: 'low', tier: 'standard', domain: 'design', autonomy: 'auto', via: 'system', reason: 'задача 2/4 из плана Claude' },
      parts: [tool('g1', 'write_to_file', 'design/board.svg'), tool('g2', 'write_to_file', 'design/gantt.svg', 'running')],
    },
    {
      id: 'k3', role: 'agent', agent: 'codex', kind: 'task', replyTo: 'tp', taskId: 't4', subtitle: '4/4 · Docker Compose и CI в GitLab', status: 'streaming', createdAt: at(9.1),
      route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'medium', tier: 'standard', domain: 'code', autonomy: 'auto', via: 'system', reason: 'задача 4/4 из плана Claude' },
      parts: [tool('y1', 'Edit', 'deploy/docker-compose.yml', 'running')],
    },
  ];
  // The previous iteration's check, with the verdict and the plan the team is executing now.
  teamMessages.splice(1, 0, {
    id: 'tr', role: 'agent', agent: 'claude', kind: 'report', replyTo: 'tp0', goal: 'tu', iteration: 1, status: 'done', createdAt: at(0.05), endedAt: at(0.09),
    route: { agent: 'claude', model: 'sonnet', effort: 'medium', tier: 'standard', domain: 'planning', autonomy: 'auto', via: 'system', reason: 'лид: проверка итерации 1' },
    teamStatus: { status: 'continue', reason: 'каркас готов, нет API задач и экранов' },
    parts: [text('Каркас собран, `docker compose up` поднимает сервисы. Дальше — API задач, макеты и экраны.')],
  });
  if (teamMode) messages.splice(0, messages.length, ...teamMessages);
  // ?quota=1: Gemini ran out mid-task; the header marks it, the failed task offers a hand-over.
  const quota = new URLSearchParams(location.search).has('quota');
  const quotaError = 'Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 163h58m6s.';
  if (quota) {
    messages.push({
      id: 'gq', role: 'agent', agent: 'gemini', kind: 'task', replyTo: 'tp', taskId: 't2', subtitle: 'итерация 2 · 1/1 · Быстрые линейки и привязка к направляющим', status: 'error', createdAt: at(10), endedAt: at(10.3),
      route: { agent: 'gemini', model: 'gemini-4-argon-low', effort: 'low', tier: 'standard', domain: 'frontend', autonomy: 'auto', via: 'system', reason: 'задача 1/1 из плана Claude' },
      usage: { input: 120000, output: 1200 }, error: quotaError, outOfQuota: true,
      parts: [tool('q1', 'view_file', 'studio/src/shell/Rulers.tsx'), tool('q2', 'view_file', 'studio/src/shell/rulersState.ts')],
    });
    messages.push({ id: 'gn', role: 'system', kind: 'notice', status: 'done', createdAt: at(10.3), parts: [text('«Быстрые линейки и привязка к направляющим»: у Gemini кончился лимит (сброс 1 нояб., 21:05) — задачу берёт Claude.')] });
  }

  // ?showcase=chat | ?showcase=team: clean English presets for README/Marketplace screenshots.
  const showcase = new URLSearchParams(location.search).get('showcase');
  if (showcase === 'chat' || showcase === 'team') {
    const scChat = [
      { id: 'su1', role: 'user', status: 'done', createdAt: at(0), parts: [text('Add a GET /health endpoint with version status and tests')] },
      {
        id: 'sa1', role: 'agent', agent: 'codex', kind: 'answer', replyTo: 'su1', status: 'done', createdAt: at(0.1), endedAt: at(0.8),
        route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'medium', tier: 'standard', domain: 'code', autonomy: 'auto', via: 'llm', reason: 'backend endpoint and unit test' },
        usage: { input: 34200, output: 1480, cached: 21000 },
        diffs: [
          {
            path: 'src/routes/health.ts',
            before: "import { Router } from 'express';\n\nexport const router = Router();\n",
            after: "import { Router } from 'express';\n\nexport const router = Router();\n\nrouter.get('/health', (_req, res) => {\n  res.setHeader('Cache-Control', 'no-store');\n  res.json({ status: 'ok', version: '0.1.2' });\n});\n",
            added: 5,
            removed: 0,
          },
        ],
        parts: [
          tool('st1', 'Edit', 'src/routes/health.ts'),
          tool('st2', 'Shell', 'npm test -- health'),
          text('Added `GET /health` with `Cache-Control: no-store` and verified all 3 unit tests pass.'),
        ],
      },
      {
        id: 'sr1', role: 'agent', agent: 'claude', kind: 'review', replyTo: 'sa1', status: 'done', createdAt: at(1), endedAt: at(1.4),
        route: { agent: 'claude', model: 'sonnet', resolvedModel: 'claude-sonnet-5-5', effort: 'medium', tier: 'standard', domain: 'code', autonomy: 'readonly', via: 'system', reason: 'cross-vendor review of Codex output' },
        usage: { input: 18400, output: 410 },
        parts: [
          text('Looks clean. Consider a separate `/health/ready` probe if DB checks are added later.'),
        ],
      },
      {
        id: 'sg1', role: 'agent', agent: 'gemini', kind: 'answer', replyTo: 'su1', status: 'streaming', createdAt: Date.now() - 18_000,
        route: { agent: 'gemini', model: 'gemini-4-neon-medium', effort: 'medium', tier: 'standard', domain: 'research', autonomy: 'readonly', via: 'mention', reason: 'monitoring best practices' },
        parts: [text('Checking OpenTelemetry synthetic probe conventions for `/health`…')],
      },
    ];
    const scPlan = [
      { id: 'pt1', title: 'Express /health & /ready API', agent: 'codex', domain: 'code', tier: 'hard', scope: 'src/routes/', dependsOn: [], status: 'done', messageId: 'sk1', task: '' },
      { id: 'pt2', title: 'Status card UI mockup & states', agent: 'gemini', domain: 'design', tier: 'standard', scope: 'design/', dependsOn: [], status: 'running', startedAt: Date.now() - 34_000, messageId: 'sk2', task: '' },
      { id: 'pt3', title: 'Integration tests & CI workflow', agent: 'codex', domain: 'code', tier: 'standard', scope: 'test/, .github/', dependsOn: ['pt1'], status: 'running', startedAt: Date.now() - 19_000, messageId: 'sk3', task: '' },
      { id: 'pt4', title: 'Dashboard view wired to /health', agent: 'claude', domain: 'frontend', tier: 'standard', scope: 'src/ui/', dependsOn: ['pt1', 'pt2'], status: 'pending', task: '' },
    ];
    const scTeam = [
      { id: 'stu1', role: 'user', status: 'done', createdAt: at(0), parts: [text('Build a service health dashboard with API, UI, and CI checks')] },
      {
        id: 'stp1', role: 'agent', agent: 'claude', kind: 'plan', replyTo: 'stu1', status: 'done', createdAt: at(0.1), endedAt: at(0.6), plan: scPlan,
        route: { agent: 'claude', model: 'sonnet', resolvedModel: 'claude-sonnet-5-5', effort: 'medium', tier: 'hard', domain: 'planning', autonomy: 'readonly', via: 'llm', reason: 'team plan across backend, design, frontend' },
        usage: { input: 28900, output: 1120 },
        parts: [text('Splitting into non-overlapping scopes: **Codex** handles API & CI, **Gemini** owns UI states, and I will wire the dashboard once ready.')],
      },
      {
        id: 'sk1', role: 'agent', agent: 'codex', kind: 'task', replyTo: 'stp1', taskId: 'pt1', subtitle: '1/4 · Express /health & /ready API', status: 'done', createdAt: at(0.7), endedAt: at(2.1),
        route: { agent: 'codex', model: 'gpt-6.1-sol', effort: 'high', tier: 'hard', domain: 'code', autonomy: 'auto', via: 'system', reason: 'task 1/4 from Claude plan' },
        usage: { input: 61200, output: 2840 },
        parts: [tool('sx1', 'Edit', 'src/routes/health.ts'), tool('sx2', 'Shell', 'npm test -- health'), text('Done: `/health` and `/health/ready` added with passing unit tests.')],
      },
      {
        id: 'sk2', role: 'agent', agent: 'gemini', kind: 'task', replyTo: 'stp1', taskId: 'pt2', subtitle: '2/4 · Status card UI mockup & states', status: 'streaming', createdAt: Date.now() - 34_000,
        route: { agent: 'gemini', model: 'gemini-4-neon-medium', effort: 'medium', tier: 'standard', domain: 'design', autonomy: 'auto', via: 'system', reason: 'task 2/4 from Claude plan' },
        parts: [tool('sgx1', 'write_file', 'design/status-card.svg', 'running')],
      },
    ];
    const chosen = showcase === 'team' ? scTeam : scChat;
    const reqLang = new URLSearchParams(location.search).get('lang');
    return {
      conversation: { id: 'sc1', title: showcase === 'team' ? 'Service health dashboard' : 'GET /health endpoint', createdAt: t0, updatedAt: Date.now(), messages: chosen, sessions: {} },
      history: [
        { id: 'sc1', title: showcase === 'team' ? 'Service health dashboard' : 'GET /health endpoint', updatedAt: Date.now() - 60_000 },
        { id: 'sc0', title: 'Auth token rotation audit', updatedAt: Date.now() - 5 * 3600_000 },
      ],
      agents: [
        { id: 'claude', label: 'Claude', installed: true, enabled: true, version: '2.1.302', busy: false, models: ['haiku', 'sonnet', 'opus'], limits: { fiveHour: { usedPercent: 28, resetsAt: reset5h }, weekly: { usedPercent: 14, resetsAt: resetWeek }, updatedAt: Date.now() } },
        { id: 'codex', label: 'Codex', installed: true, enabled: true, version: '0.163.0', busy: showcase === 'team', models: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-luna'], limits: { fiveHour: null, weekly: { usedPercent: 32, resetsAt: resetWeek }, updatedAt: Date.now() } },
        { id: 'gemini', label: 'Gemini', installed: true, enabled: true, version: '1.4.2', busy: true, models: ['gemini-4-neon-high', 'gemini-4-neon-medium', 'gemini-4-neon-low', 'gemini-helium-low'], limits: { fiveHour: { usedPercent: 19, resetsAt: reset5h }, weekly: { usedPercent: 8, resetsAt: resetWeek }, updatedAt: Date.now() } },
      ],
      running: true,
      queue: [],
      prefs: { mode: showcase === 'team' ? 'team' : 'auto', profile: 'balanced', autonomy: 'auto', autopilot: false, teamLead: 'claude', effort: 'auto', models: {} },
      workspace: 'api-service',
      trusted: true,
      locale: ['en', 'ru', 'vi'].includes(reqLang) ? reqLang : 'en',
      telegram: { state: 'off' },
      promptSettings: {
        systemPrompt: '',
        userTitle: 'CEO',
        defaultSystemPrompt: 'You are {{agent}}, part of an AI engineering team working for {{user}}.\nTeammates: {{others}}.\nWorkspace: {{cwd}}',
      },
    };
  }

  return {
    conversation: { id: 'c1', title: empty ? 'Новый чат' : 'Healthcheck и мониторинг', createdAt: t0, updatedAt: Date.now(), messages: empty ? [] : messages, sessions: {} },
    history: [
      { id: 'c1', title: 'Healthcheck и мониторинг', updatedAt: Date.now() - 60_000 },
      { id: 'c0', title: 'SEO-стратегия для лендинга', updatedAt: Date.now() - 26 * 3600_000 },
      { id: 'cx', title: 'Рефакторинг модуля оплаты', updatedAt: Date.now() - 4 * 86400_000 },
    ],
    agents: [
      { id: 'claude', label: 'Claude', installed: true, enabled: true, version: '2.1.302', busy: !empty, models: ['haiku', 'sonnet', 'opus'], limits: { fiveHour: { usedPercent: 34, resetsAt: reset5h }, weekly: { usedPercent: 12, resetsAt: resetWeek }, updatedAt: Date.now() } },
      // Codex on Pro has no 5-hour window.
      { id: 'codex', label: 'Codex', installed: true, enabled: true, version: '0.163.0', busy: false, models: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6-sol', 'gpt-6-luna'], limits: { fiveHour: null, weekly: { usedPercent: 74, resetsAt: resetWeek }, updatedAt: Date.now() } },
      {
        id: 'gemini', label: 'Gemini', installed: true, enabled: true, version: '1.4.2', busy: false,
        models: ['gemini-4-argon-high', 'gemini-4-argon-medium', 'gemini-4-argon-low', 'gemini-3.8-flash-high', 'gemini-3.8-flash-medium', 'gemini-3.8-flash-low'],
        limits: {
          fiveHour: { usedPercent: quota ? 3 : 91, resetsAt: reset5h }, weekly: { usedPercent: quota ? 1 : 6, resetsAt: resetWeek }, updatedAt: Date.now() - 4 * 60_000,
          exhausted: quota ? { until: resetWeek, message: quotaError } : undefined,
        },
      },
    ],
    running: !empty,
    queue: empty ? [] : ['Потом обнови README: раздел про мониторинг'],
    prefs: { mode: teamMode ? 'team' : 'auto', profile: 'balanced', autonomy: 'auto', autopilot: true, teamLead: 'auto', effort: 'auto', models: quota ? {} : { gemini: 'gemini-3.8-flash-high' } },
    workspace: 'my-service',
    trusted: !new URLSearchParams(location.search).has('untrusted'),
    // Default to Vietnamese; ?lang=en or ?lang=ru switches the UI.
    locale: ['en', 'ru', 'vi'].includes(new URLSearchParams(location.search).get('lang')) ? new URLSearchParams(location.search).get('lang') : 'vi',
    telegram: { state: 'on', bot: 'my_dinoroom_bot' },
    promptSettings: {
      systemPrompt: '',
      userTitle: 'CEO',
      defaultSystemPrompt: 'Bạn là {{agent}}, thành viên đội AI. Người dùng là {{user}}.\nĐồng đội: {{others}}.\nThư mục: {{cwd}}',
    },
  };
}

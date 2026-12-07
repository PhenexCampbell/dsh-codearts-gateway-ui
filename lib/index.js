/**
 * CodeArts 网关管理 —— Host 侧
 *
 * 职责：给客户端卡片提供「账号池 + Key」的增删改查路由。
 * 数据真相有两份，都在网关目录里：
 *   · ~/.dsh/codearts-gateway/keys.json                —— API Key 清单
 *   · ~/.dsh/codearts-gateway/permanent-accounts.json  —— 永久 AK/SK 账号
 *   · ~/.dsh/codearts-gateway/oauth-accounts.json      —— OAuth 账号（只读，续期会改写）
 *
 * 为什么账号操作要转发给网关的 /admin/*，而 Key 操作直接读文件：
 *   · 账号改动必须让网关的内存缓存失效（credCache = null），自己写文件网关看不见，
 *     要等 mtime 变化才重载，中间会拿旧凭证去请求。所以账号一律走网关路由。
 *   · Key 的读写网关每次都按 mtimeMs 重载，直接写文件是安全的，也免得网关没起时
 *     面板一片空白——用户最需要看面板的时候恰恰是网关出问题的时候。
 *
 * 与 workbuddy-gateway-ui 同构：ensureOrigin 校验来源、loopback 转发、不缓存。
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const name = 'codearts-gateway-ui';

/** 需要 webServer 注册路由。 */
export const inject = ['webServer'];

const BASE = '/plugins/dsh-codearts-gateway-ui';
const ROUTE_STATE = BASE + '/state';
const ROUTE_ACCOUNT_ADD = BASE + '/accounts/add';
const ROUTE_ACCOUNT_REMOVE = BASE + '/accounts/remove';
const ROUTE_ACCOUNT_RENAME = BASE + '/accounts/rename';
const ROUTE_ACCOUNT_IMPORT = BASE + '/accounts/import';
const ROUTE_CHECKIN = BASE + '/checkin';
const ROUTE_KEY_SAVE = BASE + '/keys/save';
const ROUTE_KEY_DELETE = BASE + '/keys/delete';

function readJSON(file, fallback) {
  try {
    // 剥 BOM：用户可能用记事本或 PowerShell 的 Set-Content 改过配置文件
    const text = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function writeJSONAtomic(file, value) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function modelAvailable(m, nowMs) {
  if (!m || typeof m.id !== 'string' || m.id === '') return false;
  if (m.validFrom) {
    const fromMs = typeof m.validFrom === 'number' ? m.validFrom : Date.parse(m.validFrom);
    if (Number.isFinite(fromMs) && nowMs < fromMs) return false;
  }
  if (m.validUntil) {
    const untilMs = typeof m.validUntil === 'number' ? m.validUntil : Date.parse(m.validUntil);
    if (Number.isFinite(untilMs) && nowMs >= untilMs) return false;
  }
  return true;
}

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** 把 "HH:mm" 数组收敛成合法窗口，非法则返回 null（当作不限时段）。 */
function normalizeHours(input) {
  if (input == null) return null;
  const list = Array.isArray(input) ? input : [input];
  const out = [];
  for (const w of list) {
    if (!w || typeof w !== 'object') continue;
    const start = String(w.start ?? '').trim();
    const end = String(w.end ?? '').trim();
    const re = /^([01]\d|2[0-3]):([0-5]\d)$/;
    if (!re.test(start) || !re.test(end)) continue;
    if (start === end) continue;
    out.push({ start, end });
  }
  return out.length > 0 ? out : null;
}

export function apply(ctx, config) {
  const dshHome =
    (typeof ctx.get === 'function' ? ctx.get('dshHome') : undefined) ??
    process.env.DSH_HOME ??
    path.join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh');
  const gatewayRoot = path.join(dshHome, 'codearts-gateway');
  const keysPath = path.join(gatewayRoot, 'keys.json');
  const configPath = path.join(gatewayRoot, 'config.json');
  const permanentPath = path.join(gatewayRoot, 'permanent-accounts.json');
  const oauthPath = path.join(gatewayRoot, 'oauth-accounts.json');

  const ensureOrigin = (req) => {
    const origin = req.headers.origin;
    return origin === undefined || origin.startsWith('http://127.0.0.1') || origin.startsWith('http://localhost');
  };

  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };

  const readBody = (req) =>
    new Promise((resolve, reject) => {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', reject);
    });

  /** 网关端口：以 config.json 为准，读不到退回 8788。 */
  const gatewayPort = () => {
    const cfg = readJSON(configPath, {});
    return typeof cfg.port === 'number' ? cfg.port : 8788;
  };

  /**
   * 转发给网关的 admin 路由。
   *
   * 为什么不让浏览器直连 8788：网关 admin 只允许回环地址，而 DSH 可能以远程模式
   * 打开，那时浏览器看到的 127.0.0.1 是用户自己的机器而不是这台。Host 侧永远在本机。
   */
  async function toGateway(method, urlPath, body) {
    const port = gatewayPort();
    const payload = body === undefined ? null : JSON.stringify(body);
    const ctl = AbortSignal.timeout(20000);
    try {
      const r = await fetch(`http://127.0.0.1:${port}${urlPath}`, {
        method,
        signal: ctl,
        headers: payload
          ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }
          : undefined,
        body: payload ?? undefined,
      });
      const text = await r.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { ok: false, error: text.slice(0, 300) };
      }
      return { status: r.status, body: parsed };
    } catch (e) {
      return { status: 503, body: { ok: false, error: `网关不可达：${String((e && e.message) || e)}` } };
    }
  }

  /** 一次性把面板要的东西全拿回来，避免卡片打好几个来回。 */
  const disposeState = ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_STATE,
    handler: async (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });

      const cfg = readJSON(configPath, {});
      const port = typeof cfg.port === 'number' ? cfg.port : 8788;

      // 先探活再拉账号：网关没起时不要每个账号都等 20 秒超时
      let alive = false;
      let accounts = [];
      let owned = [];
      try {
        const ctl = AbortSignal.timeout(3000);
        const h = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: ctl });
        if (h.ok) alive = true;
      } catch {
        /* 没起就是 false */
      }
      if (alive) {
        const r = await toGateway('GET', '/admin/accounts');
        if (r.body && Array.isArray(r.body.accounts)) {
          accounts = r.body.accounts;
          owned = Array.isArray(r.body.owned) ? r.body.owned : [];
        }
      } else {
        // 网关没起时至少把账号名单和种类列出来（读文件，不探余额）
        const perm = readJSON(permanentPath, { accounts: [] });
        const oauth = readJSON(oauthPath, { accounts: [] });
        accounts = []
          .concat((Array.isArray(perm.accounts) ? perm.accounts : []).map((a) => ({
            accountId: a.id, accountName: a.accountName || a.label || a.id, kind: 'permanent',
            remain: null, total: null, expiring: null, plan: null, stale: true, checkin: null,
          })))
          .concat((Array.isArray(oauth.accounts) ? oauth.accounts : []).map((a) => ({
            accountId: a.id, accountName: a.userName || a.label || a.id, kind: 'oauth',
            remain: null, total: null, expiring: null, plan: null, stale: true, checkin: null,
          })));
      }

      const keysDoc = readJSON(keysPath, { keys: [] });
      const keys = (Array.isArray(keysDoc.keys) ? keysDoc.keys : []).map((k) => ({
        key: k.key,
        name: k.name || '',
        enabled: k.enabled !== false,
        expiresAt: k.expiresAt ?? null,
        allowedHours: k.allowedHours ?? null,
        creditsPerDay: k.creditsPerDay ?? 0,
        creditsPerHour: k.creditsPerHour ?? 0,
        requestsPerDay: k.requestsPerDay ?? 0,
        requestsPerHour: k.requestsPerHour ?? 0,
        allowedModels: k.allowedModels ?? null,
        defaultModel: k.defaultModel ?? null,
        used: k.used ?? null,
      }));

      json(res, 200, {
        ok: true,
        alive,
        port,
        accounts,
        owned,
        keys,
        models: (Array.isArray(cfg.models) ? cfg.models : [])
          .filter((m) => modelAvailable(m, Date.now()))
          .map((m) => ({
            id: m.id,
            name: m.name || m.id,
            creditMultiplier: m.creditMultiplier ?? null,
            contextWindow: m.contextWindow ?? null,
            maxTokens: m.maxTokens ?? null,
            supportsImages: m.supportsImages === true,
            reasoningEfforts: Array.isArray(m.reasoningEfforts) ? m.reasoningEfforts : [],
          })),
        gateway: {
          root: gatewayRoot,
          defaultModel: cfg.defaultModel ?? null,
          minBalance: cfg.minBalance ?? null,
          affinityMaxRequests: cfg.affinityMaxRequests ?? null,
          affinityMaxCredits: cfg.affinityMaxCredits ?? null,
          affinityIdleMinutes: cfg.affinityIdleMinutes ?? null,
          filesExist: fs.existsSync(keysPath),
        },
        nowMs: Date.now(),
      });
    },
  });

  // ---------- 账号：全部转发给网关（要它清缓存） ----------
  const accountRoute = (routePath, gatewayPath, pick) =>
    ctx.webServer.register({
      kind: 'exact',
      path: routePath,
      handler: async (req, res) => {
        if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
        if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });
        let body;
        try {
          body = JSON.parse(await readBody(req));
        } catch {
          return json(res, 400, { error: 'body must be JSON' });
        }
        const payload = pick(body || {});
        if (payload && payload.error) return json(res, 400, { error: payload.error });
        const r = await toGateway('POST', gatewayPath, payload);
        return json(res, r.status, r.body);
      },
    });

  const disposeAdd = accountRoute(ROUTE_ACCOUNT_ADD, '/admin/accounts/add', (b) => {
    const ak = String(b.ak || '').trim();
    const sk = String(b.sk || '').trim();
    if (!ak || !sk) return { error: 'ak 和 sk 都必填' };
    // 路由层先挡一次，免得白跑一趟网关；网关那边还有同样的校验
    if (/^HSTA/i.test(ak)) return { error: '这是临时 STS AK（HSTA…），不能作为永久号添加' };
    return { ak, sk, label: String(b.label || '').trim() };
  });

  const disposeRemove = accountRoute(ROUTE_ACCOUNT_REMOVE, '/admin/accounts/remove', (b) => {
    const accountId = String(b.accountId || '').trim();
    if (!accountId) return { error: 'accountId 必填' };
    return { accountId };
  });

  const disposeRename = accountRoute(ROUTE_ACCOUNT_RENAME, '/admin/accounts/rename', (b) => {
    const accountId = String(b.accountId || '').trim();
    const label = String(b.label || '').trim();
    if (!accountId) return { error: 'accountId 必填' };
    if (!label) return { error: 'label 必填' };
    return { accountId, label };
  });

  const disposeImport = accountRoute(ROUTE_ACCOUNT_IMPORT, '/admin/accounts/import', (b) => {
    const text = String(b.text || '');
    if (!text.trim()) return { error: 'text 必填' };
    return { text };
  });

  const disposeCheckin = ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_CHECKIN,
    handler: async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });
      const r = await toGateway('POST', '/admin/checkin', {});
      return json(res, r.status, r.body);
    },
  });

  // ---------- Key：直接读写 keys.json（网关按 mtime 重载，不必经过它） ----------
  const disposeKeySave = ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_KEY_SAVE,
    handler: async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });

      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return json(res, 400, { error: 'body must be JSON' });
      }
      if (!body || typeof body !== 'object') return json(res, 400, { error: 'body must be an object' });

      const doc = readJSON(keysPath, { keys: [] });
      const list = Array.isArray(doc.keys) ? doc.keys : [];
      const isNew = !body.key;
      const keyValue = body.key || `sk-ca-${crypto.randomBytes(24).toString('base64url')}`;
      const existing = list.find((k) => k.key === keyValue);
      // 改个备注不能把用量清零
      const used = existing ? existing.used ?? null : null;

      // 只允许把「配置里真实存在」的模型勾进白名单，避免存进调不通的 id
      let allowedModels = null;
      if (Array.isArray(body.allowedModels) && body.allowedModels.length > 0) {
        const cfg = readJSON(configPath, {});
        const bad = body.allowedModels.filter(
          (id) => !(Array.isArray(cfg.models) ? cfg.models : []).some((m) => m && m.id === id)
        );
        if (bad.length > 0) return json(res, 400, { error: `未知模型：${bad.join(', ')}` });
        allowedModels = body.allowedModels;
      }

      const next = {
        key: keyValue,
        name: typeof body.name === 'string' ? body.name : (existing && existing.name) || '',
        enabled: body.enabled !== false,
        expiresAt: body.expiresAt === null || body.expiresAt === '' ? null : body.expiresAt ?? null,
        allowedHours: normalizeHours(body.allowedHours),
        creditsPerHour: numOrNull(body.creditsPerHour) ?? 0,
        creditsPerDay: numOrNull(body.creditsPerDay) ?? 0,
        creditTotal: numOrNull(body.creditTotal) ?? 0,
        requestsPerHour: numOrNull(body.requestsPerHour) ?? 0,
        requestsPerDay: numOrNull(body.requestsPerDay) ?? 0,
        requestsTotal: numOrNull(body.requestsTotal) ?? 0,
        tokensPerHour: numOrNull(body.tokensPerHour) ?? 0,
        tokensPerDay: numOrNull(body.tokensPerDay) ?? 0,
        tokensTotal: numOrNull(body.tokensTotal) ?? 0,
        allowedModels,
        defaultModel: body.defaultModel || null,
        used,
      };

      if (existing) list[list.indexOf(existing)] = next;
      else list.push(next);

      fs.mkdirSync(gatewayRoot, { recursive: true });
      writeJSONAtomic(keysPath, Object.assign({}, doc, { keys: list }));
      json(res, 200, { ok: true, key: keyValue, created: isNew });
    },
  });

  const disposeKeyDelete = ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_KEY_DELETE,
    handler: async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
      if (!ensureOrigin(req)) return json(res, 403, { error: 'origin-not-trusted' });
      let body;
      try {
        body = JSON.parse(await readBody(req));
      } catch {
        return json(res, 400, { error: 'body must be JSON' });
      }
      const doc = readJSON(keysPath, { keys: [] });
      const before = Array.isArray(doc.keys) ? doc.keys.length : 0;
      doc.keys = (Array.isArray(doc.keys) ? doc.keys : []).filter((k) => k.key !== (body && body.key));
      writeJSONAtomic(keysPath, doc);
      json(res, 200, { ok: true, removed: before - doc.keys.length });
    },
  });

  ctx.effect(() => () => {
    disposeState?.();
    disposeAdd?.();
    disposeRemove?.();
    disposeRename?.();
    disposeImport?.();
    disposeCheckin?.();
    disposeKeySave?.();
    disposeKeyDelete?.();
  });
}

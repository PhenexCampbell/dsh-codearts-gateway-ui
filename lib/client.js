/**
 * CodeArts 网关管理 —— 客户端卡片
 *
 * 必须是 window.__ModuleLoader__.load 格式：普通 ESM 的 export 会被静默忽略。
 *
 * 交互设计取舍：
 *  · 一屏两块：上半「账号池」（余额/临期/签到），下半「API Key」（限额/白名单）
 *  · 账号只有两种，且行为不同：permanent 能改能删；oauth 只能改名（ak/refresh_token
 *    会随续期轮换，手改会直接把它弄坏，所以后端拒绝、前端也不给入口）
 *  · 编辑走内联展开，不弹模态框——DSH 卡片区域窄，弹层容易超出可视区
 *  · 限额留空 = 不限（网关判据是 cap > 0 才生效）
 */

window.__ModuleLoader__.load({
  id: 'dsh-codearts-gateway-ui',
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' });

    const react = require('react');
    const h = react.createElement;

    const BASE = '/plugins/dsh-codearts-gateway-ui';
    const URL_STATE = BASE + '/state';
    const URL_ACC_ADD = BASE + '/accounts/add';
    const URL_ACC_REMOVE = BASE + '/accounts/remove';
    const URL_ACC_RENAME = BASE + '/accounts/rename';
    const URL_ACC_IMPORT = BASE + '/accounts/import';
    const URL_CHECKIN = BASE + '/checkin';
    const URL_KEY_SAVE = BASE + '/keys/save';
    const URL_KEY_DELETE = BASE + '/keys/delete';

    const CARD_KEYS = ['dsh-codearts-gateway-ui', 'include:dsh-codearts-gateway-ui', 'codearts-gateway-ui'];

    // 设置面板里那一栏的 id。必须是「本插件自己拥有的稳定字符串」，
    // 不能用 Loader entry id（include:xxx）——那个随部署变。
    const SETTINGS_SECTION_ID = 'codearts-gateway-ui';

    // 左侧边栏「CodeArts」入口的 id。宿主按这个 id 去 `main` 槽里找同名 key
    // 渲染主面板，所以两半（sidebar.panellist 的 id / main 的 key）必须同名。
    const PANEL_ID = 'codearts-gateway-ui';

    const S = {
      label: { width: 92, fontSize: 12, opacity: 0.75, flex: '0 0 auto' },
      input: {
        width: '100%',
        padding: '4px 6px',
        fontSize: 12,
        background: 'rgba(128,128,128,.12)',
        border: '1px solid rgba(128,128,128,.25)',
        borderRadius: 4,
        color: 'inherit',
        boxSizing: 'border-box',
      },
      row: { display: 'flex', alignItems: 'center', gap: 8, padding: '3px 0' },
      card: {
        border: '1px solid rgba(128,128,128,.22)',
        borderRadius: 6,
        padding: 10,
        marginBottom: 8,
      },
      btn: {
        padding: '3px 10px',
        fontSize: 12,
        borderRadius: 4,
        border: '1px solid rgba(128,128,128,.3)',
        background: 'rgba(128,128,128,.12)',
        color: 'inherit',
        cursor: 'pointer',
      },
      btnPrimary: {
        padding: '3px 10px',
        fontSize: 12,
        borderRadius: 4,
        border: '1px solid rgba(79,142,247,.5)',
        background: 'rgba(79,142,247,.18)',
        color: 'inherit',
        cursor: 'pointer',
      },
      btnDanger: {
        padding: '3px 10px',
        fontSize: 12,
        borderRadius: 4,
        border: '1px solid rgba(229,72,77,.45)',
        background: 'rgba(229,72,77,.12)',
        color: '#e5484d',
        cursor: 'pointer',
      },
      small: { fontSize: 11, opacity: 0.75 },
      mono: { fontFamily: 'ui-monospace,Consolas,monospace', fontSize: 11 },
      tag: {
        fontSize: 10,
        padding: '1px 5px',
        borderRadius: 3,
        border: '1px solid rgba(128,128,128,.35)',
        opacity: 0.9,
      },
      sectionTitle: {
        fontSize: 12,
        fontWeight: 700,
        margin: '12px 0 6px',
        opacity: 0.9,
      },
    };

    /** 原生控件（select/time/datetime-local）在深色下的配色。 */
    function isDarkTheme() {
      try {
        const bg = getComputedStyle(document.body).backgroundColor;
        const m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(bg || '');
        if (!m) return true;
        const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
        return lum < 128;
      } catch {
        return true;
      }
    }
    function nativeControlColors() {
      return isDarkTheme()
        ? { scheme: 'dark', bg: '#252525', fg: '#e8e8e8' }
        : { scheme: 'light', bg: '#ffffff', fg: '#1a1a1a' };
    }

    function fmt2(v) {
      if (v === null || v === undefined) return '—';
      const n = Number(v);
      if (!Number.isFinite(n)) return '—';
      return (Math.round(n * 100) / 100).toFixed(2);
    }

    function fmtNum(v) {
      if (v === null || v === undefined || v === '') return '不限';
      return String(v);
    }

    function fmtTime(ms) {
      if (!ms) return '';
      try {
        return new Date(ms).toLocaleString('zh-CN', {
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch {
        return '';
      }
    }

    function copyText(text) {
      return new Promise(function (resolve) {
        const fallback = function () {
          try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.position = 'fixed';
            ta.style.left = '-9999px';
            document.body.appendChild(ta);
            ta.select();
            const ok = document.execCommand('copy');
            document.body.removeChild(ta);
            resolve(!!ok);
          } catch {
            resolve(false);
          }
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(() => resolve(true), fallback);
        } else {
          fallback();
        }
      });
    }

    /** 一个账号的展示行。 */
    function AccountRow(props) {
      const { a, busy, onRemove, onRename, isDark } = props;
      const [renaming, setRenaming] = react.useState(false);
      const [label, setLabel] = react.useState(a.accountName || '');

      const kindLabel = a.kind === 'oauth' ? 'OAuth' : 'AK/SK';
      const kindTitle =
        a.kind === 'oauth'
          ? 'OAuth 账号：ak/refresh_token 会随续期自动轮换，只能改名，不能手改凭证'
          : '永久 AK/SK 账号：可直接签名调用，可改可删';

      const remainColor = Number(a.remain) <= 0 ? '#e5484d' : Number(a.remain) < 200 ? '#f76b15' : 'inherit';
      const expColor = Number(a.expiring) > 0 ? '#f76b15' : 'inherit';

      const dot = a.stale ? '#888' : Number(a.remain) <= 0 ? '#e5484d' : '#30a46c';

      return h(
        'div',
        { style: S.card },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' } },
          h('span', { style: { color: dot, fontSize: 13, lineHeight: 1 } }, '●'),
          renaming
            ? h('input', {
                value: label,
                style: Object.assign({}, S.input, { width: 160 }),
                onChange: (e) => setLabel(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter') onRename(a.accountId, label);
                },
              })
            : h('span', { style: { fontWeight: 600, fontSize: 13 } }, a.accountName || a.accountId),
          h('span', { style: S.tag, title: kindTitle }, kindLabel),
          a.plan ? h('span', { style: S.small }, a.plan) : null,
          a.stale ? h('span', { style: Object.assign({}, S.small, { color: '#f76b15' }) }, '余额未刷新') : null,
          h('div', { style: { flex: 1 } }),
          renaming
            ? h(
                'span',
                { style: { display: 'flex', gap: 6 } },
                h(
                  'button',
                  {
                    style: S.btnPrimary,
                    disabled: busy,
                    onClick: () => {
                      onRename(a.accountId, label);
                      setRenaming(false);
                    },
                  },
                  '保存'
                ),
                h(
                  'button',
                  { style: S.btn, disabled: busy, onClick: () => { setRenaming(false); setLabel(a.accountName || ''); } },
                  '取消'
                )
              )
            : h('button', { style: S.btn, disabled: busy, onClick: () => setRenaming(true) }, '改名'),
          h('button', { style: S.btnDanger, disabled: busy, onClick: () => onRemove(a) }, '删除')
        ),

        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 16px', fontSize: 12 } },
          h(
            'span',
            { style: { color: remainColor, fontWeight: Number(a.remain) < 200 ? 600 : 400 } },
            '剩余 ' + fmt2(a.remain) + (a.total != null ? ' / ' + fmt2(a.total) : '')
          ),
          h(
            'span',
            { style: { color: expColor }, title: '今日临期：当天不用就作废（签到分优先被扣）' },
            '临期 ' + (Number(a.expiring) > 0 ? fmt2(a.expiring) : '—')
          ),
          h(
            'span',
            null,
            '签到 ' +
              (a.checkin && a.checkin.claimedToday
                ? '✓ 已签'
                : a.checkin && Array.isArray(a.checkin.claimable) && a.checkin.claimable.length > 0
                  ? '可签 ' + a.checkin.claimable.length + ' 项'
                  : '—')
          ),
          h('span', { style: { opacity: 0.5, fontFamily: 'ui-monospace,monospace', fontSize: 10 } }, a.accountId)
        )
      );
    }

    /** 一个 Key 的展示行。 */
    function KeyRow(props) {
      const { k, models, editing, setEditing, busy, onToggle, onRemove, onSave, port } = props;
      const used = k.used || {};
      const nowMs = Date.now();
      const hourStart = Math.floor(nowMs / 3600000) * 3600000;
      const hour = used.hourBucket && used.hourBucket.atMs === hourStart ? used.hourBucket : null;
      const today = used.day === new Date(nowMs).toDateString() ? used : null;
      const dotColor = k.enabled === false ? '#888' : '#30a46c';

      return h(
        'div',
        { key: k.key, style: S.card },
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6, flexWrap: 'wrap' } },
          h('span', { style: { color: dotColor, fontSize: 13, lineHeight: 1 } }, '●'),
          h('span', { style: { fontWeight: 600, fontSize: 13 } }, k.name || '(未命名)'),
          k.enabled === false
            ? h('span', { style: Object.assign({}, S.small, { color: '#888' }) }, '已停用')
            : null,
          k.allowedHours && k.allowedHours.length
            ? h(
                'span',
                { style: Object.assign({}, S.small, { color: '#4f8ef7' }) },
                k.allowedHours.map((w) => w.start + '-' + w.end).join(',')
              )
            : null,
          h('div', { style: { flex: 1 } }),
          h('button', { style: S.btn, disabled: busy, onClick: () => onToggle(k) }, k.enabled === false ? '启用' : '停用'),
          h('button', { style: S.btn, disabled: busy, onClick: () => setEditing({ key: k.key, form: formOf(k), isNew: false }) }, '编辑'),
          h('button', { style: S.btnDanger, disabled: busy, onClick: () => onRemove(k.key) }, '删除')
        ),
        h('div', { style: Object.assign({}, S.mono, { opacity: 0.5, marginBottom: 6, wordBreak: 'break-all' }) }, k.key),
        h(
          'div',
          { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 14px', fontSize: 11, opacity: 0.8 } },
          h('span', null, '本小时 积分 ' + fmtNum(hour ? hour.credits : 0) + '/ ' + fmtNum(k.creditsPerHour)),
          h('span', null, '今日 积分 ' + fmtNum(today ? today.credits : 0) + ' / ' + fmtNum(k.creditsPerDay)),
          h('span', null, '总量 积分 ' + fmt2(used.creditsTotal) + ' / ' + fmtNum(k.creditTotal)),
          h('span', null, '今日请求 ' + fmtNum(today ? today.requests : 0) + ' / ' + fmtNum(k.requestsPerDay)),
          h('span', null, '今日 token ' + fmtNum(today ? today.tokens : 0) + ' / ' + fmtNum(k.tokensPerDay)),
          used.lastUsedAt ? h('span', { style: { opacity: 0.6 } }, '最后使用 ' + fmtTime(used.lastUsedAt)) : null
        ),
        k.allowedModels
          ? h(
              'div',
              { style: Object.assign({}, S.small, { marginTop: 4 }) },
              '仅允许：' + (k.allowedModels.length ? k.allowedModels.join(', ') : '（无，全部禁用）')
            )
          : null,
        h(
          'div',
          { style: Object.assign({}, S.small, { marginTop: 4 }) },
          '客户端 Base URL：http://127.0.0.1:' + port + '/v1'
        )
      );
    }

    function emptyForm(defaultModel) {
      return {
        key: '',
        name: '',
        enabled: true,
        expiresAt: '',
        hourStart: '09:00',
        hourEnd: '18:00',
        useHours: false,
        creditsPerHour: '',
        creditsPerDay: '',
        creditTotal: '',
        requestsPerHour: '',
        requestsPerDay: '',
        requestsTotal: '',
        tokensPerHour: '',
        tokensPerDay: '',
        tokensTotal: '',
        allowedModels: null,
        defaultModel: defaultModel || '',
      };
    }

    function formOf(k) {
      const hrs = k.allowedHours && k.allowedHours.length > 0 ? k.allowedHours[0] : null;
      const fmtExp = (v) => {
        if (!v) return '';
        const ms = typeof v === 'number' ? v : Date.parse(v);
        if (!Number.isFinite(ms)) return '';
        const d = new Date(ms);
        const pad = (n) => String(n).padStart(2, '0');
        return (
          d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
          'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
        );
      };
      return {
        key: k.key,
        name: k.name || '',
        enabled: k.enabled !== false,
        expiresAt: fmtExp(k.expiresAt),
        hourStart: hrs ? hrs.start : '09:00',
        hourEnd: hrs ? hrs.end : '18:00',
        useHours: !!hrs,
        creditsPerHour: k.creditsPerHour ? String(k.creditsPerHour) : '',
        creditsPerDay: k.creditsPerDay ? String(k.creditsPerDay) : '',
        creditTotal: k.creditTotal ? String(k.creditTotal) : '',
        requestsPerHour: k.requestsPerHour ? String(k.requestsPerHour) : '',
        requestsPerDay: k.requestsPerDay ? String(k.requestsPerDay) : '',
        requestsTotal: k.requestsTotal ? String(k.requestsTotal) : '',
        tokensPerHour: k.tokensPerHour ? String(k.tokensPerHour) : '',
        tokensPerDay: k.tokensPerDay ? String(k.tokensPerDay) : '',
        tokensTotal: k.tokensTotal ? String(k.tokensTotal) : '',
        allowedModels: k.allowedModels || null,
        defaultModel: k.defaultModel || '',
      };
    }

    function payloadOf(f, isNew) {
      const n = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
      return {
        key: isNew ? undefined : f.key,
        name: f.name,
        enabled: f.enabled,
        expiresAt: f.expiresAt ? new Date(f.expiresAt).getTime() : null,
        allowedHours: f.useHours ? [{ start: f.hourStart, end: f.hourEnd }] : null,
        creditsPerHour: n(f.creditsPerHour),
        creditsPerDay: n(f.creditsPerDay),
        creditTotal: n(f.creditTotal),
        requestsPerHour: n(f.requestsPerHour),
        requestsPerDay: n(f.requestsPerDay),
        requestsTotal: n(f.requestsTotal),
        tokensPerHour: n(f.tokensPerHour),
        tokensPerDay: n(f.tokensPerDay),
        tokensTotal: n(f.tokensTotal),
        allowedModels: f.allowedModels && f.allowedModels.length > 0 ? f.allowedModels : null,
        defaultModel: f.defaultModel || null,
      };
    }

    function Card(props) {
      const view = props && props.view;
      const [snap, setSnap] = react.useState(null);
      const [err, setErr] = react.useState('');
      const [msg, setMsg] = react.useState('');
      const [busy, setBusy] = react.useState(false);
      const [editing, setEditing] = react.useState(null);
      const [adding, setAdding] = react.useState(null); // { ak, sk, label }
      const [importing, setImporting] = react.useState(null); // string

      const load = react.useCallback(function () {
        return fetch(URL_STATE, { headers: { accept: 'application/json' } })
          .then((r) => r.json())
          .then((j) => {
            setSnap(j);
            setErr('');
          })
          .catch((e) => setErr(String((e && e.message) || e)));
      }, []);

      react.useEffect(
        function () {
          load();
          const t = setInterval(load, 20000);
          return function () {
            clearInterval(t);
          };
        },
        [load]
      );

      const post = (url, body) =>
        fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        }).then((r) => r.json().then((j) => ({ ok: r.ok, j })));

      function run(fn, okText) {
        setBusy(true);
        setErr('');
        setMsg('');
        return fn()
          .then((r) => {
            if (r && r.ok === false && r.j) throw new Error((r.j && r.j.error) || '操作失败');
            if (r && r.ok === false) throw new Error((r.j && r.j.error) || '操作失败');
            if (okText) setMsg(okText);
            return load();
          })
          .catch((e) => setErr(String((e && e.message) || e)))
          .then(() => setBusy(false));
      }

      function removeAccount(a) {
        if (!window.confirm('确定删除账号「' + (a.accountName || a.accountId) + '」？')) return;
        run(() => post(URL_ACC_REMOVE, { accountId: a.accountId }), '账号已删除');
      }

      function renameAccount(accountId, label) {
        if (!label) return;
        run(() => post(URL_ACC_RENAME, { accountId, label }), '已改名');
      }

      function addAccount() {
        const f = adding || {};
        run(() => post(URL_ACC_ADD, { ak: f.ak, sk: f.sk, label: f.label }), '账号已添加').then(() => setAdding(null));
      }

      function doImport() {
        run(() => post(URL_ACC_IMPORT, { text: importing || '' }), '导入完成').then(() => setImporting(null));
      }

      function doCheckin() {
        run(() => post(URL_CHECKIN, {}), '签到已执行');
      }

      function saveKey(form, isNew) {
        run(() => post(URL_KEY_SAVE, payloadOf(form, isNew)), '已保存').then(() => setEditing(null));
      }

      function toggleKey(k) {
        const body = {
          key: k.key,
          name: k.name || '',
          enabled: k.enabled === false,
          expiresAt: k.expiresAt == null ? null : k.expiresAt,
          allowedHours: k.allowedHours == null ? null : k.allowedHours,
          creditsPerHour: k.creditsPerHour == null ? null : k.creditsPerHour,
          creditsPerDay: k.creditsPerDay == null ? null : k.creditsPerDay,
          creditTotal: k.creditTotal == null ? null : k.creditTotal,
          requestsPerHour: k.requestsPerHour == null ? null : k.requestsPerHour,
          requestsPerDay: k.requestsPerDay == null ? null : k.requestsPerDay,
          requestsTotal: k.requestsTotal == null ? null : k.requestsTotal,
          tokensPerHour: k.tokensPerHour == null ? null : k.tokensPerHour,
          tokensPerDay: k.tokensPerDay == null ? null : k.tokensPerDay,
          tokensTotal: k.tokensTotal == null ? null : k.tokensTotal,
          allowedModels: k.allowedModels == null ? null : k.allowedModels,
          defaultModel: k.defaultModel == null ? null : k.defaultModel,
        };
        run(() => post(URL_KEY_SAVE, body));
      }

      function removeKey(key) {
        if (!window.confirm('确定删除这个 Key？用它的客户端会立刻失效。')) return;
        run(() => post(URL_KEY_DELETE, { key }), 'Key 已删除');
      }

      const accounts = (snap && snap.accounts) || [];
      const keys = (snap && snap.keys) || [];
      const models = (snap && snap.models) || [];
      const gw = (snap && snap.gateway) || {};
      const port = (snap && snap.port) || 8788;

      // ---- summary ----
      if (view === 'summary') {
        const alive = snap && snap.alive;
        const totalRemain = accounts.reduce((s, a) => s + (Number(a.remain) || 0), 0);
        return h(
          'span',
          null,
          (alive ? '● 运行中' : '○ 未运行') +
            '　' + accounts.length + ' 个号' +
            (accounts.length > 0 ? '　剩余 ' + fmt2(totalRemain) : '')
        );
      }

      if (!snap && !err) return h('div', { style: { padding: 12, opacity: 0.6 } }, '读取中…');

      const isDark = isDarkTheme();
      const nc = nativeControlColors();

      function field(label, node) {
        return h('div', { style: S.row, key: label }, h('div', { style: S.label }, label), node);
      }

      function textInput(value, onChange, placeholder, type) {
        const t = type || 'text';
        const isNative = t === 'time' || t === 'date' || t === 'datetime-local';
        return h('input', {
          type: t,
          value,
          placeholder: placeholder || '',
          style: isNative ? Object.assign({}, S.input, { colorScheme: nc.scheme, color: nc.fg }) : S.input,
          disabled: busy,
          onChange: (e) => onChange(e.target.value),
        });
      }

      function renderKeyForm(ed) {
        const f = ed.form;
        const patch = (k) => (v) => setEditing({ key: ed.key, isNew: ed.isNew, form: Object.assign({}, f, { [k]: v }) });
        return h(
          'div',
          { style: Object.assign({}, S.card, { borderColor: 'rgba(79,142,247,.5)' }) },
          h('div', { style: { fontWeight: 600, fontSize: 12, marginBottom: 6 } }, ed.isNew ? '新增 Key' : '编辑 Key'),
          field('名称', textInput(f.name, patch('name'), '例如：自己用')),
          field(
            '启停',
            h(
              'label',
              { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 } },
              h('input', {
                type: 'checkbox',
                checked: f.enabled,
                disabled: busy,
                onChange: (e) => patch('enabled')(e.target.checked),
              }),
              f.enabled ? '启用' : '停用（网关按 403 拒绝）'
            )
          ),
          field(
            '时段',
            h(
              'div',
              { style: { display: 'flex', gap: 6, alignItems: 'center' } },
              h('input', {
                type: 'checkbox',
                checked: f.useHours,
                disabled: busy,
                onChange: (e) => patch('useHours')(e.target.checked),
              }),
              f.useHours ? textInput(f.hourStart, patch('hourStart'), '', 'time') : null,
              f.useHours ? textInput(f.hourEnd, patch('hourEnd'), '', 'time') : null
            )
          ),
          field(
            '今日额度',
            h(
              'div',
              { style: { display: 'flex', gap: 6, flex: 1 } },
              textInput(f.creditsPerDay, patch('creditsPerDay'), '积分'),
              textInput(f.requestsPerDay, patch('requestsPerDay'), '请求数'),
              textInput(f.tokensPerDay, patch('tokensPerDay'), 'token')
            )
          ),
          field(
            '本小时',
            h(
              'div',
              { style: { display: 'flex', gap: 6, flex: 1 } },
              textInput(f.creditsPerHour, patch('creditsPerHour'), '积分'),
              textInput(f.requestsPerHour, patch('requestsPerHour'), '请求数'),
              textInput(f.tokensPerHour, patch('tokensPerHour'), 'token')
            )
          ),
          field(
            '总量',
            h(
              'div',
              { style: { display: 'flex', gap: 6, flex: 1 } },
              textInput(f.creditTotal, patch('creditTotal'), '积分'),
              textInput(f.requestsTotal, patch('requestsTotal'), '请求数'),
              textInput(f.tokensTotal, patch('tokensTotal'), 'token')
            )
          ),
          field(
            '使用时段',
            textInput(
              f.defaultModel,
              patch('defaultModel'),
              '默认模型（留空用网关默认 ' + (gw.defaultModel || '') + '）'
            )
          ),
          field(
            '可用模型',
            h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: '2px 10px', fontSize: 11 } },
              h(
                'label',
                { style: { display: 'flex', alignItems: 'center', gap: 4 } },
                h('input', {
                  type: 'checkbox',
                  checked: f.allowedModels === null,
                  disabled: busy,
                  onChange: (e) => patch('allowedModels')(e.target.checked ? null : []),
                }),
                '全部模型'
              ),
              f.allowedModels
                ? models.map((m) =>
                    h(
                      'label',
                      { key: m.id, style: { display: 'flex', alignItems: 'center', gap: 4 } },
                      h('input', {
                        type: 'checkbox',
                        checked: f.allowedModels.indexOf(m.id) !== -1,
                        disabled: busy,
                        onChange: (e) => {
                          const cur = f.allowedModels || [];
                          patch('allowedModels')(e.target.checked ? cur.concat([m.id]) : cur.filter((x) => x !== m.id));
                        },
                      }),
                      m.id
                    )
                  )
                : null
            )
          ),
          h(
            'div',
            { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 } },
            h('button', { style: S.btn, disabled: busy, onClick: () => setEditing(null) }, '取消'),
            h('button', { style: S.btnPrimary, disabled: busy, onClick: () => saveKey(f, ed.isNew) }, busy ? '保存中…' : '保存')
          )
        );
      }

      return h(
        'div',
        {
          // 这个面板同时挂在两处：设置面板的一栏（宿主自己给宽高、外层滚），
          // 以及左侧边栏 `main` 槽位（宿主给满高容器、overflow 由宿主控制）。
          // 后者若不自撑高度就会：「高 auto」时外层照旧滚（可用），
          // 满高容器时内容比容器高却谁都不滚，底部的 Key 区永远看不到。
          // 所以 height:100% + overflowY:auto，两种容器都不坏；
          // minHeight:0 是 flex 子项能真正滚起来的必要条件。
          style: {
            padding: '4px 0 12px',
            maxWidth: 1180,
            margin: '0 auto',
            height: '100%',
            minHeight: 0,
            boxSizing: 'border-box',
            overflowY: 'auto',
            overflowX: 'hidden',
          },
        },

        // ---- 顶部状态 ----
        h(
          'div',
          { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8, fontSize: 12, flexWrap: 'wrap' } },
          h(
            'span',
            { style: { color: snap.alive ? '#30a46c' : '#e5484d', fontWeight: 600 } },
            snap.alive ? '● 网关运行中' : '○ 网关未运行'
          ),
          h('span', { style: S.small }, accounts.length + ' 个账号　端口 ' + port),
          h('div', { style: { flex: 1 } }),
          h('button', { style: S.btnPrimary, disabled: busy, onClick: doCheckin }, '一键签到'),
          h('button', {
            style: S.btn,
            disabled: busy,
            onClick: () => setAdding({ ak: '', sk: '', label: '' }),
          }, '+ 加号'),
          h('button', {
            style: S.btn,
            disabled: busy,
            onClick: () => setImporting(''),
          }, '批量导入')
        ),

        err ? h('div', { style: { color: '#e5484d', fontSize: 12, marginBottom: 8 } }, err) : null,
        msg ? h('div', { style: { color: '#30a46c', fontSize: 12, marginBottom: 8 } }, msg) : null,

        // ---- 加号表单 ----
        adding
          ? h(
              'div',
              { style: Object.assign({}, S.card, { borderColor: 'rgba(79,142,247,.5)' }) },
              h('div', { style: { fontWeight: 600, fontSize: 12, marginBottom: 6 } }, '添加永久 AK/SK 账号'),
              h(
                'div',
                { style: Object.assign({}, S.small, { marginBottom: 6, opacity: 0.7 }) },
                '只收永久 AK/SK。HSTA… 开头的临时 STS 需要 OAuth 那套（会随续期轮换），不能手工添加。'
              ),
              field('备注名', textInput(adding.label, (v) => setAdding(Object.assign({}, adding, { label: v })), '例如 hw012345')),
              field('AK', textInput(adding.ak, (v) => setAdding(Object.assign({}, adding, { ak: v })), 'Access Key Id')),
              field('SK', textInput(adding.sk, (v) => setAdding(Object.assign({}, adding, { sk: v })), 'Secret Access Key')),
              h(
                'div',
                { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 } },
                h('button', { style: S.btn, disabled: busy, onClick: () => setAdding(null) }, '取消'),
                h('button', { style: S.btnPrimary, disabled: busy, onClick: addAccount }, busy ? '添加中…' : '添加')
              )
            )
          : null,

        // ---- 批量导入 ----
        importing !== null
          ? h(
              'div',
              { style: Object.assign({}, S.card, { borderColor: 'rgba(79,142,247,.5)' }) },
              h('div', { style: { fontWeight: 600, fontSize: 12, marginBottom: 6 } }, '批量导入'),
              h(
                'div',
                { style: Object.assign({}, S.small, { marginBottom: 6, opacity: 0.7 }) },
                '三种都认：JSON 数组/对象、华为 credentials.csv（AK/SK 两列）、每行 "AK,SK"。自动跳过表头与 HSTA 临时号。'
              ),
              h('textarea', {
                value: importing,
                disabled: busy,
                style: Object.assign({}, S.input, { height: 96, fontFamily: 'ui-monospace,monospace' }),
                placeholder: 'HPUAKxxxxxxxxxxxxxxxxx,yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy',
                onChange: (e) => setImporting(e.target.value),
              }),
              h(
                'div',
                { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 } },
                h('button', { style: S.btn, disabled: busy, onClick: () => setImporting(null) }, '取消'),
                h('button', { style: S.btnPrimary, disabled: busy, onClick: doImport }, busy ? '导入中…' : '导入')
              )
            )
          : null,

        // ---- 账号池 ----
        h('div', { style: S.sectionTitle }, '账号池'),
        !snap.alive
          ? h(
              'div',
              { style: Object.assign({}, S.small, { marginBottom: 8 }) },
              '网关没起，余额暂时读不到。账号名单仍可查看，启停网关由守护脚本负责。'
            )
          : null,
        accounts.length === 0
          ? h('div', { style: Object.assign({}, S.small, { padding: '8px 0' }) }, '还没有账号，点右上角「加号」或「批量导入」。')
          : accounts.map((a) =>
              h(AccountRow, {
                key: a.accountId,
                a,
                busy,
                isDark,
                onRemove: removeAccount,
                onRename: renameAccount,
              })
            ),

        // ---- API Key ----
        h('div', { style: S.sectionTitle }, 'API Key'),
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'flex-end', marginBottom: 6 } },
          h('button', {
            style: S.btnPrimary,
            disabled: busy,
            onClick: () => setEditing({ key: '', form: emptyForm(gw.defaultModel || (models[0] && models[0].id)), isNew: true }),
          }, '+ 新增 Key')
        ),
        !gw.filesExist
          ? h('div', { style: Object.assign({}, S.small, { marginBottom: 8 }) },
              '提示：还没找到 ' + (gw.root || '网关目录') + '/keys.json，保存一个 Key 后会自动创建')
          : null,
        editing && editing.isNew ? renderKeyForm(editing) : null,
        keys.length === 0
          ? h('div', { style: Object.assign({}, S.small, { padding: '8px 0' }) }, '还没有 API Key。')
          : keys.map((k) =>
              editing && !editing.isNew && editing.key === k.key
                ? renderKeyForm(editing)
                : h(KeyRow, {
                    key: k.key,
                    k,
                    models,
                    editing,
                    setEditing,
                    busy,
                    onToggle: toggleKey,
                    onRemove: removeKey,
                    onSave: saveKey,
                    port,
                  })
            ),

        // ---- 底部说明 ----
        h(
          'div',
          { style: Object.assign({}, S.small, { marginTop: 10, lineHeight: 1.7, opacity: 0.7 }) },
          h('div', null, '客户端里填：'),
          h('div', { style: S.mono }, 'Base URL：http://127.0.0.1:' + port + '/v1'),
          h('div', { style: { marginTop: 4 } }, '限额留空 = 不限。改完保存即时生效，网关无需重启（Key 按 mtime 重载）。'),
          h('div', null, '账号改动会经过网关，立刻让它的凭证缓存失效。')
        )
      );
    }

    /**
     * 左侧边栏「CodeArts」入口的图标。
     *
     * `sidebar.panellist` 的行是从**条目元数据**渲染的（label 取 register 的
     * options.label，字形来自 renderSlot(...)），组件返回 null 不会让这一行消失，
     * 只会变成一个空白但仍可点的按钮。所以图标必须真画出东西来。
     * 用纯文本字符而不是图片：这个插件不打包任何资源文件，引外部 URL 会 404。
     */
    function PanelIcon(props) {
      const edge = props && typeof props.size === 'number' && props.size > 0 ? props.size : 16;
      return h(
        'span',
        {
          style: {
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: edge,
            height: edge,
            fontSize: Math.max(10, Math.round(edge * 0.72)),
            lineHeight: 1,
          },
          'aria-hidden': 'true',
        },
        '☁'
      );
    }

    exports.name = 'codearts-gateway-ui-client';
    exports.inject = ['slots'];

    exports.apply = function apply(ctx) {
      const slots = ctx && ctx.slots;
      if (!slots || typeof slots.inject !== 'function') {
        console.error('[dsh-codearts-gateway-ui] slots service unavailable');
        return;
      }

      const registerCard = function (slotName, key) {
        try {
          return slots.inject(slotName, function () {
            return slots.register({ name: slotName, key, priority: 10 }, Card);
          });
        } catch (e) {
          console.error('[dsh-codearts-gateway-ui] register failed ' + slotName + '#' + key, e);
          return undefined;
        }
      };

      const disposers = [];
      for (const k of CARD_KEYS) {
        const d1 = registerCard('plugins.bundle.config', k);
        if (d1) disposers.push(d1);
        const d2 = registerCard('plugins.row.config', k + '#' + k);
        if (d2) disposers.push(d2);
      }

      // ---- 设置面板里的一栏（唯一稳定入口）--------------------------------
      // 为什么要有这个：上面那两个是 KEYED 槽，插件详情页拿「包名」精确匹配
      // ledger.bundles 才会渲染；同一个包换个 Loader entry id 挂载就什么都不显示，
      // 没有占位、没有报错。settings.section 是 LIST 槽，键是本插件自己拥有的 id，
      // 不存在「名字对不上」这一类问题，用户也能在和其他偏好一致的位置找到它。
      // ctx.slots.inject(name, …) 本身就是能力探测：宿主没声明这个槽就什么都不做。
      function registerSettingsSection() {
        try {
          return slots.inject('settings.section', function () {
            const own = [];
            own.push(
              slots.register(
                {
                  name: 'settings.section',
                  id: SETTINGS_SECTION_ID,
                  order: 36,
                  label: () => 'CodeArts',
                  inject: function () {
                    return { surface: 'settings' };
                  },
                },
                Card
              )
            );
            try {
              const iconInject = slots.inject('settings.section.icon', function () {
                const d = slots.register(
                  {
                    name: 'settings.section.icon',
                    id: SETTINGS_SECTION_ID,
                  },
                  function (iconProps) {
                    const edge = iconProps && typeof iconProps.size === 'number' ? iconProps.size : 16;
                    return h(
                      'div',
                      {
                        style: {
                          width: edge,
                          height: edge,
                          borderRadius: 4,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: Math.max(9, Math.round(edge * 0.62)),
                          fontWeight: 700,
                          lineHeight: 1,
                          background: 'rgba(24,144,255,.16)',
                          color: '#1890ff',
                          opacity: iconProps && iconProps.active === false ? 0.75 : 1,
                        },
                      },
                      'C'
                    );
                  }
                );
                own.push(d);
                return d;
              });
              if (typeof iconInject === 'function') own.push(iconInject);
            } catch (e) {
              console.error('[dsh-codearts-gateway-ui] settings nav icon failed (page unaffected)', e);
            }
            return function () {
              for (const d of own) {
                try { d(); } catch { /* ignore */ }
              }
            };
          });
        } catch (e) {
          console.error('[dsh-codearts-gateway-ui] register settings.section failed', e);
          return undefined;
        }
      }

      const dSettings = registerSettingsSection();
      if (dSettings) disposers.push(dSettings);

      // ---- 左侧边栏「CodeArts」入口 + 对应的主面板 --------------------------
      // 两半要注册成一对：`sidebar.panellist` 的 id 与 `main` 的 key 同名，
      // 点侧边栏那一行才会打开这张面板（宿主按 id 去 `main` 里找同 key 的条目）。
      // 只注册一半的后果：只有图标点不动，或者页面永远进不去。
      //
      // 用自建 id 而不是复用宿主的 id —— slot catalog 明确写着
      // 「a fresh id is added beside the shipped entries, while reusing a
      // shipped id puts you in THAT cell and replaces it」，复用会顶掉别人的格子。
      const registerPanel = function (slotName, options) {
        try {
          return slots.inject(slotName, function () {
            return slots.register(options, slotName === 'main' ? Card : PanelIcon);
          });
        } catch (e) {
          console.error('[dsh-codearts-gateway-ui] panel register failed ' + slotName, e);
          return undefined;
        }
      };
      const dp1 = registerPanel('sidebar.panellist', {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 4,
        label: 'CodeArts',
      });
      if (dp1) disposers.push(dp1);
      const dp2 = registerPanel('main', { name: 'main', key: PANEL_ID, priority: 10 });
      if (dp2) disposers.push(dp2);

      ctx.effect(function () {
        return function () {
          for (const d of disposers) {
            try { d(); } catch { /* ignore */ }
          }
        };
      });
    };

    return module.exports;
  },
});

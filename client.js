window.__ModuleLoader__.load({
  id: '@local/dsh-balance-usage',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect, useRef, useState } = React;
    const LOCALE_NAMESPACE = 'balanceUsage';
    const SECTION_ID = 'balance-usage';
    const BALANCE_ENDPOINT = '/api/dsh-balance-usage/balance';
    const WORKSPACES_ENDPOINT = '/api/dsh-balance-usage/workspaces';

    const dictionaries = {
      zh: {
        nav: 'API 余额与用量',
        title: 'API 余额与用量',
        refresh: '刷新',
        refreshing: '刷新中…',
        loading: '加载中…',
        'balance.title': 'API 余额',
        'balance.loading': '正在读取 API 余额…',
        'balance.refreshing': '正在刷新余额…',
        'balance.stale': '当前显示最近一次成功读取的数据。',
        'balance.available': '当前可用',
        'balance.insufficient': '当前余额不足以继续调用 API',
        'balance.updatedAt': '更新于 {time}',
        'balance.breakdown': '赠金 {granted} · 充值 {toppedUp}',
        'balance.empty': '暂无余额信息',
        'balance.error.missing.title': '未配置 DeepSeek API Key',
        'balance.error.missing.detail': '请在 DSH 的模型设置中配置官方 DeepSeek API Key。',
        'balance.error.invalid.title': 'DeepSeek API Key 无效',
        'balance.error.invalid.detail': '请在 DSH 的模型设置中检查或更新官方 DeepSeek API Key。',
        'balance.error.unavailable.title': '暂时无法解析 DeepSeek API Key',
        'balance.error.unavailable.detail': 'DSH 凭据服务暂不可用，请稍后重试或检查模型设置。',
        'balance.error.network-error.title': '无法连接 DeepSeek 余额服务',
        'balance.error.network-error.detail': '请检查网络连接后重试。',
        'balance.error.server-error.title': 'DeepSeek 余额服务暂时不可用',
        'balance.error.server-error.detail': '余额服务返回了错误，请稍后重试。',
        'balance.error.invalid-response.title': 'DeepSeek 余额响应格式错误',
        'balance.error.invalid-response.detail': '余额服务返回了无法识别的数据，请稍后重试。',
        'balance.error.unknown.title': '暂时无法读取 API 余额',
        'balance.error.unknown.detail': '请稍后重试。',
        'balance.retry': '重试',
        'balance.retry.aria': '重试读取 API 余额',
        'workspace.title': '工作区用量',
        'workspace.loading': '正在读取工作区用量…',
        'workspace.refreshing': '正在刷新工作区用量…',
        'workspace.stale': '当前显示最近一次成功读取的工作区用量。',
        'workspace.empty': '尚无工作区',
        'workspace.error.title': '暂时无法读取工作区用量',
        'workspace.error.detail': 'DSH 工作区数据暂不可用，请稍后重试。',
        'workspace.sort.label': '排序',
        'workspace.sort.trigger': '排序：{value}',
        'workspace.sort.default': '默认顺序',
        'workspace.sort.ascending': 'Token 从少到多',
        'workspace.sort.descending': 'Token 从多到少',
        'workspace.display.toggle': '切换显示',
        'workspace.expand': '展开',
        'workspace.collapse': '收起',
        'workspace.total.label': '总计用量',
        'workspace.tokens': 'tokens',
        'workspace.tokens.one': 'tokens',
        'workspace.unavailable': '暂不可用',
        'workspace.updatedAt': '更新于 {time}',
      },
      en: {
        nav: 'API balance & usage',
        title: 'API balance and usage',
        refresh: 'Refresh',
        refreshing: 'Refreshing…',
        loading: 'Loading…',
        'balance.title': 'API balance',
        'balance.loading': 'Loading API balance…',
        'balance.refreshing': 'Refreshing balance…',
        'balance.stale': 'Showing the last successfully loaded balance.',
        'balance.available': 'Available',
        'balance.insufficient': 'Insufficient balance to continue calling the API',
        'balance.updatedAt': 'Updated at {time}',
        'balance.breakdown': 'Granted {granted} · Topped up {toppedUp}',
        'balance.empty': 'No balance information',
        'balance.error.missing.title': 'DeepSeek API key not configured',
        'balance.error.missing.detail': 'Set the official DeepSeek API key in DSH model settings.',
        'balance.error.invalid.title': 'DeepSeek API key is invalid',
        'balance.error.invalid.detail': 'Check the DeepSeek API key in DSH model settings.',
        'balance.error.unavailable.title': 'Cannot resolve the DeepSeek API key',
        'balance.error.unavailable.detail': 'DSH credentials are unavailable. Try again later.',
        'balance.error.network-error.title': 'Cannot reach the DeepSeek balance service',
        'balance.error.network-error.detail': 'Check your network connection and try again.',
        'balance.error.server-error.title': 'The DeepSeek balance service is unavailable',
        'balance.error.server-error.detail': 'The service returned an error. Try again later.',
        'balance.error.invalid-response.title': 'The DeepSeek balance response is malformed',
        'balance.error.invalid-response.detail': 'Unrecognized response data. Try again later.',
        'balance.error.unknown.title': 'The API balance is temporarily unavailable',
        'balance.error.unknown.detail': 'Try again later.',
        'balance.retry': 'Retry',
        'balance.retry.aria': 'Retry loading the API balance',
        'workspace.title': 'Workspace usage',
        'workspace.loading': 'Loading workspace usage…',
        'workspace.refreshing': 'Refreshing workspace usage…',
        'workspace.stale': 'Showing the last successfully loaded workspace usage.',
        'workspace.empty': 'No workspaces yet',
        'workspace.error.title': 'Workspace usage is temporarily unavailable',
        'workspace.error.detail': 'DSH workspace data is unavailable. Try again later.',
        'workspace.sort.label': 'Sort',
        'workspace.sort.trigger': 'Sort: {value}',
        'workspace.sort.default': 'Default order',
        'workspace.sort.ascending': 'Tokens: low to high',
        'workspace.sort.descending': 'Tokens: high to low',
        'workspace.display.toggle': 'Toggle display',
        'workspace.expand': 'Expand',
        'workspace.collapse': 'Collapse',
        'workspace.total.label': 'Total usage',
        'workspace.tokens': 'tokens',
        'workspace.tokens.one': 'token',
        'workspace.unavailable': 'Unavailable',
        'workspace.updatedAt': 'Updated at {time}',
      },
    };

    const CURRENCY_SYMBOLS = Object.freeze({
      CNY: '¥',
      USD: '$',
      EUR: '€',
      GBP: '£',
      JPY: '¥',
      HKD: 'HK$',
      TWD: 'NT$',
      KRW: '₩',
      SGD: 'S$',
      AUD: 'A$',
      CAD: 'C$',
      INR: '₹',
    });

    const BALANCE_ERROR_REASONS = Object.freeze([
      'missing',
      'invalid',
      'unavailable',
      'network-error',
      'server-error',
      'invalid-response',
    ]);
    const MONEY_PATTERN = /^-?\d+(?:\.\d+)?$/u;
    const CURRENCY_PATTERN = /^[A-Z]{3}$/u;
    const WORKSPACE_SORT_OPTIONS = Object.freeze([
      { value: 'default', labelKey: 'workspace.sort.default' },
      { value: 'tokens-ascending', labelKey: 'workspace.sort.ascending' },
      { value: 'tokens-descending', labelKey: 'workspace.sort.descending' },
    ]);
    const WORKSPACE_SORT_ORDERS = Object.freeze(
      WORKSPACE_SORT_OPTIONS.map((option) => option.value),
    );
    const WORKSPACE_DEFAULT_VISIBLE_COUNT = 5;
    const TOKEN_COMPACT_THRESHOLD = 10_000n;
    const TOKEN_DECIMAL_SCALE = 100n;
    const TOKEN_UNIT_ROLLOVER = 1_000n;
    const TOKEN_UNITS = Object.freeze([
      { suffix: 'K', divisor: 1_000n },
      { suffix: 'M', divisor: 1_000_000n },
      { suffix: 'B', divisor: 1_000_000_000n },
      { suffix: 'T', divisor: 1_000_000_000_000n },
      { suffix: 'P', divisor: 1_000_000_000_000_000n },
    ]);

    const pageStyles = `
.bu-page {
  display: flex;
  flex-direction: column;
  gap: 28px;
  width: 100%;
  min-width: 0;
  padding: 8px 0;
  color: var(--dsw-alias-label-primary);
}

.bu-header {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.bu-title {
  margin: 0;
  font-size: 18px;
  line-height: 28px;
  font-weight: 500;
}

.bu-section {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.bu-section-title {
  margin: 0;
  font-size: 13px;
  line-height: 22px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.bu-secondary {
  margin: 0;
  font-size: 13px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary);
}

.bu-balance-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.bu-section-header {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  min-width: 0;
}

.bu-updated-at {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.bu-section-meta {
  display: flex;
  flex: 1 1 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.bu-currency-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

.bu-card {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  padding: 12px 16px;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}

.bu-total-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
}

.bu-total {
  font-size: 18px;
  line-height: 28px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
}

.bu-currency-code {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}

.bu-breakdown {
  font-size: 13px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary);
}

.bu-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  line-height: 18px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.bu-status::before {
  content: '';
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  corner-shape: round;
}

.bu-status-available::before {
  background: var(--dsw-alias-state-success-primary);
}

.bu-status-insufficient::before {
  background: var(--dsw-alias-state-warn-primary);
}

.bu-balance-status {
  margin-left: auto;
}

.bu-error-body {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}

.bu-error-title {
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
}

.bu-error-detail {
  margin: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}

.bu-button {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 28px;
  padding: 0 10px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px)
    var(--dsh-button-outline-color, var(--dsw-alias-border-l3));
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
}

@media (hover: hover) {
  .bu-button:not([aria-disabled='true']):hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}

.bu-button:not([aria-disabled='true']):active {
  background: var(--dsw-alias-interactive-bg-active);
}

.bu-button[aria-disabled='true'],
.bu-button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.bu-button:focus-visible {
  outline: var(--dsw-focus-ring-width) solid
    var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.bu-status-region {
  min-width: 0;
  outline: none;
}

.bu-status-region:focus-visible {
  outline: var(--dsw-focus-ring-width) solid
    var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
  border-radius: var(--dsw-radius-sm);
}

.bu-status-region:not(:empty):not(:last-child) {
  margin-bottom: 10px;
}

.bu-workspace-status {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.bu-workspace-sort {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-secondary);
}

.bu-workspace-controls {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
  min-width: 0;
}

.bu-workspace-sort-field {
  position: relative;
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
}

.bu-workspace-sort-trigger {
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 28px;
  min-width: 136px;
  max-width: 100%;
  padding: 0 10px;
  border: 0.5px solid transparent;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  box-shadow: inset 0 0 0 var(--dsh-hairline-width, 0.5px)
    var(--dsh-button-outline-color, var(--dsw-alias-border-l3));
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

@media (hover: hover) {
  .bu-workspace-sort-trigger:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}

.bu-workspace-sort-trigger:active {
  background: var(--dsw-alias-interactive-bg-active);
}

.bu-workspace-sort-trigger:focus-visible,
.bu-workspace-sort-option:focus-visible {
  outline: var(--dsw-focus-ring-width) solid
    var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));
  outline-offset: 2px;
}

.bu-workspace-sort-arrow {
  flex: none;
  width: 6px;
  height: 6px;
  margin-top: -3px;
  border-right: 1.5px solid var(--dsw-alias-label-secondary);
  border-bottom: 1.5px solid var(--dsw-alias-label-secondary);
  transform: rotate(45deg);
}

.bu-workspace-sort-trigger[aria-expanded='true'] .bu-workspace-sort-arrow {
  margin-top: 3px;
  transform: rotate(225deg);
}

.bu-workspace-sort-panel {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 100%;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, var(--dsw-radius-sm));
  background: var(--dsw-alias-bg-overlay);
  color: var(--dsw-alias-label-primary);
}

.bu-workspace-sort-panel[hidden] {
  display: none;
}

.bu-workspace-sort-option {
  box-sizing: border-box;
  min-height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  text-align: left;
  white-space: nowrap;
  cursor: pointer;
}

@media (hover: hover) {
  .bu-workspace-sort-option:hover {
    background: var(--dsw-alias-interactive-bg-hover);
  }
}

.bu-workspace-sort-option[aria-pressed='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
  font-weight: 500;
}

.bu-workspace-sort-option:focus-visible {
  outline-offset: -2px;
}

.bu-workspace-display-toggle {
  flex: none;
  white-space: nowrap;
}

.bu-workspace-display-toggle[aria-pressed='true'] {
  background: var(--dsw-alias-interactive-bg-hover);
}

.bu-workspace-results {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.bu-workspace-expand {
  display: flex;
  justify-content: center;
  min-width: 0;
}

.bu-workspace-expand-toggle {
  flex: none;
  white-space: nowrap;
}

.bu-workspace-total {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 10px;
  min-width: 0;
  padding: 12px 16px;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}

.bu-workspace-total-label {
  font-size: 13px;
  line-height: 22px;
  color: var(--dsw-alias-label-secondary);
}

.bu-workspace-total-tokens {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  font-size: 16px;
  line-height: 24px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

.bu-workspace-list {
  margin: 0;
  padding: 0 16px;
  list-style: none;
  display: flex;
  flex-direction: column;
  min-width: 0;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-xl);
  background: var(--dsw-alias-settings-card-fill);
}

.bu-workspace-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 0;
  border-bottom: 0.5px solid var(--dsw-alias-border-l2);
  min-width: 0;
}

.bu-workspace-row:last-child {
  border-bottom: none;
}

.bu-workspace-identity {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 180px;
}

.bu-workspace-name {
  font-size: 14px;
  line-height: 22px;
  font-weight: 500;
  color: var(--dsw-alias-label-primary);
  overflow-wrap: anywhere;
}

.bu-workspace-path {
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
  overflow-wrap: anywhere;
}

.bu-workspace-tokens {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  font-size: 13px;
  line-height: 22px;
  color: var(--dsw-alias-label-primary);
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

`;

    function BalanceUsageIcon({ size }) {
      const edge = typeof size === 'number' ? size : 16;
      return h(
        'svg',
        {
          width: edge,
          height: edge,
          viewBox: '0 0 36 36',
          fill: 'none',
          'aria-hidden': true,
          focusable: false,
        },
        h('circle', { cx: 18, cy: 18, r: 10, stroke: 'currentColor', strokeWidth: 2.6 }),
        h('path', {
          d: 'M13.2 22.2V19.2M18 22.2V16.5M22.8 22.2V13.8',
          stroke: 'currentColor',
          strokeWidth: 2.6,
          strokeLinecap: 'round',
        }),
      );
    }

    function currentLocale() {
      if (typeof document !== 'undefined') {
        const language = document.documentElement?.lang;
        if (typeof language === 'string' && language !== '') return language;
      }
      return 'en';
    }

    function formatMoney(amount, currency, locale) {
      const negative = amount.startsWith('-');
      const unsigned = negative ? amount.slice(1) : amount;
      const dot = unsigned.indexOf('.');
      const integer = dot === -1 ? unsigned : unsigned.slice(0, dot);
      const fraction = dot === -1 ? '' : unsigned.slice(dot + 1);
      let grouped = integer;
      let decimal = '.';
      try {
        const formatter = new Intl.NumberFormat(locale, { useGrouping: true });
        grouped = formatter.format(BigInt(integer));
        const parts = formatter.formatToParts(12345.6);
        decimal = parts.find((part) => part.type === 'decimal')?.value ?? '.';
      } catch {
        // Keep the raw digits when the locale formatter is unavailable.
      }
      const symbol = CURRENCY_SYMBOLS[currency];
      const prefix = symbol === undefined ? `${currency} ` : symbol;
      const coefficient = fraction === '' ? '' : `${decimal}${fraction}`;
      return `${negative ? '-' : ''}${prefix}${grouped}${coefficient}`;
    }

    function formatUpdatedAt(updatedAt, locale) {
      const date = new Date(updatedAt);
      if (Number.isNaN(date.getTime())) return '';
      try {
        return new Intl.DateTimeFormat(locale, {
          hour: '2-digit',
          minute: '2-digit',
        }).format(date);
      } catch {
        return '';
      }
    }

    function formatExactTokens(tokens, locale) {
      try {
        return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(tokens);
      } catch {
        return String(tokens);
      }
    }

    function formatScaledTokens(hundredths, locale) {
      const scaled = Number(hundredths) / Number(TOKEN_DECIMAL_SCALE);
      try {
        return new Intl.NumberFormat(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }).format(scaled);
      } catch {
        return scaled.toFixed(2);
      }
    }

    function formatTokens(tokens, locale) {
      const count = typeof tokens === 'bigint' ? tokens : BigInt(tokens);
      if (count < TOKEN_COMPACT_THRESHOLD) return formatExactTokens(count, locale);
      let unitIndex = 0;
      for (let index = 1; index < TOKEN_UNITS.length; index += 1) {
        if (count >= TOKEN_UNITS[index].divisor) unitIndex = index;
      }
      let step = TOKEN_UNITS[unitIndex].divisor / TOKEN_DECIMAL_SCALE;
      let hundredths = (count + (step / 2n)) / step;
      if (hundredths >= TOKEN_UNIT_ROLLOVER * TOKEN_DECIMAL_SCALE
        && unitIndex + 1 < TOKEN_UNITS.length) {
        unitIndex += 1;
        step = TOKEN_UNITS[unitIndex].divisor / TOKEN_DECIMAL_SCALE;
        hundredths = (count + (step / 2n)) / step;
      }
      return `${formatScaledTokens(hundredths, locale)}${TOKEN_UNITS[unitIndex].suffix}`;
    }

    function isBalanceEntry(value) {
      return value !== null
        && typeof value === 'object'
        && typeof value.currency === 'string'
        && CURRENCY_PATTERN.test(value.currency)
        && typeof value.totalBalance === 'string'
        && MONEY_PATTERN.test(value.totalBalance)
        && typeof value.grantedBalance === 'string'
        && MONEY_PATTERN.test(value.grantedBalance)
        && typeof value.toppedUpBalance === 'string'
        && MONEY_PATTERN.test(value.toppedUpBalance);
    }

    function isBalanceSnapshot(payload) {
      return typeof payload.updatedAt === 'string'
        && Number.isFinite(Date.parse(payload.updatedAt))
        && typeof payload.isAvailable === 'boolean'
        && Array.isArray(payload.balances)
        && payload.balances.every(isBalanceEntry);
    }

    function isWorkspaceEntry(value) {
      return value !== null
        && typeof value === 'object'
        && typeof value.id === 'string'
        && value.id !== ''
        && typeof value.title === 'string'
        && typeof value.mainDirectory === 'string'
        && (value.tokens === null
          || (Number.isSafeInteger(value.tokens) && value.tokens >= 0));
    }

    function isWorkspaceSnapshot(payload) {
      return typeof payload.updatedAt === 'string'
        && Number.isFinite(Date.parse(payload.updatedAt))
        && Array.isArray(payload.workspaces)
        && payload.workspaces.every(isWorkspaceEntry);
    }

    function remoteFailureReason(response, payload) {
      if (typeof payload.status === 'string' && payload.status !== 'ok') {
        return payload.status;
      }
      return response.ok ? 'invalid-response' : 'server-error';
    }

    function renderBalances(balances, t, locale) {
      if (balances.length === 0) {
        return h('p', { className: 'bu-secondary' }, t('balance.empty'));
      }
      return h(
        'div',
        { className: 'bu-currency-list' },
        balances.map((balance, index) => h(
          'div',
          { key: `${balance.currency}-${index}`, className: 'bu-card' },
          h(
            'div',
            { className: 'bu-total-row' },
            h('span', { className: 'bu-total' }, formatMoney(
              balance.totalBalance,
              balance.currency,
              locale,
            )),
            h('span', { className: 'bu-currency-code' }, balance.currency),
          ),
          h(
            'div',
            { className: 'bu-breakdown' },
            t('balance.breakdown', {
              granted: formatMoney(balance.grantedBalance, balance.currency, locale),
              toppedUp: formatMoney(balance.toppedUpBalance, balance.currency, locale),
            }),
          ),
        )),
      );
    }

    function renderBalanceError(reason, t, onRetry) {
      const key = BALANCE_ERROR_REASONS.includes(reason) ? reason : 'unknown';
      return h(
        'div',
        { className: 'bu-error-body' },
        h('p', { className: 'bu-error-title' }, t(`balance.error.${key}.title`)),
        h('p', { className: 'bu-error-detail' }, t(`balance.error.${key}.detail`)),
        h(
          'button',
          {
            type: 'button',
            className: 'bu-button',
            'aria-label': t('balance.retry.aria'),
            onClick: onRetry,
          },
          t('balance.retry'),
        ),
      );
    }

    function renderUpdatedAt(state, t, locale, messageKey) {
      if (state?.phase !== 'ready') return null;
      const updatedTime = formatUpdatedAt(state.data.updatedAt, locale);
      if (updatedTime === '') return null;
      return h(
        'span',
        { className: 'bu-secondary bu-updated-at' },
        t(messageKey, { time: updatedTime }),
      );
    }

    function renderBalanceMeta(state, t, locale) {
      if (state?.phase !== 'ready') return [];
      const data = state.data;
      const meta = [];
      const updatedAt = renderUpdatedAt(state, t, locale, 'balance.updatedAt');
      if (updatedAt !== null) meta.push(updatedAt);
      meta.push(h(
        'span',
        {
          className: data.isAvailable
            ? 'bu-status bu-status-available bu-balance-status'
            : 'bu-status bu-status-insufficient bu-balance-status',
        },
        t(data.isAvailable ? 'balance.available' : 'balance.insufficient'),
      ));
      return meta;
    }

    function renderBalanceState(state, t, locale, onRetry) {
      if (state?.phase === 'ready') {
        const data = state.data;
        return h(
          'div',
          { className: 'bu-balance-body' },
          state.refreshing === true
            ? h('p', { className: 'bu-secondary' }, t('balance.refreshing'))
            : null,
          state.reason !== undefined
            ? h('p', { className: 'bu-secondary' }, t('balance.stale'))
            : null,
          renderBalances(data.balances, t, locale),
          state.reason !== undefined ? renderBalanceError(state.reason, t, onRetry) : null,
        );
      }
      if (state?.phase === 'error') {
        return renderBalanceError(state.reason, t, onRetry);
      }
      return h('p', { className: 'bu-secondary' }, t('balance.loading'));
    }

    function selectBalanceState(state) {
      return state;
    }

    function duplicateWorkspaceTitles(workspaces) {
      const counts = new Map();
      for (const workspace of workspaces) {
        counts.set(workspace.title, (counts.get(workspace.title) ?? 0) + 1);
      }
      return new Set(
        [...counts.entries()]
          .filter(([, count]) => count > 1)
          .map(([title]) => title),
      );
    }

    function sortWorkspaces(workspaces, sortOrder) {
      const ascending = sortOrder === 'tokens-ascending';
      const descending = sortOrder === 'tokens-descending';
      if (!ascending && !descending) return workspaces;
      const direction = ascending ? 1 : -1;
      return workspaces
        .map((workspace, index) => ({ workspace, index }))
        .sort((left, right) => {
          const leftUnavailable = left.workspace.tokens === null;
          const rightUnavailable = right.workspace.tokens === null;
          if (leftUnavailable || rightUnavailable) {
            if (leftUnavailable && rightUnavailable) return left.index - right.index;
            return leftUnavailable ? 1 : -1;
          }
          if (left.workspace.tokens !== right.workspace.tokens) {
            return (left.workspace.tokens < right.workspace.tokens ? -1 : 1) * direction;
          }
          return left.index - right.index;
        })
        .map((entry) => entry.workspace);
    }

    function renderWorkspaceSort(sortOrder, isOpen, t, controls) {
      const selected = WORKSPACE_SORT_OPTIONS
        .find((option) => option.value === sortOrder) ?? WORKSPACE_SORT_OPTIONS[0];
      const selectedLabel = t(selected.labelKey);
      return h(
        'span',
        { className: 'bu-workspace-sort' },
        h('span', { className: 'bu-workspace-sort-label' }, t('workspace.sort.label')),
        h(
          'span',
          {
            ref: controls.containerRef,
            className: 'bu-workspace-sort-field',
            onBlur: controls.onBlur,
            onKeyDown: controls.onKeyDown,
          },
          h(
            'button',
            {
              ref: controls.triggerRef,
              type: 'button',
              className: 'bu-workspace-sort-trigger',
              'aria-label': t('workspace.sort.trigger', { value: selectedLabel }),
              'aria-expanded': isOpen,
              'aria-controls': 'bu-workspace-sort-panel',
              onClick: controls.onToggle,
            },
            h('span', null, selectedLabel),
            h('span', {
              className: 'bu-workspace-sort-arrow',
              'aria-hidden': true,
            }),
          ),
          h(
            'div',
            {
              id: 'bu-workspace-sort-panel',
              role: 'group',
              className: 'bu-workspace-sort-panel',
              'aria-label': t('workspace.sort.label'),
              hidden: !isOpen,
            },
            WORKSPACE_SORT_OPTIONS.map((option) => h(
              'button',
              {
                key: option.value,
                type: 'button',
                className: 'bu-workspace-sort-option',
                'data-workspace-sort': option.value,
                'aria-pressed': option.value === sortOrder,
                onClick: () => controls.onSelect(option.value),
              },
              t(option.labelKey),
            )),
          ),
        ),
      );
    }

    function renderWorkspaceTokenCount(tokens, t, locale, displayMode) {
      const displayValue = displayMode === 'detailed'
        ? formatExactTokens(tokens, locale)
        : formatTokens(tokens, locale);
      return [
        h(
          'span',
          {
            key: 'value',
            className: 'bu-workspace-token-value',
          },
          displayValue,
        ),
        h(
          'span',
          { key: 'unit' },
          t(tokens === 1 || tokens === 1n ? 'workspace.tokens.one' : 'workspace.tokens'),
        ),
      ];
    }

    function sumWorkspaceTokens(workspaces) {
      let total = 0n;
      let counted = 0;
      for (const workspace of workspaces) {
        if (workspace.tokens === null) continue;
        total += BigInt(workspace.tokens);
        counted += 1;
      }
      return counted === 0 ? null : total;
    }

    function renderWorkspaceTotal(state, t, locale, displayMode) {
      if (state?.phase !== 'ready' || state.data.workspaces.length === 0) return null;
      const total = sumWorkspaceTokens(state.data.workspaces);
      return h(
        'div',
        { className: 'bu-workspace-total' },
        h('span', { className: 'bu-workspace-total-label' }, t('workspace.total.label')),
        h(
          'span',
          { className: 'bu-workspace-total-tokens' },
          total === null
            ? t('workspace.unavailable')
            : renderWorkspaceTokenCount(total, t, locale, displayMode),
        ),
      );
    }

    function renderWorkspaceList(workspaces, duplicates, t, locale, displayMode) {
      return h(
        'ul',
        { id: 'bu-workspace-list', className: 'bu-workspace-list' },
        workspaces.map((workspace) => h(
          'li',
          { key: workspace.id, className: 'bu-workspace-row' },
          h(
            'div',
            { className: 'bu-workspace-identity' },
            h('span', { className: 'bu-workspace-name' }, workspace.title),
            duplicates.has(workspace.title) && workspace.mainDirectory !== ''
              ? h('span', { className: 'bu-workspace-path' }, workspace.mainDirectory)
              : null,
          ),
          h(
            'span',
            { className: 'bu-workspace-tokens' },
            workspace.tokens === null
              ? t('workspace.unavailable')
              : renderWorkspaceTokenCount(workspace.tokens, t, locale, displayMode),
          ),
        )),
      );
    }

    function renderWorkspaceError(t) {
      return h(
        'div',
        { className: 'bu-error-body' },
        h('p', { className: 'bu-error-title' }, t('workspace.error.title')),
        h('p', { className: 'bu-error-detail' }, t('workspace.error.detail')),
      );
    }

    function renderWorkspaceStatus(state, t) {
      if (state?.phase === 'ready') {
        const data = state.data;
        const children = [];
        if (data.workspaces.length === 0) {
          children.push(h('p', { className: 'bu-secondary' }, t('workspace.empty')));
        }
        if (state.refreshing === true) {
          children.push(h('p', { className: 'bu-secondary' }, t('workspace.refreshing')));
        }
        if (state.reason !== undefined) {
          children.push(h('p', { className: 'bu-secondary' }, t('workspace.stale')));
        }
        if (state.reason !== undefined) children.push(renderWorkspaceError(t));
        if (children.length === 0) return null;
        return h('div', { className: 'bu-workspace-status' }, ...children);
      }
      if (state?.phase === 'error') return renderWorkspaceError(t);
      return h('p', { className: 'bu-secondary' }, t('workspace.loading'));
    }

    function renderWorkspaceContent(
      state,
      t,
      locale,
      sortOrder,
      displayMode,
      expanded,
      onToggleExpanded,
    ) {
      if (state?.phase !== 'ready' || state.data.workspaces.length === 0) return null;
      const sortedWorkspaces = sortWorkspaces(state.data.workspaces, sortOrder);
      const hasMore = sortedWorkspaces.length > WORKSPACE_DEFAULT_VISIBLE_COUNT;
      const visibleWorkspaces = expanded
        ? sortedWorkspaces
        : sortedWorkspaces.slice(0, WORKSPACE_DEFAULT_VISIBLE_COUNT);
      const duplicates = duplicateWorkspaceTitles(state.data.workspaces);
      return h(
        'div',
        { className: 'bu-workspace-results' },
        renderWorkspaceList(visibleWorkspaces, duplicates, t, locale, displayMode),
        hasMore
          ? h(
            'div',
            { className: 'bu-workspace-expand' },
            h(
              'button',
              {
                type: 'button',
                className: 'bu-button bu-workspace-expand-toggle',
                'aria-expanded': expanded,
                'aria-controls': 'bu-workspace-list',
                onClick: onToggleExpanded,
              },
              t(expanded ? 'workspace.collapse' : 'workspace.expand'),
            ),
          )
          : null,
      );
    }

    function selectWorkspaceState(state) {
      return state;
    }

    function isBusyState(state) {
      return state?.phase === 'loading' || state?.refreshing === true;
    }

    function BalanceUsagePage({
      t,
      useBalance,
      useWorkspaces,
      loadBalance,
      loadWorkspaces,
    }) {
      const balanceState = useBalance(selectBalanceState);
      const workspaceState = useWorkspaces(selectWorkspaceState);
      const [workspaceSort, setWorkspaceSort] = useState('default');
      const [workspaceSortOpen, setWorkspaceSortOpen] = useState(false);
      const [workspaceDetailed, setWorkspaceDetailed] = useState(false);
      const [workspaceExpanded, setWorkspaceExpanded] = useState(false);
      const statusRef = useRef(null);
      const controllerRef = useRef(null);
      const workspaceSortRef = useRef(null);
      const workspaceSortTriggerRef = useRef(null);
      useEffect(() => {
        const controller = new AbortController();
        controllerRef.current = controller;
        void loadBalance(controller.signal);
        void loadWorkspaces(controller.signal);
        return () => {
          controller.abort();
          if (controllerRef.current === controller) controllerRef.current = null;
        };
      }, [loadBalance, loadWorkspaces]);
      const hasWorkspaceRows = workspaceState?.phase === 'ready'
        && workspaceState.data.workspaces.length > 0;
      useEffect(() => {
        if (!hasWorkspaceRows) setWorkspaceSortOpen(false);
      }, [hasWorkspaceRows]);
      const locale = currentLocale();
      const balanceBusy = isBusyState(balanceState);
      const workspaceBusy = isBusyState(workspaceState);
      const busy = balanceBusy || workspaceBusy;
      const refreshing = balanceState?.refreshing === true || workspaceState?.refreshing === true;
      const refreshAll = () => {
        if (busy) return;
        const signal = controllerRef.current?.signal;
        void loadBalance(signal);
        void loadWorkspaces(signal);
      };
      const retryBalance = () => {
        statusRef.current?.focus();
        void loadBalance(controllerRef.current?.signal);
      };
      const toggleWorkspaceSort = () => {
        setWorkspaceSortOpen((isOpen) => !isOpen);
      };
      const toggleWorkspaceDisplay = () => {
        setWorkspaceDetailed((isDetailed) => !isDetailed);
      };
      const toggleWorkspaceExpanded = () => {
        setWorkspaceExpanded((isExpanded) => !isExpanded);
      };
      const changeWorkspaceSort = (nextSort) => {
        if (!WORKSPACE_SORT_ORDERS.includes(nextSort)) return;
        setWorkspaceSort(nextSort);
        setWorkspaceSortOpen(false);
        workspaceSortTriggerRef.current?.focus();
      };
      const closeWorkspaceSortOnBlur = (event) => {
        const nextTarget = event.relatedTarget;
        if (nextTarget === null || !event.currentTarget.contains(nextTarget)) {
          setWorkspaceSortOpen(false);
        }
      };
      const closeWorkspaceSortOnEscape = (event) => {
        if (event.key !== 'Escape' || !workspaceSortOpen) return;
        event.preventDefault();
        event.stopPropagation();
        setWorkspaceSortOpen(false);
        workspaceSortTriggerRef.current?.focus();
      };
      return h(
        'div',
        { className: 'bu-page' },
        h(
          'div',
          { className: 'bu-header' },
          h('h2', { className: 'bu-title' }, t('title')),
          h(
            'button',
            {
              type: 'button',
              className: 'bu-button',
              onClick: refreshAll,
              'aria-disabled': busy,
              'aria-busy': busy,
            },
            t(busy ? (refreshing ? 'refreshing' : 'loading') : 'refresh'),
          ),
        ),
        h(
          'section',
          { className: 'bu-section', 'aria-label': t('balance.title') },
          h(
            'div',
            { className: 'bu-section-header' },
            h('h3', { className: 'bu-section-title' }, t('balance.title')),
            h(
              'div',
              {
                role: 'status',
                'aria-live': 'polite',
                'aria-busy': balanceBusy,
                className: 'bu-section-meta',
              },
              ...renderBalanceMeta(balanceState, t, locale),
            ),
          ),
          h(
            'div',
            {
              ref: statusRef,
              tabIndex: -1,
              role: 'status',
              'aria-live': 'polite',
              'aria-busy': balanceBusy,
              className: 'bu-status-region',
            },
            renderBalanceState(balanceState, t, locale, retryBalance),
          ),
        ),
        h(
          'section',
          { className: 'bu-section', 'aria-label': t('workspace.title') },
          h(
            'div',
            { className: 'bu-section-header' },
            h('h3', { className: 'bu-section-title' }, t('workspace.title')),
            h(
              'div',
              {
                role: 'status',
                'aria-live': 'polite',
                'aria-busy': workspaceBusy,
                className: 'bu-section-meta',
              },
              renderUpdatedAt(workspaceState, t, locale, 'workspace.updatedAt'),
            ),
            hasWorkspaceRows
              ? h(
                'div',
                { className: 'bu-workspace-controls' },
                renderWorkspaceSort(
                  workspaceSort,
                  workspaceSortOpen,
                  t,
                  {
                    containerRef: workspaceSortRef,
                    triggerRef: workspaceSortTriggerRef,
                    onToggle: toggleWorkspaceSort,
                    onSelect: changeWorkspaceSort,
                    onBlur: closeWorkspaceSortOnBlur,
                    onKeyDown: closeWorkspaceSortOnEscape,
                  },
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'bu-button bu-workspace-display-toggle',
                    'aria-pressed': workspaceDetailed,
                    onClick: toggleWorkspaceDisplay,
                  },
                  t('workspace.display.toggle'),
                ),
              )
              : null,
          ),
          h(
            'div',
            {
              role: 'status',
              'aria-live': 'polite',
              'aria-busy': workspaceBusy,
              className: 'bu-status-region',
            },
            renderWorkspaceStatus(workspaceState, t),
          ),
          renderWorkspaceTotal(
            workspaceState,
            t,
            locale,
            workspaceDetailed ? 'detailed' : 'compact',
          ),
          renderWorkspaceContent(
            workspaceState,
            t,
            locale,
            workspaceSort,
            workspaceDetailed ? 'detailed' : 'compact',
            workspaceExpanded,
            toggleWorkspaceExpanded,
          ),
        ),
        h('style', {
          'data-balance-usage': 'styles',
          dangerouslySetInnerHTML: { __html: pageStyles },
        }),
      );
    }

    function createRemoteStore(endpoint, isValidSnapshot) {
      let state = { phase: 'loading' };
      let generation = 0;
      let inFlight = null;
      let inFlightSignal;
      const listeners = new Set();
      const setState = (next) => {
        state = next;
        for (const listener of [...listeners]) listener();
      };
      const failure = (previousData, reason) => previousData === undefined
        ? { phase: 'error', reason }
        : { phase: 'ready', data: previousData, reason };
      return {
        getSnapshot() {
          return state;
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        load(signal) {
          if (signal?.aborted === true) return Promise.resolve();
          if (inFlight !== null && inFlightSignal?.aborted !== true) return inFlight;
          generation += 1;
          const current = generation;
          const previousData = state.data;
          inFlightSignal = signal;
          if (previousData !== undefined) {
            setState({ phase: 'ready', data: previousData, refreshing: true });
          } else if (state.phase !== 'loading' || state.refreshing === true) {
            setState({ phase: 'loading' });
          }
          const request = (async () => {
            try {
              const response = await fetch(endpoint, {
                headers: { accept: 'application/json' },
                cache: 'no-store',
                credentials: 'same-origin',
                signal,
              });
              let payload = null;
              try {
                payload = await response.json();
              } catch {
                payload = null;
              }
              if (signal?.aborted || current !== generation) return;
              if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
                setState(failure(
                  previousData,
                  response.ok ? 'invalid-response' : 'server-error',
                ));
                return;
              }
              if (!response.ok || payload.status !== 'ok') {
                setState(failure(previousData, remoteFailureReason(response, payload)));
                return;
              }
              if (!isValidSnapshot(payload)) {
                setState(failure(previousData, 'invalid-response'));
                return;
              }
              setState({ phase: 'ready', data: payload });
            } catch {
              if (signal?.aborted || current !== generation) return;
              setState(failure(previousData, 'network-error'));
            }
          })();
          const tracked = request.finally(() => {
            if (inFlight === tracked) {
              inFlight = null;
              inFlightSignal = undefined;
            }
          });
          inFlight = tracked;
          return tracked;
        },
      };
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(LOCALE_NAMESPACE, dictionaries),
          'balance-usage: dictionaries',
        );
        const t = ctx.locale.bind(LOCALE_NAMESPACE);
        const balanceStore = createRemoteStore(BALANCE_ENDPOINT, isBalanceSnapshot);
        const workspaceStore = createRemoteStore(WORKSPACES_ENDPOINT, isWorkspaceSnapshot);
        const loadBalance = (signal) => balanceStore.load(signal);
        const loadWorkspaces = (signal) => workspaceStore.load(signal);
        const injected = () => ({
          hooks: { balance: balanceStore, workspaces: workspaceStore },
          loadBalance,
          loadWorkspaces,
        });
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: SECTION_ID,
          order: 30,
          label: () => t('nav'),
          locale: LOCALE_NAMESPACE,
          inject: injected,
        }, BalanceUsagePage));
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: SECTION_ID,
          order: 30,
        }, BalanceUsageIcon));
      },
    };
  },
});

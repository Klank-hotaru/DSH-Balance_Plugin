window.__ModuleLoader__.load({
  id: '@local/dsh-balance-usage',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useEffect } = React;
    const LOCALE_NAMESPACE = 'balanceUsage';
    const SECTION_ID = 'balance-usage';
    const BALANCE_ENDPOINT = '/api/dsh-balance-usage/balance';

    const dictionaries = {
      zh: {
        nav: 'API 余额与用量',
        title: 'API 余额与用量',
        'balance.title': 'API 余额',
        'balance.loading': '正在读取 API 余额…',
        'balance.unavailable': '暂时无法读取 API 余额。',
        'balance.available': '当前可用',
        'balance.insufficient': '当前余额不足以继续调用 API',
        'balance.updatedAt': '更新于 {time}',
        'balance.breakdown': '赠金 {granted} · 充值 {toppedUp}',
        'balance.empty': '暂无余额信息',
        'workspace.title': '工作区用量',
        'workspace.pending': '工作区用量尚未接入。',
      },
      en: {
        nav: 'API balance & usage',
        title: 'API balance and usage',
        'balance.title': 'API balance',
        'balance.loading': 'Loading API balance…',
        'balance.unavailable': 'The API balance is temporarily unavailable.',
        'balance.available': 'Available',
        'balance.insufficient': 'Insufficient balance to continue calling the API',
        'balance.updatedAt': 'Updated at {time}',
        'balance.breakdown': 'Granted {granted} · Topped up {toppedUp}',
        'balance.empty': 'No balance information',
        'workspace.title': 'Workspace usage',
        'workspace.pending': 'Workspace usage is not connected yet.',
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

    const pageStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '28px',
      width: '100%',
      minWidth: 0,
      padding: '8px 0',
      color: 'var(--dsw-alias-label-primary)',
    };
    const pageTitleStyle = {
      margin: '0 0 -4px',
      fontSize: '18px',
      lineHeight: '28px',
      fontWeight: 500,
    };
    const sectionStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '10px',
      minWidth: 0,
    };
    const sectionTitleStyle = {
      margin: 0,
      fontSize: '13px',
      lineHeight: '22px',
      fontWeight: 500,
      color: 'var(--dsw-alias-label-primary)',
    };
    const secondaryTextStyle = {
      margin: 0,
      fontSize: '13px',
      lineHeight: '22px',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const balanceBodyStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      minWidth: 0,
    };
    const balanceHeaderStyle = {
      display: 'flex',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: '8px',
    };
    const currencyListStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      minWidth: 0,
    };
    const currencyCardStyle = {
      display: 'flex',
      flexDirection: 'column',
      gap: '4px',
      minWidth: 0,
      padding: '16px',
      border: '0.5px solid var(--dsw-alias-border-l1)',
      borderRadius: '12px',
      background: 'var(--dsw-alias-bg-layer-1)',
    };
    const totalRowStyle = {
      display: 'flex',
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      gap: '8px',
      minWidth: 0,
    };
    const totalStyle = {
      fontSize: '24px',
      lineHeight: '32px',
      fontWeight: 600,
      color: 'var(--dsw-alias-label-primary)',
      fontVariantNumeric: 'tabular-nums',
    };
    const currencyCodeStyle = {
      fontSize: '12px',
      lineHeight: '18px',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const breakdownStyle = {
      fontSize: '13px',
      lineHeight: '22px',
      color: 'var(--dsw-alias-label-secondary)',
    };
    const statusAvailableStyle = {
      fontSize: '12px',
      lineHeight: '18px',
      fontWeight: 500,
      color: 'var(--dsw-alias-state-success-primary)',
    };
    const statusInsufficientStyle = {
      fontSize: '12px',
      lineHeight: '18px',
      fontWeight: 500,
      color: 'var(--dsw-alias-state-warn-primary)',
    };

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

    function renderBalances(balances, t, locale) {
      if (balances.length === 0) {
        return h('p', { style: secondaryTextStyle }, t('balance.empty'));
      }
      return h(
        'div',
        { style: currencyListStyle },
        balances.map((balance, index) => h(
          'div',
          { key: `${balance.currency}-${index}`, style: currencyCardStyle },
          h(
            'div',
            { style: totalRowStyle },
            h('span', { style: totalStyle }, formatMoney(
              balance.totalBalance,
              balance.currency,
              locale,
            )),
            h('span', { style: currencyCodeStyle }, balance.currency),
          ),
          h(
            'div',
            { style: breakdownStyle },
            t('balance.breakdown', {
              granted: formatMoney(balance.grantedBalance, balance.currency, locale),
              toppedUp: formatMoney(balance.toppedUpBalance, balance.currency, locale),
            }),
          ),
        )),
      );
    }

    function renderBalanceState(state, t, locale) {
      if (state?.phase === 'ready') {
        const data = state.data;
        const updatedTime = formatUpdatedAt(data.updatedAt, locale);
        return h(
          'div',
          { style: balanceBodyStyle },
          h(
            'div',
            { style: balanceHeaderStyle },
            h(
              'span',
              { style: data.isAvailable ? statusAvailableStyle : statusInsufficientStyle },
              t(data.isAvailable ? 'balance.available' : 'balance.insufficient'),
            ),
            updatedTime === ''
              ? null
              : h('span', { style: secondaryTextStyle }, t('balance.updatedAt', {
                time: updatedTime,
              })),
          ),
          renderBalances(data.balances, t, locale),
        );
      }
      if (state?.phase === 'error') {
        return h('p', { style: secondaryTextStyle }, t('balance.unavailable'));
      }
      return h('p', { style: secondaryTextStyle }, t('balance.loading'));
    }

    function selectBalanceState(state) {
      return state;
    }

    function BalanceUsagePage({ t, useBalance, loadBalance }) {
      const balanceState = useBalance(selectBalanceState);
      useEffect(() => {
        const controller = new AbortController();
        void loadBalance(controller.signal);
        return () => {
          controller.abort();
        };
      }, [loadBalance]);
      const locale = currentLocale();
      return h(
        'div',
        { style: pageStyle },
        h('h2', { style: pageTitleStyle }, t('title')),
        h(
          'section',
          { style: sectionStyle },
          h('h3', { style: sectionTitleStyle }, t('balance.title')),
          h(
            'div',
            { role: 'status', 'aria-live': 'polite', style: { minWidth: 0 } },
            renderBalanceState(balanceState, t, locale),
          ),
        ),
        h(
          'section',
          { style: sectionStyle },
          h('h3', { style: sectionTitleStyle }, t('workspace.title')),
          h('p', { style: secondaryTextStyle }, t('workspace.pending')),
        ),
      );
    }

    function createBalanceStore() {
      let state = { phase: 'loading' };
      let generation = 0;
      const listeners = new Set();
      const setState = (next) => {
        state = next;
        for (const listener of [...listeners]) listener();
      };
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
        async load(signal) {
          generation += 1;
          const current = generation;
          if (state.phase !== 'loading') setState({ phase: 'loading' });
          try {
            const response = await fetch(BALANCE_ENDPOINT, {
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
            if (payload === null || typeof payload !== 'object') {
              setState({ phase: 'error', reason: 'network-error' });
              return;
            }
            if (!response.ok || payload.status !== 'ok') {
              let reason = 'network-error';
              if (typeof payload.status === 'string' && payload.status !== 'ok') {
                reason = payload.status;
              } else if (!response.ok) {
                reason = 'server-error';
              }
              setState({ phase: 'error', reason });
              return;
            }
            setState({ phase: 'ready', data: payload });
          } catch {
            if (signal?.aborted || current !== generation) return;
            setState({ phase: 'error', reason: 'network-error' });
          }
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
        const balanceStore = createBalanceStore();
        const loadBalance = (signal) => balanceStore.load(signal);
        const injected = () => ({
          hooks: { balance: balanceStore },
          loadBalance,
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

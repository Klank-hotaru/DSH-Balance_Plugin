window.__ModuleLoader__.load({
  id: '@local/dsh-balance-usage',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const LOCALE_NAMESPACE = 'balanceUsage';
    const SECTION_ID = 'balance-usage';

    const dictionaries = {
      zh: {
        nav: 'API 余额与用量',
        title: 'API 余额与用量',
        intro: '余额与工作区 Token 数据尚未接入。',
      },
      en: {
        nav: 'API balance & usage',
        title: 'API balance and usage',
        intro: 'Balance and workspace token data are not connected yet.',
      },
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

    function BalanceUsagePage({ t }) {
      return h(
        'div',
        {
          style: {
            display: 'flex',
            flexDirection: 'column',
            gap: '28px',
            width: '100%',
            minWidth: 0,
            padding: '8px 0',
            color: 'var(--dsw-alias-label-primary)',
          },
        },
        h(
          'h2',
          {
            style: {
              margin: '0 0 -4px',
              fontSize: '18px',
              lineHeight: '28px',
              fontWeight: 500,
            },
          },
          t('title'),
        ),
        h(
          'p',
          {
            style: {
              margin: 0,
              fontSize: '13px',
              lineHeight: '22px',
              color: 'var(--dsw-alias-label-secondary)',
            },
          },
          t('intro'),
        ),
      );
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(
          () => ctx.locale.register(LOCALE_NAMESPACE, dictionaries),
          'balance-usage: dictionaries',
        );
        const t = ctx.locale.bind(LOCALE_NAMESPACE);
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: SECTION_ID,
          order: 30,
          label: () => t('nav'),
          locale: LOCALE_NAMESPACE,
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

'use strict';
/* 示範模式：不連 Google，資料只存在這支手機的瀏覽器裡，數字都是假的。 */
(function () {
  const KEY = 'demoData';
  const cats = ['飲食-外食', '飲食-買菜', '交通-機車', '交通-大眾運輸', '住-房貸', '工作-訂閱軟體', '工作-器材',
    '健康-保健', '健康-保險', '健康-運動課', '人情-請客聚餐', '人情-禮物', '人情-紅包', '其他-學習', '其他-服飾',
    '其他-娛樂', '其他-捐款', '其他-稅金', '其他-電信', '其他-旅行', '其他'];
  const incs = ['薪資', '獎金', '股息', '紅包', '自媒體', '其他收入'];
  const ym = new Date().toISOString().slice(0, 7);
  const seed = () => ({
    entries: [
      { id: 'd1', date: ym + '-02', type: '支出', category: '飲食-外食', amount: 180, note: '午餐', media: false, fund: '' },
      { id: 'd2', date: ym + '-03', type: '支出', category: '工作-訂閱軟體', amount: 630, note: 'Claude 訂閱', media: false, fund: '' },
      { id: 'd3', date: ym + '-05', type: '收入', category: '薪資', amount: 61000, note: '薪水', media: false, fund: '' },
      { id: 'd4', date: ym + '-05', type: '收入', category: '自媒體', amount: 12000, note: '示範業配', media: true, fund: '' },
      { id: 'd5', date: ym + '-06', type: '支出', category: '其他-學習', amount: 350, note: '示範書', media: false, fund: '學習' },
    ],
    snaps: {},
    fixed: [
      { row: 2, name: '示範月費', type: '支出', category: '其他-電信', amount: 389, cycle: '每月', day: 16, month: '', start: ym + '-01', end: '', fund: '', enabled: true, temporary: false },
      { row: 3, name: '示範保險', type: '支出', category: '健康-保險', amount: 10000, cycle: '每年', day: '', month: Number(ym.slice(5)), start: '', end: '', fund: '年度支出', enabled: true, temporary: false },
    ],
  });
  const load = () => JSON.parse(localStorage.getItem(KEY) || 'null') || seed();
  const save = d => localStorage.setItem(KEY, JSON.stringify(d));
  const accounts = [['現金', '現金'], ['台幣活存(中信1)', '現金'], ['台幣活存(中信2)', '現金'], ['將來銀行', '現金'],
    ['台灣銀行', '現金'], ['台幣活存(玉山)', '現金'], ['台幣活存(郵局)', '現金'], ['台幣定存(玉山)', '現金'], ['日幣', '現金'],
    ['台幣活存(富邦-股票)', '投資'], ['股票', '投資'], ['儲蓄險(中信)', '保險'],
    ['ichannels(未請款金額)', '待請款'], ['聯盟網(未請款金額)', '待請款'], ['蝦皮(未請款金額)', '待請款'], ['珍珠奶茶', '待請款'],
    ['GoogleAD(未請款金額)', '待請款'], ['讀冊', '待請款'], ['借貸', '其他']];

  function month(d, m) {
    const es = d.entries.filter(e => e.date.slice(0, 7) === m);
    const by = {}; let personal = 0, income = 0;
    es.forEach(e => { if (e.type === '收入') income += e.amount; else { personal += e.amount; by[e.category] = (by[e.category] || 0) + e.amount; } });
    const shared = m === ym ? 9500 : 8800;
    by['共同帳-食'] = shared * .7; by['共同帳-生活'] = shared * .3;
    const spend = personal + shared;
    return { ym: m, spend, personal, shared, income, savingRate: income ? (income - spend) / income : null, savingRateExTemp: null, temporary: 0,
      categories: Object.keys(by).map(k => ({ category: k, amount: Math.round(by[k]) })).sort((a, b) => b.amount - a.amount),
      housingPrincipal: 6400, bPrincipal: 3300, mortgageKnown: false };
  }

  window.mockApi = async function (action, p) {
    await new Promise(r => setTimeout(r, 150));
    const d = load();
    switch (action) {
      case 'init': return {
        categories: cats.map((n, i) => ({ type: '支出', name: n, order: i })).concat(incs.map((n, i) => ({ type: '收入', name: n, order: i }))),
        funds: ['旅遊', '年度支出', '學習'], recent: d.entries.slice().reverse().slice(0, 30),
        annualDue: d.fixed.filter(f => f.cycle === '每年' && !f.done), month: month(d, ym), today: new Date().toISOString().slice(0, 10) };
      case 'addMany': p.entries.forEach(e => { if (!d.entries.find(x => x.id === e.id)) d.entries.push(e); }); save(d); return {};
      case 'update': d.entries = d.entries.map(e => e.id === p.id ? { ...e, ...p.entry } : e); save(d); return {};
      case 'del': d.entries = d.entries.filter(e => e.id !== p.id); save(d); return {};
      case 'month': return month(d, p.ym);
      case 'funds': return [
        { name: '旅遊', monthly: 8333, balance: 8333, allocThis: 8333, spentThis: 0 },
        { name: '年度支出', monthly: 8150, balance: 8150, allocThis: 8150, spentThis: 0 },
        { name: '學習', monthly: 1000, balance: 1000 - d.entries.filter(e => e.fund === '學習').reduce((s, e) => s + e.amount, 0), allocThis: 1000, spentThis: 350 }];
      case 'media': {
        const es = d.entries.filter(e => e.media);
        const income = es.filter(e => e.type === '收入').reduce((s, e) => s + e.amount, 0);
        const donated = es.filter(e => e.category === '其他-捐款').reduce((s, e) => s + e.amount, 0);
        const expense = es.filter(e => e.type === '支出' && e.category !== '其他-捐款').reduce((s, e) => s + e.amount, 0);
        return { year: p.year, income, expense, donated, suggested: income * .1, gap: income * .1 - donated, profit: income - expense,
          profitAfterDonation: income - expense - donated, months: [{ ym, income, expense, donated }], entries: es };
      }
      case 'closeGet': {
        const cur = d.snaps[p.ym] || null;
        return { ym: p.ym, prevYm: '', accounts: accounts.map(([n, g]) => ({ name: n, group: g, value: cur ? cur[n] ?? null : null, prev: 1000 })),
          transfer: 25000, saved: !!cur, netWorth: cur ? { financial: Object.values(cur).reduce((s, x) => s + x, 0), total: null, bAsset: 1203300 } : null,
          summary: cur ? { financialChange: 32000, cashChange: -8000, investGain: 15000, spend: 31270, income: 73000, savingRate: .57 } : null,
          history: [['2026-01', 3034649], ['2026-02', 3277415], ['2026-03', 3298393], ['2026-04', 3510008], ['2026-05', 3745433], ['2026-06', 4020502],
            ['2026-07', 4120612], ['2026-08', 4068315], ['2026-10', 4520478]].concat(cur ? [[p.ym, 4534478]] : [])
            .map(([ym, f]) => ({ ym, financial: f, total: null })) };
      }
      case 'closeSave': d.snaps[p.ym] = p.values; save(d); return window.mockApi('closeGet', { ym: p.ym });
      case 'fixedList': return d.fixed;
      case 'fixedSave': if (p.item.row) d.fixed = d.fixed.map(f => f.row === p.item.row ? p.item : f); else d.fixed.push({ ...p.item, row: Date.now() }); save(d); return {};
      case 'annualConfirm': {
        const f = d.fixed.find(x => x.row === p.row); f.done = true;
        d.entries.push({ id: 'a' + Date.now(), date: p.date, type: '支出', category: f.category, amount: p.amount, note: f.name, media: false, fund: f.fund });
        save(d); return {};
      }
      case 'tripPreview': return { name: '示範旅行', id: 'demo', total: 48000, prepaid: 12000, ym };
      case 'tripSave': return { amount: p.trip.total - p.trip.prepaid };
      default: throw new Error('示範模式不支援：' + action);
    }
  };
})();

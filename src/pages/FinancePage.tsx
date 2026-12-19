import { useMemo, useState } from 'react'
import { Wallet, Plus, Trash2, Pencil, PiggyBank, Info, MoreHorizontal, TrendingUp, TrendingDown, Eye, EyeOff, Tags } from 'lucide-react'
import { Transaction, Budget, SavingsGoal } from '../lib/types'
import { useData, usePrefs, setPrefs } from '../lib/store'
import { saveTransaction, deleteTransaction, saveBudget, deleteBudget, saveSavings, deleteSavings, saveCategory, deleteCategory, DEFAULT_EXPENSE, DEFAULT_INCOME } from '../lib/actions'
import { useToday } from '../lib/selectors'
import { addMonths, monthKey, MONTHS, parseYMD, formatDate } from '../lib/dates'
import { fmtMoney, sum, cx } from '../lib/util'
import { PageHeader, Empty, Modal, Field, Menu, MenuItem, confirmDialog, toast, Progress, StatTile, Segmented } from '../components/ui'
import { TwoBars, RankBars } from '../components/charts'

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'CHF', 'CNY', 'INR', 'KES', 'NGN', 'ZAR', 'AED', 'SAR', 'ETB', 'SOS', 'TRY', 'BRL', 'MXN', 'SEK', 'NOK', 'DKK', 'NZD', 'SGD', 'HKD', 'KRW', 'PKR', 'EGP']
export function FinancePage() {
  const txs = useData('transactions'), budgets = useData('budgets'), savings = useData('savingsGoals'), cats = useData('categories'); const prefs = usePrefs(); const today = useToday()
  const [month, setMonth] = useState(monthKey(today))
  const [cur, setCur] = useState(prefs.baseCurrency)
  const [txEdit, setTxEdit] = useState<Partial<Transaction> | null>(null)
  const [bEdit, setBEdit] = useState<Partial<Budget> | null>(null)
  const [sEdit, setSEdit] = useState<Partial<SavingsGoal> | null>(null)
  const [catOpen, setCatOpen] = useState(false)
  const [tab, setTab] = useState<'overview' | 'transactions' | 'budgets' | 'savings'>('overview')
  const hide = prefs.privacy.hideAmounts
  const fm = (n: number) => fmtMoney(n, cur, hide)
  const currencies = useMemo(() => [...new Set([prefs.baseCurrency, ...txs.map(t => t.currency)])], [txs, prefs.baseCurrency])
  const inCur = txs.filter(t => t.currency === cur)
  const mtx = inCur.filter(t => t.date.startsWith(month))
  const income = sum(mtx.filter(t => t.type === 'income').map(t => t.amount)), expense = sum(mtx.filter(t => t.type === 'expense').map(t => t.amount))
  const balance = sum(inCur.map(t => t.type === 'income' ? t.amount : -t.amount))
  const byCat = Object.entries(mtx.filter(t => t.type === 'expense').reduce<Record<string, number>>((o, t) => { o[t.category] = (o[t.category] ?? 0) + t.amount; return o }, {})).sort((a, b) => b[1] - a[1])
  const trend = Array.from({ length: 6 }, (_, i) => { const k = monthKey(addMonths(month + '-01', i - 5)); const xs = inCur.filter(t => t.date.startsWith(k)); return { m: MONTHS[parseYMD(k + '-01')[1] - 1].slice(0, 3), Income: sum(xs.filter(t => t.type === 'income').map(t => t.amount)), Expenses: sum(xs.filter(t => t.type === 'expense').map(t => t.amount)) } })
  const mBudgets = budgets.filter(b => b.month === month && b.currency === cur)
  const [y, mm] = parseYMD(month + '-01')
  const catColor = (n: string) => cats.find(c => c.name === n)?.color
  return <><PageHeader icon={<Wallet size={24} className="text-ink-400" />} title="Finance" subtitle="Track what you earn, spend and save."
    actions={<><button className="btn-icon" onClick={() => setPrefs({ privacy: { ...prefs.privacy, hideAmounts: !hide } })} aria-label={hide ? 'Show amounts' : 'Hide amounts'} title={hide ? 'Show amounts' : 'Hide amounts'}>{hide ? <EyeOff size={16} /> : <Eye size={16} />}</button><button className="btn-outline" onClick={() => setCatOpen(true)}><Tags size={14} />Categories</button><button className="btn-primary" onClick={() => setTxEdit({ type: 'expense', currency: cur, date: today })} data-testid="new-tx"><Plus size={15} />Transaction</button></>} />
    <div className="flex items-start gap-2 rounded-xl border border-ink-800 bg-ink-900/50 px-4 py-3 mb-5 text-xs text-ink-400"><Info size={14} className="shrink-0 mt-0.5" /><span>All figures are calculated only from transactions you enter. The recorded balance is <b className="text-ink-200">not a verified bank balance</b>. DAYFLOW never connects to bank accounts. Totals are shown per currency — no exchange-rate conversion is applied.</span></div>
    <div className="flex flex-wrap items-center gap-2 mb-5">
      <Segmented label="Section" value={tab} onChange={setTab} options={[{ value: 'overview', label: 'Overview' }, { value: 'transactions', label: 'Transactions' }, { value: 'budgets', label: 'Budgets' }, { value: 'savings', label: 'Savings' }]} />
      <div className="flex items-center gap-1 ml-auto"><button className="btn-icon" onClick={() => setMonth(monthKey(addMonths(month + '-01', -1)))} aria-label="Previous month">‹</button><span className="text-sm text-ink-100 w-32 text-center">{MONTHS[mm - 1]} {y}</span><button className="btn-icon" onClick={() => setMonth(monthKey(addMonths(month + '-01', 1)))} aria-label="Next month">›</button></div>
      <select className="input !h-8 !w-auto text-xs" value={cur} onChange={e => setCur(e.target.value)} aria-label="Currency">{currencies.map(c => <option key={c}>{c}</option>)}</select>
    </div>
    {tab === 'overview' && <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <StatTile label="Recorded balance" value={fm(balance)} sub={`All-time, ${cur} · user-entered`} />
        <StatTile label="Income" value={<span className="flex items-center gap-1.5"><TrendingUp size={16} className="text-ink-500" />{fm(income)}</span>} sub={MONTHS[mm - 1]} />
        <StatTile label="Expenses" value={<span className="flex items-center gap-1.5"><TrendingDown size={16} className="text-ink-500" />{fm(expense)}</span>} sub={MONTHS[mm - 1]} />
        <StatTile label="Net this month" value={fm(income - expense)} sub={income ? `${Math.round(((income - expense) / income) * 100)}% saved` : '—'} />
      </div>
      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-4">
        <div className="card p-5"><div className="label">Last 6 months · {cur}</div>{inCur.length ? <TwoBars data={trend} x="m" a="Income" b="Expenses" an="Income" bn="Expenses" fmt={n => hide ? '•' : fmtMoney(n, cur).replace(/\.00$/, '')} /> : <Empty title="No transactions yet" body="Add income and expenses to see trends." />}</div>
        <div className="card p-5"><div className="label">Spending by category · {MONTHS[mm - 1]}</div>{byCat.length ? <RankBars rows={byCat.map(([c, v]) => ({ label: c, value: v, color: catColor(c) }))} fmt={fm} /> : <div className="text-sm text-ink-500 py-10 text-center">No expenses this month.</div>}</div>
      </div>
    </>}
    {tab === 'transactions' && <TxList txs={txs.filter(t => t.date.startsWith(month))} fm={(n, c) => fmtMoney(n, c, hide)} onEdit={setTxEdit} />}
    {tab === 'budgets' && <div>
      <div className="flex justify-between items-center mb-3"><div className="text-sm text-ink-400">Monthly budgets for {MONTHS[mm - 1]} · {cur}</div><div className="flex gap-2">
        {mBudgets.length === 0 && budgets.some(b => b.month === monthKey(addMonths(month + '-01', -1)) && b.currency === cur) && <button className="btn-outline !h-8 text-xs" onClick={() => { budgets.filter(b => b.month === monthKey(addMonths(month + '-01', -1)) && b.currency === cur).forEach(b => saveBudget({ category: b.category, amount: b.amount, currency: b.currency, month })); toast('Copied last month’s budgets') }}>Copy last month</button>}
        <button className="btn-primary !h-8" onClick={() => setBEdit({ month, currency: cur })}><Plus size={14} />Budget</button></div></div>
      {!mBudgets.length ? <Empty icon={<Wallet size={20} />} title="No budgets for this month" body="Set a spending limit per category to see progress." /> :
        <div className="grid sm:grid-cols-2 gap-3">{mBudgets.map(b => { const spent = sum(mtx.filter(t => t.type === 'expense' && t.category === b.category).map(t => t.amount)); const pct = b.amount ? Math.round((spent / b.amount) * 100) : 0
          return <div key={b.id} className="card p-4"><div className="flex justify-between items-start"><div><div className="text-sm font-medium text-ink-100">{b.category}</div><div className="text-xs text-ink-500 mt-0.5">{fm(spent)} of {fm(b.amount)}</div></div>
            <Menu label="Budget actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${b.category} budget`}><MoreHorizontal size={15} /></button>}>{c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setBEdit(b) }}>Edit</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: 'Delete budget?', body: 'Transactions are not affected.', confirm: 'Delete', danger: true })) { deleteBudget(b.id); toast('Budget deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu></div>
            <Progress pct={pct} className="mt-3" /><div className={cx('text-xs mt-1.5', pct > 100 ? 'text-red-400' : pct > 85 ? 'text-amber-400' : 'text-ink-500')}>{pct > 100 ? `Over by ${fm(spent - b.amount)}` : `${fm(b.amount - spent)} left · ${pct}%`}</div></div> })}</div>}
    </div>}
    {tab === 'savings' && <div>
      <div className="flex justify-end mb-3"><button className="btn-primary !h-8" onClick={() => setSEdit({ currency: cur })}><Plus size={14} />Savings goal</button></div>
      {!savings.length ? <Empty icon={<PiggyBank size={20} />} title="No savings goals yet" body="Set a target and record how much you've put aside." /> :
        <div className="grid sm:grid-cols-2 gap-3">{savings.map(s => { const pct = s.target ? Math.round((s.saved / s.target) * 100) : 0; return <div key={s.id} className="card p-4">
          <div className="flex justify-between items-start"><div><div className="text-sm font-medium text-ink-100 flex items-center gap-2"><PiggyBank size={14} className="text-ink-500" />{s.name}</div><div className="text-xs text-ink-500 mt-0.5">{fmtMoney(s.saved, s.currency, hide)} of {fmtMoney(s.target, s.currency, hide)}{s.targetDate && ` · by ${formatDate(s.targetDate, prefs.dateFormat)}`}</div></div>
            <Menu label="Savings actions" trigger={o => <button className="btn-icon" onClick={o} aria-label={`Actions for ${s.name}`}><MoreHorizontal size={15} /></button>}>{c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); setSEdit(s) }}>Edit</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: `Delete “${s.name}”?`, confirm: 'Delete', danger: true })) { deleteSavings(s.id); toast('Savings goal deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu></div>
          <Progress pct={pct} className="mt-3" />
          <form className="flex gap-2 mt-3" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); const v = Number(f.get('amt')); if (v) { saveSavings({ ...s, saved: Math.max(0, +(s.saved + v).toFixed(2)) }); toast(v > 0 ? 'Contribution recorded' : 'Withdrawal recorded', { undo: true }); e.currentTarget.reset() } }}><input name="amt" type="number" step="0.01" className="input !h-8 text-xs" placeholder="+ amount (negative to withdraw)" aria-label="Contribution" /><button className="btn-outline !h-8 text-xs">Record</button></form>
        </div> })}</div>}
    </div>}
    {txEdit && <TxEditor t={txEdit} onClose={() => setTxEdit(null)} />}
    {bEdit && <BudgetEditor b={bEdit} onClose={() => setBEdit(null)} />}
    {sEdit && <SavingsEditor s={sEdit} onClose={() => setSEdit(null)} />}
    {catOpen && <CategoryManager onClose={() => setCatOpen(false)} />}
  </>
}
function TxList({ txs, fm, onEdit }: { txs: Transaction[]; fm: (n: number, c: string) => string; onEdit: (t: Transaction) => void }) {
  const prefs = usePrefs(); const [q, setQ] = useState('')
  const list = txs.filter(t => !q || (t.note + ' ' + t.category).toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
  return <div><input className="input mb-3" placeholder="Search transactions" value={q} onChange={e => setQ(e.target.value)} aria-label="Search transactions" />
    {!list.length ? <Empty icon={<Wallet size={20} />} title="No transactions this month" /> : <div className="card !rounded-xl divide-y divide-ink-800">{list.map(t => <div key={t.id} className="flex items-center gap-3 px-4 py-3" data-testid="tx-row">
      <div className={cx('h-8 w-8 rounded-full flex items-center justify-center', t.type === 'income' ? 'bg-ink-800 text-ink-100' : 'bg-ink-800 text-ink-400')}>{t.type === 'income' ? <TrendingUp size={14} /> : <TrendingDown size={14} />}</div>
      <div className="flex-1 min-w-0"><div className="text-sm text-ink-100 truncate">{t.note || t.category}</div><div className="text-xs text-ink-500">{t.category} · {formatDate(t.date, prefs.dateFormat)}</div></div>
      <div className={cx('text-sm tabular-nums font-medium', t.type === 'income' ? 'text-ink-50' : 'text-ink-300')}>{t.type === 'income' ? '+' : '−'}{fm(t.amount, t.currency)}</div>
      <Menu label="Transaction actions" trigger={o => <button className="btn-icon" onClick={o} aria-label="Transaction actions"><MoreHorizontal size={15} /></button>}>{c => <><MenuItem icon={<Pencil size={14} />} onClick={() => { c(); onEdit(t) }}>Edit</MenuItem><MenuItem danger icon={<Trash2 size={14} />} onClick={async () => { c(); if (await confirmDialog({ title: 'Delete transaction?', body: `${t.type === 'income' ? 'Income' : 'Expense'} of ${fm(t.amount, t.currency)} on ${t.date}. This changes your recorded balance.`, confirm: 'Delete', danger: true })) { deleteTransaction(t.id); toast('Transaction deleted', { undo: true }) } }}>Delete</MenuItem></>}</Menu>
    </div>)}</div>}</div>
}
function useCats(type: 'income' | 'expense') { const cats = useData('categories'); const own = cats.filter(c => c.type === type).map(c => c.name); return [...new Set([...own, ...(type === 'income' ? DEFAULT_INCOME : DEFAULT_EXPENSE)])] }
function TxEditor({ t, onClose }: { t: Partial<Transaction>; onClose: () => void }) {
  const today = useToday(); const prefs = usePrefs()
  const [f, setF] = useState({ type: t.type ?? 'expense', amount: t.amount?.toString() ?? '', currency: t.currency ?? prefs.baseCurrency, category: t.category ?? '', date: t.date ?? today, note: t.note ?? '' })
  const cats = useCats(f.type); const [err, setErr] = useState('')
  function save() {
    const amount = Number(f.amount); if (!(amount > 0) || amount > 1e12) { setErr('Enter an amount greater than zero.'); return }
    saveTransaction({ id: t.id, type: f.type, amount: +amount.toFixed(2), currency: f.currency, category: f.category || 'Other', date: f.date, note: f.note.trim() }); toast(t.id ? 'Transaction updated' : 'Transaction added', { undo: true }); onClose()
  }
  return <Modal open onClose={onClose} title={t.id ? 'Edit transaction' : 'New transaction'} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={save} data-testid="tx-save">Save</button></>}>
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); save() }}>
      <Segmented label="Type" value={f.type} onChange={type => setF({ ...f, type, category: '' })} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
      <div className="grid grid-cols-[1fr_110px] gap-3"><Field label="Amount" error={err}><input type="number" step="0.01" min="0" inputMode="decimal" className="input" autoFocus value={f.amount} onChange={e => { setF({ ...f, amount: e.target.value }); setErr('') }} data-testid="tx-amount" /></Field><Field label="Currency"><select className="input" value={f.currency} onChange={e => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></Field></div>
      <div className="grid grid-cols-2 gap-3"><Field label="Category"><select className="input" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} data-testid="tx-category"><option value="">Choose…</option>{cats.map(c => <option key={c}>{c}</option>)}</select></Field><Field label="Date"><input type="date" className="input" value={f.date} onChange={e => setF({ ...f, date: e.target.value || today })} /></Field></div>
      <Field label="Note"><input className="input" value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="e.g. Groceries" /></Field>
    </form>
  </Modal>
}
function BudgetEditor({ b, onClose }: { b: Partial<Budget>; onClose: () => void }) {
  const cats = useCats('expense'); const [f, setF] = useState({ category: b.category ?? cats[0], amount: b.amount?.toString() ?? '', currency: b.currency ?? 'USD', month: b.month! })
  return <Modal open onClose={onClose} title={b.id ? 'Edit budget' : 'New budget'} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!(Number(f.amount) > 0)} onClick={() => { saveBudget({ id: b.id, ...f, amount: Number(f.amount) }); toast('Budget saved'); onClose() }}>Save</button></>}>
    <div className="space-y-4"><Field label="Category"><select className="input" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{cats.map(c => <option key={c}>{c}</option>)}</select></Field>
      <div className="grid grid-cols-[1fr_110px] gap-3"><Field label="Monthly limit"><input type="number" step="0.01" className="input" autoFocus value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></Field><Field label="Currency"><select className="input" value={f.currency} onChange={e => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></Field></div>
      <Field label="Month"><input type="month" className="input" value={f.month} onChange={e => setF({ ...f, month: e.target.value })} /></Field></div>
  </Modal>
}
function SavingsEditor({ s, onClose }: { s: Partial<SavingsGoal>; onClose: () => void }) {
  const [f, setF] = useState({ name: s.name ?? '', target: s.target?.toString() ?? '', saved: s.saved?.toString() ?? '0', currency: s.currency ?? 'USD', targetDate: s.targetDate ?? '' })
  return <Modal open onClose={onClose} title={s.id ? 'Edit savings goal' : 'New savings goal'} footer={<><button className="btn-ghost" onClick={onClose}>Cancel</button><button className="btn-primary" disabled={!f.name.trim() || !(Number(f.target) > 0)} onClick={() => { saveSavings({ id: s.id, name: f.name.trim(), target: Number(f.target), saved: Math.max(0, Number(f.saved) || 0), currency: f.currency, targetDate: f.targetDate || null }); toast('Savings goal saved'); onClose() }}>Save</button></>}>
    <div className="space-y-4"><Field label="Name"><input className="input" autoFocus value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="e.g. Emergency fund" /></Field>
      <div className="grid grid-cols-3 gap-3"><Field label="Target"><input type="number" className="input" value={f.target} onChange={e => setF({ ...f, target: e.target.value })} /></Field><Field label="Saved so far"><input type="number" className="input" value={f.saved} onChange={e => setF({ ...f, saved: e.target.value })} /></Field><Field label="Currency"><select className="input" value={f.currency} onChange={e => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map(c => <option key={c}>{c}</option>)}</select></Field></div>
      <Field label="Target date"><input type="date" className="input" value={f.targetDate} onChange={e => setF({ ...f, targetDate: e.target.value })} /></Field></div>
  </Modal>
}
function CategoryManager({ onClose }: { onClose: () => void }) {
  const cats = useData('categories'); const [name, setName] = useState(''); const [type, setType] = useState<'income' | 'expense'>('expense')
  return <Modal open onClose={onClose} title="Categories">
    <div className="space-y-4"><p className="text-xs text-ink-500">Default categories are always available. Add your own below.</p>
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (name.trim()) { saveCategory({ name: name.trim(), type }); setName('') } }}><input className="input" placeholder="Category name" value={name} onChange={e => setName(e.target.value)} /><select className="input !w-28" value={type} onChange={e => setType(e.target.value as 'income')}><option value="expense">Expense</option><option value="income">Income</option></select><button className="btn-primary">Add</button></form>
      <div className="divide-y divide-ink-800">{cats.map(c => <div key={c.id} className="flex items-center justify-between py-2 text-sm"><span className="text-ink-200">{c.name} <span className="text-xs text-ink-500">· {c.type}</span></span><button className="btn-icon hover:!text-red-400" onClick={() => { deleteCategory(c.id); toast('Category removed (transactions keep their category name)', { undo: true }) }} aria-label={`Delete ${c.name}`}><Trash2 size={13} /></button></div>)}{!cats.length && <div className="text-sm text-ink-500 py-2">No custom categories.</div>}</div></div>
  </Modal>
}

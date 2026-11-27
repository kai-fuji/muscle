import { useState} from 'react'
import Layout from '../components/Layout'
import { api} from '../lib/client'

// v1のAI解析レポートを移植: 記録データをまとめて、AIに渡すためのプロンプト文を生成する
export default function AiReport() {
const [days, setDays] = useState(30)
const [type, setType] = useState('総合')
const [include, setInclude] = useState({ body: true, nutrition: true, training: true, inbody: true})
const [prompt, setPrompt] = useState('')
const [message, setMessage] = useState('')

async function generate() {
setMessage('生成中...')
const since = new Date()
since.setDate(since.getDate() - days)
const sinceStr = since.toISOString().slice(0, 10)
const parts = [
`あなたは筋トレと栄養の専門コーチです。以下の記録データをもとに「${type}」の観点で解析し、具体的なアドバイスをください。`,
`対象期間: 直近${days}日`,
'',
]
if (include.body) {
const res = await api('/api/body-data')
if (res.ok) {
const rows = (await res.json()).filter((r) => r.date >= sinceStr)
parts.push('')
for (const r of rows) parts.push(`${r.date}: ${r.weight}kg / ${r.body_fat_percentage?? '—'}%`)
parts.push('')
}
}
if (include.nutrition) {
const res = await api('/api/nutrition')
if (res.ok) {
const rows = (await res.json()).filter((r) => r.date >= sinceStr)
const byDay = new Map()
for (const r of rows) {
const cur = byDay.get(r.date) || { calories: 0, protein: 0, fat: 0, carbs: 0}
cur.calories += r.calories || 0
cur.protein += r.protein || 0
cur.fat += r.fat || 0
cur.carbs += r.carbs || 0
byDay.set(r.date, cur)
}
parts.push('')
for (const [d, v] of [...byDay.entries()].sort()) {
parts.push(`${d}: ${Math.round(v.calories)}kcal P${Math.round(v.protein)} F${Math.round(v.fat)} C${Math.round(v.carbs)}`)
}
parts.push('')
}
}
if (include.training) {
const res = await api('/api/training')
if (res.ok) {
const rows = (await res.json()).filter((r) => String(r.datetime).slice(0, 10) >= sinceStr)
parts.push('')
for (const r of rows) { const sets = Array.isArray(r.sets) ? r.sets : []; parts.push(`${String(r.datetime).slice(0, 10)}: ${r.exercise} ` + sets.map((x) => `${x.weight}kg×${x.reps}回(ネガ${x.negative ?? 3}秒)`).join(', ') + ` インターバル${r.interval_seconds ?? 60}秒`) }
parts.push('')
}
}
if (include.inbody) {
const res = await api('/api/inbody')
if (res.ok) {
const rows = (await res.json()).filter((r) => r.date >= sinceStr)
parts.push('')
for (const r of rows) {
parts.push(`${r.date}: 体重${r.weight}kg 体脂肪率${r.body_fat_percentage}% 骨格筋量${r.skeletal_muscle_mass}kg 体脂肪量${r.body_fat_mass}kg`)
}
parts.push('')
}
}
setPrompt(parts.join('\n'))
setMessage('')
}

async function copy() {
try {
await navigator.clipboard.writeText(prompt)
setMessage('コピーしました。ChatGPTやClaudeに貼って使ってください')
} catch {
setMessage('コピーに失敗しました。テキストを長押しで選択してください')
}
}

return (
<Layout>
<div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4 mb-4">
<span className="ribbon text-sm mb-3">AI解析レポート</span>
<div className="grid grid-cols-2 gap-2 text-sm mb-3">
<label className="block">
<span className="text-xs text-slate-400 font-bold">データ期間</span>
<select className="w-full border rounded-2xl px-3 py-2" value={days} onChange={(e) => setDays(parseInt(e.target.value, 10))}>
<option value={7}>直近7日</option>
<option value={30}>直近30日</option>
<option value={90}>直近90日</option>
<option value={365}>直近1年</option>
</select>
</label>
<label className="block">
<span className="text-xs text-slate-400 font-bold">分析タイプ</span>
<select className="w-full border rounded-2xl px-3 py-2" value={type} onChange={(e) => setType(e.target.value)}>
<option>総合</option>
<option>減量</option>
<option>増量（リーンバルク）</option>
<option>トレーニング内容</option>
<option>栄養バランス</option>
</select>
</label>
</div>
<div className="flex flex-wrap gap-2 mb-3 text-sm">
{[
['body', '体重・体脂肪'],
['nutrition', '栄養'],
['training', 'トレーニング'],
['inbody', 'InBody'],
].map(([key, label]) => (
<label key={key} className="flex items-center gap-1 bg-sleep-sky/10 rounded-full px-3 py-1.5">
<input
type="checkbox"
checked={include[key]}
onChange={(e) => setInclude((v) => ({...v, [key]: e.target.checked}))}
/>
{label}
</label>
))}
</div>
<button onClick={generate} className="w-full bg-gradient-to-r from-sleep-blue to-sleep-deep text-white font-bold rounded-2xl py-2">
プロンプトを生成
</button>
{message && <p className="text-sm text-slate-600 mt-2">{message}</p>}
</div>

{prompt && (
<div className="bg-white rounded-[22px] shadow-sm border border-black/5 p-4">
<span className="ribbon text-sm mb-3">生成されたプロンプト（{prompt.length.toLocaleString()}文字）</span>
<textarea className="w-full border rounded-2xl p-3 text-xs h-64" readOnly value={prompt} />
<button onClick={copy} className="w-full mt-2 bg-sleep-greendeep text-white font-bold rounded-2xl py-2">
コピーする
</button>
</div>
)}
</Layout>
)
}

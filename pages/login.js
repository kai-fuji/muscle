import { useState } from 'react'
import { useRouter } from 'next/router'

export default function Login() {
  const router = useRouter()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    setError('')
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (res.ok) {
      router.push('/')
    } else {
      const data = await res.json().catch(() => ({}))
      setError(data.error || 'ログインに失敗しました')
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'linear-gradient(160deg, #ffbe96 0%, #ffafb9 38%, #dacdf2 72%, #cad6f8 100%)' }}>
      <form
        onSubmit={submit}
        className="bg-white rounded-[22px] shadow-sm border border-black/5 p-6 w-full max-w-sm"
      >
        <h1 className="text-xl font-extrabold mb-1">筋トレ・食事記録 v3</h1>
        <p className="text-sm text-slate-500 mb-4">パスワードを入力してください</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full border rounded-2xl px-3 py-2 mb-3"
          placeholder="パスワード"
        />
        {error && <p className="text-sm text-sleep-coral mb-3">{error}</p>}
        <button
          type="submit"
          className="w-full bg-gradient-to-r from-sleep-blue to-sleep-deep text-white font-bold rounded-2xl py-2"
        >
          ログイン
        </button>
      </form>
    </div>
  )
}

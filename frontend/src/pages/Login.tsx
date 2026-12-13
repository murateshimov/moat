import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Logo } from '../components/Layout'
import { api } from '../lib/api'

export default function Login() {
  const [pw, setPw] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const qc = useQueryClient()

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await api.login(pw)
      await qc.invalidateQueries({ queryKey: ['me'] })
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Не удалось войти')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid min-h-screen place-items-center px-4">
      <form onSubmit={submit} className="w-full max-w-sm">
        <Logo />
        <h1 className="h-page mt-10">Вход</h1>
        <p className="mt-2 muted">Пароль задаётся в настройках сервера (APP_PASSWORD).</p>
        <label className="mt-8 block text-sm text-paper-dim" htmlFor="pw">
          Пароль
        </label>
        <input id="pw" type="password" autoComplete="current-password" className="field mt-1.5" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        {err && <div className="mt-3 text-sm text-loss">{err}</div>}
        <button className="btn-primary mt-6 w-full py-3" disabled={!pw || busy}>
          {busy ? 'Входим…' : 'Войти'}
        </button>
      </form>
    </div>
  )
}

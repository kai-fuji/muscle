import { useEffect, useRef, useState } from 'react'

// トレーニング用タイマー（v1のタイマーWidgetを移植）
// - インターバル: カウントダウン（30〜180秒）。残り4秒から短いビープ、終了時に長いビープ（v1仕様）
// - テンポ: 設定間隔（1〜4秒）ごとにビープ＋カウント表示
// - Wake Lock: 動作中は画面が消えないようにする（v1はテンポのみだったが、画面ロックで
//   ビープが止まって困るというユーザーの声を受けてインターバル中も取得する）
// 音は Web Audio API で生成（音源ファイル不要）。初回タップで AudioContext を解禁する。

function beep(ctx, freq = 880, duration = 0.12, when = 0) {
  if (!ctx) return
  const t = ctx.currentTime + when
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(0.4, t + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(t)
  osc.stop(t + duration + 0.05)
}

function formatTime(sec) {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

export default function TimerWidget() {
  const [expanded, setExpanded] = useState(false)
  const [mode, setMode] = useState('interval')

  const [intervalTime, setIntervalTime] = useState(60)
  const [remaining, setRemaining] = useState(60)
  const [intervalRunning, setIntervalRunning] = useState(false)

  const [tempoInterval, setTempoInterval] = useState(1)
  const [tempoCount, setTempoCount] = useState(0)
  const [tempoRunning, setTempoRunning] = useState(false)

  const audioRef = useRef(null)
  const wakeLockRef = useRef(null)
  const intervalRef = useRef(null)
  const remainingRef = useRef(remaining)
  remainingRef.current = remaining

  function ensureAudio() {
    if (!audioRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (AC) audioRef.current = new AC()
    }
    if (audioRef.current && audioRef.current.state === 'suspended') {
      audioRef.current.resume()
    }
    return audioRef.current
  }

  // Wake Lock（画面消灯防止）
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        wakeLockRef.current = await navigator.wakeLock.request('screen')
        wakeLockRef.current.addEventListener('release', () => {
          wakeLockRef.current = null
        })
      }
    } catch (e) {
      // 取れなくてもタイマー自体は続行する
    }
  }
  function releaseWakeLock() {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {})
      wakeLockRef.current = null
    }
  }
  const anyRunning = intervalRunning || tempoRunning
  useEffect(() => {
    if (anyRunning) {
      requestWakeLock()
    } else {
      releaseWakeLock()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyRunning])
  useEffect(() => {
    // 画面が戻ってきたら（ロックが自動解放されていたら）取り直す
    const onVisible = () => {
      if (document.visibilityState === 'visible' && (intervalRunning || tempoRunning)) {
        requestWakeLock()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalRunning, tempoRunning])
  useEffect(() => {
    return () => releaseWakeLock()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // インターバルタイマー
  useEffect(() => {
    if (!intervalRunning) return
    intervalRef.current = setInterval(() => {
      const next = remainingRef.current - 1
      setRemaining(Math.max(next, 0))
      if (next <= 4 && next > 0) beep(audioRef.current, 880, 0.1)
      if (next <= 0) {
        beep(audioRef.current, 1320, 0.5)
        setIntervalRunning(false)
      }
    }, 1000)
    return () => clearInterval(intervalRef.current)
  }, [intervalRunning])

  // テンポタイマー
  useEffect(() => {
    if (!tempoRunning) return
    const id = setInterval(() => {
      beep(audioRef.current, 990, 0.08)
      setTempoCount((c) => c + 1)
    }, tempoInterval * 1000)
    return () => clearInterval(id)
  }, [tempoRunning, tempoInterval])

  if (!expanded) {
    return (
      <button
        onClick={() => {
          ensureAudio()
          setExpanded(true)
        }}
        className="fixed bottom-24 right-4 z-40 w-14 h-14 rounded-2xl bg-gradient-to-br from-slate-800 to-black text-white shadow-2xl flex items-center justify-center text-2xl"
        aria-label="タイマーを開く"
      >
        ⏱
      </button>
    )
  }

  return (
    <div className="fixed bottom-24 right-4 z-40 w-72 bg-gradient-to-br from-slate-800 to-black text-white rounded-3xl shadow-2xl p-4">
      <div className="flex justify-between items-center mb-3">
        <span className="font-extrabold">タイマー</span>
        <button onClick={() => setExpanded(false)} className="text-slate-300 text-xl font-bold px-1">×</button>
      </div>

      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setMode('interval')}
          className={`flex-1 rounded-xl py-2 text-sm font-bold border-2 ${mode === 'interval' ? 'bg-sleep-blue border-sleep-blue text-white' : 'border-slate-600 text-slate-300'}`}
        >
          インターバル
        </button>
        <button
          onClick={() => setMode('tempo')}
          className={`flex-1 rounded-xl py-2 text-sm font-bold border-2 ${mode === 'tempo' ? 'bg-sleep-blue border-sleep-blue text-white' : 'border-slate-600 text-slate-300'}`}
        >
          テンポ
        </button>
      </div>

      {mode === 'interval' ? (
        <div>
          <label className="block text-xs text-slate-300 mb-1">インターバル時間</label>
          <select
            value={intervalTime}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10)
              setIntervalTime(v)
              if (!intervalRunning) setRemaining(v)
            }}
            className="w-full bg-slate-900 border-2 border-slate-600 rounded-xl px-3 py-2 mb-3 text-white"
          >
            {[30, 45, 60, 90, 120, 180].map((s) => (
              <option key={s} value={s}>{s}秒</option>
            ))}
          </select>
          <div className="text-6xl font-extrabold text-center text-sleep-cyan mb-4">{formatTime(remaining)}</div>
          <div className="flex gap-2">
            {!intervalRunning ? (
              <button
                onClick={() => {
                  ensureAudio()
                  if (remaining <= 0) setRemaining(intervalTime)
                  setIntervalRunning(true)
                }}
                className="flex-1 bg-sleep-blue rounded-xl py-2.5 font-bold"
              >
                スタート
              </button>
            ) : (
              <button onClick={() => setIntervalRunning(false)} className="flex-1 bg-sleep-orange rounded-xl py-2.5 font-bold">
                一時停止
              </button>
            )}
            <button
              onClick={() => {
                setIntervalRunning(false)
                setRemaining(intervalTime)
              }}
              className="flex-1 bg-slate-600 rounded-xl py-2.5 font-bold"
            >
              リセット
            </button>
          </div>
        </div>
      ) : (
        <div>
          <label className="block text-xs text-slate-300 mb-1">テンポ（間隔秒）</label>
          <select
            value={tempoInterval}
            onChange={(e) => setTempoInterval(parseInt(e.target.value, 10))}
            className="w-full bg-slate-900 border-2 border-slate-600 rounded-xl px-3 py-2 mb-3 text-white"
          >
            {[1, 2, 3, 4].map((s) => (
              <option key={s} value={s}>{s}秒</option>
            ))}
          </select>
          <div className="text-6xl font-extrabold text-center text-sleep-orange mb-4">{tempoCount}</div>
          <div className="flex gap-2">
            {!tempoRunning ? (
              <button
                onClick={() => {
                  const ctx = ensureAudio()
                  beep(ctx, 990, 0.08)
                  setTempoRunning(true)
                }}
                className="flex-1 bg-sleep-blue rounded-xl py-2.5 font-bold"
              >
                スタート
              </button>
            ) : (
              <button onClick={() => setTempoRunning(false)} className="flex-1 bg-sleep-orange rounded-xl py-2.5 font-bold">
                停止
              </button>
            )}
            <button
              onClick={() => {
                setTempoRunning(false)
                setTempoCount(0)
              }}
              className="flex-1 bg-slate-600 rounded-xl py-2.5 font-bold"
            >
              リセット
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

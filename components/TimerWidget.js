import { useEffect, useRef, useState } from 'react'

// トレーニング用タイマー
// - インターバル: カウントダウン（30〜180秒）。残り4秒から短いビープ、終了時に長いビープ
// - テンポ: 設定間隔（1〜4秒）ごとにビープ＋カウント表示
// - Wake Lock: 動作中は画面が消えないようにする
// バックグラウンド対策（ホーム画面追加のPWAで別アプリに切り替えても鳴らし続けるため）:
// - 時刻ベース計算: 終了時刻を絶対時刻で持ち、表示は Date.now() から逆算する。
//   JSタイマーが間引かれても、戻ってきたときに正しい残り時間に追いつく。
// - ビープの先行スケジュール: インターバルのビープは開始時点で全て AudioContext の
//   タイムラインに予約する。テンポは約6秒先まで予約し続ける。予約済みの音は
//   JSが止まっても再生される。
// - 無音ループ再生: タイマー動作中だけ <audio> で無音トラックをループ再生し、
//   iOSに「音声再生中のアプリ」として扱わせて音声セッションを維持する。
// 音は Web Audio API で生成（音源ファイル不要）。初回タップで AudioContext を解禁する。

function beepAt(ctx, freq, duration, atCtxTime) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, atCtxTime)
  gain.gain.exponentialRampToValueAtTime(0.4, atCtxTime + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, atCtxTime + duration)
  osc.connect(gain)
  gain.connect(ctx.destination)
  osc.start(atCtxTime)
  osc.stop(atCtxTime + duration + 0.05)
  return osc
}

function beep(ctx, freq = 880, duration = 0.12) {
  if (!ctx) return null
  return beepAt(ctx, freq, duration, ctx.currentTime)
}

// 1秒分の無音WAV（データURI）を組み立てる
let silentUri = null
function getSilentUri() {
  if (silentUri) return silentUri
  const sampleRate = 8000
  const numSamples = sampleRate
  const buffer = new Uint8Array(44 + numSamples)
  const view = new DataView(buffer.buffer)
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + numSamples, true)
  writeStr(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate, true)
  view.setUint16(32, 1, true)
  view.setUint16(34, 8, true) // 8bit
  writeStr(36, 'data')
  view.setUint32(40, numSamples, true)
  for (let i = 0; i < numSamples; i++) view.setUint8(44 + i, 128) // 8bit PCMの無音は128
  let bin = ''
  buffer.forEach((b) => {
    bin += String.fromCharCode(b)
  })
  silentUri = `data:audio/wav;base64,${btoa(bin)}`
  return silentUri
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
  const keeperRef = useRef(null) // 無音ループ再生用 <audio>
  const wakeLockRef = useRef(null)
  const endAtRef = useRef(null) // インターバル終了の絶対時刻(ms)
  const intervalNodesRef = useRef([]) // 予約済みビープ（インターバル）
  const tempoRef = useRef({ nextAt: 0, nodes: [], beatTimes: [], counted: 0, scheduler: null }) // テンポ予約管理

  function ensureAudio() {
    if (!audioRef.current) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (AC) audioRef.current = new AC()
    }
    if (audioRef.current && audioRef.current.state === 'suspended') {
      audioRef.current.resume()
    }
    if (!keeperRef.current) {
      const a = new Audio(getSilentUri())
      a.loop = true
      a.preload = 'auto'
      keeperRef.current = a
    }
    return audioRef.current
  }

  function keeperPlay() {
    if (keeperRef.current) keeperRef.current.play().catch(() => {})
  }
  function keeperPause() {
    if (keeperRef.current) keeperRef.current.pause()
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
      keeperPlay()
    } else {
      releaseWakeLock()
      keeperPause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyRunning])
  useEffect(() => {
    // 画面が戻ってきたら、ロックを取り直し、表示を現在時刻に追いつかせる
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (intervalRunning || tempoRunning) {
        requestWakeLock()
        if (audioRef.current && audioRef.current.state === 'suspended') audioRef.current.resume()
      }
      if (intervalRunning && endAtRef.current) {
        setRemaining(Math.max(Math.ceil((endAtRef.current - Date.now()) / 1000), 0))
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalRunning, tempoRunning])
  useEffect(() => {
    return () => {
      releaseWakeLock()
      keeperPause()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ===== インターバルタイマー（時刻ベース＋ビープ先行予約） =====
  function cancelIntervalBeeps() {
    intervalNodesRef.current.forEach((n) => {
      try {
        n.stop()
      } catch (e) {}
    })
    intervalNodesRef.current = []
  }

  function startInterval() {
    const ctx = ensureAudio()
    const startRemain = remaining <= 0 ? intervalTime : remaining
    if (remaining <= 0) setRemaining(intervalTime)
    endAtRef.current = Date.now() + startRemain * 1000
    cancelIntervalBeeps()
    if (ctx) {
      const now = ctx.currentTime
      const offset = (endAtRef.current - Date.now()) / 1000
      // 残り4・3・2・1秒のビープと終了ビープを全て予約する
      for (let k = 4; k >= 1; k--) {
        if (offset - k > 0.05) {
          intervalNodesRef.current.push(beepAt(ctx, 880, 0.1, now + offset - k))
        }
      }
      intervalNodesRef.current.push(beepAt(ctx, 1320, 0.5, now + offset))
    }
    setIntervalRunning(true)
  }

  function pauseInterval() {
    if (endAtRef.current) {
      setRemaining(Math.max(Math.ceil((endAtRef.current - Date.now()) / 1000), 0))
    }
    endAtRef.current = null
    cancelIntervalBeeps()
    setIntervalRunning(false)
  }

  function resetInterval() {
    endAtRef.current = null
    cancelIntervalBeeps()
    setIntervalRunning(false)
    setRemaining(intervalTime)
  }

  // 表示の更新（250ms間隔で現在時刻から逆算。間引かれても表示は追いつく）
  useEffect(() => {
    if (!intervalRunning) return
    const id = setInterval(() => {
      if (!endAtRef.current) return
      const left = Math.ceil((endAtRef.current - Date.now()) / 1000)
      setRemaining(Math.max(left, 0))
      if (left <= 0) {
        endAtRef.current = null
        intervalNodesRef.current = []
        setIntervalRunning(false)
      }
    }, 250)
    return () => clearInterval(id)
  }, [intervalRunning])

  // ===== テンポタイマー（先行予約スケジューラ） =====
  function cancelTempoBeeps() {
    const t = tempoRef.current
    if (t.scheduler) clearInterval(t.scheduler)
    t.scheduler = null
    t.nodes.forEach((n) => {
      try {
        n.stop()
      } catch (e) {}
    })
    t.nodes = []
    t.beatTimes = []
  }

  // ctx のタイムラインに約6秒先まで拍を予約し続ける。表示カウントは鳴った拍に追随する
  function runTempoScheduler(ctx, interval) {
    const t = tempoRef.current
    t.nextAt = ctx.currentTime + interval
    const schedule = () => {
      const horizon = ctx.currentTime + 6
      while (t.nextAt < horizon) {
        t.nodes.push(beepAt(ctx, 990, 0.08, t.nextAt))
        t.beatTimes.push(t.nextAt)
        t.nextAt += interval
      }
      t.nodes = t.nodes.slice(-40)
      let due = 0
      while (t.beatTimes.length && t.beatTimes[0] <= ctx.currentTime) {
        t.beatTimes.shift()
        due++
      }
      if (due) {
        t.counted += due
        setTempoCount(t.counted)
      }
    }
    schedule()
    t.scheduler = setInterval(schedule, 500)
  }

  function startTempo() {
    const ctx = ensureAudio()
    if (!ctx) {
      setTempoRunning(true)
      return
    }
    cancelTempoBeeps()
    runTempoScheduler(ctx, tempoInterval)
    setTempoRunning(true)
  }

  function restartTempo(interval) {
    const ctx = ensureAudio()
    cancelTempoBeeps()
    if (!ctx) return
    runTempoScheduler(ctx, interval)
    setTempoRunning(true)
  }

  function stopTempo() {
    cancelTempoBeeps()
    setTempoRunning(false)
  }

  if (!expanded) {
    return (
      <button
        onClick={() => {
          ensureAudio()
          setExpanded(true)
        }}
        className="fixed bottom-24 right-4 z-40 w-14 h-14 rounded-2xl bg-white border border-black/5 text-[#34c759] shadow-2xl flex items-center justify-center text-2xl"
        aria-label="タイマーを開く"
      >
        ⏱
      </button>
    )
  }

  return (
    <div className="fixed bottom-24 right-4 z-40 w-72 bg-white text-[#1c1c1e] border border-black/5 rounded-3xl shadow-2xl p-4">
      <div className="flex justify-between items-center mb-3">
        <span className="font-extrabold">タイマー</span>
        <button onClick={() => setExpanded(false)} className="text-slate-400 text-xl font-bold px-1">×</button>
      </div>

      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setMode('interval')}
          className={`flex-1 rounded-xl py-2 text-sm font-bold ${mode === 'interval' ? 'bg-[#34c759] text-white' : 'bg-[#f2f2f7] text-slate-500'}`}
        >
          インターバル
        </button>
        <button
          onClick={() => setMode('tempo')}
          className={`flex-1 rounded-xl py-2 text-sm font-bold ${mode === 'tempo' ? 'bg-[#34c759] text-white' : 'bg-[#f2f2f7] text-slate-500'}`}
        >
          テンポ
        </button>
      </div>

      {mode === 'interval' ? (
        <div>
          <label className="block text-xs text-slate-400 mb-1">インターバル時間</label>
          <select
            value={intervalTime}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10)
              setIntervalTime(v)
              if (!intervalRunning) setRemaining(v)
            }}
            className="w-full bg-white border border-black/10 rounded-xl px-3 py-2 mb-3 text-[#1c1c1e]"
          >
            {[30, 45, 60, 90, 120, 180].map((s) => (
              <option key={s} value={s}>{s}秒</option>
            ))}
          </select>
          <div className="text-6xl font-extrabold text-center text-[#34c759] mb-4">{formatTime(remaining)}</div>
          <div className="flex gap-2">
            {!intervalRunning ? (
              <button onClick={startInterval} className="flex-1 bg-[#34c759] text-white rounded-xl py-2.5 font-bold">
                スタート
              </button>
            ) : (
              <button onClick={pauseInterval} className="flex-1 bg-[#ff9500] text-white rounded-xl py-2.5 font-bold">
                一時停止
              </button>
            )}
            <button onClick={resetInterval} className="flex-1 bg-[#e5e5ea] text-[#1c1c1e] rounded-xl py-2.5 font-bold">
              リセット
            </button>
          </div>
        </div>
      ) : (
        <div>
          <label className="block text-xs text-slate-400 mb-1">テンポ（間隔秒）</label>
          <select
            value={tempoInterval}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10)
              setTempoInterval(v)
              if (tempoRunning) restartTempo(v)
            }}
            className="w-full bg-white border border-black/10 rounded-xl px-3 py-2 mb-3 text-[#1c1c1e]"
          >
            {[1, 2, 3, 4].map((s) => (
              <option key={s} value={s}>{s}秒</option>
            ))}
          </select>
          <div className="text-6xl font-extrabold text-center text-[#ff9500] mb-4">{tempoCount}</div>
          <div className="flex gap-2">
            {!tempoRunning ? (
              <button
                onClick={() => {
                  const ctx = ensureAudio()
                  beep(ctx, 990, 0.08)
                  startTempo()
                }}
                className="flex-1 bg-[#34c759] text-white rounded-xl py-2.5 font-bold"
              >
                スタート
              </button>
            ) : (
              <button onClick={stopTempo} className="flex-1 bg-[#ff9500] text-white rounded-xl py-2.5 font-bold">
                停止
              </button>
            )}
            <button
              onClick={() => {
                stopTempo()
                tempoRef.current.counted = 0
                setTempoCount(0)
              }}
              className="flex-1 bg-[#e5e5ea] text-[#1c1c1e] rounded-xl py-2.5 font-bold"
            >
              リセット
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

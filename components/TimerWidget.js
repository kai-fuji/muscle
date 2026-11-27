import { useEffect, useRef, useState } from 'react'

// トレーニング用タイマー
// - インターバル: カウントダウン（30〜180秒）。残り4秒から短いビープ、終了時に長いビープ
// - テンポ: 設定間隔（1〜4秒）ごとにビープ＋カウント表示
// - Wake Lock: 動作中は画面が消えないようにする
// バックグラウンド対策（ホーム画面追加のPWAで別アプリに切り替えても鳴らし続けるため）:
// - ビープ音は Web Audio ではなく、音のパターンを丸ごと合成した音声ファイル（WAV）を
//   <audio> で再生する。音楽アプリと同じ「メディア再生」になるため、iOS が
//   バックグラウンドでも再生を続ける（Web Audio の音は裏に回ると止められる）。
// - インターバルは残り時間ぶんのパターンを1本作って再生する。
// - テンポは拍を並べた長いパターンを作って再生し、終わったら再生し直す。
// - カウント表示は Date.now() からの時刻計算（JSが間引かれても戻れば追いつく）。

const SAMPLE_RATE = 11025

// ビープのパターンをWAV（16bit PCM）の Blob URL として合成する
// 音色は元の Web Audio 版に合わせる（サイン波＋10msで立ち上がって指数減衰、ピーク音量0.4）
// beeps: [{ at: 秒, freq: Hz, dur: 秒 }]
function makePatternUrl(totalSec, beeps) {
  const n = Math.ceil(totalSec * SAMPLE_RATE)
  const samples = new Float32Array(n)
  for (const b of beeps) {
    const start = Math.floor(b.at * SAMPLE_RATE)
    const len = Math.floor(b.dur * SAMPLE_RATE)
    for (let i = 0; i < len && start + i < n; i++) {
      const t = i / SAMPLE_RATE
      let env
      if (t < 0.01) {
        env = 0.4 * (t / 0.01)
      } else {
        env = 0.4 * Math.pow(0.0001 / 0.4, (t - 0.01) / Math.max(b.dur - 0.01, 0.01))
      }
      samples[start + i] += Math.sin(2 * Math.PI * b.freq * t) * env
    }
  }
  const buffer = new Uint8Array(44 + n * 2)
  const view = new DataView(buffer.buffer)
  const writeStr = (off, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + n * 2, true)
  writeStr(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, SAMPLE_RATE, true)
  view.setUint32(28, SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, Math.round(v * 32767), true)
  }
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }))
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

  const wakeLockRef = useRef(null)
  const intervalAudioRef = useRef(null)
  const tempoAudioRef = useRef(null)
  const intervalUrlRef = useRef(null)
  const tempoUrlRef = useRef(null)
  const endAtRef = useRef(null) // インターバル終了の絶対時刻(ms)
  const tempoRef = useRef({ startStamp: 0, base: 0 }) // テンポの開始時刻と開始時点のカウント

  function getAudio(which) {
    const ref = which === 'interval' ? intervalAudioRef : tempoAudioRef
    if (!ref.current) {
      ref.current = new Audio()
      ref.current.preload = 'auto'
    }
    return ref.current
  }

  function setPattern(which, url) {
    const urlRef = which === 'interval' ? intervalUrlRef : tempoUrlRef
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = url
    const a = getAudio(which)
    a.src = url
    return a
  }

  function stopAudio(which) {
    const ref = which === 'interval' ? intervalAudioRef : tempoAudioRef
    if (ref.current) {
      ref.current.pause()
      ref.current.removeAttribute('src')
      ref.current.load()
    }
    const urlRef = which === 'interval' ? intervalUrlRef : tempoUrlRef
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current)
      urlRef.current = null
    }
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
    if (anyRunning) requestWakeLock()
    else releaseWakeLock()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anyRunning])
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (intervalRunning || tempoRunning) requestWakeLock()
      if (intervalRunning && endAtRef.current) {
        setRemaining(Math.max(Math.ceil((endAtRef.current - Date.now()) / 1000), 0))
      }
      if (tempoRunning) {
        const t = tempoRef.current
        setTempoCount(t.base + Math.floor((Date.now() - t.startStamp) / (tempoInterval * 1000)))
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalRunning, tempoRunning, tempoInterval])
  useEffect(() => {
    return () => releaseWakeLock()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ===== インターバルタイマー =====
  function startInterval() {
    const startRemain = remaining <= 0 ? intervalTime : remaining
    if (remaining <= 0) setRemaining(intervalTime)
    endAtRef.current = Date.now() + startRemain * 1000
    const beeps = []
    for (let k = 4; k >= 1; k--) {
      if (startRemain - k > 0) beeps.push({ at: startRemain - k, freq: 880, dur: 0.1 })
    }
    beeps.push({ at: startRemain, freq: 1320, dur: 0.5 })
    const a = setPattern('interval', makePatternUrl(startRemain + 0.7, beeps))
    a.currentTime = 0
    a.play().catch(() => {})
    setIntervalRunning(true)
  }

  function pauseInterval() {
    if (endAtRef.current) {
      setRemaining(Math.max(Math.ceil((endAtRef.current - Date.now()) / 1000), 0))
    }
    endAtRef.current = null
    stopAudio('interval')
    setIntervalRunning(false)
  }

  function resetInterval() {
    endAtRef.current = null
    stopAudio('interval')
    setIntervalRunning(false)
    setRemaining(intervalTime)
  }

  // 表示の更新（250ms間隔で現在時刻から逆算）
  useEffect(() => {
    if (!intervalRunning) return
    const id = setInterval(() => {
      if (!endAtRef.current) return
      const left = Math.ceil((endAtRef.current - Date.now()) / 1000)
      setRemaining(Math.max(left, 0))
      if (left <= 0) {
        endAtRef.current = null
        stopAudio('interval')
        setIntervalRunning(false)
      }
    }, 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalRunning])

  // ===== テンポタイマー =====
  const TEMPO_BEATS = 120 // パターン1本に入れる拍数（終わったら再生し直す）

  function startTempo() {
    const t = tempoRef.current
    t.base = tempoCount
    t.startStamp = Date.now()
    const beeps = []
    for (let i = 0; i < TEMPO_BEATS; i++) {
      beeps.push({ at: i * tempoInterval, freq: 990, dur: 0.08 })
    }
    const a = setPattern('tempo', makePatternUrl(TEMPO_BEATS * tempoInterval + 0.2, beeps))
    a.onended = () => {
      // パターンが終わったら、動作中なら最初から再生し直す（拍の時刻計算は継続）
      if (tempoRef.current.startStamp) {
        t.base = t.base + TEMPO_BEATS
        t.startStamp = Date.now()
        a.currentTime = 0
        a.play().catch(() => {})
      }
    }
    a.currentTime = 0
    a.play().catch(() => {})
    setTempoRunning(true)
  }

  function stopTempo() {
    tempoRef.current.startStamp = 0
    const a = tempoAudioRef.current
    if (a) a.onended = null
    stopAudio('tempo')
    setTempoRunning(false)
  }

  // テンポの表示カウント（時刻ベースで更新）
  useEffect(() => {
    if (!tempoRunning) return
    const id = setInterval(() => {
      const t = tempoRef.current
      if (!t.startStamp) return
      setTempoCount(t.base + Math.floor((Date.now() - t.startStamp) / (tempoInterval * 1000)))
    }, 250)
    return () => clearInterval(id)
  }, [tempoRunning, tempoInterval])

  if (!expanded) {
    return (
      <button
        onClick={() => setExpanded(true)}
        className="fixed bottom-24 right-4 z-40 w-14 h-14 rounded-2xl bg-white border border-black/5 text-[#34c759] shadow-2xl flex items-center justify-center"
        aria-label="タイマーを開く"
      >
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9.5 2.5h5" />
          <path d="M12 2.5v3" />
          <circle cx="12" cy="13.5" r="7.5" />
          <path d="M12 9.8v3.7l2.6 1.7" />
        </svg>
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
              if (tempoRunning) {
                stopTempo()
                setTimeout(() => {
                  tempoRef.current.base = tempoCount
                  tempoRef.current.startStamp = Date.now()
                  const beeps = []
                  for (let i = 0; i < TEMPO_BEATS; i++) beeps.push({ at: i * v, freq: 990, dur: 0.08 })
                  const a = setPattern('tempo', makePatternUrl(TEMPO_BEATS * v + 0.2, beeps))
                  a.onended = () => {
                    if (tempoRef.current.startStamp) {
                      tempoRef.current.base += TEMPO_BEATS
                      tempoRef.current.startStamp = Date.now()
                      a.currentTime = 0
                      a.play().catch(() => {})
                    }
                  }
                  a.currentTime = 0
                  a.play().catch(() => {})
                  setTempoRunning(true)
                }, 0)
              }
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
              <button onClick={startTempo} className="flex-1 bg-[#34c759] text-white rounded-xl py-2.5 font-bold">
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
                tempoRef.current.base = 0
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

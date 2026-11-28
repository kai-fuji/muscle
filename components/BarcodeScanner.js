import { useEffect, useRef, useState } from 'react'

// components/BarcodeScanner.js - JAN（EAN-13）バーコード読み取り
// @zxing/browser の BrowserMultiFormatReader でカメラから読み取る。
// 読み取り改善（2026-11-28）:
// - decodeFromConstraints で背面カメラ＋高解像度（1920x1080 ideal）を要求する
// - 対応フォーマットを JAN 系（EAN-13/EAN-8/UPC）に絞り、TRY_HARDER を有効化
// - 端末が対応していればライト（トーチ）ボタンを出す
// カメラが使えない環境向けに手入力欄も併設する。
// props: onScan(code: string), onClose()
export default function BarcodeScanner({ onScan, onClose }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const scannedRef = useRef(false)
  const [status, setStatus] = useState('カメラを起動しています…')
  const [manual, setManual] = useState('')
  const [torchOn, setTorchOn] = useState(false)
  const [torchOk, setTorchOk] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const zxing = await import('@zxing/browser')
        const { BrowserMultiFormatReader } = zxing
        const hints = new Map()
        try {
          const { BarcodeFormat, DecodeHintType } = await import('@zxing/library')
          hints.set(DecodeHintType.POSSIBLE_FORMATS, [
            BarcodeFormat.EAN_13,
            BarcodeFormat.EAN_8,
            BarcodeFormat.UPC_A,
            BarcodeFormat.UPC_E,
          ])
          hints.set(DecodeHintType.TRY_HARDER, true)
        } catch {}
        const reader = new BrowserMultiFormatReader(hints)
        const constraints = {
          audio: false,
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
        }
        const controls = await reader.decodeFromConstraints(constraints, videoRef.current, (result) => {
          if (!result || scannedRef.current) return
          const code = String(result.getText() || '').replace(/[^0-9]/g, '')
          if (code.length < 8 || code.length > 13) return
          scannedRef.current = true
          onScan(code)
        })
        if (cancelled) {
          controls.stop()
          return
        }
        controlsRef.current = controls
        setStatus('バーコード全体が枠に入るように、10〜15cm離して合わせてください')
        // ライト対応チェック
        try {
          const track = videoRef.current?.srcObject?.getVideoTracks?.()[0]
          const caps = track?.getCapabilities?.()
          if (caps && 'torch' in caps) setTorchOk(true)
        } catch {}
      } catch (e) {
        if (!cancelled) {
          setStatus('カメラを起動できませんでした。下の手入力をご利用ください。')
        }
      }
    })()
    return () => {
      cancelled = true
      try {
        controlsRef.current?.stop()
      } catch {}
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function toggleTorch() {
    try {
      const track = videoRef.current?.srcObject?.getVideoTracks?.()[0]
      if (!track) return
      const next = !torchOn
      await track.applyConstraints({ advanced: [{ torch: next }] })
      setTorchOn(next)
    } catch {}
  }

  function submitManual(e) {
    e.preventDefault()
    const code = manual.replace(/[^0-9]/g, '')
    if (code.length < 8 || code.length > 13) {
      setStatus('JANコードは8〜13桁の数字で入力してください')
      return
    }
    onScan(code)
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div
        className="bg-white w-full sm:max-w-md rounded-t-[22px] sm:rounded-[22px] p-4 max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-3">
          <span className="font-extrabold">バーコードを読み取る</span>
          <button onClick={onClose} className="text-slate-400 font-bold text-xl px-2" aria-label="閉じる">×</button>
        </div>

        <div className="relative bg-black rounded-2xl overflow-hidden aspect-[4/3] mb-2">
          <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
          <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-28 border-2 border-white/80 rounded-xl pointer-events-none" />
          {torchOk && (
            <button
              onClick={toggleTorch}
              className={`absolute right-2 bottom-2 rounded-full px-3 py-1.5 text-xs font-bold ${torchOn ? 'bg-amber-400 text-black' : 'bg-white/85 text-slate-700'}`}
            >
              ライト {torchOn ? 'ON' : 'OFF'}
            </button>
          )}
        </div>
        <p className="text-sm text-slate-500 mb-3">{status}</p>

        <form onSubmit={submitManual} className="flex gap-2">
          <input
            className="flex-1 border border-black/10 rounded-2xl px-3 py-2 text-sm"
            placeholder="JANコードを手入力（8〜13桁）"
            inputMode="numeric"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
          />
          <button type="submit" className="bg-slate-800 text-white font-bold rounded-2xl px-4 py-2 text-sm">検索</button>
        </form>
      </div>
    </div>
  )
}

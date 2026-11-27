import { useEffect, useRef, useState } from 'react'

// components/BarcodeScanner.js - JAN（EAN-13）バーコード読み取り
// @zxing/browser の BrowserMultiFormatReader でカメラから読み取る。
// カメラが使えない環境向けに手入力欄も併設する。
// props: onScan(code: string), onClose()
export default function BarcodeScanner({ onScan, onClose }) {
  const videoRef = useRef(null)
  const controlsRef = useRef(null)
  const scannedRef = useRef(false)
  const [status, setStatus] = useState('カメラを起動しています…')
  const [manual, setManual] = useState('')

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
          if (!result || scannedRef.current) return
          const code = String(result.getText() || '').replace(/[^0-9]/g, '')
          if (code.length < 8 || code.length > 13) return
          scannedRef.current = true
          onScan(code)
        })
        if (cancelled) {
          controls.stop()
        } else {
          controlsRef.current = controls
          setStatus('バーコードを枠内に合わせてください')
        }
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
          <div className="absolute inset-x-8 top-1/2 -translate-y-1/2 h-24 border-2 border-white/80 rounded-xl pointer-events-none" />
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

// セクション見出し（プレビュー準拠：9pxの色ドット＋色文字 14px/700）
export default function Cat({ color = '#007aff', children }) {
  return (
    <span className="flex items-center gap-1.5 text-sm font-bold mb-3" style={{ color }}>
      <span className="w-[9px] h-[9px] rounded-full shrink-0" style={{ background: color }} />
      {children}
    </span>
  )
}

import Link from 'next/link'

// ブラウズ配下の画面からブラウズへ戻るリンク（プレビュー準拠）
export default function BackToBrowse() {
  return (
    <Link href="/more" className="inline-flex items-center text-[#007aff] text-[15px] font-semibold mb-2">
      <span className="text-xl leading-none mr-0.5">‹</span>メニュー
    </Link>
  )
}

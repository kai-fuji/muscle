import '../styles/globals.css'
import Head from 'next/head'
import Splash from '../components/Splash'

export default function App({ Component, pageProps }) {
  return (
    <>
      <Head>
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="筋トレ記録" />
        <meta name="theme-color" content="#ffffff" />
        <link rel="manifest" href="/manifest.json" />
        <link rel="apple-touch-icon" href="/api/icon/180.png?v=1" />
        <title>筋トレ・食事記録</title>
      </Head>
      <Splash />
      <Component {...pageProps} />
    </>
  )
}

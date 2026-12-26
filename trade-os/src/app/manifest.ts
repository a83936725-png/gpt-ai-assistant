import type { MetadataRoute } from 'next';

/** 加到手機主畫面：像 App 一樣全螢幕打開，從快速報價表開始 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: '小三通管理系統',
    short_name: '小三通',
    // 沒登入也看得到（加到主畫面時會顯示）：不寫廠商名稱
    description: '進出口小三通管理系統：比價、報價、出貨、請款',
    lang: 'zh-Hant-TW',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#f8fafc',
    theme_color: '#0b1f3a',
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: '新增一列', short_name: '新增', url: '/quick?new=1', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
      { name: '快速報價表', short_name: '報價表', url: '/quick', icons: [{ src: '/icons/icon-192.png', sizes: '192x192' }] },
    ],
  };
}

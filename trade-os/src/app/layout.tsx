import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Mini Trade OS', template: '%s｜Mini Trade OS' },
  description: '進出口小三通管理系統',
  robots: { index: false, follow: false },
  applicationName: '小三通',
  // 加到 iPhone 主畫面：全螢幕打開、名稱「小三通」
  appleWebApp: { capable: true, title: '小三通', statusBarStyle: 'default' },
  icons: {
    icon: [{ url: '/icons/favicon-64.png', sizes: '64x64', type: 'image/png' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // 讓 iPhone 下方的快捷列避開底部橫條（env(safe-area-inset-bottom)）
  viewportFit: 'cover',
  themeColor: '#0b1f3a',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant-TW">
      <body>{children}</body>
    </html>
  );
}

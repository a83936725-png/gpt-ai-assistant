import path from 'path';
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // 資料庫驅動、Excel 與 PDF 函式庫只在伺服器端執行
  serverExternalPackages: ['pg', 'exceljs', 'bcryptjs', 'nodemailer', 'unpdf'],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  turbopack: { root: path.join(__dirname) },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
};

export default nextConfig;

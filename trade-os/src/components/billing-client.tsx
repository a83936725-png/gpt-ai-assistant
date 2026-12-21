'use client';
import { useState } from 'react';
import { markBilledMany } from '@/actions/receivables';
import { ActionButton, CopyButton, PrintButton } from './client';

/** 請款單上方的按鈕（不會印出來）：列印、複製 LINE 文字、這幾筆一起標記已請款 */
export function BillingToolbar({ text, unbilledIds, today }: { text: string; unbilledIds: string[]; today: string }) {
  const [done, setDone] = useState<number | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <PrintButton />
      <CopyButton text={text} label="複製請款文字（LINE）" />
      {unbilledIds.length > 0 && (
        <ActionButton
          variant="teal"
          confirm={`確認已經把請款單寄給客戶了嗎？\n這 ${unbilledIds.length} 筆會標記「已請款」，請款日 ${today}，付款期限依客戶設定的付款天數。`}
          action={() => markBilledMany(unbilledIds, today)}
          onDone={(d) => setDone(d?.n ?? unbilledIds.length)}
        >
          寄出了：{unbilledIds.length} 筆標記已請款
        </ActionButton>
      )}
      {done !== null && <span role="status" className="text-sm text-green-700">已標記 {done} 筆已請款</span>}
    </div>
  );
}

'use client';

import { setOrderStage, closeOrder, cancelOrder, reopenOrder } from '@/actions/orders';
import { ActionButton } from './client';

export function OrderActions({ id, status, isAdmin }: { id: string; status: string; isAdmin: boolean }) {
  return (
    <>
      {status === 'won' && <ActionButton size="md" action={() => setOrderStage(id, 'to_ship')}>標記「待出貨」</ActionButton>}
      {['won', 'to_ship'].includes(status) && <ActionButton size="md" action={() => setOrderStage(id, 'shipping')}>標記「出貨處理中」</ActionButton>}
      {['shipped', 'arrived'].includes(status) && <ActionButton size="md" variant="teal" confirm="確認客戶已收款、廠商已付款，要結案嗎？" action={() => closeOrder(id)}>結案</ActionButton>}
      {status === 'closed' && isAdmin && <ActionButton size="md" confirm="重新開啟這個案件？" action={() => reopenOrder(id)}>重新開啟</ActionButton>}
      {!['closed', 'cancelled'].includes(status) && <ActionButton size="md" variant="dangerOutline" prompt="取消這個成交案件？請輸入原因（按取消則不執行）" action={(r) => cancelOrder(id, r)}>取消案件</ActionButton>}
    </>
  );
}

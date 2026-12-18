'use client';

import { clearDemoData, loadDemoData } from '@/actions/demo';
import { ActionButton } from './client';

/** 放入示範資料（只有管理者看得到） */
export function DemoLoadButton({ size = 'sm' }: { size?: 'sm' | 'md' }) {
  return (
    <ActionButton variant="primary" size={size} action={() => loadDemoData()}
      confirm="放入 5 筆示範資料？（客戶名稱有「（示範）」、編號「示範-」開頭，含范范／小小價格與示範照片；看完可以一鍵清除）">
      放入示範資料
    </ActionButton>
  );
}

/** 清除示範資料：只清「示範-」開頭的資料，自己輸入的資料不受影響 */
export function DemoClearButton() {
  return (
    <ActionButton variant="secondary" action={() => clearDemoData()}
      confirm="清除所有示範資料？只會清掉「示範-」開頭的資料與示範照片，你自己輸入的資料不受影響。">
      清除示範資料
    </ActionButton>
  );
}

/** 貨物明細表單列（前後端共用，不能放在 'use client' 檔案裡，否則伺服器頁面無法呼叫） */
export interface CargoRow { name: string; packaging: string; length_cm: string; width_cm: string; height_cm: string; unit_weight_kg: string; quantity: string; notes: string }

export const emptyRow = (): CargoRow => ({ name: '', packaging: '', length_cm: '', width_cm: '', height_cm: '', unit_weight_kg: '', quantity: '1', notes: '' });

/* 語音剪輯：剪映（CapCut）的功能拆解，以及這裡做到哪裡。
 * status：done 做好了、lite 簡易版、later 之後再做（瀏覽器做不到或需要 AI 伺服器）
 * say：可以怎麼說（App 的「可以這樣說」面板直接拿來當按鈕，點一下等於說一次）
 */
export const FEATURES = [
  {
    cat: '剪輯',
    items: [
      { name: '分割', status: 'done', say: ['在這裡切一刀', '在 10 秒切開'] },
      { name: '刪除片段', status: 'done', say: ['刪掉這段', '刪掉第 2 段'] },
      { name: '刪除一段時間', status: 'done', say: ['剪掉前 5 秒', '刪掉最後 3 秒', '把 10 秒到 20 秒刪掉'] },
      { name: '修剪頭尾', status: 'done', say: ['剪掉開頭', '剪掉結尾', '只留 5 秒到 30 秒'] },
      { name: '標記範圍', status: 'done', say: ['起點', '終點', '清除標記'] },
      { name: '複製片段', status: 'done', say: ['複製這段'] },
      { name: '調整順序', status: 'done', say: ['把第 3 段移到最前面', '第 1 段跟第 2 段交換'] },
      { name: '定格', status: 'done', say: ['在這裡定格 2 秒'] },
      { name: '自動剪氣口', status: 'done', say: ['剪掉沒講話的地方', '停頓剪乾淨一點'] },
      { name: '多段影片拼接', status: 'done', say: ['加入影片'], note: '選檔案要點一下（瀏覽器規定）' },
      { name: '復原／重做', status: 'done', say: ['復原', '重做', '全部重來'] },
      { name: '倒放', status: 'later', note: '瀏覽器不能倒著解影片，要逐格處理' },
    ],
  },
  {
    cat: '播放',
    items: [
      { name: '播放／暫停', status: 'done', say: ['播放', '暫停', '從頭播放'] },
      { name: '跳到時間', status: 'done', say: ['跳到 1 分 30 秒', '回到開頭', '跳到第 3 段'] },
      { name: '快轉／倒退', status: 'done', say: ['快轉 5 秒', '倒退 10 秒', '下一段'] },
    ],
  },
  {
    cat: '變速',
    items: [
      { name: '常規變速', status: 'done', say: ['兩倍速', '這段 1.5 倍', '恢復正常速度'] },
      { name: '慢動作', status: 'done', say: ['第 2 段慢動作', '再慢一點'] },
      { name: '曲線變速', status: 'later' },
    ],
  },
  {
    cat: '音訊',
    items: [
      { name: '音量', status: 'done', say: ['大聲一點', '這段小聲一點', '音量百分之五十'] },
      { name: '靜音', status: 'done', say: ['靜音', '第 2 段靜音', '取消靜音'] },
      { name: '淡入淡出', status: 'done', say: ['開頭淡入', '結尾淡出 3 秒'] },
      { name: '背景音樂', status: 'done', say: ['加入背景音樂', '音樂小聲一點', '音樂淡出', '刪掉音樂'], note: '選音樂檔要點一下' },
      { name: '降噪／人聲加強', status: 'lite', say: ['降噪', '關掉降噪'], note: '濾掉低頻和高頻雜音、壓縮動態，不是 AI 降噪' },
      { name: '提取音訊', status: 'done', say: ['只匯出聲音'] },
      { name: '變聲', status: 'later' },
      { name: '音效庫', status: 'later' },
      { name: '錄旁白', status: 'later', note: '麥克風正用來聽指令' },
    ],
  },
  {
    cat: '文字',
    items: [
      { name: '新增字幕', status: 'done', say: ['加字幕 大家好', '在第 2 段加字幕 今天去海邊'] },
      { name: '大標題', status: 'done', say: ['加標題 今天的早餐'] },
      { name: '修改／刪除字幕', status: 'done', say: ['字幕改成 歡迎光臨', '刪掉字幕', '刪除所有字幕'] },
      { name: '字幕樣式', status: 'done', say: ['字幕放上面', '字幕大一點', '字幕改成黃色'] },
      { name: '自動字幕（識別字幕）', status: 'done', say: ['自動上字幕'], note: '網站版可用，免費在瀏覽器裡辨識' },
      { name: '文字朗讀', status: 'later' },
      { name: '文字動畫／花字範本', status: 'later' },
    ],
  },
  {
    cat: '貼紙',
    items: [
      { name: '表情貼紙', status: 'done', say: ['加愛心貼紙', '加個讚', '加星星', '刪掉貼紙'] },
    ],
  },
  {
    cat: '濾鏡',
    items: [
      { name: '濾鏡', status: 'done', say: ['黑白', '復古', '電影感', '日系清新', '鮮豔', '取消濾鏡'] },
    ],
  },
  {
    cat: '調節',
    items: [
      { name: '亮度', status: 'done', say: ['亮一點', '調暗'] },
      { name: '對比／飽和度', status: 'done', say: ['對比高一點', '飽和度低一點'] },
      { name: '色溫', status: 'done', say: ['暖色調', '冷一點'] },
      { name: '暗角', status: 'done', say: ['加暗角', '取消暗角'] },
      { name: '銳化／HSL／曲線', status: 'later' },
    ],
  },
  {
    cat: '特效',
    items: [
      { name: '模糊', status: 'done', say: ['這段模糊', '取消模糊'] },
      { name: '馬賽克', status: 'lite', say: ['馬賽克', '取消馬賽克'], note: '整個畫面打碼，還不能只打一小塊' },
      { name: '運鏡（慢慢放大）', status: 'done', say: ['慢慢放大', '取消運鏡'] },
      { name: '動態特效庫', status: 'later' },
    ],
  },
  {
    cat: '轉場',
    items: [
      { name: '黑場／閃白／模糊', status: 'done', say: ['加轉場', '第 3 段加閃白轉場', '加模糊轉場', '取消轉場'] },
      { name: '交叉溶解等轉場庫', status: 'later' },
    ],
  },
  {
    cat: '畫面',
    items: [
      { name: '畫布比例', status: 'done', say: ['改成直式', '畫面比例改成 1 比 1', '改成橫式', '原始比例'] },
      { name: '背景', status: 'done', say: ['模糊背景', '白色背景', '黑色背景'] },
      { name: '填滿／完整顯示', status: 'done', say: ['填滿畫面', '完整顯示'] },
      { name: '縮放', status: 'done', say: ['放大', '放大兩倍', '縮小'] },
      { name: '旋轉', status: 'done', say: ['向右轉', '向左轉', '轉正'] },
      { name: '鏡像', status: 'done', say: ['左右翻轉', '上下翻轉'] },
      { name: '畫中畫（多軌）', status: 'later' },
      { name: '蒙版', status: 'later' },
      { name: '摳像／去背', status: 'later' },
      { name: '關鍵幀', status: 'later' },
      { name: '防抖', status: 'later' },
      { name: '美顏', status: 'later' },
    ],
  },
  {
    cat: '匯出',
    items: [
      { name: '匯出影片', status: 'done', say: ['匯出'], note: 'Chrome／Safari 輸出 MP4，其他瀏覽器輸出 WebM' },
      { name: '解析度／幀率', status: 'done', say: ['解析度 720', '1080p', '60 幀'] },
      { name: '封面截圖', status: 'done', say: ['截圖'] },
      { name: '範本／一鍵成片', status: 'later' },
      { name: '音樂卡點', status: 'later' },
    ],
  },
];

export const STATUS_NAME = { done: '可用', lite: '簡易版', later: '之後' };

export function counts() {
  const all = FEATURES.flatMap((c) => c.items);
  return {
    total: all.length,
    done: all.filter((f) => f.status === 'done').length,
    lite: all.filter((f) => f.status === 'lite').length,
    later: all.filter((f) => f.status === 'later').length,
  };
}

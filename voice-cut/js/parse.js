/* 語音剪輯：把一句中文口語指令變成剪輯動作。
 *
 * 純函式，不碰畫面也不碰影片，所以能用 Jest 測（voice-cut/tests/parse.test.js）。
 * parse('剪掉前五秒，然後播放') → { commands: [{type:'delete', range:{...}}, {type:'play'}], unknown: [] }
 *
 * 時間位置（anchor）先不換成秒數，因為「這裡」「結尾」「第 2 段」要看當下的時間軸才知道，
 * 由 commands.js 的 resolveAnchor / resolveRange 決定：
 *   {t: 10}        第 10 秒（剪好的影片上的時間）
 *   {now: -3}      目前位置往前 3 秒
 *   {end: 5}       結尾往前 5 秒
 *   {mark: 'in'}   標記的起點（'out' 是終點）
 *   {segStart: 2}  第 2 段的開頭（segEnd 是結尾）
 * 範圍（range）：{kind:'span', from, to}、{kind:'seg', a, b}、{kind:'this'}、{kind:'marked'}、{kind:'all'}
 */

// ---------- 文字整理 ----------

// 簡體 → 繁體（只收指令會用到的字；辨識設成 zh-TW 時本來就是繁體）
const S2T = Object.fromEntries([
  '删刪', '开開', '这這', '里裡', '裏裡', '头頭', '后後', '结結', '钟鐘', '两兩', '静靜', '声聲', '导導', '标標', '记記',
  '还還', '销銷', '暂暫', '继繼', '续續', '转轉', '进進', '帮幫', '请請', '设設', '点點', '个個', '从從', '为為', '说說',
  '话話', '没沒', '处處', '选選', '择擇', '间間', '动動', '画畫', '滤濾', '镜鏡', '调調', '饱飽', '温溫', '鲜鮮', '艳豔',
  '旧舊', '怀懷', '场場', '马馬', '赛賽', '贴貼', '纸紙', '爱愛', '赞讚', '题題', '体體', '黄黃', '红紅', '蓝藍', '绿綠',
  '变變', '减減', '乐樂', '横橫', '竖豎', '满滿', '图圖', '输輸', '载載', '储儲', '档檔', '产產', '视視', '频頻', '帧幀',
  '质質', '换換', '与與', '对對', '节節', '键鍵', '识識', '别別', '气氣', '边邊', '样樣', '闪閃', '显顯', '录錄', '摄攝',
  '张張', '剧劇', '时時', '面面', '复復', '电電', '颜顏', '紧緊', '缩縮', '倒倒', '旋旋', '镜鏡', '帮幫', '让讓', '冻凍',
  '阴陰', '晕暈', '轮輪', '拨撥', '号號', '惊驚', '笔筆', '页頁', '叠疊', '递遞', '级級', '强強', '响響', '杂雜', '诉訴',
  '运運', '宽寬', '岁歲', '庆慶', '礼禮', '戏戲', '书書', '鱼魚', '鸟鳥', '猫貓', '闹鬧', '难難', '过過', '后後', '跃躍',
].map((p) => [p[0], p[1]]));

const DIGIT = {
  零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** 中文整數：「二十五」→ 25、「一百零五」→ 105、「十」→ 10 */
export function cnInt(text) {
  let total = 0;
  let cur = 0;
  let digitsOnly = true;
  [...text].forEach((ch) => { if (!(ch in DIGIT)) digitsOnly = false; });
  // 「一二〇」這種一個字一個字念的數字
  if (digitsOnly && text.length > 1) return Number([...text].map((ch) => DIGIT[ch]).join(''));
  [...text].forEach((ch) => {
    if (ch in DIGIT) cur = DIGIT[ch];
    else if (ch === '十') { total += (cur || 1) * 10; cur = 0; } else if (ch === '百') { total += (cur || 1) * 100; cur = 0; } else if (ch === '千') { total += (cur || 1) * 1000; cur = 0; }
  });
  return total + cur;
}

const CN_NUM = '零〇一二兩两三四五六七八九十百千';
const CN_RUN = new RegExp(`[${CN_NUM}]+`, 'g');

// 數字轉換前先處理的口語（避免「一開始」變成「1開始」）
const IDIOMS = [
  [/一開始|最一開始/g, '開頭'], [/一下子|一下/g, ''], [/一點點|一點兒|一點|一些/g, '些'], [/(\d)點(?!\d)/g, '$1些'], [/這一段|這一個片段/g, '這段'],
  [/那一段/g, '那段'], [/每一段/g, '每段'], [/一刀/g, '刀'], [/一次/g, '次'], [/一首|一段音樂/g, '首'], [/一樣/g, '樣'],
  [/雙倍/g, '2倍'], [/半速/g, '0.5倍'], [/半分鐘/g, '30秒'], [/一半/g, '半'], [/一百分|100分/g, '滿分'],
  [/(\d+|[零〇一二兩两三四五六七八九十]+)比(\d+|[零〇一二兩两三四五六七八九十]+)/g, (m, a, b) => `${/\d/.test(a) ? a : cnInt(a)}:${/\d/.test(b) ? b : cnInt(b)}`],
];

/** 把一句話整理成好比對的樣子：繁體、半形、阿拉伯數字、去空白 */
export function normalize(raw) {
  let s = String(raw || '');
  s = s.replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  s = s.replace(/：/g, ':').replace(/．/g, '.').replace(/％/g, '%');
  s = s.replace(/复制/g, '複製').replace(/复/g, '復');
  s = [...s].map((c) => S2T[c] || c).join('');
  s = s.replace(/\s+/g, '');
  s = s.replace(/[，。！？；、,!?;「」『』"'“”‘’]/g, '');
  // 小數要比口語先換：「一點五倍」是 1.5 倍，「快一點」才是「快些」
  s = s.replace(new RegExp(`([${CN_NUM}]+)[點点]([零〇一二兩三四五六七八九]+)`, 'g'), (m, a, b) => `${cnInt(a)}.${[...b].map((c) => DIGIT[c]).join('')}`);
  s = s.replace(/(\d+)[點点](\d+)/g, '$1.$2');
  IDIOMS.forEach(([re, to]) => { s = s.replace(re, to); });
  s = s.replace(/百分之([零〇一二兩两三四五六七八九十百\d]+)/g, (m, n) => `${/\d/.test(n) ? n : cnInt(n)}%`);
  s = s.replace(CN_RUN, (m) => String(cnInt(m)));
  s = s.replace(/(\d+)\.(?!\d)/g, '$1'); // 「5.」→「5」
  return s.toLowerCase();
}

// ---------- 時間 ----------

const NUM = '\\d+(?:\\.\\d+)?';
const TIME_SRC = `\\d+:\\d{1,2}(?:\\.\\d+)?|${NUM}(?:個)?小時(?:${NUM}分(?:鐘)?)?|${NUM}分(?:鐘)?(?:半|${NUM}(?:秒(?:鐘)?)?)?|${NUM}秒(?:鐘)?半?`;
const TIME_RE = new RegExp(TIME_SRC, 'g');

/** 「1分30秒」「1:30」「3秒半」「1分半」→ 秒數；不是時間回傳 null。unit 是這段時間用的單位（秒=1、分=60） */
export function timeValue(str) {
  let m = str.match(/^(\d+):(\d{1,2}(?:\.\d+)?)$/);
  if (m) return { t: Number(m[1]) * 60 + Number(m[2]), unit: 60 };
  m = str.match(new RegExp(`^(${NUM})(?:個)?小時(?:(${NUM})分(?:鐘)?)?$`));
  if (m) return { t: Number(m[1]) * 3600 + Number(m[2] || 0) * 60, unit: 3600 };
  m = str.match(new RegExp(`^(${NUM})分(?:鐘)?(?:(半)|(${NUM})(?:秒(?:鐘)?)?)?$`));
  if (m) return { t: Number(m[1]) * 60 + (m[2] ? 30 : Number(m[3] || 0)), unit: 60 };
  m = str.match(new RegExp(`^(${NUM})秒(?:鐘)?(半)?$`));
  if (m) return { t: Number(m[1]) + (m[2] ? 0.5 : 0), unit: 1 };
  m = str.match(new RegExp(`^(${NUM})$`));
  if (m) return { t: Number(m[1]), unit: 0 }; // 沒有單位，跟著另一頭的單位
  return null;
}

/** 句子裡所有「有單位」的時間 */
export function findTimes(s) {
  return [...s.matchAll(TIME_RE)].map((m) => ({ ...timeValue(m[0]), i: m.index, text: m[0] }));
}

const NOW_WORDS = '這裡|這邊|這個位置|這個地方|現在|目前|此處|當前|此刻|這時候|這時|這個點';
const START_WORDS = '開頭|最前面|最開始|片頭|起頭|最前|頭';
const END_WORDS = '結尾|最後面|片尾|尾巴|末尾|最後|結束|尾';
const ANCHOR_SRC = `${TIME_SRC}|${NUM}|${NOW_WORDS}|${START_WORDS}|${END_WORDS}|起點|入點|終點|出點|第\\d+段(?:的)?(?:開頭|結尾|最後)?`;
const TO_SRC = '到|至|~|-|－|—|直到';

/** 一個位置詞 → anchor */
export function anchorOf(str, unitHint = 1) {
  if (!str) return null;
  if (new RegExp(`^(?:${NOW_WORDS})$`).test(str)) return { now: 0 };
  if (new RegExp(`^(?:${START_WORDS})$`).test(str)) return { t: 0 };
  if (new RegExp(`^(?:${END_WORDS})$`).test(str)) return { end: 0 };
  if (/^(起點|入點)$/.test(str)) return { mark: 'in' };
  if (/^(終點|出點)$/.test(str)) return { mark: 'out' };
  const m = str.match(/^第(\d+)段(?:的)?(開頭|結尾|最後)?$/);
  if (m) return m[2] && m[2] !== '開頭' ? { segEnd: Number(m[1]) } : { segStart: Number(m[1]) };
  const tv = timeValue(str);
  if (tv) return { t: tv.unit === 0 ? tv.t * (unitHint || 1) : tv.t };
  return null;
}

const unitOf = (str) => { const tv = timeValue(str || ''); return tv ? tv.unit : 1; };

// ---------- 範圍 ----------

const RANGE_RE = new RegExp(`(?:從|由)?(${ANCHOR_SRC})(?:的地方|開始)?(?:${TO_SRC})(${ANCHOR_SRC})`);
const FIRST_RE = new RegExp(`(?:最前面|開頭|片頭|前面|頭|前)的?(${TIME_SRC})`);
const LAST_RE = new RegExp(`(?:最後面|最後|結尾|片尾|尾巴|後面|末|後)的?(${TIME_SRC})`);
const NEXT_RE = new RegExp(`(?:接下來|接著|往後|之後|以後|這裡之後|這裡以後|這裡開始|從這裡開始?|從現在開始?|現在開始)的?(${TIME_SRC})`);
const PREV_RE = new RegExp(`(?:剛剛|剛才|這裡之前|這裡以前|之前|往前|前面這)的?(${TIME_SRC})`);
const AFTER_RE = new RegExp(`(${TIME_SRC}|${NOW_WORDS}|起點|終點|第\\d+段)(?:之後|以後|後面|後)(?:的)?`);
const BEFORE_RE = new RegExp(`(${TIME_SRC}|${NOW_WORDS}|起點|終點|第\\d+段)(?:之前|以前|前面|前)(?:的)?`);
const FROM_ONLY_RE = new RegExp(`(?:從|由)(${ANCHOR_SRC})(?:開始|起|以後|之後)?`);
const TO_ONLY_RE = new RegExp(`(?:${TO_SRC})(${ANCHOR_SRC})(?:為止)?`);
const SEGS_RE = /第(\d+)(?:段)?(?:到|至|~|-|和|跟|與)第?(\d+)段/;
const SEG_RE = /第(\d+)段|(?:片段|段落)(\d+)/;
const THIS_RE = /這段|這個片段|目前這段|現在這段|當前片段|這部分|這個部分|這裡這段|那段/;
const MARKED_RE = /標記的|選取的|選起來的|框起來的|選的|標記範圍|選取範圍|選取|起點到終點/;
const ALL_RE = /全部|整個|整支|整部|所有|全片|每段|整段影片|整段|全程|全都/;

/**
 * 找出句子說的範圍。
 * opts.single: 只說一個長度（「刪掉5秒」）時當成「從這裡開始幾秒」
 */
export function findRange(s, opts = {}) {
  let m = s.match(SEGS_RE);
  if (m) return { kind: 'seg', a: Number(m[1]), b: Number(m[2]) };
  m = s.match(RANGE_RE);
  if (m) {
    const ua = unitOf(m[1]);
    const ub = unitOf(m[2]);
    return { kind: 'span', from: anchorOf(m[1], ua || ub || 1), to: anchorOf(m[2], ub || ua || 1) };
  }
  m = s.match(NEXT_RE);
  if (m) return { kind: 'span', from: { now: 0 }, to: { now: timeValue(m[1]).t } };
  m = s.match(PREV_RE);
  if (m) return { kind: 'span', from: { now: -timeValue(m[1]).t }, to: { now: 0 } };
  m = s.match(FIRST_RE);
  if (m) return { kind: 'span', from: { t: 0 }, to: { t: timeValue(m[1]).t } };
  m = s.match(LAST_RE);
  if (m) return { kind: 'span', from: { end: timeValue(m[1]).t }, to: { end: 0 } };
  m = s.match(AFTER_RE);
  if (m) return { kind: 'span', from: /^第/.test(m[1]) ? { segEnd: Number(m[1].replace(/\D/g, '')) } : anchorOf(m[1]), to: { end: 0 } };
  m = s.match(BEFORE_RE);
  if (m) return { kind: 'span', from: { t: 0 }, to: anchorOf(m[1]) };
  m = s.match(FROM_ONLY_RE);
  if (m && anchorOf(m[1])) return { kind: 'span', from: anchorOf(m[1]), to: { end: 0 } };
  m = s.match(TO_ONLY_RE);
  if (m && anchorOf(m[1])) return { kind: 'span', from: { mark: 'in', or: 0 }, to: anchorOf(m[1]) };
  m = s.match(SEG_RE);
  if (m) { const n = Number(m[1] || m[2]); return { kind: 'seg', a: n, b: n }; }
  if (MARKED_RE.test(s)) return { kind: 'marked' };
  if (THIS_RE.test(s)) return { kind: 'this' };
  if (ALL_RE.test(s)) return { kind: 'all' };
  if (opts.single) {
    // 「剪掉開頭」= 從頭剪到目前位置；「剪掉結尾」= 從目前位置剪到最後（像剪映的左右裁剪）
    if (/(開頭|片頭|前面|最前面|前半)(的)?(部分|全部)?$/.test(s)) return { kind: 'span', from: { t: 0 }, to: { now: 0 } };
    if (/(結尾|片尾|後面|尾巴|後半|最後面)(的)?(部分|全部)?$/.test(s)) return { kind: 'span', from: { now: 0 }, to: { end: 0 } };
    const times = findTimes(s);
    if (times.length === 1) return { kind: 'span', from: { now: 0 }, to: { now: times[0].t } };
  }
  return null;
}

/** 句子裡的單一位置（切開、跳到、定格用） */
export function findAnchor(s) {
  const seg = s.match(/第(\d+)段(?:的)?(開頭|結尾|最後)?/);
  if (seg) return seg[2] && seg[2] !== '開頭' ? { segEnd: Number(seg[1]) } : { segStart: Number(seg[1]) };
  const times = findTimes(s);
  if (times.length) return { t: times[0].t };
  if (new RegExp(NOW_WORDS).test(s)) return { now: 0 };
  if (new RegExp(`${START_WORDS}`).test(s)) return { t: 0 };
  if (new RegExp(`${END_WORDS}`).test(s)) return { end: 0 };
  if (/起點|入點/.test(s)) return { mark: 'in' };
  if (/終點|出點/.test(s)) return { mark: 'out' };
  const bare = s.match(/(?:跳到|跳去|跳至|移到|到|回到|去|拉到|定位到|在)(\d+(?:\.\d+)?)(?![\d.]*(?:倍|段|%|度|p|幀|格|次))/);
  if (bare) return { t: Number(bare[1]) };
  return null;
}

// ---------- 名稱對照 ----------

export const STICKERS = [
  [/愛心眼|花痴|好喜歡/, '😍', '愛心眼'], [/愛心|紅心|心心|心/, '❤️', '愛心'], [/大笑|哈哈|笑死|笑哭/, '😂', '大笑'],
  [/笑臉|微笑|開心|笑/, '😀', '笑臉'], [/哭|難過|傷心/, '😢', '哭哭'], [/讚|按讚|好棒|大拇指|good/, '👍', '讚'],
  [/星星|星/, '⭐', '星星'], [/火|很火|熱門|燃/, '🔥', '火'], [/驚訝|嚇|哇/, '😮', '驚訝'], [/生氣|憤怒/, '😡', '生氣'],
  [/鼓掌|拍手/, '👏', '鼓掌'], [/禮物/, '🎁', '禮物'], [/蛋糕|生日/, '🎂', '蛋糕'], [/派對|慶祝|拉炮|彩帶/, '🎉', '慶祝'],
  [/音符|音樂符號/, '🎵', '音符'], [/太陽/, '☀️', '太陽'], [/月亮/, '🌙', '月亮'], [/箭頭|指/, '👉', '箭頭'],
  [/問號/, '❓', '問號'], [/驚嘆號|注意/, '❗', '驚嘆號'], [/打勾|勾勾|勾|正確|對/, '✅', '打勾'], [/叉叉|叉|錯/, '❌', '叉叉'],
  [/滿分/, '💯', '滿分'], [/錢|發財/, '💰', '錢'], [/咖啡/, '☕', '咖啡'], [/貓/, '🐱', '貓咪'], [/狗/, '🐶', '狗狗'],
  [/眼睛|看/, '👀', '眼睛'], [/閃亮|亮晶晶|閃閃/, '✨', '閃亮'], [/思考|想/, '🤔', '思考'], [/ok|好的/, '👌', 'OK'],
  [/肌肉|加油|力量/, '💪', '加油'], [/飛機/, '✈️', '飛機'], [/花/, '🌸', '花'], [/食物|好吃|美食/, '😋', '好吃'],
];

export const COLORS = [
  [/粉紅/, '#ff6fae', '粉紅'], [/紅/, '#ff3b30', '紅'], [/橘|橙/, '#ff9f0a', '橘'], [/黃/, '#ffd60a', '黃'], [/綠/, '#30d158', '綠'],
  [/藍/, '#0a84ff', '藍'], [/紫/, '#bf5af2', '紫'], [/白/, '#ffffff', '白'], [/黑/, '#111111', '黑'], [/灰/, '#8e8e93', '灰'],
];

const colorOf = (s) => COLORS.find(([re]) => re.test(s));

// 剪映有、但瀏覽器裡還做不到的功能：講到時清楚說「還不支援」，不要亂剪
export const UNSUPPORTED = [
  [/倒放|倒轉播放|反向播放|倒著播/, '倒放'], [/變聲|變音|花栗鼠|機器人聲|聲音變成/, '變聲'],
  [/畫中畫|子母畫面|疊加影片|疊1個影片|多軌/, '畫中畫（多軌疊加）'], [/摳圖|摳像|去背|綠幕|色度|去除背景|背景去掉/, '摳像／去背'],
  [/美顏|瘦臉|磨皮|大眼|美肌/, '美顏'], [/防抖|穩定畫面|畫面穩定/, '防抖'], [/關鍵幀|關鍵影格|關鍵格/, '關鍵幀'],
  [/蒙版|遮罩/, '蒙版'], [/範本|模板|一鍵成片|剪同款/, '範本／一鍵成片'], [/卡點|踩點|跟著節奏/, '音樂卡點'],
  [/朗讀|配音|文字轉語音|唸出來/, '文字朗讀'], [/曲線變速/, '曲線變速'], [/錄旁白|錄音/, '錄旁白'], [/補幀|插幀/, '智慧補幀'],
  [/畫質提升|超解析|變清楚/, '畫質提升'], [/音效/, '音效庫'],
];

// ---------- 規則 ----------

const DEL = /刪掉|刪除|剪掉|剪去|剪除|去掉|拿掉|砍掉|移除|去除|丟掉|切掉|割掉|清掉|不要|刪(?=到|至|從)|剪(?=到|至)|^刪|^剪(?!輯|成|開|刀)|cut/;
const SIL = /沒(?:有)?(?:人)?(?:聲音|講話|說話)|空白|停頓|安靜|靜音的|靜音片段|靜音部分|無聲|氣口|沉默|空檔|斷點|廢話之間|沒聲的/;

const r = (type, extra = {}) => ({ type, ...extra });

function propRange(s) {
  return findRange(s) || { kind: 'auto' }; // auto：有標記就用標記，沒有就整支影片
}

/**
 * 一個子句 → 一個指令；聽不懂回傳 null。
 * raw 用來保留字幕原文（大小寫、空白、數字都不改）
 */
export function parseOne(raw) {
  const s = normalize(raw);
  if (!s) return null;

  if (/^(說明|幫助|教學|help)$|怎麼用|可以說什麼|可以講什麼|有哪些指令|指令(列表|清單)?$|要怎麼說|功能有哪些|會什麼/.test(s)) return r('help');
  if (/(停止|關閉|關掉|結束)(聆聽|收音|麥克風|語音|聽)|不要再?聽了|麥克風關/.test(s)) return r('stopListening');
  if (/^(重做|redo)$|取消復原|取消還原|復原回來|^下1?步$/.test(s)) return r('redo');
  if (/全部重來|整個重來|從頭重剪|重新剪|回到原始|恢復原狀|還原全部|清空剪輯|全部還原|回到最初|重新開始剪/.test(s)) return r('reset');

  const unsupported = UNSUPPORTED.find(([re]) => re.test(s));
  if (unsupported && !/取消|拿掉|不要/.test(s)) return r('unsupported', { feature: unsupported[1] });

  // 匯出設定
  const res = s.match(/(\d{3,4})p|(4|2)k|(?:解析度|畫質)(?:調|設|改)?(?:成|為|到)?(\d{3,4})/);
  const fps = s.match(/(\d{2,3})(?:幀|格|fps|張)|(?:幀率|影格率)(?:調|設|改)?(?:成|為|到)?(\d{2,3})/);
  const exportWord = /匯出|輸出|導出|存檔|下載|儲存|存起來|產生影片|輸出影片|完成剪輯|做好了|剪好了|存成影片/;
  if (res || fps) {
    let height;
    if (res) height = res[2] ? Number(res[2]) * 1080 : Number(res[1] || res[3]);
    if (height === 4320) height = 2160;
    const set = { height, fps: fps ? Number(fps[1] || fps[2]) : undefined };
    if (exportWord.test(s)) return r('exportVideo', set);
    return r('exportSettings', set);
  }
  if (/高畫質|高清/.test(s) && !exportWord.test(s)) return r('exportSettings', { height: 1080 });

  if (/截圖|擷取畫面|存成圖片|拍照|做封面|設為封面|存封面|輸出封面|匯出封面|截取畫面|存這個畫面/.test(s)) return r('snapshot');
  if (/(?:匯出|輸出|導出|存|下載|提取|分離|抽出)(?:成)?(?:聲音|音訊|音軌|音檔|mp3|音樂檔)|提取音訊|分離音訊|只要聲音/.test(s)) return r('exportVideo', { audioOnly: true });
  if (exportWord.test(s)) return r('exportVideo');

  // 背景音樂
  if (/音樂|配樂|bgm|歌/.test(s)) {
    if (/(刪掉|刪除|拿掉|去掉|移除|不要|關掉|取消|清除)(背景)?(音樂|配樂|bgm|歌)/.test(s)) return r('music', { action: 'remove' });
    const pct = s.match(/(\d+)%/);
    if (pct) return r('music', { action: 'volume', value: Number(pct[1]) / 100 });
    if (/大聲|大些|調大|調高|大1?點|放大/.test(s)) return r('music', { action: 'volume', factor: 1.5 });
    if (/小聲|小些|調小|調低|小1?點|降低|輕1?點/.test(s)) return r('music', { action: 'volume', factor: 0.6 });
    if (/淡出/.test(s)) return r('music', { action: 'fade', value: true });
    if (/(加|放|插入|配|新增|加入|匯入|換|選)(上|入|1首|首|個)?(背景)?(音樂|配樂|bgm|歌)/.test(s)) return r('music', { action: 'add' });
  }

  if (/(自動|智慧|智能|ai)(上|加|產生|生成|辨識|識別|做|打|出)?字幕|(識別|辨識|產生|生成|聽寫)字幕|語音轉字幕|字幕自動|自動聽打|上字幕(?!.)/.test(s)) return r('autoCaptions');

  if (/自動剪(?:輯|接|氣口)?$|剪氣口|去氣口|一鍵剪|自動剪掉/.test(s) || (SIL.test(s) && /剪|刪|去|拿|砍|移除|不要|跳過|略過|清/.test(s))) {
    let level = 'normal';
    if (/多|積極|更多|乾淨|徹底|狠|全部/.test(s)) level = 'strong';
    if (/少|保守|輕|1些就好|小心/.test(s)) level = 'light';
    return r('removeSilence', { level });
  }

  // ----- 文字、字幕、貼紙 -----
  const rawText = String(raw || '').trim();
  if (/(刪掉|刪除|清除|拿掉|去掉|移除|取消|清空)(這個|這些|所有|全部)?的?(字幕|文字|標題|字卡|貼紙|貼圖)/.test(s)) {
    return r('clearText', { all: /所有|全部|清空/.test(s), kind: /貼紙|貼圖/.test(s) ? 'sticker' : 'text' });
  }
  if (/(字幕|文字|標題|字)/.test(s)) {
    const pos = s.match(/(上面|上方|頂部|最上面|頂端|上頭|中間|中央|正中間|畫面中間|下面|下方|底部|最下面|底下)/);
    if (pos && /(字幕|文字|標題)(放|移|改|換|調|擺)?(到|在)?/.test(s) && !/(加|寫|打)(上)?(字幕|文字|標題).{3,}/.test(s)) {
      const p = /上|頂/.test(pos[1]) ? 'top' : (/中/.test(pos[1]) ? 'middle' : 'bottom');
      return r('textStyle', { pos: p });
    }
    if (/^(把)?(字幕|文字|標題|字)(再)?(調|變|改|放)?(得)?(大|小)(些|1點|點)?$/.test(s)) {
      return r('textStyle', { size: /大/.test(s) ? 1.25 : 0.8 });
    }
    const colorEdit = s.match(/(字幕|文字|標題|字)(的)?(顏色)?(改|換|變|調)?(成|為)?(粉紅|紅|橘|橙|黃|綠|藍|紫|白|黑|灰)色?$/);
    if (colorEdit) { const c = colorOf(colorEdit[6]); return r('textStyle', { color: c[1], colorName: c[2] }); }
    const edit = rawText.match(/(字幕|文字|標題)(?:的內容)?(?:改成|換成|改為|改寫成|修改成|更正為|更正成|改)[:：，,\s]*(.+)$/);
    if (edit && edit[2].trim()) return r('editText', { text: cleanText(edit[2]) });
  }
  const title = rawText.match(/^(.*?)(?:加|放|打|上|寫|做|新增|插入)?(?:上|個|1個|一個)?(?:大)?標題(?:文字)?[:：，,\s]*(?:寫|是|為|內容是|叫)?[:：，,\s]*(.+)$/);
  if (title && title[2].trim() && !/^(放|移|改|換|調|大|小)/.test(title[2].trim())) {
    return r('text', { text: cleanText(title[2]), style: 'title', range: findRange(normalize(title[1])) || null });
  }
  const text = rawText.match(/^(.*?)(?:加|放|打|上|寫|新增|插入|下)(?:上|個|1個|一個|一段|一行|段|行)?(?:字幕|文字|字卡|說明文字|字)[:：，,\s]*(?:寫|是|為|內容是|說|寫著)?[:：，,\s]*(.+)$/)
    || rawText.match(/^(.*?)(?:字幕|文字)(?:寫|打|是|為|內容是|寫著)[:：，,\s]*(.+)$/);
  if (text && text[2].trim()) {
    return r('text', { text: cleanText(text[2]), style: 'caption', range: findRange(normalize(text[1])) || null });
  }
  if (/貼紙|貼圖|表情|圖案|符號/.test(s) || /^(.*?)(加|放|貼)(上|個|1個)?(愛心|笑臉|讚|星星|火|蛋糕|禮物|閃亮|滿分|鼓掌|問號|驚嘆號|箭頭)/.test(s)) {
    const st = STICKERS.find(([re]) => re.test(s.replace(/貼紙|貼圖|表情|圖案|符號|加|放|貼/g, '')));
    if (st) return r('sticker', { emoji: st[1], name: st[2], range: findRange(s) || null });
    if (/貼紙|貼圖/.test(s)) return r('sticker', { emoji: '⭐', name: '星星', range: findRange(s) || null });
  }

  // ----- 轉場、淡入淡出 -----
  if (/轉場|過場|轉換效果|過渡/.test(s)) {
    let value = 'black';
    if (/閃白|白/.test(s)) value = 'white';
    if (/模糊/.test(s)) value = 'blur';
    if (/(取消|拿掉|不要|去掉|刪|移除|清除)/.test(s)) value = 'none';
    const seg = s.match(/第(\d+)段/);
    return r('transition', { value, seg: seg ? Number(seg[1]) : null });
  }
  if (/淡入|淡出|漸入|漸出|漸強|漸弱/.test(s)) {
    const off = /(取消|拿掉|不要|去掉|移除)/.test(s);
    const t = findTimes(s)[0];
    const sec = off ? 0 : (t ? t.t : 1);
    const both = /淡入淡出|漸入漸出/.test(s);
    return r('fade', { in: (both || /淡入|漸入|漸強/.test(s)) ? sec : undefined, out: (both || /淡出|漸出|漸弱/.test(s)) ? sec : undefined });
  }

  // ----- 聲音 -----
  if (/(取消|解除|關掉|關閉)靜音|恢復(原)?聲音|打開聲音|開聲音|聲音打開|聲音回來|開啟聲音|把聲音加回來|恢復原聲|聲音開/.test(s)) return r('mute', { value: false, range: propRange(s) });
  if (/靜音|消音|關掉聲音|聲音關掉|關聲音|關閉聲音|不要聲音|去掉聲音|拿掉聲音|刪掉聲音|刪除聲音|沒有聲音|把聲音關|聲音拿掉|去除聲音|移除原聲|關原聲|不要原聲|原聲關/.test(s)) return r('mute', { value: true, range: propRange(s) });
  if (/降噪|去噪|消除雜音|去除雜音|減少雜音|人聲(加強|增強|強化)|雜音|聲音(更)?清楚/.test(s)) return r('denoise', { value: !/(取消|關掉|關閉|不要)(降噪|人聲)/.test(s) });
  if (/大聲|小聲|音量|聲音(調|放)?(大|小|高|低)/.test(s)) {
    const pct = s.match(/(\d+(?:\.\d+)?)%/) || s.match(/音量(?:調到|設為|設成|變成|改成|調成|到)?(\d+(?:\.\d+)?)/);
    if (pct) return r('volume', { value: Number(pct[1]) / 100, range: propRange(s) });
    if (/小聲|調小|調低|小些|小1?點|降低|聲音(調|放)?(小|低)|音量(調)?(小|低)/.test(s)) return r('volume', { factor: /很小聲|超小聲|小聲很多/.test(s) ? 0.3 : 0.6, range: propRange(s) });
    return r('volume', { factor: /很大聲|超大聲|大聲很多/.test(s) ? 2 : 1.5, range: propRange(s) });
  }

  // ----- 畫布、背景 -----
  const ratio = s.match(/(9:16|16:9|1:1|4:3|3:4|21:9|4:5)/);
  if ((ratio && /比例|畫布|畫面|尺寸|版面|格式|改成|變成|換成|設為|轉成|做成/.test(s)) || /直(式|的|向|屏|版)|橫(式|的|向|屏|版)|方形|正方|限時動態|限動|抖音|短影音|reels|shorts|tiktok|youtube|原始比例|原比例|原本比例/.test(s)) {
    let value = ratio ? ratio[1] : '9:16';
    if (/橫(式|的|向|屏|版)|youtube/.test(s)) value = '16:9';
    if (/方形|正方/.test(s)) value = '1:1';
    if (/原始比例|原比例|原本比例/.test(s)) value = 'original';
    return r('ratio', { value });
  }
  if (/背景/.test(s)) {
    if (/模糊|霧/.test(s)) return r('bg', { value: 'blur', name: '模糊背景' });
    const c = colorOf(s);
    if (c) return r('bg', { value: c[1], name: `${c[2]}色背景` });
  }
  if (/填滿|滿版|鋪滿|放滿|裁切填滿|撐滿/.test(s)) return r('fit', { value: 'cover' });
  if (/完整(顯示|畫面)|不要裁切|顯示全部|留黑邊|整個畫面放進來|不要切到/.test(s)) return r('fit', { value: 'contain' });

  // ----- 畫面變形 -----
  if (/(慢慢|緩慢|逐漸|動態|自動)(放大|推進|拉近|縮放)|運鏡|推鏡|kenburns|ken burns|動起來/.test(s)) return r('kenburns', { value: !/(取消|不要|拿掉|關掉)/.test(s), range: propRange(s) });
  if (/放大|拉近|zoomin|特寫/.test(s)) {
    const v = s.match(/放大(?:到)?(\d+(?:\.\d+)?)倍/);
    return r('zoom', v ? { value: Number(v[1]), range: propRange(s) } : { factor: 1.25, range: propRange(s) });
  }
  if (/縮小|拉遠|還原大小|原始大小|取消放大|原本大小/.test(s)) return r('zoom', { value: 1, range: propRange(s) });
  if (/上下翻轉|上下顛倒|倒過來|顛倒/.test(s)) return r('rotate', { deg: 180, range: propRange(s) });
  if (/鏡像|左右翻轉|翻轉|水平翻轉|左右相反|左右顛倒/.test(s)) return r('flip', { range: propRange(s) });
  if (/轉正|取消旋轉|不要旋轉/.test(s)) return r('rotate', { deg: 0, absolute: true, range: propRange(s) });
  if (/旋轉|轉90|轉180|(向|往)?(左|右|順時針|逆時針)轉/.test(s)) {
    let deg = 90;
    if (/180/.test(s)) deg = 180;
    else if (/左|逆時針/.test(s)) deg = -90;
    return r('rotate', { deg, range: propRange(s) });
  }

  // ----- 濾鏡、調節、特效 -----
  if (/(取消|拿掉|去掉|刪掉|清除|移除|關掉|不要)(所有)?(的)?(濾鏡|特效|效果|調色|色調|調節)|原色|恢復(顏色|色彩|原本的?顏色|正常顏色|原本)|彩色|正常顏色/.test(s)) return r('filter', { value: 'none', range: propRange(s) });
  const FILTERS = [[/黑白/, 'gray'], [/復古|懷舊|老照片|泛黃|老電影|舊照片/, 'sepia'], [/電影感|電影色調|電影風|膠片|底片|電影/, 'film'], [/日系|清新|褪色|小清新|低飽和|淡色/, 'fresh'], [/鮮豔|鮮艷|繽紛|色彩(濃|強|鮮)|更鮮|顏色(鮮|漂亮)/, 'vivid']];
  const f = FILTERS.find(([re]) => re.test(s));
  if (f) return r('filter', { value: f[1], range: propRange(s) });
  if (/暖色|暖調|溫暖|偏暖|暖些|暖1?點|色溫(調)?(高|暖)|黃些/.test(s)) return r('adjust', { key: 't', delta: 1, range: propRange(s) });
  if (/冷色|冷調|偏冷|冷些|冷1?點|色溫(調)?(低|冷)|藍些/.test(s)) return r('adjust', { key: 't', delta: -1, range: propRange(s) });
  if (/對比/.test(s)) return r('adjust', { key: 'c', delta: /(低|小|弱|降|減)/.test(s) ? -1 : 1, range: propRange(s) });
  if (/飽和/.test(s)) return r('adjust', { key: 's', delta: /(低|小|弱|降|減)/.test(s) ? -1 : 1, range: propRange(s) });
  if (/暗角|暈影|周圍變?暗|四周(變)?暗|邊角暗/.test(s)) return r('adjust', { key: 'v', value: /(取消|拿掉|不要|去掉)/.test(s) ? 0 : 2, range: propRange(s) });
  if (/(重設|恢復|取消|還原)(調節|調整|亮度|對比)/.test(s)) return r('adjust', { reset: true, range: propRange(s) });
  if (/馬賽克|打碼|碼掉|霧化/.test(s)) return r('mosaic', { value: !/(取消|拿掉|不要|去掉|移除)/.test(s), range: propRange(s) });
  if (/模糊/.test(s)) return r('blur', { value: !/(取消|拿掉|不要|去掉|移除|清楚)/.test(s), range: propRange(s) });
  if (/調亮|變亮|提亮|亮些|亮1?點|亮度(調)?(高|大|加|提高)|太暗|更亮|明亮/.test(s)) return r('adjust', { key: 'b', delta: 1, range: propRange(s) });
  if (/調暗|變暗|暗些|暗1?點|亮度(調)?(低|小|降|降低)|太亮|更暗/.test(s)) return r('adjust', { key: 'b', delta: -1, range: propRange(s) });

  // ----- 變速 -----
  if (/(正常|原本|原來|恢復|原始)(的)?速度|原速|速度(恢復|正常|還原)|^1倍速?$|取消(變速|加速|慢動作)|正常速/.test(s)) return r('speed', { value: 1, range: propRange(s) });
  const times = s.match(/(\d+(?:\.\d+)?)倍(半)?(?:速)?/);
  if (times && !/放大/.test(s)) return r('speed', { value: Number(times[1]) + (times[2] ? 0.5 : 0), range: propRange(s) });
  if (/慢動作|慢速|超慢/.test(s)) return r('speed', { value: /超慢/.test(s) ? 0.25 : 0.5, range: propRange(s) });
  if (/放慢|變慢|慢些|慢1?點|再慢/.test(s)) return r('speed', { factor: 0.75, range: propRange(s) });
  if ((/加速|變快|快些|快1?點|再快|快轉/.test(s)) && !(/快轉/.test(s) && findTimes(s).length)) return r('speed', /快轉/.test(s) ? { value: 2, range: propRange(s) } : { factor: 1.5, range: propRange(s) });

  // ----- 片段 -----
  if (/定格|凍結畫面|停格|畫面停住|畫面停/.test(s)) {
    const tm = findTimes(s);
    let at = { now: 0 };
    let dur = 2;
    if (tm.length >= 2) { at = { t: tm[0].t }; dur = tm[1].t; } else if (tm.length === 1) {
      if (/在\d/.test(s) || new RegExp(`${tm[0].text}(的地方|那裡|處|時)`).test(s)) at = { t: tm[0].t }; else dur = tm[0].t;
    }
    if (/第(\d+)段/.test(s)) at = findAnchor(s);
    return r('freeze', { at, dur });
  }
  const swap = s.match(/第(\d+)段(?:跟|和|與)第(\d+)段(?:交換|對調|互換|換位置)/);
  if (swap) return r('swap', { a: Number(swap[1]), b: Number(swap[2]) });
  const mv = s.match(/(第(\d+)段|這段)(?:移|放|搬|挪|換|拉)(?:到)?(最前面|最前|開頭|最後面|最後|結尾|第(\d+)段(前面|後面|前|後|之前|之後)?)/);
  if (mv) {
    let to;
    if (/最前|開頭/.test(mv[3])) to = 'first';
    else if (/最後|結尾/.test(mv[3])) to = 'last';
    else to = /後/.test(mv[5] || '') ? { after: Number(mv[4]) } : { before: Number(mv[4]) };
    return r('move', { seg: mv[2] ? Number(mv[2]) : 'this', to });
  }
  if (/複製|重複|再放次|再來次|copy/.test(s) && !/重複播放/.test(s)) return r('duplicate', { range: findRange(s) || { kind: 'this' } });
  if (/(清除|取消|刪掉|拿掉|清空)(標記|選取|起點|終點|入點|出點)/.test(s)) return r('clearMarks');

  if (/只留|只保留|保留|只要|留下|只剩/.test(s)) return r('keep', { range: findRange(s) || { kind: 'this' } });
  if (/切刀|切開|切斷|分割|切下|剪刀|斷開|切這裡|這裡切|^切$|切成|拆開|分開|^切1?下|分段|切1刀/.test(s) || (/^(在)?(.*)切$/.test(s) && !DEL.test(s))) {
    return r('split', { at: findAnchor(s.replace(/切.*$/, '')) || { now: 0 } });
  }
  if (DEL.test(s)) return r('delete', { range: findRange(s, { single: true }) });

  if (/(標記|設定?|記)(為)?(開始|起點|入點)|^起點$|^入點$|開始點|^從這裡開始$|^這裡開始$|^開始標記|^in點?$/.test(s)) return r('markIn', { at: { now: 0 } });
  if (/(標記|設定?|記)(為)?(結束|終點|出點)|^終點$|^出點$|結束點|到這裡為止|^到這裡$|^這裡結束$|^結束標記|^out點?$/.test(s)) return r('markOut', { at: { now: 0 } });

  // ----- 播放 -----
  if (/從頭(開始)?(播|看|放)?(放)?$|重頭播|從頭看|重新播放|從頭播|再看次|再播次/.test(s)) return r('play', { from: { t: 0 } });
  const playFrom = s.match(/從(.+?)(?:開始)?(?:播放?|放|看)/);
  if (playFrom) { const a = findAnchor(playFrom[1]) || anchorOf(playFrom[1]); if (a) return r('play', { from: a }); }
  if (/暫停|停止播放|^停$|^停止$|^等$|^停下來?$|^先停|pause|^stop$|停住|^停1下$|別播了|不要播了/.test(s)) return r('pause');
  if (/播放|開始播|繼續|^播$|play|預覽|^看$|放映|繼續播|^開始$|看看|^播1?下$/.test(s)) return r('play');

  // ----- 移動播放位置 -----
  const fwd = s.match(new RegExp(`(?:快轉|前進|往後|跳過|向後|往後跳|後跳)(${TIME_SRC}|\\d+(?:\\.\\d+)?)`));
  if (fwd) return r('seek', { by: timeValue(fwd[1]).t });
  const back = s.match(new RegExp(`(?:倒退|後退|倒帶|往前|回去|退|向前|往回|回退)(${TIME_SRC}|\\d+(?:\\.\\d+)?)`));
  if (back) return r('seek', { by: -timeValue(back[1]).t });
  if (/^(快轉|前進|往後)$/.test(s)) return r('seek', { by: 5 });
  if (/^(倒退|後退|倒帶|往前|回去)$/.test(s)) return r('seek', { by: -5 });
  if (/跳到|跳去|跳至|移到|回到|前往|定位到|拉到|^到|^去|^看第|^第\d+段$|^\d/.test(s)) {
    const a = findAnchor(s);
    if (a) return r('seek', { to: a });
  }
  if (/^(上1?段|前1?段)$/.test(s)) return r('seek', { seg: -1 });
  if (/^(下1?段|後1?段)$/.test(s)) return r('seek', { seg: 1 });

  if (/復原|還原|上1?步|撤銷|撤回|undo|回復|^取消$|剛剛不算|不要剛剛|後悔|^返回$|剛才不對|不對不對/.test(s)) return r('undo');
  if (/加入影片|加影片|匯入|開啟影片|打開影片|新增影片|選影片|換影片|上傳|插入影片|開檔|加片段|接另1支|加另1支|接影片/.test(s) || /(加入|匯入|開啟|打開|新增|選擇?|插入|上傳|換)(1個|1支|另1支|另1個|新的|其他)?(影片|檔案|片段|素材|視頻)/.test(s)) return r('openFile');

  return null;
}

function cleanText(t) {
  return String(t).trim().replace(/^[「『"“]|[」』"”]$/g, '').replace(/[。.]$/, '')
    .slice(0, 80);
}

const SPLIT_RE = /然後|接著|再來|並且|同時|之後再|[，。！？；,!?;]|\s{2,}|(?<=.)再(?=(?:播|刪|剪|加|切|跳|匯|輸|存|暫|停|放|移|複|調|變|把))/;
const TEXT_KEY = /(加|放|打|上|寫|新增|插入|下)(上|個|一個|1個|一段|一行)?(字幕|文字|字卡|標題)|(字幕|文字|標題)(寫|打|是|為|內容是|改成|換成|改為)/;

/** 一整句話（可能有好幾個動作）→ 指令清單 */
export function parse(raw) {
  const text = String(raw || '').trim();
  if (!text) return { commands: [], unknown: [] };
  // 字幕內容裡的逗號、「然後」不能拆開：字幕關鍵字之後整段都是字幕
  let head = text;
  let tail = '';
  const k = text.search(TEXT_KEY);
  if (k >= 0) {
    const before = text.slice(0, k);
    const cut = Math.max(...['，', '。', ',', '然後', '接著', '再來', '；'].map((sep) => {
      const at = before.lastIndexOf(sep);
      return at >= 0 ? at + sep.length : -1;
    }), 0);
    head = text.slice(0, cut);
    tail = text.slice(cut);
  }
  const parts = head.split(SPLIT_RE).filter((p) => p && normalize(p));
  if (tail) parts.push(tail);
  const commands = [];
  const unknown = [];
  parts.forEach((p) => {
    const cmd = parseOne(p);
    if (cmd) commands.push(cmd); else unknown.push(p.trim());
  });
  return { commands, unknown };
}

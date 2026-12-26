// 試用模式的端到端測試用固定時間：範例資料、提醒、國定假日、法規期限每次跑都一樣，不會因為哪天跑而不同。
// ROS_NOW=2027-01-04T18:30:00+08:00 換別的時間；ROS_NOW=real 用真的時間。
// 只用在不碰伺服器的試用／單機模式（伺服器的時間是真的，兩邊不一樣會亂）。
const NOW = process.env.ROS_NOW || '2026-12-15T12:15:00+08:00';
function fixClocks(browser) {
  if (NOW === 'real') return browser;
  const open = browser.newContext.bind(browser);
  browser.newContext = async (...a) => {
    const ctx = await open(...a);
    await ctx.clock.setFixedTime(new Date(NOW));
    return ctx;
  };
  return browser;
}
module.exports = { NOW, fixClocks };

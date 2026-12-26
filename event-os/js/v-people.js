/* 活動企劃營運系統：員工資料（員工要填的資料、帳號與 PIN）、我的資料、權限分配。 */
(function init(root) {
  const EOS = root.EOS;
  const { S, UI } = EOS;
  const { esc, dateW } = UI;
  let showOff = false;

  /* ---------- 員工列表 ---------- */
  UI.views.staff = (id) => {
    if (id) return UI.views.staffOne(id);
    if (canInvite()) UI.after = loadInvites;
    const list = S.list('staff').filter((s) => showOff || s.active !== false)
      .sort((a, b) => EOS.ROLES.findIndex((r) => r.k === a.role) - EOS.ROLES.findIndex((r) => r.k === b.role));
    const off = S.list('staff').filter((s) => s.active === false).length;
    const byDept = {};
    S.list('staff').filter((s) => s.active !== false).forEach((s) => { byDept[s.dept || '未分部門'] = (byDept[s.dept || '未分部門'] || 0) + 1; });
    return `<div class="page-head"><div><h2>員工資料</h2><p class="muted">每位同事的基本資料、專長、可支援時段；個資（身分證、薪資、帳戶）只有本人、負責人和行政會計看得到</p></div>
      <div class="actions">${canInvite() ? '<button class="ghost" data-act="inviteStaff">邀請同事自己註冊</button>' : ''}${S.can('staff', 2) ? '<button class="primary" data-act="newStaff">＋ 新增員工</button>' : ''}${S.can('settings', 2) ? '<a class="btn ghost" href="#/perms">權限分配</a>' : ''}</div></div>
      <p class="muted">${Object.entries(byDept).map(([d, n]) => `${esc(d)} ${n} 人`).join('・')}${off ? `　<label class="check inline"><input type="checkbox" data-act="toggleOff"${showOff ? ' checked' : ''}> 顯示已停用的 ${off} 位</label>` : ''}</p>
      ${canInvite() ? '<div id="invites"></div>' : ''}
      <div class="people big">${list.map((s) => {
    const c = EOS.staffCompletion(s);
    const r = EOS.roleOf(s.role);
    return `<a class="person${s.active === false ? ' off' : ''}" href="#/staff/${esc(s.id)}"><span class="avatar">${esc((s.name || '?').slice(0, 1))}</span>
      <span class="info"><b>${esc(s.name)}</b>${UI.demoTag(s)} ${UI.chip(r.name, s.role === 'owner' ? '#2E4C6D' : '#6A5D8E', 'solid')}${s.active === false ? ' <small>已停用</small>' : ''}
      <small>${esc(s.title || '')}${s.dept ? `・${esc(s.dept)}` : ''}${s.empType ? `・${esc(s.empType)}` : ''}</small>
      <small>手機 ${esc(s.phone || '—')}${s.line ? `　LINE ${esc(s.line)}` : ''}</small>
      <span class="skills">${(s.skills || []).map((k) => `<i>${esc(k)}</i>`).join('')}</span>
      <small>資料完成 ${c.pct}%</small>${UI.bar(c.pct, c.pct === 100 ? '#4E7254' : '#C29A3C')}</span></a>`;
  }).join('')}</div>`;
  };
  UI.acts.toggleOff = () => { showOff = !showOff; UI.render(); };

  /* ---------- 邀請連結：同事（或另一位負責人）自己註冊 ---------- */
  // 負責人和行政會計可以產生；7 天內有效、只能用一次。邀請負責人只有負責人能做，他註冊時可以一起填公司資料、統一編號。
  function canInvite() { return S.mode === 'cloud' && S.can('staff', 2) && S.priv(); }
  const appBase = () => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}`;
  function inviteMsg(token, v) {
    const url = `${appBase()}join/#t=${token}`;
    const co = (S.db.settings && S.db.settings.company) || (S.config && S.config.company) || '活動企劃公司';
    const owner = v.role === 'owner';
    const msg = `${v.name ? `${v.name} 您好，` : '您好，'}這是「${co}」營運系統的註冊連結，角色是「${EOS.roleOf(v.role).name}」。
請點下面這個連結，填您的名字、手機${owner ? '和公司資料（公司名稱、統一編號、電話、地址）' : ''}，再設定一組自己的登入 PIN（4–8 位數字）：
${url}
連結 7 天內有效、只能用一次。註冊完成會直接登入，不用另外找登入頁。`;
    const { form } = UI.shareText(owner ? '邀請負責人註冊' : '邀請同事註冊', msg, {
      intro: `把這段訊息傳給${v.name ? esc(v.name) : '他'}。${owner ? '他註冊後會是「負責人」，和你有一樣的全部權限（包含設定、權限、備份）。' : '他註冊後的角色和權限，之後還可以在他的員工資料裡改。'}`,
      done: '已複製，到 LINE 貼給他',
      rows: 8,
    });
    form.querySelector('.row-actions').insertAdjacentHTML('beforeend', `<a class="btn ghost small" href="${esc(url)}" target="_blank" rel="noopener">先預覽</a>`);
  }
  async function loadInvites() {
    const box = document.getElementById('invites');
    if (!box) return;
    let list = [];
    try { list = await S.invites(); } catch (e) { return; }
    if (!document.body.contains(box)) return;
    box.innerHTML = list.length ? `<section class="card invites"><h3>還沒註冊的邀請（${list.length}）</h3><ul class="plain">${list.map((v) => {
      const by = S.get('staff', v.by);
      return `<li><b>${esc(v.name || '（沒填名字）')}</b> ${UI.chip(EOS.roleOf(v.role).name, v.role === 'owner' ? '#2E4C6D' : '#6A5D8E', 'solid')}
        <small class="muted">${by ? `${esc(by.name)}邀請・` : ''}${esc(dateW(EOS.today(v.exp)))} 前有效</small>
        <span class="row-actions"><button type="button" class="ghost small" data-act="inviteAgain" data-id="${esc(v.id)}">再拿一次連結</button><button type="button" class="danger ghost small" data-act="inviteOff" data-id="${esc(v.id)}">取消邀請</button></span></li>`;
    }).join('')}</ul></section>` : '';
  }
  UI.acts.inviteStaff = () => {
    const owner = S.me.role === 'owner';
    UI.modal('邀請同事自己註冊', `<p class="muted small">產生一個註冊連結傳給他：他打開後自己填名字、手機、設定登入 PIN，填完就直接登入。連結 7 天內有效、只能用一次。</p>
      <div class="grid2">${UI.mf('role', '他的角色（決定看得到什麼）', { t: 'select', req: true, opts: EOS.ROLES.filter((r) => r.k !== 'owner' || owner).map((r) => ({ v: r.k, l: `${r.name}：${r.desc}` })) })}
      ${UI.mf('name', '他的名字（選填）', { ph: '例如：王大明', hint: '他打開連結時會先幫他填好' })}</div>
      ${owner ? '<p class="note">邀請老闆、合夥人：角色選「負責人」。他註冊時可以一起填公司名稱、統一編號、電話、地址（會更新「設定」裡的公司資料）。</p>' : ''}`, {
      ok: '產生邀請連結',
      onSubmit: async (f) => {
        UI.need(f.role, '請選他的角色');
        const token = await S.invite(f.role, f.name);
        inviteMsg(token, { role: f.role, name: f.name });
        loadInvites();
        return false;
      },
    });
  };
  UI.acts.inviteAgain = async (el) => {
    const id = el.dataset.id;
    const v = (await S.invites()).find((x) => x.id === id);
    if (!v) { UI.toast('這個邀請已經用過或過期了'); loadInvites(); return; }
    inviteMsg(await S.inviteLink(id), v);
  };
  UI.acts.inviteOff = async (el) => {
    if (!(await UI.confirm('取消邀請', '傳出去的註冊連結會失效，對方就不能用它註冊了。確定嗎？', '取消邀請', true))) return;
    await S.inviteOff(el.dataset.id);
    UI.toast('已取消邀請');
    loadInvites();
  };
  UI.views.me = () => UI.views.staffOne(S.me.id);

  /* ---------- 一位員工 ---------- */
  UI.views.staffOne = (id) => {
    const s0 = S.get('staff', id);
    if (!s0) return UI.empty('找不到這位同事', '<a class="btn" href="#/staff">回員工資料</a>');
    const self = id === S.me.id;
    if (!self && !S.can('staff')) return UI.empty('你看不到其他同事的資料');
    const ro = !S.canWrite('staff', id);
    const s = UI.edit('staff', s0);
    const manage = S.can('staff', 2);
    const roleLocked = !manage || (s0.role === 'owner' && S.me.role !== 'owner') || (self && s0.role === 'owner');
    const c = EOS.staffCompletion(s);
    const showPriv = !!s.priv;
    const f = (fd, base) => UI.ff(s, base ? fd.k : `priv.${fd.k}`, fd.label, {
      t: fd.t || 'text', opts: fd.opts || [], ro: ro || (self && !manage && ['title', 'dept', 'empType', 'hireDate'].includes(fd.k)), req: fd.req, w: fd.t === 'multi' ? 'full' : '',
    });
    const evs = S.list('events').filter((e) => e.pmId === id || (e.staffIds || []).includes(id)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const p = S.perms[s.role] || S.perms.part;
    return `<div class="page-head"><div><p class="crumbs">${S.can('staff') ? '<a href="#/staff">員工資料</a> ›' : ''}</p><h2>${self ? '我的資料' : esc(s.name)}</h2>${UI.srcFrom(s)}
        <p>${UI.chip(EOS.roleOf(s.role).name, '#6A5D8E', 'solid')} <span class="muted">資料完成 ${c.pct}%</span>${c.missing.length ? ` <span class="late">還差：${esc(c.missing.join('、'))}</span>` : ' ✓'}</p></div>
        <div class="actions">${self && S.mode === 'cloud' ? '<button class="ghost" data-act="myPin">改我的 PIN</button><button class="ghost" data-act="logout">登出</button>' : ''}</div></div>
      ${self && c.pct < 100 ? '<div class="note warn">請把下面有 <em>*</em> 的欄位填完，活動排班、緊急聯絡、薪資轉帳都會用到。填完按畫面下方的「儲存」。</div>' : ''}
      <section class="card"><h3>基本資料 <small class="muted">（同事都看得到，排班、聯絡用）</small></h3><div class="grid3">${EOS.STAFF_FIELDS.base.map((fd) => f(fd, true)).join('')}</div></section>
      ${showPriv ? `<section class="card priv"><h3>私密資料 <small class="muted">（只有本人、負責人、行政會計看得到）</small></h3><div class="grid3">${EOS.STAFF_FIELDS.priv.map((fd) => f(fd, false)).join('')}</div></section>` : '<p class="note">這位同事的私密資料（身分證、生日、地址、緊急聯絡人、薪資、帳戶）你看不到。</p>'}
      ${self && UI.calCard ? UI.calCard() : ''}
      <section class="card"><h3>帳號與權限</h3><div class="grid3">
        ${UI.ff(s, 'role', '角色（決定看得到什麼）', { t: 'select', opts: EOS.ROLES.filter((r) => r.k !== 'owner' || S.me.role === 'owner' || s0.role === 'owner').map((r) => ({ v: r.k, l: `${r.name}：${r.desc}` })), ro: roleLocked })}
        ${UI.ff(s, 'active', '在職（取消勾選就不能登入）', { t: 'check', ro: roleLocked })}
        <div>${!self && manage && S.priv() && S.mode === 'cloud' ? `<button class="ghost" data-act="staffPin" data-id="${esc(id)}">設定／重設登入 PIN</button>` : ''}
        ${!self && S.mode === 'local' && S.me.role === 'owner' ? `<button class="ghost" data-act="previewAs" data-id="${esc(id)}">用他的身分預覽</button>` : ''}</div></div>
        <h4>這個角色的權限</h4><div class="permlist">${EOS.MODULES.map((m) => { const lv = p.m[m.k]; return `<span class="pl lv${lv}">${esc(m.name)}<b>${['看不到', '檢視', '編輯'][lv]}</b></span>`; }).join('')}
        <span class="pl lv${p.money ? 2 : 0}">金額<b>${p.money ? '看得到' : '看不到'}</b></span><span class="pl lv${p.priv ? 2 : 0}">同事個資<b>${p.priv ? '看得到' : '看不到'}</b></span></div>
        ${S.can('settings', 2) ? '<p><a href="#/perms">調整角色權限 →</a></p>' : ''}
        ${ro ? '' : '<p class="muted small">改完按畫面下方的「儲存」。</p>'}
        ${S.canDelete('staff') && !self && s0.role !== 'owner' ? '<p class="row-actions"><button class="danger ghost" data-act="delStaff">刪除員工</button></p>' : ''}</section>
      <section class="card"><h3>參與的活動（${evs.length}）</h3>${evs.length ? `<ul class="plain">${evs.slice(0, 20).map((e) => `<li><a href="#/event/${esc(e.id)}">${esc(dateW(e.date))} ${esc(e.title)}</a> ${e.pmId === id ? '<small class="chip solid" style="--c:#2E4C6D">PM</small>' : ''}</li>`).join('')}</ul>` : UI.empty('還沒有被指派活動')}</section>`;
  };
  UI.acts.previewAs = (el) => { S.preview(el.dataset.id); UI.go('#/'); UI.toast(`現在用「${S.me.name}」的身分看`); };
  UI.acts.newStaff = () => {
    const cloud = S.mode === 'cloud' && S.priv();
    UI.modal('新增員工', `<div class="grid2">${UI.mf('name', '姓名', { req: true })}${UI.mf('role', '角色', { t: 'select', v: 'exec', noBlank: true, opts: EOS.ROLES.filter((r) => r.k !== 'owner').map((r) => ({ v: r.k, l: r.name })) })}
      ${UI.mf('title', '職稱', { ph: '活動企劃、執行、工讀生' })}${UI.mf('dept', '部門', { t: 'select', opts: EOS.DEPTS })}${UI.mf('empType', '雇用類型', { t: 'select', opts: EOS.EMP_TYPES, v: '正職', noBlank: true })}${UI.mf('phone', '手機', { t: 'tel' })}
      ${cloud ? UI.mf('pin', '登入 PIN（4–8 位數字）', { t: 'text', attrs: ' inputmode="numeric" autocomplete="off"', hint: '告訴他這組 PIN，他登入後可以自己改' }) : ''}</div>
      <p class="muted small">其他資料（身分證、緊急聯絡人、薪轉帳戶…）請他登入後在「我的資料」自己填。</p>`, {
      ok: '新增',
      onSubmit: async (f) => {
        UI.need(f.name, '請填姓名');
        if (cloud && f.pin && !/^\d{4,8}$/.test(f.pin)) throw new Error('PIN 要 4–8 位數字');
        const st = await S.save('staff', {
          id: EOS.uid('st'), name: f.name, role: f.role, title: f.title, dept: f.dept, empType: f.empType, phone: f.phone, active: true, skills: [], avail: [], hireDate: EOS.today(), priv: {},
        });
        if (cloud && f.pin) await S.setStaffPin(st.id, f.pin);
        UI.toast(cloud && f.pin ? '已新增，他可以用名字＋PIN 登入了' : '已新增');
        UI.go(`#/staff/${st.id}`);
      },
    });
  };
  UI.acts.staffPin = (el) => {
    const s = S.get('staff', el.dataset.id);
    UI.modal(`設定 ${s.name} 的登入 PIN`, `${UI.mf('pin', '新的 PIN（4–8 位數字）', { attrs: ' inputmode="numeric" autocomplete="off"', req: true })}<p class="muted small">設定後他原本登入的裝置會被登出，要用新 PIN 重新登入。</p>`, {
      ok: '設定',
      onSubmit: async (f) => {
        if (!/^\d{4,8}$/.test(f.pin)) throw new Error('PIN 要 4–8 位數字');
        await S.setStaffPin(s.id, f.pin);
        UI.toast('PIN 已設定');
      },
    });
  };
  UI.acts.myPin = () => {
    UI.modal('改我的 PIN', `${UI.mf('old', '原本的 PIN', { t: 'password', attrs: ' inputmode="numeric" autocomplete="current-password"', req: true })}${UI.mf('pin', '新的 PIN（4–8 位數字）', { t: 'password', attrs: ' inputmode="numeric" autocomplete="new-password"', req: true })}`, {
      ok: '更改',
      onSubmit: async (f) => {
        if (!/^\d{4,8}$/.test(f.pin)) throw new Error('PIN 要 4–8 位數字');
        const r = await S.changePin(f.old, f.pin);
        localStorage.setItem('eos:token', r.token);
        UI.toast('PIN 已更改');
      },
    });
  };
  UI.acts.delStaff = async () => {
    const s = UI.draft.rec;
    if (!(await UI.confirm('刪除員工', `確定要刪除「${esc(s.name)}」？離職建議改成「在職」不勾（停用），資料會保留。`, '刪除', true))) return;
    await S.remove('staff', s.id); UI.draft = null; UI.go('#/staff');
  };

  /* ---------- 權限分配 ---------- */
  UI.views.perms = () => {
    const st = S.db.settings;
    const ro = !S.can('settings', 2);
    const rec = UI.edit('settings', st);
    const perms = EOS.normPerms(rec.perms);
    rec.perms = perms;
    const count = (k) => S.list('staff').filter((s) => s.role === k && s.active !== false).length;
    const cell = (r, m) => {
      const v = perms[r.k].m[m.k];
      const locked = ro || r.k === 'owner' || (m.k === 'settings') || (m.k === 'reports' && !perms[r.k].money);
      return `<td class="lv${v}"><select data-f="perms.${r.k}.m.${m.k}" data-t="n"${locked ? ' disabled' : ''}>${['–', '檢視', '編輯'].map((l, i) => `<option value="${i}"${i === v ? ' selected' : ''}>${l}</option>`).join('')}</select></td>`;
    };
    const flag = (r, k) => `<td class="lv${perms[r.k][k] ? 2 : 0}"><input type="checkbox" data-f="perms.${r.k}.${k}" data-t="b"${perms[r.k][k] ? ' checked' : ''}${ro || r.k === 'owner' ? ' disabled' : ''}></td>`;
    return `<div class="page-head"><div><p class="crumbs"><a href="#/settings">設定</a> ›</p><h2>權限分配</h2><p class="muted">每個角色在每個功能是「看不到／檢視／編輯」。負責人永遠是全部權限；「設定與權限」只有負責人。</p></div>
      <div class="actions">${ro ? '' : '<button class="ghost" data-act="resetPerms">回到建議設定</button>'}</div></div>
      <section class="card"><div class="table-wrap"><table class="tbl perms"><thead><tr><th>功能</th>${EOS.ROLES.map((r) => `<th title="${esc(r.desc)}">${esc(r.name)}<small>${count(r.k)} 人</small></th>`).join('')}</tr></thead><tbody>
        ${EOS.MODULES.map((m) => `<tr><th>${esc(m.name)}${m.sub ? `<small>${esc(m.sub)}</small>` : ''}</th>${EOS.ROLES.map((r) => cell(r, m)).join('')}</tr>`).join('')}
        <tr class="flag"><th>看金額<small>報價、成本、廠商價格、物資單價、利潤、月報</small></th>${EOS.ROLES.map((r) => flag(r, 'money')).join('')}</tr>
        <tr class="flag"><th>看同事個資<small>身分證、生日、地址、薪資、帳戶</small></th>${EOS.ROLES.map((r) => flag(r, 'priv')).join('')}</tr>
      </tbody></table></div>
      <ul class="muted small"><li>看不到金額的角色：活動的報價成本分頁、廠商價格、物資單價、月報都會隱藏，伺服器也不會把這些資料傳給他。</li>
      <li>每個人都可以看、改自己的員工資料（但不能改自己的角色）。</li><li>改完按畫面下方的「儲存」，同事重新整理後生效。</li></ul></section>
      <section class="card"><h3>角色說明</h3><ul class="plain">${EOS.ROLES.map((r) => `<li><b>${esc(r.name)}</b>：${esc(r.desc)}</li>`).join('')}</ul></section>`;
  };
  UI.acts.resetPerms = () => { UI.draft.rec.perms = EOS.defaultPerms(); UI.dirty(); UI.render(); };
}(typeof globalThis !== 'undefined' ? globalThis : this));

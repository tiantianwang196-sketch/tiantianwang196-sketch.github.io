/* ===== 共享登录 / 授权 / 会话 ===== */
(function(){
  const CLOUD_CFG={
    endpoint:(location.hostname.indexOf('github.io')>=0 ? 'https://site-stats-proxy.tiantianwang196.workers.dev' : 'https://site-stats-system.app.workbuddy.host'),
    oauthRelayBaseUrl:'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey:'wbpk_rAH57Fc2J12M71rS5mo4Dk_MLKjTo5pclrf4P7Lu7J1JE0wOvgZ4vVG'
  };
  const SESSION_KEY='workbuddy-cloud.session.'+CLOUD_CFG.publishableKey;
  /* 会话存储：localStorage > window.name（同标签跨页）> 内存；并支持 URL hash 交接（新标签也能免登录） */
  const WIN_PREFIX='WBAUTH1:';
  function makePortableStorage(){
    let lsOK=false;
    try{window.localStorage.setItem('__wb_probe__','1');window.localStorage.removeItem('__wb_probe__');lsOK=true;}catch(e){lsOK=false;}
    const mem={};
    function readName(){
      try{
        if(typeof window.name==='string'&&window.name.indexOf(WIN_PREFIX)===0){
          const o=JSON.parse(decodeURIComponent(escape(atob(window.name.slice(WIN_PREFIX.length)))));
          return (o&&typeof o==='object')?o:{};
        }
      }catch(e){}
      return {};
    }
    function writeName(o){
      try{
        window.name=Object.keys(o).length?WIN_PREFIX+btoa(unescape(encodeURIComponent(JSON.stringify(o)))):'';
      }catch(e){}
    }
    return {
      getItem(k){
        if(Object.prototype.hasOwnProperty.call(mem,k))return mem[k];
        if(lsOK){try{const v=window.localStorage.getItem(k);if(v!=null){mem[k]=v;return v;}}catch(e){}}
        const o=readName();
        return Object.prototype.hasOwnProperty.call(o,k)?o[k]:null;
      },
      setItem(k,v){
        v=String(v);mem[k]=v;
        if(lsOK){try{window.localStorage.setItem(k,v);}catch(e){}}
        const o=readName();o[k]=v;writeName(o);
      },
      removeItem(k){
        delete mem[k];
        if(lsOK){try{window.localStorage.removeItem(k);}catch(e){}}
        const o=readName();delete o[k];writeName(o);
      }
    };
  }
  const STORAGE=makePortableStorage();
  /* GitHub Pages 走 Worker 代理：提前完成 DNS/TCP/TLS 握手，省掉首个请求的往返 */
  try{
    if(location.hostname.indexOf('github.io')>=0){
      const pc=document.createElement('link');
      pc.rel='preconnect';pc.href=CLOUD_CFG.endpoint;pc.crossOrigin='anonymous';
      document.head.appendChild(pc);
    }
  }catch(e){}
  const ACCESS_KEY='wb-access:'+CLOUD_CFG.publishableKey+':';
  const ACCESS_TTL=12*60*60*1000;
  function readAccessCache(email){
    try{
      const raw=localStorage.getItem(ACCESS_KEY+String(email||'').toLowerCase());
      if(!raw)return null;
      const o=JSON.parse(raw);
      if(!o||o.email!==email||!o.role||Date.now()-(o.ts||0)>ACCESS_TTL)return null;
      return o;
    }catch(e){return null;}
  }
  function writeAccessCache(email,role){
    try{localStorage.setItem(ACCESS_KEY+String(email||'').toLowerCase(),JSON.stringify({email,role,ts:Date.now()}));}catch(e){}
  }
  function clearAccessCache(email){
    try{
      if(email)localStorage.removeItem(ACCESS_KEY+String(email).toLowerCase());
      else Object.keys(localStorage).filter(k=>k.indexOf(ACCESS_KEY)===0).forEach(k=>localStorage.removeItem(k));
    }catch(e){}
  }
  let toastTimer=null;
  function showToast(msg,ms){
    try{
      let el=document.getElementById('wbToast');
      if(!el){
        el=document.createElement('div');el.id='wbToast';
        el.style.cssText='position:fixed;right:16px;bottom:16px;z-index:90;background:#111827;color:#fff;font-size:12px;padding:9px 14px;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.22);opacity:.94;max-width:70vw';
        document.body.appendChild(el);
      }
      el.textContent=msg;el.style.display='';
      clearTimeout(toastTimer);
      toastTimer=setTimeout(()=>{el.style.display='none';},ms||2600);
    }catch(e){}
  }
  window.WBToast=showToast;
  const cloud=(window.WorkBuddyCloud&&WorkBuddyCloud.createWorkBuddyCloud)
    ? WorkBuddyCloud.createWorkBuddyCloud(Object.assign({},CLOUD_CFG,{storage:STORAGE})) : null;
  const AUTH={session:null,user:null,role:null,email:null};
  window.CLOUD_CFG=CLOUD_CFG;window.cloud=cloud;window.AUTH=AUTH;

  const MASK_HTML=`
<div class="loading" id="bootLoading"><div class="spin"></div><div>正在连接云端并校验登录状态…</div></div>
<div class="authmask" id="authMask" style="display:none">
  <div class="authcard" id="loginCard">
    <div class="logo">建站成果统计系统<span class="dot">.</span></div>
    <div class="lede">账号登录 · 数据云端共享</div>
    <label>邮箱</label>
    <input class="field" type="email" id="authEmail" placeholder="name@example.com" autocomplete="username">
    <label>密码</label>
    <input class="field" type="password" id="authPass" placeholder="请输入密码" autocomplete="current-password">
    <div class="autherr" id="authErr"></div>
    <button class="authbtn" id="loginBtn">登录</button>
    <button class="authbtn sec" id="showRegBtn">注册账号（邮箱验证码）</button>
    <div style="text-align:center;margin-top:12px"><a href="javascript:void(0)" id="showForgotBtn" style="font-size:12px;color:#6b7280;text-decoration:none">忘记密码 / 重置密码</a></div>
  </div>
  <div class="authcard" id="regCard" style="display:none">
    <div class="logo">注册账号<span class="dot">.</span></div>
    <div class="lede">用邮箱验证码创建账号，注册后需管理员批准</div>
    <label>邮箱</label>
    <input class="field" type="email" id="regEmail" placeholder="name@example.com">
    <label>验证码</label>
    <div style="display:flex;gap:8px">
      <input class="field" type="text" id="regCode" placeholder="6 位验证码" style="flex:1">
      <button class="btn primary" id="sendCodeBtn" style="white-space:nowrap">发送验证码</button>
    </div>
    <label>设置密码</label>
    <input class="field" type="password" id="regPass" placeholder="请设置密码（至少 6 位）">
    <div class="autherr" id="regErr"></div>
    <div class="authok" id="regOk"></div>
    <button class="authbtn" id="regBtn">注册并登录</button>
    <button class="authbtn sec" id="backLoginBtn">返回登录</button>
  </div>
  <div class="authcard" id="forgotCard" style="display:none">
    <div class="logo">重置密码<span class="dot">.</span></div>
    <div class="lede">输入注册邮箱，收到验证码后设置新密码</div>
    <label>邮箱</label>
    <input class="field" type="email" id="fgEmail" placeholder="name@example.com">
    <label>验证码</label>
    <div style="display:flex;gap:8px">
      <input class="field" type="text" id="fgCode" placeholder="6 位验证码" style="flex:1">
      <button class="btn primary" id="fgSendBtn" style="white-space:nowrap">发送验证码</button>
    </div>
    <label>新密码</label>
    <input class="field" type="password" id="fgPass" placeholder="请输入新密码（至少 6 位）">
    <div class="autherr" id="fgErr"></div>
    <div class="authok" id="fgOk"></div>
    <button class="authbtn" id="fgBtn">设置新密码并登录</button>
    <button class="authbtn sec" id="fgBackBtn">返回登录</button>
  </div>
  <div class="authcard gate" id="gateCard" style="display:none">
    <div class="ic">🔒</div>
    <div class="logo">等待授权<span class="dot">.</span></div>
    <div class="lede" id="gateDesc">你的账号已注册，需要管理员批准后才能访问统计数据。</div>
    <div class="autherr" id="gateErr"></div>
    <button class="authbtn" id="gateRecheck">重新检查权限</button>
    <button class="authbtn sec" id="gateSignout">退出登录</button>
  </div>
</div>`;

  function $(id){return document.getElementById(id);}
  function showErr(id,msg){const el=$(id);if(!el)return;el.textContent=msg||'';el.style.display=msg?'block':'none';}
  function showOk(id,msg){const el=$(id);if(!el)return;el.textContent=msg||'';el.style.display=msg?'block':'none';}

  const Auth={
    state:AUTH,
    options:{},
    ready:false,
    sessionPayload(){try{const v=STORAGE.getItem(SESSION_KEY);return (v&&v!=='null')?v:'';}catch(e){return '';}},
    init(opts){
      this.options=opts||{};
      document.body.insertAdjacentHTML('afterbegin',MASK_HTML);
      bindAuthEvents();
      if(!cloud){
        $('bootLoading').style.display='none';
        authView('loginCard');showErr('authErr','云端 SDK 未加载，请检查网络后刷新');return;
      }
      boot();
    },
    logout(){return doLogout();}
  };
  window.Auth=Auth;

  function authView(which){
    ['loginCard','regCard','forgotCard','gateCard'].forEach(id=>{const e=$(id);if(e)e.style.display='none';});
    if(which){const e=$(which);if(e)e.style.display='';}
    $('authMask').style.display='';
    const w=$('appWrap');if(w)w.style.display='none';
  }
  function appView(){
    $('authMask').style.display='none';
    const w=$('appWrap');if(w)w.style.display='';
  }
  function applyRoleUI(){
    const admin=AUTH.role==='admin';
    document.body.classList.toggle('role-viewer',!admin);
    document.body.classList.toggle('role-admin',admin);
    document.querySelectorAll('[data-admin-only]').forEach(el=>{
      el.style.display=admin?'':'none';
    });
    const ro=$('roBar');if(ro)ro.style.display=admin?'none':'';
    const ub=$('userBox');if(ub)ub.style.display='';
    const um=$('userMail');if(um)um.textContent=AUTH.email||'';
    const ur=$('userRole');
    if(ur){ur.textContent=admin?'管理员':'只读';ur.className='role '+(admin?'admin':'viewer');}
  }
  async function lookupAccess(email){
    const {data,error}=await cloud.database.from('app_users').select('email,role,active,display_name').eq('email',email).maybeSingle();
    if(error)throw new Error('权限校验失败：'+error.message);
    return data||null;
  }
  function jwtEmail(token){
    try{
      const p=(token||'').split('.')[1];if(!p)return '';
      const s=atob(p.replace(/-/g,'+').replace(/_/g,'/'));
      const j=JSON.parse(decodeURIComponent(escape(s)));
      return (j.email||(j.user_metadata&&j.user_metadata.email)||'').toLowerCase();
    }catch(e){return '';}
  }
  /* 纯本地解析邮箱，不走网络：用于命中权限缓存后立即进入页面 */
  function quickEmail(session){
    let email=(session?.user?.email||'').toLowerCase();
    if(!email){const raw=session?.user?.raw||{};email=(raw.email||(raw.user_metadata&&raw.user_metadata.email)||'').toLowerCase();}
    if(!email)email=jwtEmail(session?.accessToken);
    if(!email){
      try{
        const o=JSON.parse(STORAGE.getItem(SESSION_KEY)||'null');
        email=((o&&o.user&&o.user.email)||'').toLowerCase();
      }catch(e){}
    }
    return email;
  }
  async function resolveEmail(session){
    let email=(session?.user?.email||'').toLowerCase();
    if(!email){const raw=session?.user?.raw||{};email=(raw.email||(raw.user_metadata&&raw.user_metadata.email)||'').toLowerCase();}
    if(!email){try{const {data:u}=await cloud.auth.getUser();email=(u?.email||'').toLowerCase();}catch(e){}}
    if(!email){email=jwtEmail(session?.accessToken);}
    return email;
  }
  async function afterSignIn(session){
    AUTH.session=session;AUTH.user=session?.user||null;
    AUTH.email=await resolveEmail(session);
    if(!AUTH.email){showErr('authErr','无法获取账号邮箱，请退出后重新登录');authView('loginCard');return;}
    let rec=await lookupAccess(AUTH.email);
    /* 已有授权记录的账号无需再查管理员数量 / 初始化，省掉 1~3 次串行往返 */
    if(!(rec&&rec.active)){
      let adminCount=0;
      try{
        const {data:admins,error:aerr}=await cloud.database.rpc('count_active_admins');
        if(!aerr){
          if(typeof admins==='number')adminCount=admins;
          else if(Array.isArray(admins))adminCount=admins.length?(typeof admins[0]==='number'?admins[0]:(admins[0]?.count_active_admins||0)):0;
          else if(admins&&typeof admins==='object')adminCount=Number(admins.count_active_admins||0);
        }
      }catch(e){}
      if(adminCount===0){
        let bootErr='';
        try{
          if(rec){
            const {error:e3}=await cloud.database.rpc('bootstrap_admin');
            if(e3)bootErr=e3.message||String(e3);
          }else{
            const {error:e2}=await cloud.database.from('app_users').insert({email:AUTH.email,role:'admin',active:true,display_name:session?.user?.name||null});
            if(e2)bootErr=e2.message||String(e2);
          }
        }catch(e){bootErr=e.message||String(e);}
        try{rec=await lookupAccess(AUTH.email);}catch(e){}
        if(!(rec&&rec.active)){
          $('gateDesc').textContent='首次初始化管理员未完成'+(bootErr?'（'+bootErr+'）':'')+'。请点击下方「重新检查权限」或刷新页面重试。';
          authView('gateCard');return;
        }
      }
    }
    if(!rec||!rec.active){
      $('gateDesc').textContent=rec
        ? '你的账号（'+AUTH.email+'）尚未获得访问权限，请联系管理员批准。'
        : '你的账号（'+AUTH.email+'）已注册，但不在授权名单中，请联系管理员添加。';
      authView('gateCard');return;
    }
    AUTH.role=rec.role==='admin'?'admin':'viewer';
    writeAccessCache(AUTH.email,AUTH.role);
    if(Auth.options.adminOnly&&AUTH.role!=='admin'){
      $('gateDesc').innerHTML='该页面仅管理员可访问。<br>当前账号（'+escHtml(AUTH.email)+'）为只读角色。'+
        (Auth.options.backHref?'<br><a href="'+Auth.options.backHref+'" style="color:#4f46e5;font-weight:600">返回统计首页</a>':'');
      authView('gateCard');return;
    }
    await enterPage();
  }
  function escHtml(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  async function enterPage(){
    applyRoleUI();
    /* 先显示页面（可用本地缓存数据），数据同步在后台进行，不再阻塞首屏 */
    appView();
    Auth.ready=true;
    try{
      if(typeof Auth.options.onReady==='function')await Auth.options.onReady(AUTH);
    }catch(err){
      console.warn('页面加载失败',err);
      showToast('云端同步失败，已显示本地缓存：'+err.message,4000);
    }
  }
  /* 命中权限缓存后，后台静默复核一次角色，管理员调整权限最多 12 小时内生效 */
  function verifyInBackground(email){
    setTimeout(async()=>{
      try{
        const rec=await lookupAccess(email);
        if(!rec||!rec.active){clearAccessCache(email);showToast('账号权限已变更，请重新登录',4000);doLogout();return;}
        const role=rec.role==='admin'?'admin':'viewer';
        writeAccessCache(email,role);
        if(role!==AUTH.role){AUTH.role=role;applyRoleUI();showToast('账号权限已更新为'+(role==='admin'?'管理员':'只读'),3500);}
      }catch(e){/* 网络异常时继续用缓存，不打断使用 */}
    },0);
  }
  async function doLogin(){
    const email=$('authEmail').value.trim();
    const pass=$('authPass').value;
    if(!email||!pass){showErr('authErr','请填写邮箱和密码');return;}
    showErr('authErr','');
    $('loginBtn').disabled=true;
    const {data,error}=await cloud.auth.signInWithPassword({email,password:pass});
    $('loginBtn').disabled=false;
    if(error){showErr('authErr','登录失败：'+error.message);return;}
    try{await afterSignIn(data);}catch(e){showErr('authErr',e.message);}
  }
  let PENDING_OTP=null;
  async function doSendCode(){
    const email=$('regEmail').value.trim();
    if(!/^\S+@\S+\.\S+$/.test(email)){showErr('regErr','请输入正确的邮箱');return;}
    showErr('regErr','');showOk('regOk','');
    const btn=$('sendCodeBtn');btn.disabled=true;btn.textContent='发送中…';
    const {data,error}=await cloud.auth.sendOtp({email});
    btn.disabled=false;btn.textContent='发送验证码';
    if(error){showErr('regErr','发送失败：'+error.message);return;}
    PENDING_OTP={email,verificationId:data.verificationId,isExistingUser:data.isExistingUser};
    showOk('regOk','验证码已发送到 '+email+'，请查收并填写。');
  }
  async function doRegister(){
    const email=$('regEmail').value.trim();
    const code=$('regCode').value.trim();
    const pass=$('regPass').value;
    if(!PENDING_OTP||PENDING_OTP.email!==email){showErr('regErr','请先获取该邮箱的验证码');return;}
    if(!code){showErr('regErr','请填写验证码');return;}
    if(pass.length<6){showErr('regErr','密码至少 6 位');return;}
    if(PENDING_OTP.isExistingUser){showErr('regErr','该邮箱已注册，请返回登录');return;}
    showErr('regErr','');
    $('regBtn').disabled=true;
    const {data,error}=await cloud.auth.verifyOtp({
      email,verificationId:PENDING_OTP.verificationId,isExistingUser:PENDING_OTP.isExistingUser,token:code,password:pass
    });
    $('regBtn').disabled=false;
    if(error){showErr('regErr','注册失败：'+error.message);return;}
    PENDING_OTP=null;
    try{
      await cloud.database.from('app_users').insert({email:email.toLowerCase(),role:'viewer',active:false,display_name:null});
    }catch(e){/* 忽略：可能已被管理员预置 */}
    await afterSignIn(data);
  }
  /* 忘记密码：重置当前账号密码（需邮箱验证码） */
  async function doForgot(){
    const email=$('fgEmail').value.trim();
    const code=$('fgCode').value.trim();
    const pass=$('fgPass').value;
    if(!/^\S+@\S+\.\S+$/.test(email)){showErr('fgErr','请输入正确的邮箱');return;}
    if(!code){showErr('fgErr','请先获取并填写验证码');return;}
    if(pass.length<6){showErr('fgErr','新密码至少 6 位');return;}
    showErr('fgErr','');showOk('fgOk','');
    $('fgBtn').disabled=true;
    if(!FORGOT_FLOW||FORGOT_FLOW.email!==email){
      $('fgBtn').disabled=false;showErr('fgErr','请先点击「发送验证码」');return;
    }
    const {data,error}=await FORGOT_FLOW.started.data.updateUser({nonce:code,password:pass});
    $('fgBtn').disabled=false;
    if(error){showErr('fgErr','重置失败：'+error.message);return;}
    showOk('fgOk','密码已重置，正在登录…');
    await afterSignIn(data);
  }
  let FORGOT_FLOW=null;
  async function sendForgotCode(){
    const email=$('fgEmail').value.trim();
    if(!/^\S+@\S+\.\S+$/.test(email)){showErr('fgErr','请输入正确的邮箱');return;}
    showErr('fgErr','');showOk('fgOk','');
    const btn=$('fgSendBtn');btn.disabled=true;btn.textContent='发送中…';
    const started=await cloud.auth.resetPasswordForEmail(email);
    btn.disabled=false;btn.textContent='发送验证码';
    if(started.error){showErr('fgErr','发送失败：'+started.error.message);return;}
    FORGOT_FLOW={email,started};
    showOk('fgOk','验证码已发送到 '+email+'，请查收后填写。');
  }
  async function doLogout(){
    try{await cloud.auth.signOut();}catch(e){}
    clearAccessCache(AUTH.email);
    try{localStorage.removeItem('site-stats:rows-cache:v1');}catch(e){}
    AUTH.session=null;AUTH.user=null;AUTH.role=null;AUTH.email=null;
    if(typeof Auth.options.onLogout==='function'){try{Auth.options.onLogout();}catch(e){}}
    $('authEmail').value='';$('authPass').value='';
    authView('loginCard');
  }
  function bindAuthEvents(){
    $('loginBtn').onclick=doLogin;
    $('authPass').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin();});
    $('showRegBtn').onclick=()=>{showErr('authErr','');authView('regCard');};
    $('showForgotBtn').onclick=()=>{showErr('authErr','');authView('forgotCard');};
    $('backLoginBtn').onclick=()=>{showErr('regErr','');showOk('regOk','');authView('loginCard');};
    $('fgBackBtn').onclick=()=>{showErr('fgErr','');showOk('fgOk','');authView('loginCard');};
    $('sendCodeBtn').onclick=doSendCode;
    $('regBtn').onclick=doRegister;
    $('fgSendBtn').onclick=sendForgotCode;
    $('fgBtn').onclick=doForgot;
    $('gateSignout').onclick=doLogout;
    $('gateRecheck').onclick=async()=>{
      showErr('gateErr','');
      try{
        const {data}=await cloud.auth.getSession();
        if(data)await afterSignIn(data);else authView('loginCard');
      }catch(e){showErr('gateErr','检查失败：'+e.message);}
    };
    const lb=$('logoutBtn');if(lb)lb.onclick=doLogout;
  }
  /* 同站 .html 页面跳转时把当前会话经 URL hash 交接给目标页，避免新页面重新登录 */
  document.addEventListener('click',function(e){
    try{
      const t=e.target;
      const a=(t&&t.closest)?t.closest('a[href]'):null;
      if(!a)return;
      const href=a.getAttribute('href')||'';
      if(!href||/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href))return;
      if(!/\.html(?:[?#]|$)/i.test(href))return;
      const raw=Auth.sessionPayload();
      if(!raw)return;
      const u=new URL(href,location.href);
      if(u.origin!==location.origin)return;
      u.hash='wbs='+encodeURIComponent(raw);
      a.setAttribute('href',u.pathname+u.search+u.hash);
    }catch(err){}
  },true);
  async function boot(){
    const url=new URL(location.href);
    /* 页面跳转交接的会话（#wbs=...）：写入本页存储后立即从地址栏清除 */
    try{
      const hm=(location.hash||'').match(/^#wbs=(.+)$/);
      if(hm){
        const raw=decodeURIComponent(hm[1]);
        if(raw)STORAGE.setItem(SESSION_KEY,raw);
        history.replaceState(null,'',location.pathname+location.search);
      }
    }catch(e){}
    const hasCb=url.searchParams.has('code')||url.searchParams.has('error');
    if(hasCb){
      const provider=url.searchParams.get('provider');
      const handler=provider==='workbuddy'?cloud.auth.handleWorkBuddyCallback
        :provider==='wechat'?cloud.auth.handleWechatWebCallback:null;
      if(handler){
        const {data,error}=await handler.call(cloud.auth);
        if(error){$('bootLoading').style.display='none';authView('loginCard');showErr('authErr','登录回调失败：'+error.message);return;}
        if(data){for(const k of ['code','state','provider'])url.searchParams.delete(k);history.replaceState(null,'',url.pathname+url.search+url.hash);}
      }
    }
    const {data:session}=await cloud.auth.getSession();
    $('bootLoading').style.display='none';
    if(session){
      /* 快速通道：本地权限缓存命中 → 立即进入页面，零数据库往返 */
      const qe=quickEmail(session);
      const cached=qe?readAccessCache(qe):null;
      if(cached){
        if(Auth.options.adminOnly&&cached.role!=='admin'){
          AUTH.session=session;AUTH.user=session?.user||null;AUTH.email=cached.email;AUTH.role=cached.role;
          $('gateDesc').innerHTML='该页面仅管理员可访问。<br>当前账号（'+escHtml(cached.email)+'）为只读角色。'+
            (Auth.options.backHref?'<br><a href="'+Auth.options.backHref+'" style="color:#4f46e5;font-weight:600">返回统计首页</a>':'');
          authView('gateCard');return;
        }
        AUTH.session=session;AUTH.user=session?.user||null;AUTH.email=cached.email;AUTH.role=cached.role;
        enterPage();
        verifyInBackground(cached.email);
        return;
      }
      try{await afterSignIn(session);}catch(e){authView('loginCard');showErr('authErr',e.message);}
    }
    else authView('loginCard');
  }
})();

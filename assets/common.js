/* ===== 共享基础：常量 / 解析 / 统计 / 云端读取 ===== */
(function(){
  const MONTHS=[6,7,8,9,10,11,12];
  const TYPE_LABEL={jy:'简易站',AI:'AI 标准站人工介入',bz:'标准站'};
  const RULE={jy:15,AI:10,bz:1,bzLate:3};

  function parseCSV(text){
    text=text.replace(/^\uFEFF/,'');
    const rows=[];let row=[],field='',i=0,q=false;
    while(i<text.length){
      const c=text[i];
      if(q){
        if(c==='"'){if(text[i+1]==='"'){field+='"';i+=2;continue;}q=false;i++;continue;}
        field+=c;i++;continue;
      }
      if(c==='"'){q=true;i++;continue;}
      if(c===','){row.push(field);field='';i++;continue;}
      if(c==='\r'){i++;continue;}
      if(c==='\n'){row.push(field);rows.push(row);row=[];field='';i++;continue;}
      field+=c;i++;continue;
    }
    if(field.length||row.length){row.push(field);rows.push(row);}
    rows.forEach((r,i)=>{r._line=i+1;});
    return rows;
  }
  function parseDate(s,fix){
    if(!s)return null;
    const m=String(s).match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
    if(!m)return null;
    let y=+m[1],mo=+m[2],d=+m[3];
    if(fix&&y===2026&&mo===1){mo=11;d=9;}
    if(mo<1||mo>12)return null;
    return {y,m:mo,d};
  }
  function getType(owner){
    const i=owner.indexOf('-');
    const suf=i<0?'':owner.slice(i+1).replace(/^-+/,'').trim().toUpperCase();
    if(suf==='AI')return 'AI';
    if(suf==='BZ')return 'bz';
    if(suf==='JY')return 'jy';
    return 'jy';
  }
  function money(v){return (Math.round(v*100)/100).toFixed(2);}
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

  /* 每行的归属月 / 类型 / 系数（与 compute 完全一致） */
  function classifyRow(r,idx,cfg){
    if(!r||!r.some(v=>String(v).trim()!==''))return null;
    if(idx===0&&String(r[1]||'').trim()==='负责人')return null;
    const owner=String(r[1]||'').trim();
    if(!owner)return null;
    const ds=String(r[4]||'').trim();
    const dt=parseDate(ds,cfg.fixDate);
    if(!dt)return null;
    const pkey=owner.split('-')[0].replace(/-+$/,'');
    const key=cfg.mode==='person'?pkey:owner;
    const mo=(cfg.useFileMonth&&r._month)?r._month:dt.m;
    const type=getType(owner);
    let coef=0,isLate=false;
    if(type==='jy')coef=1/RULE.jy;
    else if(type==='AI')coef=1/RULE.AI;
    else{
      isLate=mo===11&&(cfg.boundary==='ge25'?dt.d>=25:dt.d>25);
      coef=isLate?1/RULE.bzLate:1/RULE.bz;
    }
    return {owner,pkey,key,dt,mo,type,coef,isLate,ds};
  }

  function compute(rows,cfg){
    const map={},perfMap={},typeMap={},anomalies=[];
    const pMap={},pPerfMap={},pTypeMap={},ownerParts={};
    let empty=0,noPerson=0,noDate=0,records=0,lateBz=0;
    for(let idx=0;idx<rows.length;idx++){
      const r=rows[idx];
      if(!r||!r.some(v=>String(v).trim()!=='')){empty++;continue;}
      if(idx===0&&String(r[1]||'').trim()==='负责人')continue;
      const owner=String(r[1]||'').trim();
      if(!owner){noPerson++;continue;}
      const ds=String(r[4]||'').trim();
      const dt=parseDate(ds,cfg.fixDate);
      if(!dt){noDate++;continue;}
      records++;
      if(cfg.fixDate&&/^\s*2026[\/\-]1[\/\-]/.test(ds))anomalies.push((r[0]||'')+' / '+owner);
      const pkey=owner.split('-')[0].replace(/-+$/,'');
      const key=cfg.mode==='person'?pkey:owner;
      const mo=(cfg.useFileMonth&&r._month)?r._month:dt.m,type=getType(owner);
      map[key]??={};perfMap[key]??={};typeMap[key]??={};typeMap[key][mo]??={jy:0,bz:0,AI:0,early:0,late:0};
      map[key][mo]=(map[key][mo]||0)+1;
      const tm=typeMap[key][mo];tm[type]++;
      pMap[pkey]??={};pPerfMap[pkey]??={};pTypeMap[pkey]??={};pTypeMap[pkey][mo]??={jy:0,bz:0,AI:0,early:0,late:0};
      pMap[pkey][mo]=(pMap[pkey][mo]||0)+1;
      const ptm=pTypeMap[pkey][mo];ptm[type]++;
      ownerParts[pkey]??={};ownerParts[pkey][owner]=(ownerParts[pkey][owner]||0)+1;
      let coef=0;
      if(type==='jy')coef=1/RULE.jy;
      else if(type==='AI')coef=1/RULE.AI;
      else{
        const isLate=mo===11&&(cfg.boundary==='ge25'?dt.d>=25:dt.d>25);
        if(isLate){coef=1/RULE.bzLate;tm.late++;ptm.late++;lateBz++;}
        else{coef=1/RULE.bz;tm.early++;ptm.early++;}
      }
      perfMap[key][mo]=(perfMap[key][mo]||0)+coef;
      pPerfMap[pkey][mo]=(pPerfMap[pkey][mo]||0)+coef;
    }
    const months=[...new Set(Object.values(map).flatMap(o=>Object.keys(o).map(Number)))].sort((a,b)=>a-b);
    const sortFn=(data)=>(a,b)=>{
      let scope=months;
      if(cfg.months&&cfg.months.length)scope=months.filter(m=>cfg.months.includes(m));
      else if(cfg.month&&cfg.month!=='all')scope=[+cfg.month];
      const sa=scope.reduce((s,m)=>s+(data[a][m]||0),0),sb=scope.reduce((s,m)=>s+(data[b][m]||0),0);
      return sb-sa||a.localeCompare(b);
    };
    const persons=Object.keys(map).sort(sortFn(map));
    const personList=Object.keys(pMap).sort(sortFn(pMap));
    return {map,perfMap,typeMap,pMap,pPerfMap,pTypeMap,ownerParts,months,persons,personList,
      meta:{records,empty,noPerson,noDate,anomalies,lateBz}};
  }

  /* 站点类型绩效汇总（随 st + scope 月份） */
  function typePerfFromST(st,scope){
    const out={jy:{count:0,perf:0},AI:{count:0,perf:0},bz:{count:0,perf:0,early:0,late:0}};
    (st.persons||[]).forEach(k=>scope.forEach(m=>{
      const tm=(st.typeMap[k]&&st.typeMap[k][m])||{};
      const jy=tm.jy||0,ai=tm.AI||0,early=tm.early||0,late=tm.late||0;
      out.jy.count+=jy;out.jy.perf+=jy/RULE.jy;
      out.AI.count+=ai;out.AI.perf+=ai/RULE.AI;
      out.bz.count+=early+late;out.bz.early+=early;out.bz.late+=late;
      out.bz.perf+=early/RULE.bz+late/RULE.bzLate;
    }));
    return out;
  }

  /* 周度统计：按完成日期自然周（周一~周日）聚合 */
  function isoWeekStart(dt){
    const d=new Date(dt.y,dt.m-1,dt.d);
    const dow=(d.getDay()+6)%7;
    const s=new Date(d.getFullYear(),d.getMonth(),d.getDate()-dow);
    return {y:s.getFullYear(),m:s.getMonth()+1,d:s.getDate(),time:s.getTime()};
  }
  function md(dt){return dt.m+'/'+dt.d;}
  function buildWeekly(rows,cfg,scopeMonths){
    const wk={};
    rows.forEach((r,idx)=>{
      const c=classifyRow(r,idx,cfg);
      if(!c)return;
      if(scopeMonths&&scopeMonths.length&&!scopeMonths.includes(c.mo))return;
      const ws=isoWeekStart(c.dt);
      const key=ws.y+'-'+String(ws.m).padStart(2,'0')+'-'+String(ws.d).padStart(2,'0');
      wk[key]??={key,start:ws,time:ws.time,sites:0,perf:0,jy:0,AI:0,bz:0,early:0,late:0};
      const w=wk[key];
      w.sites++;w.perf+=c.coef;
      if(c.type==='jy')w.jy++;
      else if(c.type==='AI')w.AI++;
      else{w.bz++;if(c.isLate)w.late++;else w.early++;}
    });
    return Object.values(wk).sort((a,b)=>a.time-b.time).map(w=>{
      const end=new Date(w.time+6*86400000);
      w.range=md(w.start)+'–'+md({m:end.getMonth()+1,d:end.getDate()});
      w.label=md(w.start);
      w.weekLabel='第'+isoWeekNum(w.start)+'周';
      return w;
    });
  }
  function isoWeekNum(ws){
    const d=new Date(Date.UTC(ws.y,ws.m-1,ws.d));
    const dayNum=d.getUTCDay()||7;
    d.setUTCDate(d.getUTCDate()+4-dayNum);
    const yearStart=new Date(Date.UTC(d.getUTCFullYear(),0,1));
    return Math.ceil((((d-yearStart)/86400000)+1)/7);
  }

  /* ===== 云端读取 ===== */
  function recToRow(rec){
    const data=Array.isArray(rec.data)?rec.data:(rec.data&&rec.data.cells)||[];
    const row=data.slice();
    row._month=rec.month;
    row._file=rec.source_file||'云端数据';
    row._line=rec.line||0;
    row._cloudId=rec.id;
    return row;
  }
  async function fetchAllRows(cols,pageSize){
    const PAGE=pageSize||1000;const out=[];let from=0;let lastId=-Infinity;
    for(let guard=0;guard<400;guard++){
      const {data,error}=await window.cloud.database.from('site_records').select(cols).order('id',{ascending:true}).range(from,from+PAGE-1);
      if(error)throw new Error(error.message);
      const rows=data||[];
      if(!rows.length)break;
      const fid=rows[0].id;
      if(fid<=lastId)break;
      lastId=rows[rows.length-1].id;
      for(const r of rows)out.push(r);
      from+=rows.length;
    }
    return out;
  }
  /* ===== 云端行数据本地缓存（先显示、后台同步） ===== */
  const ROWS_KEY='site-stats:rows-cache:v1';
  const ROW_COLS='id,month,data,line,source_file,imported_by,imported_at';
  function readRowsCache(){
    try{
      const raw=localStorage.getItem(ROWS_KEY);if(!raw)return null;
      const o=JSON.parse(raw);
      return (o&&Array.isArray(o.rows))?o.rows:null;
    }catch(e){return null;}
  }
  function saveRowsCache(rows){
    try{localStorage.setItem(ROWS_KEY,JSON.stringify({ts:Date.now(),rows}));}
    catch(e){try{localStorage.removeItem(ROWS_KEY);}catch(_){}} // 超配额时放弃缓存，不影响功能
  }
  function buildDBFromRows(data){
    const DB={};MONTHS.forEach(m=>DB[m]=[]);
    const fileIdx={};
    (data||[]).forEach(rec=>{
      const m=+rec.month;if(!MONTHS.includes(m))return;
      const fname=rec.source_file||'云端数据';
      const key=m+'|'+fname;
      if(fileIdx[key]===undefined){fileIdx[key]=DB[m].length;DB[m].push({name:fname,rows:[],_cloud:true});}
      DB[m][fileIdx[key]].rows.push(recToRow(rec));
    });
    return DB;
  }
  async function fetchRowsChecked(){
    try{return await fetchAllRows(ROW_COLS);}
    catch(e){throw new Error('云端数据读取失败：'+e.message);}
  }
  /* 缓存优先：有缓存立即返回，随后后台全量刷新并通过 onFresh 回调重渲染 */
  async function loadDBFast(onFresh){
    const cached=readRowsCache();
    if(cached&&cached.length){
      fetchRowsChecked().then(rows=>{
        saveRowsCache(rows);
        if(typeof onFresh==='function'){try{onFresh(buildDBFromRows(rows));}catch(e){}}
      }).catch(()=>{});
      if(window.WBToast)window.WBToast('已显示本地缓存，正在同步云端…',2200);
      return buildDBFromRows(cached);
    }
    const rows=await fetchRowsChecked();
    saveRowsCache(rows);
    return buildDBFromRows(rows);
  }
  /* 导入 / 去重 / 清空后强制刷新，并同步更新缓存 */
  async function refreshDB(){
    const rows=await fetchRowsChecked();
    saveRowsCache(rows);
    return buildDBFromRows(rows);
  }
  async function loadDB(){ return buildDBFromRows(await fetchRowsChecked()); }

  /* ===== 人员筛选 + 分组（本地保存，按账号隔离） ===== */
  const GROUP_KEY='site-stats:person-groups:v1';
  function groupStoreKey(){
    const em=(window.AUTH&&window.AUTH.email)?String(window.AUTH.email).toLowerCase():'guest';
    return GROUP_KEY+':'+em;
  }
  function normalizeGroups(arr){
    if(!Array.isArray(arr))return [];
    return arr.filter(g=>g&&g.name&&Array.isArray(g.members))
      .map(g=>({name:String(g.name),members:g.members.map(String)}));
  }
  function saveGroupsLocal(list){
    try{localStorage.setItem(groupStoreKey(),JSON.stringify(list));}catch(e){}
  }
  function readGroups(){
    try{
      const raw=localStorage.getItem(groupStoreKey());
      return normalizeGroups(raw?JSON.parse(raw):[]);
    }catch(e){return [];}
  }
  let _groupWriteChain=Promise.resolve();
  function pushGroupsToCloud(list){
    if(!(window.cloud&&window.AUTH&&window.AUTH.email))return Promise.resolve(false);
    const run=async()=>{
      try{
        const db=window.cloud.database;
        const {data,error}=await db.from('person_groups').select('owner_id').limit(1);
        if(error){console.warn('分组同步读取失败',error.message||error);return false;}
        const row=Array.isArray(data)?data[0]:data;
        let err=null;
        if(row){
          const r=await db.from('person_groups').update({groups:list,updated_at:new Date().toISOString()}).eq('owner_id',row.owner_id);
          err=r.error;
        }else{
          const r=await db.from('person_groups').insert({groups:list});
          err=r.error;
        }
        if(err){console.warn('分组同步保存失败',err.message||err);return false;}
        return true;
      }catch(e){console.warn('分组同步异常',e&&e.message||e);return false;}
    };
    _groupWriteChain=_groupWriteChain.then(run,run);
    return _groupWriteChain;
  }
  function writeGroups(list){
    const clean=normalizeGroups(list);
    saveGroupsLocal(clean);
    return pushGroupsToCloud(clean);
  }
  async function pullGroups(){
    const local=readGroups();
    if(!(window.cloud&&window.AUTH&&window.AUTH.email))return local;
    try{
      const {data,error}=await window.cloud.database.from('person_groups').select('owner_id,groups').limit(1);
      if(error){console.warn('分组云端加载失败，使用本地缓存',error.message||error);return local;}
      const row=Array.isArray(data)?data[0]:data;
      if(row){
        const cloud=normalizeGroups(row.groups);
        if(cloud.length||!local.length){saveGroupsLocal(cloud);return cloud;}
        pushGroupsToCloud(local);
        return local;
      }
      if(local.length)await pushGroupsToCloud(local);
    }catch(e){console.warn('分组云端加载异常，使用本地缓存',e&&e.message||e);}
    return local;
  }
  function personFilter(opts){
    const cfg=opts.cfg;
    const onChange=opts.onChange||function(){};
    const $=id=>document.getElementById(id);
    let ALL=[];
    let editing=null; // {orig, name, members:Set}

    function currentGroup(){
      if(!cfg.group)return null;
      return readGroups().find(g=>g.name===cfg.group)||null;
    }
    function labelText(){
      const g=currentGroup();
      if(g&&cfg.persons.length)return '分组：'+g.name+'（'+cfg.persons.length+' 人）▾';
      if(cfg.persons.length)return '人员：已选 '+cfg.persons.length+' 人 ▾';
      return '全部人员 '+ALL.length+' 人 ▾';
    }
    function renderGroups(){
      const list=$('groupList');if(!list)return;
      const groups=readGroups();
      if(!groups.length){
        list.innerHTML='<span class="gmuted">暂无分组，把常用人员组合保存起来即可一键筛选</span>';
        return;
      }
      list.innerHTML=groups.map(g=>{
        const valid=g.members.filter(p=>ALL.includes(p));
        const on=cfg.group===g.name&&!!cfg.persons.length;
        return `<span class="gchip${on?' on':''}">`+
          `<button type="button" class="gmain" data-use="${esc(g.name)}" title="应用分组">${esc(g.name)}<b>${valid.length}</b></button>`+
          `<button type="button" class="gicon" data-edit="${esc(g.name)}" title="编辑分组">✎</button>`+
          `<button type="button" class="gicon" data-del="${esc(g.name)}" title="删除分组">×</button>`+
          `</span>`;
      }).join('');
      list.querySelectorAll('[data-use]').forEach(b=>b.onclick=e=>{
        e.preventDefault();e.stopPropagation();applyGroup(b.dataset.use);
      });
      list.querySelectorAll('[data-edit]').forEach(b=>b.onclick=e=>{
        e.preventDefault();e.stopPropagation();openEditor(b.dataset.edit);
      });
      list.querySelectorAll('[data-del]').forEach(b=>b.onclick=async e=>{
        e.preventDefault();e.stopPropagation();
        const name=b.dataset.del;
        if(!confirm('删除分组「'+name+'」？'))return;
        await writeGroups(readGroups().filter(g=>g.name!==name));
        if(cfg.group===name)cfg.group='';
        onChange();
      });
    }
    function applyGroup(name){
      const g=readGroups().find(x=>x.name===name);
      if(!g)return;
      const members=g.members.filter(p=>ALL.includes(p));
      if(!members.length){alert('该分组内暂无当前有数据的人员，请编辑分组。');return;}
      cfg.persons=members.slice();
      cfg.group=name;
      const s=$('personSearch');if(s)s.value='';
      closeEditor();
      onChange();
    }
    function renderEditor(){
      const box=$('groupEdit'),main=$('personMain');
      if(!box||!main)return;
      if(!editing){box.style.display='none';main.style.display='';return;}
      box.style.display='';main.style.display='none';
      $('groupEditTitle').textContent=editing.orig?'编辑分组':'新建分组';
      const nameEl=$('groupName');if(nameEl.value!==editing.name)nameEl.value=editing.name;
      const mem=$('groupMembers');
      mem.innerHTML=ALL.length?ALL.map(p=>{
        const ck=editing.members.has(p);
        return `<label class="gmitem${ck?' on':''}"><input type="checkbox" data-gp="${esc(p)}" ${ck?'checked':''}><span>${esc(p)}</span></label>`;
      }).join(''):'<div class="gmuted" style="padding:6px">暂无可选人员</div>';
      mem.querySelectorAll('input').forEach(cb=>cb.onchange=()=>{
        if(cb.checked)editing.members.add(cb.dataset.gp);else editing.members.delete(cb.dataset.gp);
        cb.closest('.gmitem').classList.toggle('on',cb.checked);
      });
    }
    function openEditor(name){
      if(name){
        const g=readGroups().find(x=>x.name===name);
        if(!g)return;
        editing={orig:name,name:g.name,members:new Set(g.members)};
      }else{
        editing={orig:'',name:'',members:new Set(cfg.persons.length?cfg.persons:ALL)};
      }
      renderEditor();
    }
    function closeEditor(){
      if($('groupEdit'))$('groupEdit').style.display='none';
      if($('personMain'))$('personMain').style.display='';
      editing=null;
      if($('groupName'))$('groupName').value='';
    }
    async function saveEditor(){
      if(!editing)return;
      const name=($('groupName').value||'').trim();
      if(!name){alert('请填写分组名称。');return;}
      if(name.length>20){alert('分组名称最多 20 个字。');return;}
      const members=ALL.filter(p=>editing.members.has(p));
      if(!members.length){alert('请至少选择一位人员。');return;}
      const groups=readGroups();
      if(groups.some(g=>g.name===name&&g.name!==editing.orig)){alert('已存在同名分组「'+name+'」，请换个名称。');return;}
      const idx=groups.findIndex(g=>g.name===editing.orig);
      const item={name,members};
      if(idx>=0)groups[idx]=item;else groups.push(item);
      const btn=$('groupSaveBtn');
      if(btn){btn.disabled=true;btn.textContent='保存中…';}
      await writeGroups(groups);
      if(btn){btn.disabled=false;btn.textContent='保存分组';}
      if(cfg.group&&(cfg.group===editing.orig||cfg.group===name)){
        cfg.group=name;cfg.persons=members.slice();
      }
      closeEditor();
      onChange();
    }
    function renderList(){
      const q=(($('personSearch')||{}).value||'').trim().toLowerCase();
      const shown=ALL.filter(p=>!q||p.toLowerCase().includes(q));
      const selAll=!cfg.persons.length;
      const list=$('personList');if(!list)return;
      list.innerHTML=shown.length
        ? shown.map(p=>`<label class="pitem"><span class="pname"><input type="checkbox" data-p="${esc(p)}" ${selAll||cfg.persons.includes(p)?'checked':''}><span>${esc(p)}</span></span><button type="button" class="onlybtn" data-only="${esc(p)}">仅看</button></label>`).join('')
        : '<div class="imuted" style="padding:8px 7px">无匹配人员</div>';
      list.querySelectorAll('.onlybtn').forEach(btn=>btn.onclick=e=>{
        e.preventDefault();e.stopPropagation();
        cfg.persons=[btn.dataset.only];cfg.group='';
        onChange();
      });
      list.querySelectorAll('input').forEach(cb=>cb.onchange=()=>{
        const p=cb.dataset.p;
        let sel=cfg.persons.length?cfg.persons.slice():ALL.slice();
        if(cb.checked){if(!sel.includes(p))sel.push(p);}
        else{
          sel=sel.filter(x=>x!==p);
          if(!sel.length){cb.checked=true;alert('至少保留一位人员；如需查看全部，请点击「重置全部」。');return;}
        }
        cfg.persons=sel.length===ALL.length?[]:sel;
        cfg.group='';
        onChange();
      });
    }
    function render(allP){
      if(allP)ALL=allP.slice();
      if(cfg.group){
        const g=currentGroup();
        if(!g||!cfg.persons.length)cfg.group='';
      }
      const btn=$('personBtn');if(btn)btn.textContent=labelText();
      renderGroups();
      renderList();
      if(editing)renderEditor();
    }
    function bind(){
      const btn=$('personBtn'),pop=$('personPop');
      if(!btn||!pop)return;
      btn.onclick=e=>{
        e.stopPropagation();
        pop.style.display=pop.style.display==='none'?'':'none';
      };
      pop.addEventListener('click',e=>e.stopPropagation());
      $('personSearch').oninput=()=>renderList();
      $('personResetBtn').onclick=()=>{
        cfg.persons=[];cfg.group='';
        $('personSearch').value='';
        closeEditor();
        onChange();
      };
      $('groupNewBtn').onclick=()=>openEditor('');
      $('groupCancelBtn').onclick=()=>closeEditor();
      $('groupSaveBtn').onclick=()=>saveEditor();
      $('groupName').oninput=e=>{if(editing)editing.name=e.target.value;};
      $('groupAllBtn').onclick=()=>{if(editing){ALL.forEach(p=>editing.members.add(p));renderEditor();}};
      $('groupNoneBtn').onclick=()=>{if(editing){editing.members.clear();renderEditor();}};
      document.addEventListener('click',()=>{pop.style.display='none';});
    }
    bind();
    return {render,applyGroup,openEditor};
  }

  window.Common={MONTHS,TYPE_LABEL,RULE,parseCSV,parseDate,getType,money,esc,classifyRow,compute,
    typePerfFromST,buildWeekly,isoWeekStart,recToRow,fetchAllRows,loadDB,loadDBFast,refreshDB,readGroups,writeGroups,pullGroups,personFilter};
})();

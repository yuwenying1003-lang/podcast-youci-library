export function mountNotebook({ getCourse, getUnit, read, write }) {
  const button = document.createElement('button');
  button.type='button'; button.className='note-fab'; button.title='学习笔记';
  button.setAttribute('aria-label','打开学习笔记'); button.setAttribute('aria-expanded','false'); button.setAttribute('aria-controls','note-panel');
  button.innerHTML='<svg viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-9M9 15l1-4L19 2l3 3-9 9-4 1Z"/></svg>';
  const panel=document.createElement('section'); panel.id='note-panel'; panel.className='note-panel'; panel.hidden=true;
  panel.setAttribute('role','region'); panel.setAttribute('aria-label','学习笔记');
  panel.innerHTML='<div class="note-head"><strong>学习笔记</strong><button type="button" class="outline" aria-label="关闭笔记">关闭</button></div><label for="note-unit">选择单元 · 回看笔记</label><select id="note-unit"></select><label for="note-text">我的笔记</label><textarea id="note-text" rows="7" maxlength="20000" placeholder="记下听力疑问、好用的表达，或自己的理解…"></textarea><p class="muted" role="status" aria-live="polite">输入后自动保存到本机；登录后随学习进度同步。</p>';
  document.body.append(panel,button);
  const select=panel.querySelector('select'), input=panel.querySelector('textarea'), status=panel.querySelector('[role=status]');
  let selected=0, lastUnit=-1;
  function refresh() {
    const course=getCourse(); button.hidden=!course;
    if (!course) return;
    if (lastUnit!==getUnit()) { selected=getUnit(); lastUnit=getUnit(); }
    select.replaceChildren(...course.units.map((item,index)=>{
      const option=document.createElement('option'); option.value=index;
      option.textContent=`Unit ${index+1} · ${item.title}${read(index).trim() ? ' · 有笔记' : ''}`;
      return option;
    }));
    select.value=String(selected); input.value=read(selected);
  }
  function close() { panel.hidden=true; button.setAttribute('aria-expanded','false'); button.focus(); }
  button.onclick=()=>{ if (!panel.hidden) {close();return;} refresh(); panel.hidden=false;button.setAttribute('aria-expanded','true');input.focus(); };
  panel.querySelector('button').onclick=close;
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}});
  select.onchange=()=>{selected=Number(select.value);input.value=read(selected);status.textContent='输入后自动保存到本机；登录后随学习进度同步。';};
  input.oninput=()=>{
    try {
      write(selected,input.value);
      const course=getCourse();select.options[selected].textContent=`Unit ${selected+1} · ${course.units[selected].title}${input.value.trim() ? ' · 有笔记' : ''}`;
      status.textContent='已保存到本机 · 云同步状态请查看页面下方「云同步」。';
    } catch {status.textContent='本机保存失败，请复制笔记备份，检查浏览器存储空间。';}
  };
  refresh();return {refresh};
}

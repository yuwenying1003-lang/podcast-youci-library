export function normalizeCues(data) {
  if (!Array.isArray(data)) throw new Error('Invalid subtitle data');
  return data.map(row => ({start:Number(row.BeginTime)/1000,end:Number(row.EndTime)/1000,text:String(row.Text || '').trim()}))
    .filter(row => Number.isFinite(row.start) && Number.isFinite(row.end) && row.start>=0 && row.end>row.start && row.text)
    .sort((a,b)=>a.start-b.start);
}
export function cuesForUnit(cues,start,end) { return cues.filter(cue=>cue.start<end && cue.end>start); }
export function activeCue(cues,time) { return cues.findIndex(cue=>cue.start<=time && time<cue.end); }
const seconds=value=>String(value).split(':').reduce((sum,part)=>sum*60+Number(part),0);

export function mountSubtitles({audio,url,getUnit,signal}) {
  document.getElementById('subtitle-panel')?.remove();
  const panel=document.createElement('section');panel.id='subtitle-panel';panel.setAttribute('aria-label','当前单元同步字幕');
  const heading=document.createElement('div');heading.className='subtitle-heading';heading.textContent='同步字幕 · 跟随原声';
  const viewport=document.createElement('div');viewport.className='subtitle-scroll';viewport.tabIndex=0;
  viewport.setAttribute('role','region');viewport.setAttribute('aria-label','单元字幕，可上下滚动');
  const info=document.createElement('small');info.textContent='自动转写字幕，可能存在识别误差。';
  panel.append(heading,viewport,info);
  const player=document.getElementById('nativePodcastAudio');
  if(player)player.after(panel);else document.querySelector('.player-toolbar').after(panel);
  let cues=[],visible=[],rows=[],last=-2,range='',disposed=false,loaded=false;
  function message(text){viewport.textContent=text;}
  function update(time) {
    if(!loaded || !visible.length)return;
    const unit=getUnit(),start=seconds(unit.start),end=seconds(unit.end);
    const index=time>=start && time<end ? activeCue(visible,time) : -1;
    if(index===last)return;
    rows[last]?.classList.remove('active');rows[last]?.removeAttribute('aria-current');
    last=index;
    if(index>=0){rows[index].classList.add('active');rows[index].setAttribute('aria-current','true');viewport.scrollTop=rows[index].offsetTop-8;}
  }
  function refresh() {
    if(!loaded)return;
    const unit=getUnit(),key=`${unit.start}-${unit.end}`;
    if(range!==key){
      range=key;last=-2;visible=cuesForUnit(cues,seconds(unit.start),seconds(unit.end));
      rows=visible.map(cue=>{const p=document.createElement('p');p.textContent=cue.text;return p;});
      viewport.replaceChildren(...rows);viewport.scrollTop=0;
      if(!rows.length)message('此单元暂无对应字幕。');
    }
    if(audio?.player)update(audio.player.currentTime);
  }
  const tick=()=>update(audio.player.currentTime);
  const events=['timeupdate','seeked','loadedmetadata','play'];
  const playerElement=audio?.player;
  events.forEach(event=>playerElement?.addEventListener(event,tick));
  let polling=false;
  const timer=playerElement ? null : setInterval(async()=>{
    if(document.hidden || polling || !audio || disposed)return;
    polling=true;
    try {const state=await audio.send('AUDIO_GET_STATE');if(!disposed)update(state.currentTime);}catch{}finally{polling=false;}
  },750);
  if(!url)message('本课程尚未提供带时间戳的字幕。');
  else {
    message('正在加载字幕…');
    fetch(url,{signal,cache:'no-store'}).then(response=>{if(!response.ok)throw Error();return response.json();}).then(data=>{
      if(disposed)return;cues=normalizeCues(data);loaded=true;refresh();
    }).catch(error=>{if(!disposed && error.name!=='AbortError')message('字幕暂时无法加载，请刷新重试。音频仍可播放。');});
  }
  return {refresh,destroy(){disposed=true;clearInterval(timer);events.forEach(event=>playerElement?.removeEventListener(event,tick));panel.remove();}};
}

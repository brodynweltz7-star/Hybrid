/* LOCK IN 2027 — streamlined presentation and truthful workout logging.
   Uses the existing persisted DB; does not migrate, delete or rewrite history. */
(() => {
  'use strict';
  const sheet=document.createElement('link');
  sheet.rel='stylesheet';
  sheet.href='./premium.css';
  document.head.appendChild(sheet);

  const priorCoachEligible=coachEligible;
  coachEligible=function(date,log){return isRecordedRun(date,log)&&priorCoachEligible(date,log);};
  const weekStart=()=>weekMonday(new Date());
  const currentDay=()=>iso(new Date());
  const rideOn=date=>db.rides?.[date]||null;
  const actualRun=date=>{
    const log=logFor(date);
    return isRecordedRun(date,log)?log:null;
  };
  const niceKm=(km,race=false)=>{
    const n=Number(km);
    if(!Number.isFinite(n))return '—';
    if(race&&n>90)return n.toFixed(2);
    return Number(n.toFixed(2)).toString();
  };
  const isRace=date=>RACES.some(r=>r.date===date);
  const readyAfter=(flag,dateField,earliest)=>{
    const a=adaptiveState();
    return a[flag]===true&&String(a[dateField]||'')>=earliest;
  };
  const needsToronto=()=>readyAfter('torontoReturnConfirmed','torontoReturnConfirmedAt','2027-05-03');
  const needsUltra=()=>readyAfter('marathonReturnConfirmed','ultraReturnConfirmedAt','2027-08-01');
  const missReasons=['Travel / away','Work / schedule','Illness','Injury / pain','Recovery / fatigue','Personal / family','Other'];
  const missedOn=(date,kind)=>db.missedSessions?.[date]?.[kind]||null;
  const excused=(date,kind)=>Boolean(missedOn(date,kind));
  const gymHasWork=(date,type)=>!!type&&Object.entries(db.lifts?.[date+'_'+type]||{})
    .some(([,entry])=>entry?.done===true);
  function missedForm(date,kind){
    const record=missedOn(date,kind), id='miss-'+kind+'-'+date;
    const dropdown=missReasons.map(reason=>`<option value="${esc(reason)}" ${record?.reason===reason?'selected':''}>${esc(reason)}</option>`).join('');
    return `<form class="day-action-form" onsubmit="event.preventDefault();lockinSaveMissed('${date}','${kind}')">
      <div class="field"><label for="${id}-reason">Reason</label><select id="${id}-reason">${dropdown}</select></div>
      <div class="field"><label for="${id}-note">Notes (optional)</label><textarea id="${id}-note" maxlength="300" rows="2">${esc(record?.note||'')}</textarea></div>
      <button class="btn" type="submit">Save absence</button>${record?`<button type="button" class="btn secondary" onclick="lockinClearMissed('${date}','${kind}')">Remove absence</button>`:''}</form>`;
  }
  window.lockinDayAction=(date,action)=>{
    const card=document.getElementById('workout-'+date),dialog=card?.querySelector('dialog.day-action-dialog'),template=card?.querySelector('template[data-action="'+action+'"]');
    if(!dialog||!template)return;
    dialog.querySelector('.day-action-title').textContent=template.dataset.title;
    dialog.querySelector('.day-action-body').replaceChildren(template.content.cloneNode(true));
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  };
  window.lockinCloseDayAction=dialog=>{if(typeof dialog.close==='function')dialog.close();else dialog.removeAttribute('open');dialog.querySelector('.day-action-body').replaceChildren();};
  const absenceLink=(date,kind)=>{
    const record=missedOn(date,kind);
    return `<button type="button" class="minimal-link" onclick="lockinDayAction('${date}','miss-${kind}')">${record?'Reason: '+esc(record.reason):'Add reason'}</button>`;
  };
  function dayOptions(date,d,l,mayLog,runTarget,miss){
    const templates=[];
    const add=(value,title,form)=>templates.push(`<template data-action="${value}" data-title="${esc(title)}">${form}</template>`);
    if(mayLog)add('run',l?'Edit run':'Log run',runForm(date,d));
    if(!l&&(runTarget||miss)&&(mayLog||miss))add('miss-run','Run absence',missedForm(date,'run'));
    if(!gymHasWork(date,d.lift)&&(d.lift||excused(date,'gym'))&&(mayLog||excused(date,'gym')))add('miss-gym','Gym absence',missedForm(date,'gym'));
    if(!templates.length)return '';
    return `${templates.join('')}<dialog class="day-action-dialog" aria-labelledby="action-title-${date}" onclose="this.querySelector('.day-action-body').replaceChildren()"><div class="day-action-head"><h2 class="day-action-title" id="action-title-${date}"></h2><button type="button" class="day-action-close" aria-label="Close" onclick="lockinCloseDayAction(this.closest('dialog'))">×</button></div><div class="day-action-body"></div></dialog>`;
  }
  function extraActivities(){
    return `<details class="panel extra-activities"><summary>＋ Extra activity</summary><div class="extra-actions"><button type="button" class="btn secondary" onclick="db.uiRideDate=currentActivityDate();save();go('ride')">Log bike ride</button><button type="button" class="btn secondary" onclick="db.uiLiftDate=currentActivityDate();save();go('strength')">Log extra gym session</button></div></details>`;
  }
  window.currentActivityDate=currentDay;
  window.lockinSaveMissed=(date,kind)=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!['run','gym'].includes(kind))return;
    const id='miss-'+kind+'-'+date;
    const reason=document.getElementById(id+'-reason')?.value;
    const note=(document.getElementById(id+'-note')?.value||'').trim().slice(0,300);
    const d=prescribedDays(weekMonday(dateUTC(date)))[dayDiff(weekMonday(dateUTC(date)),date)];
    if(!missReasons.includes(reason)||!d){alert('Choose a valid reason.');return;}
    if(kind==='run'&&actualRun(date)||kind==='gym'&&gymHasWork(date,d.lift)){
      alert('There is actual workout activity logged. Edit that workout instead of marking it missed.');return;
    }
    db.missedSessions||={};db.missedSessions[date]||={};
    db.missedSessions[date][kind]={reason,note,recordedAt:new Date().toISOString()};
    db.uiMissEditor='';save();render();
  };
  window.lockinClearMissed=(date,kind)=>{
    if(!db.missedSessions?.[date])return;
    delete db.missedSessions[date][kind];
    if(!Object.keys(db.missedSessions[date]).length)delete db.missedSessions[date];
    db.uiMissEditor='';save();render();
  };
  // An actual completed workout takes precedence over an older absence note.
  const originalLogField=logField;
  logField=function(date,key,value){
    if(key==='done'&&value===true&&excused(date,'run')){
      delete db.missedSessions[date].run;
      if(!Object.keys(db.missedSessions[date]).length)delete db.missedSessions[date];
    }
    return originalLogField(date,key,value);
  };
  const originalLiftNamedField=liftNamedField;
  liftNamedField=function(date,type,index,key,value){
    if(key==='done'&&value===true&&excused(date,'gym')){
      delete db.missedSessions[date].gym;
      if(!Object.keys(db.missedSessions[date]).length)delete db.missedSessions[date];
    }
    return originalLiftNamedField(date,type,index,key,value);
  };

  function gymRecord(date,type){
    if(!type)return null;
    const values=db.lifts[date+'_'+type]||{};
    const names=strengthForDate(type,date);
    const logged=names.filter(([n],i)=>(values['exercise:'+n]??values[i])?.done===true).length;
    return {logged,total:names.length,complete:logged>0&&logged===names.length};
  }

  recoveryLinks=function(){return '';};
  function workoutText(value){
    return String(value||'').split(/;\s*(?=(?:Before running|After running|Mobility \(|Flexibility focus|Optional recovery:|Recovery: Walk gently))/i)[0]
      .replace(/(?:^|\s)Before running \([\s\S]*$/i,'')
      .replace(/(?:^|\s)After running \([\s\S]*$/i,'')
      .replace(/(?:^|\s)Mobility \([\s\S]*$/i,'')
      .replace(/(?:^|\s)Flexibility focus \([\s\S]*$/i,'')
      .replace(/(?:^|\s)Optional recovery:[\s\S]*$/i,'')
      .replace(/(?:^|\s)Recovery: Walk gently[\s\S]*$/i,'').trim();
  }
  // Preserve the race coach's prescribed intensity and distance; redistribute easy kilometres only.
  function balancedInstructions(d){
    let text=workoutText(d.detail);
    if(!/threshold|track|interval/i.test(d.title||'')||Number(d.target)<7||/recovery edition|controlled return|lighter week/i.test(d.title||''))return text;
    const warm=text.match(/warm[ -]?up:?\s+(\d+(?:\.\d+)?)\s*km\s+easy/i);
    const cool=text.match(/cool[ -]?down:?\s+(\d+(?:\.\d+)?)\s*km\s+easy/i);
    if(!warm||Number(warm[1])>=2.5)return text;
    const delta=2.5-Number(warm[1]);
    if(cool&&Number(cool[1])-delta>=1){
      text=text.replace(warm[0],warm[0].replace(warm[1],'2.5'));
      text=text.replace(cool[0],cool[0].replace(cool[1],(Number(cool[1])-delta).toFixed(1)));
    }else if(/cool[ -]?down:?\s+easy (?:until|to)\s+\d/i.test(text)&&Number(d.target)>=9){
      text=text.replace(warm[0],warm[0].replace(warm[1],'2.5'));
    }
    return text;
  }
  function quickInstructions(d){
    const text=balancedInstructions(d);
    return text?instructionList(text):'<p class="section-sub">No additional workout instructions.</p>';
  }
  // Date-stable rotation: Monday 2026-11-30 begins the four-week cycle.
  const mobilityVideos={
    yoga:[
      {id:'plL13JF5BHA',title:'Yoga for Runners – Physical & Mental Stamina',creator:'Yoga With Adriene',minutes:20},
      {id:'5L8hnL4V-24',title:'Yoga Stretch for Hips & Hamstrings',creator:'Yoga with Kassandra',minutes:20},
      {id:'Ho9em79_0qg',title:'Yoga for Hips & Lower Back Release',creator:'Yoga With Adriene',minutes:23},
      {id:'4Lq5Sf9FDpY',title:'Yoga for Flexibility & Relaxation',creator:'Yoga with Kassandra',minutes:20}
    ],
    stretch:[
      {id:'flDQ-Av5DZ8',title:'Full Body Stretch & Cool Down',creator:'MadFit',minutes:15},
      {id:'d4ZJXhCmORA',title:'Runners Flexibility Routine',creator:'Tom Merrick',minutes:19},
      {id:'1u30bEkE2dE',title:'Relaxed Stretching Routine',creator:'Tom Merrick',minutes:15},
      {id:'T7mT9VuH54I',title:'Post Workout Stretch',creator:'MadFit',minutes:15}
    ]
  };
  function mobilityVideo(date,key){
    const n=Math.floor(dayDiff('2026-11-30',weekMonday(dateUTC(date)))/7);
    const pool=mobilityVideos[key];return pool[((n%pool.length)+pool.length)%pool.length];
  }
  // Only scheduled upper-body days in regular weeks; avoid race/recovery blocks.
  function mobilityOn(date,d){
    const i=dayDiff(weekMonday(dateUTC(date)),date);
    if(d?.conditional||isRace(date)||Number(d?.target)>0||!d?.lift||RACES.some(r=>Math.abs(dayDiff(date,r.date))<=7))return null;
    const key=i===3&&d.lift==='upperA'?'yoga':i===5&&d.lift==='upperB'?'stretch':null;
    if(!key)return null;
    const video=mobilityVideo(date,key);
    return {title:key==='yoga'?'Yoga':'Stretching',minutes:video.minutes,key,video};
  }
  const mobilityDone=(date,m)=>Boolean(m&&db.mobility?.[date]?.[m.key]);
  window.lockinMobilityToggle=(date,key)=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date>currentDay()||!['yoga','stretch'].includes(key))return;
    db.mobility||={};db.mobility[date]||={};db.mobility[date][key]=!db.mobility[date][key];save();render();
  };
  window.lockinOpenMobility=date=>{selectedWeek=weekMonday(dateUTC(date));go('mobility');requestAnimationFrame(()=>document.getElementById('mobility-'+date)?.scrollIntoView({block:'start'}));};
  // Load a real player only when requested; no search results, tracking requests on page load or autoplay.
  window.lockinPlayMobility=(button,id)=>{
    if(!Object.values(mobilityVideos).flat().some(v=>v.id===id))return;
    const frame=document.createElement('iframe');frame.src='https://www.youtube-nocookie.com/embed/'+id+'?playsinline=1';
    frame.title=button.dataset.title||'Guided mobility video';frame.allow='accelerometer; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen';frame.allowFullscreen=true;frame.referrerPolicy='strict-origin-when-cross-origin';frame.className='mobility-frame';
    button.replaceWith(frame);
  };
  GROUPS.week.splice(2,0,'mobility');SUBLABEL.mobility='Yoga & Stretching';
  pages.mobility=function(){
    const w=selectedWeek,days=prescribedDays(w,{preview:w>weekStart()});
    const sessions=days.map((d,i)=>({date:plus(w,i),m:mobilityOn(plus(w,i),d)})).filter(x=>x.m);
    return `<section class="panel"><div class="section-head"><h1 class="page-title">Yoga &amp; Stretching</h1></div><div class="navweek"><button onclick="moveWeek(-7)" ${w<=START?'disabled':''}>←</button><button onclick="selectedWeek=weekMonday(new Date());render()">${fmt(w)} – ${fmt(plus(w,6))}</button><button onclick="moveWeek(7)">→</button></div><p class="section-sub">A different guided session each week. Keep stretches gentle and skip painful movements.</p></section>`+ (sessions.length?sessions.map(({date,m})=>{const v=m.video;return `<section class="panel mobility-video-card" id="mobility-${date}"><div class="date-label">${esc(fmt(date))}</div><h2>${m.title} · ~${v.minutes} min</h2><div class="mobility-video-meta"><strong>${esc(v.title)}</strong><small>${esc(v.creator)}</small></div><button class="mobility-player-launch" data-title="${esc(v.title)}" onclick="lockinPlayMobility(this,'${v.id}')" aria-label="Load guided video: ${esc(v.title)}"><span aria-hidden="true">▶</span> Play guided video</button><div class="mobility-video-actions"><a target="_blank" rel="noopener" href="https://www.youtube.com/watch?v=${v.id}">Watch on YouTube ↗</a><button class="btn" ${date>currentDay()?'disabled':''} onclick="lockinMobilityToggle('${date}','${m.key}')">${mobilityDone(date,m)?'Completed ✓ · Undo':'Mark complete'}</button></div></section>`;}).join(''):'<section class="panel"><h2>No required mobility this week</h2><p class="section-sub">Race, taper, recovery or altered schedule takes priority.</p></section>');
  };

  function sessionName(d){
    if(!d)return 'No session';
    return d.title.replace(/^(Monday |Tuesday |Wednesday |Thursday |Friday |Saturday |Sunday )/,'');
  }

  function statusFor(date,d){
    const log=actualRun(date),ride=rideOn(date),gymLog=gymRecord(date,d.lift),future=date>currentDay();
    const items=[];
    const badge=(label,style)=>items.push(`<span class="status-item ${style}">${esc(label)}</span>`);
    if(Number(d.target)>0||log){
      if(log)badge('Run · '+niceKm(log.distance)+' km ✓','done');
      else if(excused(date,'run'))badge(future?'Run · away planned':'Run · excused','muted');
      else badge(future?'Run · upcoming':'Run · not logged','pending');
    }
    if(d.lift){
      if(gymLog?.complete)badge('Gym · complete ✓','done');
      else if(gymLog?.logged>0)badge('Gym · '+gymLog.logged+'/'+gymLog.total,'partial');
      else if(excused(date,'gym'))badge(future?'Gym · away planned':'Gym · excused','muted');
      else badge(future?'Gym · upcoming':'Gym · not logged','pending');
    }
    if(ride)badge('Bike · '+niceKm(ride.distance)+' km','done');
    if(!items.length)badge(d.conditional?'Conditional':d.type==='rest'?'Recovery':future?'Upcoming':'Not logged','muted');
    return items.join('');
  }

  function jumpTo(date){
    selectedWeek=weekMonday(dateUTC(date));
    go('week');
    setTimeout(()=>{
      document.getElementById('workout-'+date)?.scrollIntoView({behavior:'smooth',block:'start'});
    },60);
  }
  window.lockinJumpTo=jumpTo;

  function durationSeconds(v){
    const t=String(v||'').trim();
    if(!/^(?:\d{1,3}:)?\d{1,3}:[0-5]\d$/.test(t))return null;
    const parts=t.split(':').map(Number);if(parts.length===3&&parts[1]>=60)return null;
    const n=parts.reduce((a,x)=>a*60+x,0);return n>0?n:null;
  }
  function computedPace(km,time){const s=durationSeconds(time),n=Number(km);if(!s||!Number.isFinite(n)||n<=0)return '';const p=Math.round(s/n);return Math.floor(p/60)+':'+String(p%60).padStart(2,'0');}
  function displayPace(l){return String(l.pace||'').trim()||computedPace(l.distance,l.time);}
  const gymNames={lower:'Lower Body',upperA:'Upper A',upperB:'Upper B'};
  function runForm(date,d){
    const raw=logFor(date),l=actualRun(date)||(!isRecordedRun(date,raw)&&rideOn(date)&&/avg speed|avg power|cycling|bike ride/i.test(String(raw.notes||''))?{}:raw);
    return `<form class="compact-run-form" onsubmit="lockinSaveRun(event,'${date}')">
      <div class="fields"><div class="field"><label for="km-${date}">Distance (km)</label><input id="km-${date}" required type="number" inputmode="decimal" min=".01" max="200" step=".01" value="${esc(l.distance??'')}" oninput="lockinPace('${date}')"></div>
      <div class="field"><label for="time-${date}">Duration</label><input id="time-${date}" placeholder="59:00 or 1:20:00" value="${esc(l.time||'')}" oninput="lockinPace('${date}')"></div>
      <div class="field"><label>Calculated pace</label><output id="pace-${date}">${esc(displayPace(l)||'—')}${displayPace(l)?'/km':''}</output></div>
      <div class="field"><label for="hr-${date}">Avg. heart rate</label><input id="hr-${date}" type="number" min="30" max="250" value="${esc(l.hr||'')}" placeholder="Optional"></div></div>
      <div class="field"><label for="kind-${date}">Run type</label><input id="kind-${date}" list="lockin-run-types" value="${esc(l.runType||'')}" placeholder="Easy, Threshold, Track, Long…"></div>
      <div class="field"><label for="notes-${date}">Workout notes (optional)</label><textarea id="notes-${date}" rows="4">${esc(l.notes||'')}</textarea></div>
      <button class="btn" type="submit">Save run</button>
      ${actualRun(date)?`<button type="button" class="btn secondary" onclick="lockinRemoveRun('${date}')">Delete run</button>`:''}</form>`;
  }
  window.lockinPace=date=>{const el=document.getElementById('pace-'+date);if(el){const p=computedPace(document.getElementById('km-'+date).value,document.getElementById('time-'+date).value);el.textContent=p?p+'/km':'—';}};
  window.lockinSaveRun=(event,date)=>{
    event.preventDefault();if(date>currentDay())return;
    const value=k=>document.getElementById(k+'-'+date).value.trim();
    const km=Number(value('km')),time=value('time'),hr=value('hr');
    if(!Number.isFinite(km)||km<=0||km>200||time&&!durationSeconds(time)||hr&&(!Number.isFinite(Number(hr))||Number(hr)<30||Number(hr)>250)){alert('Check distance, time (mm:ss or h:mm:ss), and heart rate.');return;}
    const old=logFor(date),duplicateBike=rideOn(date)&&/avg speed|avg power|cycling|bike ride/i.test(String(old.notes||''))&&!actualRun(date);
    if(duplicateBike){db.legacyExcludedRuns||={};db.legacyExcludedRuns[date]||={...old};}
    const previous=duplicateBike?{}:old;
    db.logs[date]={...previous,distance:String(km),time,pace:(Number(previous.distance)===km&&String(previous.time||'').trim()===time&&previous.pace?String(previous.pace).trim():computedPace(km,time)),hr,runType:value('kind'),notes:value('notes'),done:true,source:previous.source||'app'};
    if(db.missedSessions?.[date]?.run){delete db.missedSessions[date].run;if(!Object.keys(db.missedSessions[date]).length)delete db.missedSessions[date];}
    db.uiRunEditorDate=null;db.uiSessionEditorDate=null;save();render();
  };
  window.lockinRemoveRun=date=>{if(actualRun(date)&&confirm('Delete this recorded run? Your gym and cycling records will stay.')){delete db.logs[date];save();render();}};
  function dayPlanCard(date,d,i,today){
    const l=actualRun(date),bike=rideOn(date),past=date<today,mayLog=date<=today,runTarget=Number(d.target)>0,miss=missedOn(date,'run'),m=mobilityOn(date,d);
    const gyms=[...new Set([d.lift,...pastGymRecords(date).map(g=>g.type),...Object.keys(gymNames).filter(t=>Object.values(db.lifts?.[date+'_'+t]||{}).some(v=>v?.done===true))].filter(Boolean))];
    const name=l?(String(l.runType||'Recorded run').trim()+' Run').replace(/Run Run$/i,'Run'):past?(runTarget?'Run · not recorded':d.lift?gymNames[d.lift]:'Rest'):sessionName(d);
    const label=l?'<span class="session-pill logged">Run completed ✓</span>':miss?'<span class="session-pill absence-pill">Run excused</span>':runTarget?`<span class="session-pill pending">${past?'Not recorded':'Upcoming'}</span>`:'';
    const metrics=l?`<div class="compact-metrics"><strong>${niceKm(l.distance)} km</strong><span>${esc(displayPace(l)||'—')}${displayPace(l)?'/km':''}</span><span>${esc(l.time||'—')}</span></div>`:runTarget&&!past&&!miss?`<div class="compact-metrics"><strong>${niceKm(d.target,isRace(date))} km</strong><span>${esc(d.effort||'Easy effort')}</span></div>`:'';
    const details=l?`<div class="compact-record">${l.hr?`<p>Average HR · ${esc(l.hr)} bpm</p>`:''}${l.notes?`<div class="record-notes">${esc(l.notes)}</div>`:''}</div>`:runTarget?quickInstructions(d):'';
    const gymRows=gyms.map(t=>{const g=gymRecord(date,t),away=excused(date,'gym')&&!g.logged;return `<div class="compact-gym"><div><b>${esc(gymNames[t])}</b><small>${g.complete?'Completed ✓':g.logged?g.logged+'/'+g.total+' exercises':away?'Excused':past?'Not recorded':'Pending'}</small>${t===d.lift&&!g.logged&&(mayLog||away)?absenceLink(date,'gym'):''}</div>${mayLog?`<button class="btn secondary" onclick="openLift('${date}','${t}')">${g.logged?'View / edit':'Open'}</button>`:''}</div>`;}).join('');
    const dialogs=dayOptions(date,d,l,mayLog,runTarget,miss);
    const runActions=mayLog?`<div class="minimal-actions"><button type="button" class="minimal-link" onclick="lockinDayAction('${date}','run')">${l?'Edit run':'＋ Log run'}</button>${!l&&(runTarget||miss)?absenceLink(date,'run'):''}</div>`:!l&&miss?`<div class="minimal-actions">${absenceLink(date,'run')}</div>`:'';
    return `<article id="workout-${date}" class="plan-card compact-day ${date===today?'is-today':''}"><div class="date-label">${esc(DAYN[i]+' · '+fmt(date))}${date===today?' · Today':''}</div><div class="compact-title"><b>${esc(name)}</b>${label}</div>${metrics}${d.conditional?'<small class="warning-inline">Conditional · confirm recovery before training</small>':''}${details?`<details class="compact-details"><summary>${l?'Run details':'Workout instructions'}</summary>${details}</details>`:''}${runActions}${gymRows}${bike?`<div class="compact-gym"><b>Bike · ${niceKm(bike.distance)} km</b><small>${esc(bike.time||'')}</small></div>`:''}${m?`<div class="compact-gym"><div><b>${m.title} · ${m.minutes} min</b><small>${mobilityDone(date,m)?'Completed ✓':'Scheduled mobility'}</small></div><button class="btn secondary" onclick="lockinOpenMobility('${date}')">Open</button></div>`:''}${dialogs}</article>`;

  }
  function listTypes(){return '<datalist id="lockin-run-types"><option>Easy</option><option>Threshold</option><option>Track</option><option>Long</option><option>Race</option><option>Recovery</option></datalist>';}
  function weekSummary(w,days){
    const dates=days.map((_,i)=>plus(w,i)),actuals=dates.map(actualRun).filter(Boolean),km=actuals.reduce((sum,l)=>sum+Number(l.distance),0);
    const planned=days.reduce((sum,d,i)=>sum+(excused(dates[i],'run')&&!actualRun(dates[i])?0:Number(d.target)||0),0);
    return `<div class="compact-week-summary"><div><small>RUNNING LOGGED</small><strong>${km.toFixed(2)} km</strong></div><div><small>RUNS LOGGED</small><strong>${actuals.length}</strong></div>${plus(w,6)>=currentDay()?`<div><small>WEEK GOAL</small><strong>${niceKm(planned)} km</strong></div>`:''}</div>`;
  }
  pages.home=function(){
    const now=currentDay(),w=weekStart(),days=prescribedDays(w),i=dayDiff(w,now),next=RACES.find(r=>r.date>=now);
    return listTypes()+`<section class="panel compact-home"><div class="section-head"><h1 class="page-title">Today</h1><span class="date-label">${esc(fmt(now))}</span></div>${dayPlanCard(now,days[i],i,now)}</section><section class="panel"><div class="section-head"><h2>This week</h2><button class="btn secondary" onclick="selectedWeek='${w}';go('week')">Full plan →</button></div>${weekSummary(w,days)}<div class="week-rows">${days.map((d,j)=>{const date=plus(w,j),l=actualRun(date),m=mobilityOn(date,d);return `<button class="week-row ${date===now?'today':''}" onclick="lockinJumpTo('${date}')"><span class="day-name">${DAYN[j]}</span><span class="session-name">${esc(sessionName(d))}${m?' · '+m.title:''}</span><span class="day-result">${l?niceKm(l.distance)+' km ✓':date>=now&&d.target&&!excused(date,'run')?niceKm(d.target)+' km':date<now?'—':''}</span></button>`;}).join('')}</div></section>${next?`<section class="panel"><div class="section-head"><h2>Next race</h2><button class="btn secondary" onclick="go('plan')">Race plan →</button></div><div class="race-preview"><div><strong>${esc(next.name)}</strong><small>${fmt(next.date)} · ${esc(next.goal)}</small></div><em>${dayDiff(now,next.date)} days</em></div></section>`:''}`;
  };
  pages.week=function(){
    const now=currentDay(),w=selectedWeek,end=plus(w,6),forecast=w>weekStart(),days=prescribedDays(w,{preview:forecast});
    return listTypes()+`<section class="panel compact-week-head"><div class="section-head"><div><span class="tag">${esc(phaseAt(w).name)}</span><h1 class="page-title">${fmt(w)} – ${fmt(end)}</h1></div></div><div class="navweek"><button aria-label="Previous week" onclick="moveWeek(-7)" ${w<=START?'disabled':''}>←</button><button onclick="selectedWeek=weekMonday(new Date());render()">This week</button><button aria-label="Next week" onclick="moveWeek(7)">→</button></div>${weekSummary(w,days)}${end>=now?`<details class="compact-details"><summary>Week settings</summary><div class="field"><label>Weekly distance override (km)</label><input type="number" step=".5" min="0" max="180" value="${esc(adaptiveState().weekOverrides[w]??'')}" onchange="overrideWeek('${w}',this.value)"></div></details>`:''}</section>${extraActivities()}<section class="compact-days">${days.map((d,i)=>dayPlanCard(plus(w,i),d,i,now)).join('')}</section>`;
  };

  pages.stats=function(){
    const now=currentDay(),since=plus(now,-28);
    const records=Object.entries(db.logs).filter(([date,l])=>
      isRecordedRun(date,l))
      .sort(([a],[b])=>a.localeCompare(b));
    const totalKm=records.reduce((sum,[,l])=>sum+Number(l.distance),0);
    const groups=new Map();
    for(const [date,l] of records){if(!l.time)continue;const key=Number(l.distance)+'|'+String(l.time).trim()+'|'+String(l.hr||'').trim();if(!groups.has(key))groups.set(key,[]);groups.get(key).push(date);}
    const possibleDuplicates=[...groups.values()].filter(dates=>dates.length>1);
    const incomplete=Object.entries(db.logs).filter(([,l])=>l.done===true&&!(Number(l.distance)>0)).map(([date])=>date);
    const excluded=Object.entries(db.logs).filter(([date,l])=>l.done===true&&Number(l.distance)>0&&!isRecordedRun(date,l)).map(([date])=>date);
    const review=`<details class="panel compact-details"><summary>Review historical data</summary><p class="section-sub">Possible duplicate statistics are flagged, not deleted. Check the original Garmin activities before editing.</p>${possibleDuplicates.map(dates=>`<p>${dates.map(d=>`<button class="btn secondary" onclick="lockinJumpTo('${d}')">${fmt(d)}</button>`).join(' ')} · matching distance, duration and heart rate</p>`).join('')}${incomplete.length?`<p>${incomplete.length} completed entries without distance are excluded from mileage.</p>`:''}${excluded.length?`<p>${excluded.map(fmt).join(', ')} · matching cycling record excluded from running totals.</p>`:''}</details>`;
    const recent=records.filter(([date])=>date>=since&&date<=now);
    const recentKm=recent.reduce((sum,[,l])=>sum+Number(l.distance),0);
    const longest=recent.reduce((top,[,l])=>Math.max(top,Number(l.distance)),0);
    const imported=records.filter(([,l])=>l.source==='imported').length;
    const weeks=new Map();
    for(const [date,l] of records){
      const key=weekMonday(dateUTC(date));
      weeks.set(key,(weeks.get(key)||0)+Number(l.distance));
    }
    const bars=[...weeks.entries()].sort(([a],[b])=>a.localeCompare(b)).slice(-10);
    const top=Math.max(1,...bars.map(([,km])=>km));
    const bike=Object.values(db.rides||{}),bikeKm=bike.reduce((sum,r)=>sum+(Number(r.distance)||0),0);
    const bikeMinutes=bike.reduce((sum,r)=>sum+(rideMins(r.time)||0),0);
    const gymEntries=Object.entries(db.lifts).filter(([,v])=>
      v&&Object.values(v).some(x=>x&&typeof x==='object'&&x.done===true)).length;
    return `<section class="panel"><span class="eyebrow">Performance record</span>
      <h1 class="page-title">Your actual progress.</h1>
      <p class="section-sub">Only completed activities you recorded count. The app does not invent fitness, race results or missing sessions.</p></section>
      <div class="metrics-row">
        <div class="stat"><label>RUNNING · ALL LOGS</label><strong>${totalKm.toFixed(1)} km</strong><div class="fine">${records.length} logged runs</div></div>
        <div class="stat"><label>LAST 28 DAYS</label><strong>${recentKm.toFixed(1)} km</strong><div class="fine">${recent.length} recorded runs</div></div>
        <div class="stat"><label>RECENT LONGEST</label><strong>${longest?niceKm(longest)+' km':'—'}</strong><div class="fine">From the past 28 days</div></div>
      </div>
      <section class="panel"><div class="section-head"><div><h2>Weekly running history</h2>
        <p class="section-sub">Weeks with recorded running only; no assumed mileage.</p></div></div>
      ${bars.length?bars.map(([w,km])=>`<div class="report-row"><div class="row">
        <b>${fmt(w)} – ${fmt(plus(w,6))}</b><span class="small">${km.toFixed(2)} km</span></div>
        <div class="report-meter"><i style="width:${Math.min(100,km/top*100).toFixed(1)}%"></i></div></div>`).join(''):
        '<p class="section-sub">Your first recorded run will appear here.</p>'}
      <p class="mini-note">${imported?imported+' older shared activities are marked as imported; those do not drive adaptive progression. ':''}A week without a log means the app has no recorded activity, not that you trained zero.</p></section>
      <section class="panel"><div class="section-head"><h2>Gym & occasional cycling</h2>
        </div>
        <div class="metrics-row">
          <div class="stat"><label>GYM LOGS</label><strong>${gymEntries}</strong><div class="fine">Sessions with exercises marked</div></div>
          <div class="stat"><label>BIKE RIDES</label><strong>${bike.length}</strong><div class="fine">Cross-training</div></div>
          <div class="stat"><label>BIKE DISTANCE</label><strong>${bikeKm.toFixed(1)} km</strong><div class="fine">${rideDuration(bikeMinutes)} recorded</div></div>
        </div>
        <p class="section-sub">Bike rides support aerobic work but never count as running kilometres.</p>
      </section>
      <section class="panel"><h2>Personal bests</h2>
        <p class="section-sub">Manually entered results. Use official verified times—these fields can affect automatic pace suggestions when enabled.</p>
        <div class="fields">${[['five','5K'],['ten','10K'],['half','Half Marathon'],['marathon','Marathon']].map(([k,label])=>
          `<div class="field"><label for="pb-${k}">${label}</label><input id="pb-${k}" value="${esc(db.prs[k]||'')}" placeholder="Time"
            onchange="db.prs['${k}']=this.value;save()"></div>`).join('')}</div>
        
      </section>${review}`;
  };

  pages.plan=function(){
    const now=currentDay(),current=phaseAt(now);
    return `<section class="panel hero"><span class="eyebrow">2027 race roadmap</span>
      <h1 class="page-title">Four starts. One season.</h1>
      <p class="intro">Running performance first. Build for Toronto, recover before the half, practise the hourly ultra format, then return carefully for Detroit.</p>
      <div class="pill">Current phase · ${esc(current.name)}</div></section>
      <section class="panel"><h2>Your races</h2>
        ${RACES.map((r,i)=>`<div class="race"><div><span class="tag">0${i+1} · ${fmt(r.date)}</span>
          <strong>${esc(r.name)}</strong><p class="section-sub" style="margin:4px 0">${esc(r.goal)}</p></div>
          <em>${r.date>=now?(dayDiff(now,r.date)===0?'Today':dayDiff(now,r.date)+' days'):'Date passed'}</em></div>`).join('')}
        <p class="mini-note">Toronto sub-4 is an aspirational 5:41/km average, not a predicted result. The May 30 half-marathon event name still needs confirmation.</p>
      </section>
      <section class="panel"><h2>How your year progresses</h2>
        <p class="section-sub">Normal weeks: Monday easy, Tuesday threshold + Lower, Wednesday easy, Thursday Upper A, Friday rotating track, Saturday Upper B, Sunday long run. Race and recovery weeks are different.</p>
        <div class="year-phase is-active"><strong>Now: ${esc(current.name)}</strong><small>${fmt(current.start)} – ${fmt(current.end)} · ${esc(current.goal)}</small></div>
        <details class="compact-details"><summary>See every training phase</summary>
          ${PHASES.map(p=>`<div class="year-phase"><strong>${esc(p.name)}</strong>
          <small>${fmt(p.start)} – ${fmt(p.end)} · ${esc(p.range)}</small>
          <small>${esc(p.goal)}</small></div>`).join('')}</details>
      </section>
      <section class="panel"><h2>Recovery is a decision, not a date</h2>
        <p class="section-sub">Toronto is May 2; your half is only four weeks later. There is no guaranteed half PR. The first post-marathon week stays restful, with a short return only if recovered.</p>
        <p class="section-sub">After the backyard ultra, no structured Detroit rebuild is automatically unlocked. You confirm a comfortable return in Settings after the race.</p>
        <p class="section-sub">Browse future weeks in the Plan tab. Any workout labeled conditional is a forecast, not clearance to train before recovery.</p>
      </section>
      <section class="panel"><h2>Training pace reference</h2>
        <div class="grid two">
          <div class="stat"><label>EASY</label><strong style="font-size:16px">5:20–6:00/km</strong></div>
          <div class="stat"><label>RECOVERY</label><strong style="font-size:16px">5:45–6:20+/km</strong></div>
          <div class="stat"><label>THRESHOLD</label><strong style="font-size:16px">4:35–4:50/km</strong></div>
          <div class="stat"><label>TRACK</label><strong style="font-size:16px">Rep-specific</strong></div>
        </div>
        <p class="mini-note">Starting references only, informed by your entered 5K and 10K results. Long runs are usually as easy as easy runs—or slower. Conversational effort, weather, terrain, fatigue and current fitness matter more than any number. Track reps have separate targets in the workout.</p>
      </section>`;
  };

  pages.settings=function(){
    const a=adaptiveState(),today=currentDay(),current=weekStart();
    const afterToronto=today>='2027-05-03',afterUltra=today>='2027-08-01';
    const toronto=needsToronto(),ultra=needsUltra();
    return `<section class="panel"><span class="eyebrow">Training controls</span><h1 class="page-title">Make the plan yours.</h1>
      <p class="section-sub">Adaptive coaching works from recorded training. Manual choices remain available. A blank log is unknown—not a missed workout or evidence of fatigue.</p>
      <label class="setting-toggle"><input type="checkbox" ${a.enabled?'checked':''} onchange="adaptiveToggle(this.checked)">
        <span><b>Adaptive progression</b><br><small class="section-sub">Guide mileage from actual run history. Never change past records.</small></span></label>
      <div class="field"><label>Current week's training intensity</label><select onchange="coachManual('${current}',this.value)">
        ${[['','Automatic'],['normal','Normal (manual)'],['rebuild','Easy rebuilding'],['caution','Easy only / symptoms']]
          .map(([value,label])=>`<option value="${value}" ${a.coachOverrides?.[current]===value||!value&&!a.coachOverrides?.[current]?'selected':''}>${label}</option>`).join('')}
      </select></div>
      <details class="compact-details"><summary>Pace adjustments (advanced)</summary>
        <label class="setting-toggle"><input type="checkbox" ${a.autoRacePace?'checked':''} onchange="setAutoRacePace(this.checked)">
          <span>Adjust reference paces after a new verified 5K or 10K PB</span></label>
        <div class="field"><label>Manual pace offset (sec/km; negative means faster)</label>
          <input type="number" min="-30" max="30" step="5" value="${esc(a.paceOffset||0)}"
          onchange="adaptiveState().paceOffset=Math.max(-30,Math.min(30,Number(this.value)||0));save();render()"></div>
        <p class="mini-note">Pace changes are capped. Adjust manually if conditions or your actual training disagree with a suggestion.</p>
      </details>
    </section>
    <section class="panel"><h2>After-race recovery checks</h2>
      <p class="section-sub">Only confirm after the race and after normal walking, stairs and everyday activity feel comfortable. These are training controls, not medical clearance.</p>
      <label class="setting-toggle" ${!afterToronto?'aria-disabled="true"':''}>
        <input type="checkbox" ${toronto?'checked':''} ${!afterToronto?'disabled':''}
          onchange="adaptiveState().torontoReturnConfirmed=this.checked;adaptiveState().torontoReturnConfirmedAt=this.checked?iso(new Date()):'';save();render()">
        <span>Comfortable resuming short easy runs after Toronto<br><small class="section-sub">${afterToronto?'Recovery must still guide each session.':'Available after May 2, 2027.'}</small></span></label>
      <label class="setting-toggle" ${!afterUltra?'aria-disabled="true"':''}>
        <input type="checkbox" ${ultra?'checked':''} ${!afterUltra?'disabled':''}
          onchange="adaptiveState().marathonReturnConfirmed=this.checked;adaptiveState().ultraReturnConfirmedAt=this.checked?iso(new Date()):'';save();render()">
        <span>Comfortable resuming easy running after the backyard ultra<br>
        <small class="section-sub">${afterUltra?'Detroit training resumes conditionally.':'Available after July 31, 2027.'}</small></span></label>
      <p class="mini-note">If you have persistent pain, unusual fatigue, chest symptoms or another concerning issue, stop and seek qualified medical guidance.</p>
    </section>
    <section class="panel"><h2>Back up your training</h2>
      <p class="section-sub">Your full run/gym/bike history is stored in this browser. The cloud sync below sends a read-only widget snapshot; it is not a full backup.</p>
      <div class="page-actions"><button class="btn" onclick="exportData()">Export JSON backup</button>
        <label class="btn secondary" style="cursor:pointer">Import backup
          <input type="file" accept=".json,application/json" style="display:none"
          onchange="importData(this.files[0])"></label></div>
      <details class="advanced-reset"><summary>Erase local data (danger zone)</summary>
        <p class="warning-inline">Erasing is permanent unless you previously exported a backup. This also removes locally saved run, gym and bike entries.</p>
        <button class="btn danger" onclick="resetData()">Erase my local history</button></details>
    </section>`;
  };

  const priorSnapshot=cloudSnapshot;
  function enrichWidgetWeek(s){
    const days=prescribedDays(s.weekStart,{preview:s.weekStart>weekStart()});
    let km=0,count=0;
    for(const [i,e] of (s.days||[]).entries()){
      const l=actualRun(e.date),m=mobilityOn(e.date,days[i]);
      e.completed=Boolean(l);e.actualKm=l?Number(l.distance):null;
      if(l){km+=Number(l.distance);count++;e.actualPace=l.pace||'';}
      if(m){e.mobility=m.title;e.mobilityMinutes=m.minutes;e.mobilityDone=mobilityDone(e.date,m);}
    }
    s.completedKm=Math.round(km*100)/100;s.completedSessions=count;return s;
  }
  cloudSnapshot=function(){
    const s=enrichWidgetWeek(priorSnapshot());
    s.schema=3;
    s.futureWeeks=[7,14].map(offset=>enrichWidgetWeek(buildWidgetWeek(plus(s.weekStart,offset))));
    return s;
  };
  render();
})();

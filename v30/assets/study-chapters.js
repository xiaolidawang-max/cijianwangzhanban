(function(host){
  'use strict';
  function create(React,jsx){
    const {jsx:h,jsxs:hs}=jsx;
    const {useState,useRef,useLayoutEffect}=React;
    function Icon({name,size=20}){
      const paths={back:'m14 6-6 6 6 6',arrow:'m9 5 7 7-7 7',list:'M8 6h12M8 12h12M8 18h12M3 6h.1M3 12h.1M3 18h.1',settings:'M10 2h4l.6 2.6 2.1 1.2 2.5-.8 2 3.5-1.9 1.8v2.4l1.9 1.8-2 3.5-2.5-.8-2.1 1.2L14 22h-4l-.6-2.6-2.1-1.2-2.5.8-2-3.5 1.9-1.8v-2.4L2.8 9.5l2-3.5 2.5.8 2.1-1.2L10 2Z'};
      return hs('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.7,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,children:[h('path',{d:paths[name]}),name==='settings'&&h('circle',{cx:12,cy:12,r:3})]});
    }
    function Page({chapters,hasStarted,chapterNumber,currentWordId,notice,onFavorites,onWord,onSettings,getMeaning,inert}){
      const [savedView]=useState(()=>host.history.state?.cijianChapterView);
      const [expandedChapter,setExpandedChapter]=useState(savedView?.expandedChapter??null);
      const mainRef=useRef(null),currentRef=useRef(null),chapterRefs=useRef(new Map()),toggledRef=useRef(null);
      const expandedRef=useRef(expandedChapter),restorePosition=useRef(savedView),saveTimer=useRef(null);
      function saveView(){
        host.clearTimeout(saveTimer.current);
        saveTimer.current=null;
        const state=host.history.state;
        if(state?.cijianPage?.page!=='chapters'||state.cijianDirectory||state.cijianSettings)return;
        try{
          host.history.replaceState({...state,cijianChapterView:{
            expandedChapter:expandedRef.current,scrollTop:mainRef.current?.scrollTop||0,chapterCount:chapters.length
          }},'');
        }catch{
          // The chapter list remains usable when browser history is unavailable.
        }
      }
      function scheduleSave(){
        host.clearTimeout(saveTimer.current);
        saveTimer.current=host.setTimeout(saveView,180);
      }
      useLayoutEffect(()=>{
        host.addEventListener('pagehide',saveView);
        return ()=>{
          host.removeEventListener('pagehide',saveView);
          host.clearTimeout(saveTimer.current);
        };
      },[chapters.length]);
      useLayoutEffect(()=>{
        const main=mainRef.current,row=currentRef.current;
        if(main&&restorePosition.current){
          const old=restorePosition.current;
          if(old.chapterCount>chapters.length)return;
          main.scrollTop=old.scrollTop||0;
          restorePosition.current=null;
          return;
        }
        if(!main||!row)return;
        const box=main.getBoundingClientRect(),item=row.getBoundingClientRect();
        if(item.bottom>box.bottom||item.top<box.top)main.scrollTop+=item.top-box.top-16;
      },[chapterNumber,hasStarted,chapters.length]);
      useLayoutEffect(()=>{
        const main=mainRef.current,row=chapterRefs.current.get(toggledRef.current);
        if(!main||!row)return;
        main.scrollTop+=row.getBoundingClientRect().top-main.getBoundingClientRect().top;
      },[expandedChapter]);
      function toggleChapter(id){
        toggledRef.current=id;
        expandedRef.current=expandedRef.current===id?null:id;
        setExpandedChapter(expandedRef.current);
        saveView();
      }
      function thumbUrl(raw){
        if(!raw)return '';
        return raw.startsWith('/')?'.'+raw:raw;
      }
      return hs('div',{className:'sc-page sc-course-page',inert,children:[
        host.CijianContinuous.siteNav(jsx,'study'),
        hs('header',{className:'sc-header sc-atlas-header',children:[
          hs('div',{className:'sc-heading-copy',children:[
            h('p',{lang:'en',children:'CHAPTER ATLAS · 雅思词汇真经'}),
            h('h1',{id:'sc-directory-title',children:'章节图鉴'})
          ]}),
          hs('div',{className:'sc-actions',children:[
            hasStarted&&currentWordId&&hs('button',{type:'button',className:'sc-resume-btn',onClick:()=>{
              saveView();
              onWord(currentWordId);
            },children:[h('span',{children:'继续上次学习'}),h(Icon,{name:'arrow',size:15})]}),
            h('button',{type:'button',className:'sc-all-words',onClick:event=>{
              saveView();
              onFavorites(event);
            },children:'我的收藏'}),
            h('button',{type:'button',className:'sc-icon','aria-label':'学习设置',title:'学习设置',onClick:()=>{
              saveView();
              onSettings();
            },children:h(Icon,{name:'settings'})})
          ]})
        ]}),
        hs('main',{className:'sc-content',ref:mainRef,'aria-labelledby':'sc-directory-title',onScroll:scheduleSave,children:[
          notice&&h('p',{className:'sc-notice',role:'status',children:notice}),
          h('ol',{className:'sc-list sc-atlas-grid',children:chapters.map((chapter,index)=>{
            const current=hasStarted&&index+1===chapterNumber;
            const num=(index+1<10?'0':'')+(index+1);
            const label=chapter.name?num+' · '+chapter.name:'Chapter '+num;
            const expanded=expandedChapter===chapter.id;
            const panelId='sc-words-'+chapter.id,buttonId='sc-chapter-'+chapter.id;
            const cover=thumbUrl(chapter.imageUrl);
            return hs('li',{className:'sc-entry','data-expanded':expanded,children:[h('h2',{className:'sc-chapter-heading',children:hs('button',{
              type:'button',id:buttonId,className:'sc-chapter'+(current?' sc-current':''),ref:node=>{if(node)chapterRefs.current.set(chapter.id,node);else chapterRefs.current.delete(chapter.id);if(current)currentRef.current=node},disabled:!chapter.count,
              'aria-current':current?'true':undefined,'aria-label':label+'，'+chapter.count+' 词','aria-expanded':expanded,'aria-controls':panelId,onClick:()=>toggleChapter(chapter.id),children:[
                cover&&h('span',{className:'sc-chapter-thumb','aria-hidden':true,children:h('img',{src:cover,alt:'',loading:'lazy',decoding:'async'})}),
                hs('span',{className:'sc-chapter-meta',children:[
                  hs('span',{className:'sc-chapter-kicker',children:['Chapter ',num,current&&h('span',{className:'sc-position',children:'上次学到'})]}),
                  h('strong',{children:chapter.name||('Chapter '+num)}),
                  h('span',{className:'sc-count',children:chapter.count+' 词'})
                ]}),
                h(Icon,{name:'arrow',size:15})
              ]
            })}),h('div',{id:panelId,hidden:!expanded,children:expanded&&h('ol',{className:'sc-words','aria-label':label+'单词目录',children:(chapter.words||[]).map((word,wordIndex)=>{
              const active=hasStarted&&word.id===currentWordId;
              return h('li',{children:hs('button',{type:'button',className:'sc-word'+(active?' sc-word-current':''),'aria-current':active?'true':undefined,'aria-label':'学习第 '+(wordIndex+1)+' 词 '+word.word,onClick:()=>{
                saveView();
                onWord(word.id);
              },children:[
                h('span',{className:'sc-word-number','aria-hidden':true,children:wordIndex+1}),
                hs('span',{className:'sc-word-copy',children:[h('strong',{children:word.word}),h('small',{children:getMeaning?getMeaning(word):word.meaningZh})]}),
                active?h('span',{className:'sc-word-badge',children:'当前'}):h(Icon,{name:'arrow',size:14})
              ]})},word.id);
            })})})]},chapter.id);
          })})
        ]})
      ]});
    }
    return {Page};
  }
  host.CijianStudyChapters=Object.freeze({create});
})(window);

(function(host){
  'use strict';
  function create(React,jsx){
    const {jsx:h,jsxs:hs}=jsx;
    const {useEffect,useLayoutEffect,useRef}=React;
    function Page({title='学习设置',children,close,variant='settings'}){
      const titleRef=useRef(null);
      const pageRef=useRef(null);
      const contentRef=useRef(null);
      useEffect(function(){titleRef.current?.focus({preventScroll:true})},[]);
      useLayoutEffect(function(){
        if(variant!=='data')return;
        const page=pageRef.current;
        const content=contentRef.current;
        const panels=Array.from(content.children).filter(element=>element.localName==='details');
        const saved=host.history.state?.cijianDataView;
        let timer;
        if(Array.isArray(saved?.open))panels.forEach((panel,index)=>{panel.open=saved.open[index]===true});
        if(saved?.scrollTop)page.scrollTop=saved.scrollTop;

        function saveDataView(){
          host.clearTimeout(timer);
          const state=host.history.state;
          if(state?.cijianSettings!=='data')return;
          try{
            host.history.replaceState({...state,cijianDataView:{
              open:panels.map(panel=>panel.open),scrollTop:page.scrollTop
            }},'');
          }catch{
            // The panels still work if the browser cannot save this history entry.
          }
        }
        function saveToggle(event){
          if(panels.includes(event.target))saveDataView();
        }
        function scheduleSave(){
          host.clearTimeout(timer);
          timer=host.setTimeout(saveDataView,180);
        }
        content.addEventListener('toggle',saveToggle,true);
        page.addEventListener('scroll',scheduleSave);
        host.addEventListener('pagehide',saveDataView);
        return ()=>{
          host.clearTimeout(timer);
          content.removeEventListener('toggle',saveToggle,true);
          page.removeEventListener('scroll',scheduleSave);
          host.removeEventListener('pagehide',saveDataView);
        };
      },[variant]);
      useEffect(function(){
        function onKey(event){
          if(event.key!=='Escape'||event.defaultPrevented||document.querySelector('dialog[open]')||event.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
          event.preventDefault();
          close();
        }
        window.addEventListener('keydown',onKey);
        return function(){window.removeEventListener('keydown',onKey)};
      },[close]);
      return hs('div',{className:'stp-page collection-settings'+(variant==='data'?' stp-data-page':''),ref:pageRef,children:[
        host.CijianContinuous.siteNav(jsx,variant==='data'?'library':'study'),
        hs('main',{className:'stp-layout','aria-labelledby':'stp-page-title',children:[
          hs('header',{className:'stp-header collection-heading',children:[
            h('button',{type:'button',className:'stp-back','aria-label':'返回上一页',title:'返回上一页',onClick:close,children:h('svg',{width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:'false',children:h('path',{d:'m14.5 5-7 7 7 7'})})}),
            h('h1',{className:'stp-title',id:'stp-page-title',ref:titleRef,tabIndex:-1,children:title})
          ]}),
          h('div',{className:'stp-content',ref:contentRef,children})
        ]})
      ]});
    }
    return {Page};
  }
  host.CijianSettings=Object.freeze({create});
})(window);

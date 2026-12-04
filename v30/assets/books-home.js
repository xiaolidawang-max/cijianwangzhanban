(function(host){
  'use strict';
  function readArchiveStats(){
    let favorites=0,notes=0,meanings=0;
    try{
      const fav=JSON.parse(host.localStorage.getItem('wordspace.favorites.v1')||'[]');
      if(Array.isArray(fav))favorites=fav.length;
    }catch(_){}
    try{
      const n=JSON.parse(host.localStorage.getItem('wordspace.word-notes.v1')||'null');
      if(n&&n.entries&&typeof n.entries==='object')notes=Object.keys(n.entries).length;
    }catch(_){}
    try{
      const m=JSON.parse(host.localStorage.getItem('wordspace.simple-meanings.v1')||'null');
      if(m&&m.entries&&typeof m.entries==='object')meanings=Object.keys(m.entries).length;
    }catch(_){}
    return {favorites,notes,meanings};
  }
  function create(React,jsx){
    const {jsx:h,jsxs:hs}=jsx;
    const {useRef}=React;
    function Icon({name,size=20}){
      const paths={
        arrow:'M4 12h16m-6-6 6 6-6 6',
        data:'M3 4h18v5H3zM5 9v11h14V9M9 13h6',
        star:'m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z',
        bookmark:'M6 3h12v18l-6-4-6 4V3Z',
        settings:'M10 2h4l.6 2.6 2.1 1.2 2.5-.8 2 3.5-1.9 1.8v2.4l1.9 1.8-2 3.5-2.5-.8-2.1 1.2L14 22h-4l-.6-2.6-2.1-1.2-2.5.8-2-3.5 1.9-1.8v-2.4L2.8 9.5l2-3.5 2.5.8 2.1-1.2L10 2Z'
      };
      return hs('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.65,strokeLinecap:'round',strokeLinejoin:'round','aria-hidden':true,focusable:'false',children:[
        h('path',{d:paths[name]||paths.arrow}),
        name==='settings'&&h('circle',{cx:12,cy:12,r:3.2})
      ]});
    }
    function Page({title,chapterCount,wordCount,hasStarted,chapterNumber,notice,onOpenBook,onStudy,onFavorites,onSettings,inert}){
      const mainRef=useRef(null);
      const lastChapter=chapterNumber>0?'Chapter '+(chapterNumber<10?'0':'')+chapterNumber:'';
      const wordTotal=typeof wordCount==='number'?wordCount.toLocaleString('en-US'):String(wordCount??0);
      const primaryAction=onStudy||onOpenBook;
      const stats=readArchiveStats();
      function focusBooks(){mainRef.current?.focus({preventScroll:true})}
      return hs('div',{className:'bh-page collection-library',inert,children:[
        h('button',{type:'button',className:'bh-skip',onClick:focusBooks,children:'跳到词书列表'}),
        host.CijianContinuous.siteNav(jsx,'library'),
        hs('main',{className:'bh-main',ref:mainRef,tabIndex:-1,children:[
          hs('header',{className:'collection-heading',children:[
            hs('div',{children:[
              h('p',{lang:'en',children:'LIBRARY & ARCHIVE'}),
              h('h1',{id:'bh-books-title',children:'词书与数据'})
            ]})
          ]}),
          notice&&h('p',{className:'bh-notice',role:'status',children:notice}),
          h('section',{className:'bh-books','aria-labelledby':'bh-books-title',children:hs('button',{
            type:'button',className:'bh-card',onClick:primaryAction,'aria-label':(hasStarted?'继续学习 ':'开始学习 ')+title,'aria-describedby':'bh-book-meta bh-last-position',children:[
              hs('span',{className:'bh-card-body',children:[
                h('span',{className:'bh-cover',children:h('img',{src:'assets/books-home-cover.png',alt:'','aria-hidden':true,draggable:false,decoding:'async'})}),
                hs('span',{className:'bh-card-copy',children:[
                  h('span',{className:'bh-book-kicker',lang:'en',children:'IELTS VISUAL LEXICON'}),
                  h('strong',{className:'bh-book-title',children:title}),
                  h('span',{className:'bh-book-meta',id:'bh-book-meta',children:chapterCount+' 章 · '+wordTotal+' 词 · 图文双语精讲'}),
                  hs('span',{className:'bh-book-action',children:[h('span',{children:hasStarted?'继续上次学习':'开始逐词学习'}),h(Icon,{name:'arrow',size:18})]})
                ]})
              ]}),
              hs('span',{className:'bh-last-position',id:'bh-last-position',children:[
                h(Icon,{name:'bookmark',size:18}),
                hasStarted?hs('span',{className:'bh-position-copy',children:lastChapter?[h('span',{children:'上次进度'}),' ',h('strong',{className:'bh-last-chapter',lang:'en',children:lastChapter})]:[h('span',{children:'已记录上次进度'})]}):h('span',{className:'bh-position-copy',children:'尚未开始，点击直接进入词卡'})
              ]})
            ]
          })}),
          hs('section',{className:'bh-utility-grid','aria-label':'个人收藏与数据管理',children:[
            hs('button',{type:'button',className:'bh-utility-card',onClick:onFavorites,children:[
              h('span',{className:'bh-utility-icon',children:h(Icon,{name:'star',size:20})}),
              hs('span',{className:'bh-utility-copy',children:[
                hs('strong',{children:['我的收藏',stats.favorites>0&&h('span',{className:'bh-utility-badge',children:stats.favorites+' 词'})]}),
                h('small',{children:stats.favorites>0?'已收藏 '+stats.favorites+' 个重点词汇，集中巩固易错词':'集中回顾星标重点词汇与易错词'})
              ]}),
              h('span',{className:'bh-utility-arrow',children:h(Icon,{name:'arrow',size:18})})
            ]}),
            hs('button',{type:'button',className:'bh-utility-card',onClick:onSettings,children:[
              h('span',{className:'bh-utility-icon',children:h(Icon,{name:'data',size:20})}),
              hs('span',{className:'bh-utility-copy',children:[
                hs('strong',{children:['数据管理与备份',(stats.notes+stats.meanings)>0&&h('span',{className:'bh-utility-badge',children:(stats.notes+stats.meanings)+' 条记录'})]}),
                h('small',{children:'个人笔记 '+stats.notes+' 条 · 自定义词义 '+stats.meanings+' 条 · 支持完整导入导出'})
              ]}),
              h('span',{className:'bh-utility-arrow',children:h(Icon,{name:'arrow',size:18})})
            ]})
          ]})
        ]})
      ]});
    }
    return {Page};
  }
  host.CijianBooks=Object.freeze({create});
})(window);

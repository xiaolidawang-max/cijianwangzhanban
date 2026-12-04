(function(host){
  'use strict';
  function create(options){
    const env=options||{},ImageClass=env.Image||host.Image;
    const capacity=Number.isInteger(env.maxEntries)?Math.max(3,Math.min(12,env.maxEntries)):6;
    const entries=new Map();
    const recovered=new Map();
    let lastRetry=0;
    let destroyed=false,currentUrl='',requestedUrl='';
    const validUrl=url=>typeof url==='string'&&url.trim()?url:'';

    function freshSource(url){
      try{
        const source=new URL(url,host.document.baseURI);
        if(source.origin===host.location.origin && /^https?:$/.test(source.protocol)){
          lastRetry=Math.max(Date.now(),lastRetry+1);
          source.searchParams.set('study-image-retry',String(lastRetry));
          return source.href;
        }
      }catch(_){}
      return url;
    }

    function release(entry){
      entry.finish(false);
      // Drop the decoded bitmap as well as the request; the browser's ordinary
      // resource cache can still serve a later visible <img> for this URL.
      if(entry.image){try{entry.image.src=''}catch(_){}entry.image=null}
    }
    function makeRoom(){
      while(entries.size>=capacity){
        // The displayed/requested image must not lose a pending decode just
        // because neighbouring images are being prefetched.
        const candidate=[...entries.keys()].find(url=>url!==currentUrl&&url!==requestedUrl&&!entries.get(url).image?.isConnected);
        if(candidate===undefined)return false;
        const entry=entries.get(candidate);entries.delete(candidate);release(entry);
      }
      return true;
    }
    function load(url,source=recovered.get(url)||url){
      url=validUrl(url);
      if(destroyed||!url||typeof ImageClass!=='function')return Promise.resolve(false);
      const previous=entries.get(url);
      if(previous){entries.delete(url);entries.set(url,previous);return previous.promise}
      if(!makeRoom())return Promise.resolve(false);
      let resolve;
      const entry={image:null,settled:false,decoding:false,ready:false,promise:new Promise(done=>{resolve=done})};
      entry.finish=ready=>{
        if(entry.settled)return;
        entry.settled=true;
        entry.ready=!!ready;
        if(ready&&source!==url)recovered.set(url,source);
        if(entry.image){entry.image.onload=null;entry.image.onerror=null}
        resolve(ready);
      };
      entries.set(url,entry);
      function decoded(){
        if(entry.settled||entry.decoding||destroyed)return;
        const image=entry.image;
        if(!image?.naturalWidth){entry.finish(false);return}
        if(typeof image.decode!=='function'){entry.finish(true);return}
        entry.decoding=true;
        try{
          Promise.resolve(image.decode()).then(()=>entry.finish(!destroyed&&image.naturalWidth>0),()=>entry.finish(false));
        }catch(_){entry.finish(false)}
      }
      try{
        const image=new ImageClass();entry.image=image;
        image.decoding='async';
        image.onload=decoded;image.onerror=()=>entry.finish(false);
        image.src=source;
        if(image.complete&&image.naturalWidth>0)decoded();
      }catch(_){entry.finish(false)}
      return entry.promise;
    }
    function get(url,retry=false){
      const next=validUrl(url);
      if(next)requestedUrl=next;
      // A visible card can retry a failed prefetch or an earlier offline request.
      const previous=entries.get(next);
      if(previous?.settled && !previous.ready){
        entries.delete(next);
        release(previous);
      }
      return retry?load(next,freshSource(next)):load(next);
    }
    // Prepare the upcoming image without taking the current display's pin.
    function prepare(url){return load(url)}
    function peek(url){
      if(destroyed)return null;
      const entry=entries.get(validUrl(url));
      return entry?.ready?entry.image:null;
    }
    function warm(words,index){
      if(destroyed||!Array.isArray(words)||!Number.isInteger(index)||index<0||index>=words.length)return Promise.resolve([]);
      currentUrl=validUrl(words[index]?.imageUrl);
      // Keep this bounded even for an entire book or rapid manual navigation.
      const upcoming=words.slice(index,index+3).map(word=>validUrl(word?.imageUrl));
      return Promise.all(upcoming.map(url=>load(url)));
    }
    function destroy(){
      if(destroyed)return;
      destroyed=true;
      for(const entry of entries.values())release(entry);
      entries.clear();recovered.clear();currentUrl='';requestedUrl='';
    }
    return Object.freeze({get,prepare,peek,warm,destroy});
  }
  host.CijianContinuousImages=Object.freeze({create});
})(typeof window!=='undefined'?window:globalThis);

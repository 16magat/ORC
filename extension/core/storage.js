// One atomic snapshot in IndexedDB. Cache is maintained by the sole writer (MV3 worker).
// The legacy chrome.storage key is removed only after the migration transaction commits.
export function indexedStore() {
  let opening;
  function open() {
    if (!opening) opening = new Promise((resolve,reject)=>{
      const req=indexedDB.open('orc-history',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('state');
      req.onsuccess=()=>{const db=req.result;db.onversionchange=()=>{db.close();opening=null;};resolve(db);};
      req.onerror=()=>reject(Error('Lokální databázi nelze otevřít.'));
      req.onblocked=()=>reject(Error('Zavřete ostatní okna nastavení a zkuste znovu.'));
    }).catch(e=>{opening=null;throw e;});
    return opening;
  }
  async function transaction(mode,run) {
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('state',mode);
      let result;
      const request=run(tx.objectStore('state'));
      request.onsuccess=()=>{result=request.result;};
      tx.oncomplete=()=>resolve(result);
      tx.onabort=tx.onerror=()=>reject(Error('Lokální historii nelze uložit nebo načíst. Zkontrolujte volné místo.'));
    });
  }
  return {read:()=>transaction('readonly',s=>s.get('snapshot')),write:value=>transaction('readwrite',s=>s.put(value,'snapshot'))};
}
export function createStore(db,legacy,blank) {
  let loading,cache;
  async function load() {
    if(cache)return cache;
    if(!loading)loading=(async()=>{
      let data=await db.read();
      if(!data) {
        data=(await legacy.read())||blank();
        await db.write(data);
      }
      // Retry cleanup on subsequent worker startup if earlier cleanup failed.
      await legacy.remove().catch(()=>{});
      return cache=data;
    })().catch(e=>{loading=null;throw e;});
    return loading;
  }
  async function persist(data) {
    await db.write(data);
    cache=data;
  }
  return {load,persist};
}

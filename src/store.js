let connection;
function open() {
  connection??=new Promise((resolve,reject)=>{
    const request=indexedDB.open('fieldwalk',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('sessions',{keyPath:'id'});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>{connection=undefined;reject(request.error);};
  });
  return connection;
}
async function run(mode,operation) {
  const db=await open();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction('sessions',mode);
    const request=operation(transaction.objectStore('sessions'));
    transaction.oncomplete=()=>resolve(request.result);
    transaction.onabort=()=>reject(transaction.error);
    transaction.onerror=()=>reject(transaction.error);
  });
}
export const sessions=()=>run('readonly',table=>table.getAll());
export const save=s=>run('readwrite',table=>table.put(s));
export const remove=id=>run('readwrite',table=>table.delete(id));

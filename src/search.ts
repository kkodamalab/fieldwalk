type Place = {latitude:number;longitude:number;label:string};
const cache=new Map<string,Place[]>();
let lastRequest=0,pending=false;

// Adapted from the manual search and request throttling in digital-town-walk-map.
export async function searchPlaces(input:string,language:string):Promise<Place[]> {
  const q=input.trim().normalize('NFKC').replace(/[‐‑–—−ー](?=\d)/g,'-')
    .replace(/([^\d\s])(\d+(?:-\d+)+)$/,'$1 $2');
  const key=language+'|'+q, cached=cache.get(key);
  if(cached)return cached;
  if(!q||pending||Date.now()-lastRequest<1100)return [];
  lastRequest=Date.now();pending=true;
  try {
    const response=await fetch('https://nominatim.openstreetmap.org/search?'+new URLSearchParams({q,format:'jsonv2',limit:'5','accept-language':language}),{
      signal:AbortSignal.timeout(10000),referrerPolicy:'strict-origin-when-cross-origin'
    });
    if(!response.ok)throw Error('Search '+response.status);
    const data:unknown=await response.json();
    if(!Array.isArray(data))throw Error('Invalid place search response');
    const results=data.flatMap((row:{lat?:unknown;lon?:unknown;display_name?:unknown})=>{
      const latitude=Number(row?.lat), longitude=Number(row?.lon);
      return Number.isFinite(latitude)&&Math.abs(latitude)<=90&&Number.isFinite(longitude)&&Math.abs(longitude)<=180&&
        typeof row?.display_name==='string'?[{latitude,longitude,label:row.display_name}]:[];
    }).slice(0,5);
    if(cache.size>=100){const oldest=cache.keys().next().value;if(oldest)cache.delete(oldest);}
    cache.set(key,results);
    return results;
  } finally {pending=false;}
}

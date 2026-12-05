export async function api<T>(url:string,init?:RequestInit):Promise<T>{
  const response=await fetch(`/api${url}`,{...init,headers:init?.body instanceof FormData?init.headers:{'Content-Type':'application/json',...init?.headers}});
  if(!response.ok){const body=await response.json().catch(()=>({error:'Could not connect to the studio server.'}));throw new Error(body.error||'Request failed.');}
  return response.status===204?undefined as T:response.json();
}
export const fileBody=(file:File)=>{const body=new FormData();body.append('file',file);return body;};

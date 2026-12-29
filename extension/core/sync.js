export const days = 864e5;
export function httpsUrl(value){
  const u=new URL(String(value).trim());
  if(u.protocol!=='https:'||u.username||u.password||u.hash)throw Error('Použijte zabezpečenou HTTPS adresu bez přihlašovacích údajů.');
  return u;
}
export function exportSince(link,since){
  const u=httpsUrl(link);
  const parts=Object.fromEntries(new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Europe/Prague',year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'
  }).formatToParts(new Date(since)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
  u.searchParams.set('updateTimeFrom',parts.year+'-'+parts.month+'-'+parts.day+' '+parts.hour+':'+parts.minute+':'+parts.second);
  return u.href;
}

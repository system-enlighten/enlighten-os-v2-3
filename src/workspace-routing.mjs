export function isPartnerLink({pathname,hash}){
  return !/^\/client\/?$/.test(pathname)&&(/^\/partner\/?$/.test(pathname)||hash.startsWith('#vendor-schedule='));
}

export function workspaceForLocation(location,access){
  if(isPartnerLink(location))return 'partner';
  if(!access)return '';
  if(access.drawings&&location.hash==='#drawings')return 'drawings';
  if(access.client&&(/^\/client\/?$/.test(location.pathname)||!access.studio))return 'client';
  if(access.studio)return 'studio';
  return access.drawings?'drawings':'';
}

export function workspaceSwitch(access,workspace){
  if(!access?.studio||!access.client)return null;
  if(workspace==='studio')return {name:'Client',href:'/client'};
  if(workspace==='client')return {name:'Studio',href:'/'};
  return null;
}

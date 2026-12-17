import {useMemo,useState} from 'react';

export function workspaceNavigationKey(user,section){
 const owner=String(user?.email||user?.userId||'').trim().toLowerCase();
 return owner?`enlighten:navigation:${owner}:${section}`:'';
}

export function readWorkspaceNavigation(key){
 try{return key?globalThis.sessionStorage.getItem(key):null;}catch{return null;}
}

export function saveWorkspaceNavigation(key,value){
 try{if(key)globalThis.sessionStorage.setItem(key,value);}catch{}
}

// Read again when the authenticated account changes, without carrying over the previous account's view.
export function useWorkspaceNavigation(user,section,fallback){
 const key=workspaceNavigationKey(user,section);
 const saved=useMemo(()=>readWorkspaceNavigation(key),[key]);
 const [change,setChange]=useState(null);
 const value=change?.key===key?change.value:saved??fallback;
 return [value,next=>{
  setChange({key,value:next});
  saveWorkspaceNavigation(key,next);
 }];
}

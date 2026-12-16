import React,{useState} from 'react';
import {accessoryUnits,maxAccessories,normalizeVendorAccessories} from './vendor-product-accessories.mjs';

export function ProductAccessoryList({items=[]}){
 if(!items.length)return null;
 return <div className="vendor-accessory-list">
  <strong>Accessories</strong>
  <ul>{items.map(({name,article,quantity,unit},index)=><li key={index}>
   {[name,article,`${quantity} ${unit}`].filter(Boolean).join(' · ')}
  </li>)}</ul>
 </div>;
}

export default function VendorProductAccessories({items=[],onSave}){
 const [editor,setEditor]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const newAccessory=()=>({id:crypto.randomUUID(),name:'',article:'',quantity:1,unit:'pcs'});
 function start(){
  setError('');
  setEditor({original:items,draft:items.length?items.map(item=>({...item,id:crypto.randomUUID()})):[newAccessory()]});
 }
 function update(id,key,value){
  setEditor(current=>({...current,draft:current.draft.map(item=>item.id===id?{...item,[key]:value}:item)}));
 }
 async function save(event){
  event.preventDefault();
  if(busy)return;
  setError('');
  setBusy(true);
  try{
   const accessories=normalizeVendorAccessories(editor.draft.map(item=>({...item,quantity:Number(item.quantity)})));
   await onSave(accessories,editor.original);
   setEditor(null);
  }catch(error){
   setError(error.message||'Could not save accessories.');
  }finally{setBusy(false);}
 }
 return <>
  <button type="button" aria-expanded={Boolean(editor)} onClick={start} disabled={Boolean(editor)}>Add accessories</button>
  {editor?<form className="vendor-accessory-editor" aria-label="Product accessories" onSubmit={save}>
   {editor.draft.map((item,index)=><fieldset key={item.id} disabled={busy}>
    <legend>Accessory {index+1}</legend>
    <label>Accessory name<input required maxLength={150} value={item.name} onChange={event=>update(item.id,'name',event.target.value)}/></label>
    <label>Catalogue number (optional)<input maxLength={150} value={item.article} onChange={event=>update(item.id,'article',event.target.value)}/></label>
    <label>Quantity<input type="number" required min="0" max="1000000" step="any" value={item.quantity} onChange={event=>update(item.id,'quantity',event.target.value)}/></label>
    <label>Unit<select value={item.unit} onChange={event=>update(item.id,'unit',event.target.value)}>
     {Object.entries(accessoryUnits).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select></label>
    <button type="button" onClick={()=>setEditor(current=>({...current,draft:current.draft.filter(row=>row.id!==item.id)}))}>Remove accessory</button>
   </fieldset>)}
   {error&&<p role="alert">{error}</p>}
   <button type="button" disabled={busy||editor.draft.length>=maxAccessories} onClick={()=>setEditor(current=>({...current,draft:[...current.draft,newAccessory()]}))}>Add another accessory</button>
   <button type="submit" disabled={busy}>{busy?'Saving…':'Save accessories'}</button>
   <button type="button" disabled={busy} onClick={()=>setEditor(null)}>Cancel</button>
  </form>:<ProductAccessoryList items={items}/>}
 </>;
}

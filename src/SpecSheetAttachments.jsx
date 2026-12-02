import React from 'react';
import './CatalogueSpecEditor.css';

export const specSheetAttachments=[
 ['maintenanceAttachmentUrl','Maintenance','Maintenance document'],
 ['lmfAttachmentUrl','LMF','LMF document'],
 ['datasheet','Data sheet','Data sheet'],
 ['lm80','LMT','LM-80 report'],
 ['tm30','TM30','TM-30 report'],
 ['ies','IES','IES photometric file'],
];
export const specSheetDocumentTypes='.pdf,.png,.jpg,.jpeg,.webp';

export default function SpecSheetAttachments({specs={},onUpload,disabled,saved=false,savedSpecs=specs}){
 return <div className="catalogue-spec-attachment-strip">
  {specSheetAttachments.map(([key,name,label])=>{
   const url=String(specs[key]??'').trim();
   const status=url?'Attached':saved&&!String(savedSpecs[key]??'').trim()?'Missing':'Pending';
   const content=<><span className="catalogue-spec-attachment-mark" data-status={status} aria-hidden="true">
    {url?'✓':status==='Missing'?'×':''}
   </span><span>{name}</span></>;
   if(onUpload)return <label key={key} className="catalogue-spec-attachment-status" title={label+' · '+status}>
    <input className="catalogue-spec-file" type="file" accept={key==='ies'?'.ies,.ldt':specSheetDocumentTypes}
     aria-label={`${url?'Replace':'Upload'} ${label}. ${status}`} disabled={disabled} onChange={event=>{
      const file=event.target.files?.[0];
      event.target.value='';
      if(file)onUpload(file,key);
     }}/>{content}
   </label>;
   const accessibleLabel=label+' · '+status;
   return /^https?:\/\//i.test(url)?<a className="catalogue-spec-attachment-status" key={key}
    aria-label={accessibleLabel} href={url} target="_blank" rel="noreferrer">{content}</a>:
    <span className="catalogue-spec-attachment-status" key={key} aria-label={accessibleLabel}>{content}</span>;
  })}
 </div>;
}

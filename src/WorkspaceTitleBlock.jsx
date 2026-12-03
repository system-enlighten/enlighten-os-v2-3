import React from 'react';

export default function WorkspaceTitleBlock({fields, children}) {
  const cell = {padding:"10px 16px", borderRight:"1px solid #8fd6e833"};
  const label = {fontFamily:"'IBM Plex Mono', 'Courier New', monospace", fontSize:10, letterSpacing:".12em", color:"#8fd6e8", textTransform:"uppercase", opacity:.75};
  const value = {fontFamily:"'TechnicalFounders', sans-serif", fontSize:14, color:"#fff", marginTop:3};
  return <div className="workspace-title-block" style={{display:"flex", background:"#0b1b33", borderBottom:"1px solid #8fd6e833", flexWrap:"wrap"}}>
    {fields.map(([name,text]) => <div className="workspace-title-metadata" key={name} style={cell}>
      <div style={label}>{name}</div>
      <div style={value}>{text}</div>
    </div>)}
    {children && <div className="workspace-title-activity" style={{...cell,borderRight:"none",marginLeft:"auto",alignSelf:"center",maxWidth:"100%",boxSizing:"border-box",fontFamily:value.fontFamily,fontSize:14}}>
      {children}
    </div>}
  </div>;
}
